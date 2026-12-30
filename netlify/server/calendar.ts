import type { Hono } from "hono";
import { and, desc, eq, gte, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { activities, activityTypes, auditLog, materialReservations, materials } from "../../db/schema.ts";
import { currentUser, str, type Env, type SessionUser } from "./auth.ts";
import { CITY_BIRTHDAYS } from "./birthdays.ts";

/** Materiais vinculados a um evento ao criá-lo (implementado em index.ts, onde ficam as regras de estoque). */
export type EventLinks = {
  validate: (raw: unknown, dates?: { date: string; endDate: string | null }) => Promise<{ ok: true; links: EventLink[] } | { ok: false; error: string }>;
  apply: (
    links: EventLink[],
    activity: { id: number; title: string; date: string; endDate: string | null },
    person: string,
  ) => Promise<{ ok: true; summary: string[] } | { ok: false; status: 400 | 404 | 409; error: string }>;
  /** Libera as reservas abertas do evento que está sendo excluído (as datas voltam a ficar livres). */
  release: (activityId: number, person: string) => Promise<{ ok: true; summary: string[] } | { ok: false; error: string }>;
};
type EventLink = { materialId: number; quantity: number; name: string; section: string };

export const STORES = ["Revest Maringá", "Revest Sarandi", "Revest Pvaí", "Revest Porto", "RED", "ATELIER", "E-commerce"];
const RECURRENCES = ["none", "daily", "weekdays", "weekly", "biweekly", "monthly", "yearly"];
const RECURRENCE_LABEL: Record<string, string> = {
  none: "",
  daily: "Todo dia",
  weekdays: "Dias úteis (seg a sex)",
  weekly: "Toda semana",
  biweekly: "A cada 2 semanas",
  monthly: "Todo mês",
  yearly: "Todo ano",
};
const BIRTHDAY_TYPE = "Aniversários Cidades";

type Change = { field: string; from: string; to: string };

const isoDate = (v: unknown): string | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
};
const brDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const list = (v: unknown, max: number, allowed?: string[]) => {
  if (!Array.isArray(v)) return [];
  const out = [...new Set(v.map((x) => str(x, 60)).filter(Boolean))].slice(0, max);
  return allowed ? out.filter((x) => allowed.includes(x)) : out;
};
const show = (v: string | null | undefined) => (v && v.length ? v : "(vazio)");

async function log(user: SessionUser, action: string, entity: string, entityName: string, changes: Change[] = []) {
  await db.insert(auditLog).values({ userId: user.id, userName: user.name, action, entity, entityName, changes });
}

/** Algum aniversário (MM-DD) da atividade anual cai entre from e to? */
function yearlyInRange(date: string, from: string, to: string) {
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    const occ = `${y}${date.slice(4)}`;
    if (occ >= from && occ <= to) return true;
  }
  return false;
}

/**
 * Filtro SQL pela janela de datas [from, to] (ISO YYYY-MM-DD), evitando carregar toda a tabela `activities`.
 * - Única (none): começa até `to` e termina em/após `from`.
 * - Recorrente não anual: começa até `to` e não tem fim ou termina em/após `from`.
 * - Anual (yearly): MM-DD dentro do intervalo (quando a janela é menor que 1 ano).
 */
export function activitiesWindowWhere(from: string, to: string) {
  const fromYear = Number(from.slice(0, 4));
  const toYear = Number(to.slice(0, 4));
  const fromMD = from.slice(5);
  const toMD = to.slice(5);
  const mdExpr = sql`substring(${activities.date} from 6 for 5)`;

  const yearlyCond =
    fromYear === toYear
      ? and(eq(activities.recurrence, "yearly"), sql`${mdExpr} >= ${fromMD}`, sql`${mdExpr} <= ${toMD}`)
      : toYear - fromYear === 1 && toMD < fromMD
        ? and(eq(activities.recurrence, "yearly"), or(sql`${mdExpr} >= ${fromMD}`, sql`${mdExpr} <= ${toMD}`))
        : eq(activities.recurrence, "yearly");

  const noneCond = and(
    eq(activities.recurrence, "none"),
    lte(activities.date, to),
    sql`coalesce(${activities.endDate}, ${activities.date}) >= ${from}`,
  );

  const recurringCond = and(
    ne(activities.recurrence, "none"),
    ne(activities.recurrence, "yearly"),
    lte(activities.date, to),
    or(isNull(activities.repeatUntil), gte(activities.repeatUntil, from)),
  );

  return or(noneCond, recurringCond, yearlyCond)!;
}

const toId = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function importBirthdays(user: SessionUser, rows: { city: string; day: number; month: number }[]) {
  const [type] = await db.select().from(activityTypes).where(eq(activityTypes.name, BIRTHDAY_TYPE));
  const typeId =
    type?.id ?? (await db.insert(activityTypes).values({ name: BIRTHDAY_TYPE, color: "#c026d3" }).returning())[0].id;

  const existing = await db.select({ title: activities.title, date: activities.date }).from(activities).where(eq(activities.typeId, typeId));
  const seen = new Set(existing.map((e) => `${e.title.toLowerCase()}|${e.date.slice(5)}`));

  const toInsert: (typeof activities.$inferInsert)[] = [];
  for (const r of rows) {
    const mm = String(r.month).padStart(2, "0");
    const dd = String(r.day).padStart(2, "0");
    const title = `Aniversário de ${r.city}`;
    const key = `${title.toLowerCase()}|${mm}-${dd}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // ano-base 2000 (bissexto); a repetição anual cuida do resto
    toInsert.push({ title, typeId, date: `2000-${mm}-${dd}`, recurrence: "yearly", createdBy: user.name });
  }
  for (let i = 0; i < toInsert.length; i += 200) await db.insert(activities).values(toInsert.slice(i, i + 200));
  if (toInsert.length) await log(user, "importou", "atividade", `${toInsert.length} aniversários de cidades`);
  return { added: toInsert.length, skipped: rows.length - toInsert.length };
}

/** Uma linha da lista importada: "Título;DD/MM", "Título;DD/MM/AAAA" ou "Cidade;UF;DD/MM". */
function parseImportLine(raw: string, birthdayType: boolean) {
  const line = raw.trim();
  if (!line) return null;
  // Separador: tab ou ";" (vindo de planilha); só usa vírgula quando não há nenhum dos dois.
  const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
  const parts = line.split(sep).map((p) => p.trim()).filter((p, i, a) => p || i === a.length - 1);
  if (parts.length < 2) return { invalid: line.slice(0, 60) };
  const m = parts[parts.length - 1].match(/^(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{4}|\d{2}))?$/);
  const cols = parts.slice(0, -1).filter(Boolean);
  if (!m || !cols.length) return { invalid: line.slice(0, 60) };
  let title: string;
  if (birthdayType) title = `Aniversário de ${cols[0].replace(/^Anivers[áa]rio de\s+/i, "")}`;
  else title = cols.slice(0, 2).join(" - ");
  const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
  return { title: title.slice(0, 200), day: Number(m[1]), month: Number(m[2]), year };
}

export function calendarRoutes(app: Hono<Env>, eventLinks: EventLinks) {
  app.get("/calendar/stores", (c) => c.json(STORES));

  /* ----- Tipos ----- */

  app.get("/calendar/types", async (c) => {
    // Cada tipo vem com quantas atividades usam ele (a exclusão só é permitida com 0).
    const [types, counts] = await Promise.all([
      db.select().from(activityTypes).orderBy(activityTypes.id),
      db.select({ typeId: activities.typeId, n: sql<number>`count(*)::int` }).from(activities).groupBy(activities.typeId),
    ]);
    const by = new Map(counts.map((x) => [x.typeId, x.n]));
    return c.json(types.map((t) => ({ ...t, activityCount: by.get(t.id) ?? 0 })));
  });

  app.post("/calendar/types", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const name = str(body.name, 60);
    const color = str(body.color, 9);
    if (!name) return c.json({ error: "Informe o nome do tipo." }, 400);
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) return c.json({ error: "Escolha uma cor válida." }, 400);
    const [dup] = await db.select({ id: activityTypes.id }).from(activityTypes).where(sql`lower(${activityTypes.name}) = ${name.toLowerCase()}`);
    if (dup) return c.json({ error: "Já existe um tipo com esse nome." }, 409);
    const [created] = await db.insert(activityTypes).values({ name, color: color.toLowerCase() }).returning();
    await log(currentUser(c), "criou", "tipo", name, [{ field: "Cor", from: "(vazio)", to: color }]);
    return c.json(created, 201);
  });

  app.patch("/calendar/types/:id", async (c) => {
    const id = toId(c.req.param("id"));
    if (!id) return c.json({ error: "Tipo não encontrado." }, 404);
    const body = await c.req.json().catch(() => ({}));
    const [before] = await db.select().from(activityTypes).where(eq(activityTypes.id, id));
    if (!before) return c.json({ error: "Tipo não encontrado." }, 404);
    const name = body.name !== undefined ? str(body.name, 60) : before.name;
    const color = body.color !== undefined ? str(body.color, 9).toLowerCase() : before.color;
    if (!name) return c.json({ error: "Informe o nome do tipo." }, 400);
    if (!/^#[0-9a-f]{6}$/.test(color)) return c.json({ error: "Escolha uma cor válida." }, 400);
    if (name.toLowerCase() !== before.name.toLowerCase()) {
      const [dup] = await db.select({ id: activityTypes.id }).from(activityTypes).where(sql`lower(${activityTypes.name}) = ${name.toLowerCase()}`);
      if (dup && dup.id !== id) return c.json({ error: "Já existe um tipo com esse nome." }, 409);
    }
    const [updated] = await db.update(activityTypes).set({ name, color }).where(eq(activityTypes.id, id)).returning();
    const changes: Change[] = [];
    if (name !== before.name) changes.push({ field: "Nome", from: before.name, to: name });
    if (color !== before.color) changes.push({ field: "Cor", from: before.color, to: color });
    if (changes.length) await log(currentUser(c), "editou", "tipo", name, changes);
    return c.json(updated);
  });

  app.delete("/calendar/types/:id", async (c) => {
    const id = toId(c.req.param("id"));
    if (!id) return c.json({ error: "Tipo não encontrado." }, 404);
    const [type] = await db.select().from(activityTypes).where(eq(activityTypes.id, id));
    if (!type) return c.json({ error: "Tipo não encontrado." }, 404);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(activities).where(eq(activities.typeId, id));
    if (n > 0) return c.json({ error: `Este tipo tem ${n} atividade(s). Mude ou exclua essas atividades antes de apagar o tipo.` }, 409);
    await db.delete(activityTypes).where(eq(activityTypes.id, id));
    await log(currentUser(c), "excluiu", "tipo", type.name);
    return c.json({ ok: true });
  });

  /* ----- Atividades ----- */

  app.get("/calendar/activities", async (c) => {
    const from = isoDate(c.req.query("from"));
    const to = isoDate(c.req.query("to"));
    if (!from || !to) return c.json({ error: "Informe o período (from e to)." }, 400);
    const rows = await db.select().from(activities).where(activitiesWindowWhere(from, to));
    // Mantém yearlyInRange como garantia para 29/02 em anos não bissextos.
    return c.json(rows.filter((a) => (a.recurrence === "yearly" ? yearlyInRange(a.date, from, to) : true)));
  });

  const parseActivity = async (body: any) => {
    const title = str(body.title, 160);
    const date = isoDate(body.date);
    const endRaw = body.endDate ? isoDate(body.endDate) : null;
    const typeId = Number(body.typeId);
    if (!title) return { error: "Informe o título da atividade." };
    if (!date) return { error: "Informe uma data válida." };
    if (body.endDate && !endRaw) return { error: "Data final inválida." };
    if (endRaw && endRaw < date) return { error: "A data final não pode ser anterior à inicial." };
    const [type] = Number.isInteger(typeId) ? await db.select().from(activityTypes).where(eq(activityTypes.id, typeId)) : [];
    if (!type) return { error: "Escolha o tipo da atividade." };
    const recurrence = RECURRENCES.includes(body.recurrence) ? body.recurrence : "none";
    // "Repetir até" só vale para repetições que não são anuais.
    const untilRaw = body.repeatUntil ? isoDate(body.repeatUntil) : null;
    if (body.repeatUntil && !untilRaw) return { error: "Data de fim da repetição inválida." };
    if (untilRaw && untilRaw < date) return { error: "A repetição não pode terminar antes da primeira data." };
    const repeatUntil = recurrence === "none" || recurrence === "yearly" ? null : untilRaw;
    return {
      type,
      values: {
        title,
        typeId,
        date,
        endDate: endRaw && endRaw !== date && recurrence === "none" ? endRaw : null,
        recurrence,
        repeatUntil,
        stores: list(body.stores, 20, STORES),
        responsibles: list(body.responsibles, 20),
        notes: str(body.notes, 4000),
      },
    };
  };

  app.post("/calendar/activities", async (c) => {
    const user = currentUser(c);
    const body = await c.req.json().catch(() => ({}));
    const parsed = await parseActivity(body);
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);

    // Materiais vinculados ao evento: valida tudo antes de criar a atividade.
    const wantsLinks = Array.isArray(body.materials) && body.materials.length > 0;
    if (wantsLinks && parsed.values.recurrence !== "none") return c.json({ error: "Vincular materiais só vale para evento único (sem repetição)." }, 400);
    const checked = await eventLinks.validate(body.materials, { date: parsed.values.date, endDate: parsed.values.endDate ?? null });
    if (!checked.ok) return c.json({ error: checked.error }, 409);

    const [created] = await db.insert(activities).values({ ...parsed.values, createdBy: user.name }).returning();
    const changes: Change[] = [
      { field: "Tipo", from: "(vazio)", to: parsed.type.name },
      { field: "Data", from: "(vazio)", to: brDate(created.date) },
    ];
    if (checked.links.length) {
      const applied = await eventLinks.apply(checked.links, created, user.name);
      if (!applied.ok) {
        await db.delete(activities).where(eq(activities.id, created.id));
        return c.json({ error: applied.error }, applied.status);
      }
      changes.push({ field: "Materiais", from: "(vazio)", to: applied.summary.join(", ") });
    }
    await log(user, "criou", "atividade", created.title, changes);
    return c.json(created, 201);
  });

  app.patch("/calendar/activities/:id", async (c) => {
    const user = currentUser(c);
    const id = toId(c.req.param("id"));
    if (!id) return c.json({ error: "Atividade não encontrada." }, 404);
    const body = await c.req.json().catch(() => ({}));
    const [before] = await db.select().from(activities).where(eq(activities.id, id));
    if (!before) return c.json({ error: "Atividade não encontrada." }, 404);

    /* Marcar/desmarcar uma ou várias ocorrências como concluídas */
    if (body.done) {
      const value = !!body.done.value;
      if (Array.isArray(body.done.dates)) {
        const rawDates: string[] = (body.done.dates as unknown[])
          .map((d) => isoDate(d))
          .filter((d): d is string => Boolean(d));
        const uniqueDates: string[] = [...new Set(rawDates)];
        if (!uniqueDates.length) return c.json({ error: "Data inválida." }, 400);
        const current = before.doneDates ?? [];
        const nextDone = value
          ? [...new Set([...current, ...uniqueDates])]
          : current.filter((d) => !uniqueDates.includes(d));
        const [updated] = await db
          .update(activities)
          .set({ doneDates: nextDone, updatedAt: new Date() })
          .where(eq(activities.id, id))
          .returning();
        await log(user, "editou", "atividade", before.title, [
          { field: "Concluída", from: value ? "(vazio)" : "Sim", to: value ? "Sim" : "(vazio)" },
        ]);
        return c.json(updated);
      }

      const date = isoDate(body.done.date);
      if (!date) return c.json({ error: "Data inválida." }, 400);
      const doneExpr = value
        ? sql`array(select distinct unnest(array_append(${activities.doneDates}, ${date})))`
        : sql`array_remove(${activities.doneDates}, ${date})`;
      const [updated] = await db.update(activities).set({ doneDates: doneExpr, updatedAt: new Date() }).where(eq(activities.id, id)).returning();
      const label = before.recurrence !== "none" ? `Concluída em ${brDate(date)}` : "Concluída";
      await log(user, "editou", "atividade", before.title, [{ field: label, from: value ? "(vazio)" : "Sim", to: value ? "Sim" : "(vazio)" }]);
      return c.json(updated);
    }

    const parsed = await parseActivity({ ...before, ...body });
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);
    const v = parsed.values;
    if (v.recurrence !== "none") {
      const [openRes] = await db
        .select({ id: materialReservations.id })
        .from(materialReservations)
        .where(and(eq(materialReservations.activityId, id), eq(materialReservations.status, "reservado")))
        .limit(1);
      if (openRes) return c.json({ error: "Esta atividade tem reservas abertas de materiais. Confirme o retorno antes de torná-la recorrente." }, 409);
    }
    const [oldType] = await db.select().from(activityTypes).where(eq(activityTypes.id, before.typeId));
    const changes: Change[] = [];
    const diff = (field: string, from: string, to: string) => from !== to && changes.push({ field, from: show(from), to: show(to) });
    diff("Título", before.title, v.title);
    diff("Tipo", oldType?.name ?? "", parsed.type.name);
    diff("Data", brDate(before.date), brDate(v.date));
    diff("Data final", brDate(before.endDate), brDate(v.endDate));
    diff("Repetição", RECURRENCE_LABEL[before.recurrence] ?? "", RECURRENCE_LABEL[v.recurrence] ?? "");
    diff("Repetir até", brDate(before.repeatUntil), brDate(v.repeatUntil));
    diff("Lojas", before.stores.join(", "), v.stores.join(", "));
    diff("Responsáveis", before.responsibles.join(", "), v.responsibles.join(", "));
    diff("Observações", before.notes, v.notes);
    if (!changes.length) return c.json(before);

    const [updated] = await db.update(activities).set({ ...v, updatedAt: new Date() }).where(eq(activities.id, id)).returning();
    // Reservas de materiais ainda abertas acompanham o novo nome e as novas datas do evento.
    if (v.recurrence === "none") {
      await db
        .update(materialReservations)
        .set({ eventTitle: v.title, startDate: v.date, endDate: v.endDate ?? v.date })
        .where(and(eq(materialReservations.activityId, id), eq(materialReservations.status, "reservado")));
    }
    await log(user, "editou", "atividade", updated.title, changes);
    return c.json(updated);
  });

  app.delete("/calendar/activities/:id", async (c) => {
    const id = toId(c.req.param("id"));
    if (!id) return c.json({ error: "Atividade não encontrada." }, 404);
    const user = currentUser(c);
    const outcome = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(activities).where(eq(activities.id, id));
      if (!before) return null;
      // Dentro da mesma transação: se a exclusão falhar, as reservas não ficam encerradas indevidamente.
      const open = await tx
        .select({ id: materialReservations.id, quantity: materialReservations.quantity, name: materials.name })
        .from(materialReservations)
        .innerJoin(materials, eq(materialReservations.materialId, materials.id))
        .where(and(eq(materialReservations.activityId, id), eq(materialReservations.status, "reservado")));
      const released: string[] = [];
      for (const r of open) {
        const [closed] = await tx
          .update(materialReservations)
          .set({ status: "devolvido", returnedAt: new Date(), returnedBy: `${user.name} (evento excluído)` })
          .where(and(eq(materialReservations.id, r.id), eq(materialReservations.status, "reservado")))
          .returning({ id: materialReservations.id });
        if (closed) released.push(`${r.quantity}× ${r.name}`);
      }
      await tx.delete(activities).where(eq(activities.id, id));
      return { before, released };
    });
    if (!outcome) return c.json({ error: "Atividade não encontrada." }, 404);
    const changes: Change[] = [{ field: "Data", from: brDate(outcome.before.date), to: "(vazio)" }];
    if (outcome.released.length) changes.push({ field: "Reservas de materiais liberadas", from: outcome.released.join(", "), to: "(vazio)" });
    await log(user, "excluiu", "atividade", outcome.before.title, changes);
    return c.json({ ok: true });
  });

  /* ----- Aniversários de cidades ----- */

  app.post("/calendar/birthdays/seed", async (c) => {
    const rows = CITY_BIRTHDAYS.map(([city, , dm]) => ({ city, day: Number(dm.slice(0, 2)), month: Number(dm.slice(3, 5)) }));
    return c.json(await importBirthdays(currentUser(c), rows));
  });

  /** Importa linhas "Cidade;UF;DD/MM" (ou "Cidade;DD/MM", ou separadas por vírgula/tab). */
  app.post("/calendar/birthdays/import", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const text = typeof body.text === "string" ? body.text.slice(0, 200_000) : "";
    const rows: { city: string; day: number; month: number }[] = [];
    const invalid: string[] = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const m = line.match(/(\d{1,2})\s*[\/-]\s*(\d{1,2})(?:\s*[\/-]\s*\d{2,4})?\s*$/);
      const parts = line.split(/[;\t,]/).map((p: string) => p.trim());
      const city = parts[0]?.replace(/^Anivers[áa]rio de\s+/i, "");
      const day = m ? Number(m[1]) : 0;
      const month = m ? Number(m[2]) : 0;
      if (!city || !m || day < 1 || day > 31 || month < 1 || month > 12 || !isoDate(`2000-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`)) {
        invalid.push(line.slice(0, 60));
        continue;
      }
      rows.push({ city, day, month });
    }
    if (!rows.length) return c.json({ error: "Nenhuma linha válida. Use o formato: Cidade;UF;DD/MM", invalid }, 400);
    return c.json({ ...(await importBirthdays(currentUser(c), rows)), invalid });
  });

  /**
   * Importação genérica em lote: cria várias atividades de um tipo a partir de uma lista colada.
   * Aplica as mesmas regras de criação de atividade (tipo existente, lojas válidas, data válida) em uma só
   * requisição, ignora duplicatas (mesmo tipo, título e data) e registra uma única linha no histórico.
   */
  app.post("/calendar/activities/import", async (c) => {
    const user = currentUser(c);
    const body = await c.req.json().catch(() => ({}));
    const typeId = toId(String(body.typeId));
    const [type] = typeId ? await db.select().from(activityTypes).where(eq(activityTypes.id, typeId)) : [];
    if (!type) return c.json({ error: "Escolha o tipo de atividade." }, 400);
    const text = typeof body.text === "string" ? body.text.slice(0, 200_000) : "";
    const repeat = body.repeatYearly === true;
    const stores = list(body.stores, 20, STORES);
    const responsibles = list(body.responsibles, 20);
    const thisYear = Number(new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }).slice(0, 4));
    const birthday = type.name.toLowerCase() === BIRTHDAY_TYPE.toLowerCase();

    const existing = await db.select({ title: activities.title, date: activities.date, recurrence: activities.recurrence }).from(activities).where(eq(activities.typeId, type.id));
    const fullKeys = new Set(existing.map((e) => `${e.title.toLowerCase()}|${e.date}`));
    const yearlyKeys = new Set(existing.filter((e) => e.recurrence === "yearly").map((e) => `${e.title.toLowerCase()}|${e.date.slice(5)}`));

    const toInsert: (typeof activities.$inferInsert)[] = [];
    const invalid: string[] = [];
    let skipped = 0;
    let total = 0;
    for (const raw of text.split(/\r?\n/)) {
      if (!raw.trim()) continue;
      total++;
      const row = parseImportLine(raw, birthday);
      if (!row || "invalid" in row) {
        invalid.push(row && "invalid" in row ? row.invalid : raw.trim().slice(0, 60));
        continue;
      }
      const mm = String(row.month).padStart(2, "0");
      const dd = String(row.day).padStart(2, "0");
      // Sem ano e repetindo: ano-base 2000 (bissexto), como nos aniversários. Sem ano e sem repetir: ano atual.
      const date = `${row.year ?? (repeat ? 2000 : thisYear)}-${mm}-${dd}`;
      if (!isoDate(date)) {
        invalid.push(raw.trim().slice(0, 60));
        continue;
      }
      const recurrence = repeat ? "yearly" : "none";
      const key = `${row.title.toLowerCase()}|${date}`;
      const mdKey = `${row.title.toLowerCase()}|${date.slice(5)}`;
      const dup = recurrence === "yearly" ? yearlyKeys.has(mdKey) || fullKeys.has(key) : fullKeys.has(key) || yearlyKeys.has(mdKey);
      if (dup) {
        skipped++;
        continue;
      }
      fullKeys.add(key);
      if (recurrence === "yearly") yearlyKeys.add(mdKey);
      toInsert.push({ title: row.title, typeId: type.id, date, recurrence, stores, responsibles, createdBy: user.name });
    }
    if (total === 0) return c.json({ error: "Cole a lista de atividades para importar." }, 400);
    if (!toInsert.length && skipped === 0) return c.json({ error: "Nenhuma linha válida. Use o formato: Título da atividade;DD/MM", invalid }, 400);
    for (let i = 0; i < toInsert.length; i += 200) await db.insert(activities).values(toInsert.slice(i, i + 200));
    if (toInsert.length) await log(user, "importou", "atividade", `${toInsert.length} atividades (${type.name})`);
    return c.json({ added: toInsert.length, skipped, invalid });
  });

  /* ----- Histórico ----- */

  app.get("/calendar/history", async (c) => {
    const user = str(c.req.query("user"), 80);
    const before = Number(c.req.query("before"));
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 50, 1), 200);
    const conds = [];
    if (user) conds.push(eq(auditLog.userName, user));
    if (Number.isInteger(before) && before > 0) conds.push(lt(auditLog.id, before));
    const rows = await db
      .select()
      .from(auditLog)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(limit + 1);
    return c.json({ items: rows.slice(0, limit), hasMore: rows.length > limit });
  });
}
