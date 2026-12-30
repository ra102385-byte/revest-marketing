import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { activities, activityTypes, inspections, materialInspections, materialReservations, materials, notificationSettings, users, vehicles } from "../../db/schema.ts";
import { activitiesWindowWhere } from "./calendar.ts";
import { loadInspectionDays, type InspectionSectionKey } from "./inspection-days.ts";
import type { EmailConfig } from "./mailer.ts";

export type Settings = typeof notificationSettings.$inferSelect;

/** Categorias (abas) selecionáveis no resumo. Mantenha em sincronia com src/lib.ts (SECTIONS + plotagens). */
export const NOTIFY_CATEGORIES: { key: string; label: string }[] = [
  { key: "brindes", label: "Brindes" },
  { key: "comunicacao_visual", label: "Comunicação visual" },
  { key: "consumiveis", label: "Consumíveis" },
  { key: "estruturas", label: "Estruturas" },
  { key: "ferramentas", label: "Ferramentas" },
  { key: "materiais", label: "Materiais de MKT" },
  { key: "plotagens", label: "Plotagens" },
];
const SECTION_LABEL = Object.fromEntries(NOTIFY_CATEGORIES.map((c) => [c.key, c.label]));
/** Seções com alerta de baixo estoque e seções com vistoria (com prazo em dias) — espelham SECTIONS em index.ts. */
const LOW_SECTIONS = ["brindes", "consumiveis"];
const INSPECTION_DAYS: Record<string, number> = { comunicacao_visual: 30, materiais: 90 };
const INSPECTION_SECTIONS = Object.keys(INSPECTION_DAYS);
const OVERDUE_DAYS = 30;

/** Carrega a linha global (id = 1); cria com os padrões se ainda não existir. */
export async function loadSettings(): Promise<Settings> {
  const read = async () => (await db.select().from(notificationSettings).where(eq(notificationSettings.id, 1)))[0];
  let row = await read();
  if (!row) {
    await db.insert(notificationSettings).values({ id: 1 }).onConflictDoNothing();
    row = await read();
  }
  return row!;
}

/** Segredo salvo no banco; se vazio, cai na variável de ambiente. `source` diz de onde veio (sem expor o valor). */
export function secret(saved: string, envName: string): { value: string; source: "db" | "env" | "none" } {
  if (saved) return { value: saved, source: "db" };
  const env = process.env[envName] ?? "";
  return env ? { value: env, source: "env" } : { value: "", source: "none" };
}
export const whatsappToken = (s: Settings) => secret(s.whatsappAccessToken, "WHATSAPP_ACCESS_TOKEN");
export const emailConfigOf = (s: Settings): EmailConfig => ({
  provider: s.emailProvider === "smtp" ? "smtp" : "resend",
  from: s.emailFrom,
  apiKey: secret(s.emailApiKey, "RESEND_API_KEY").value,
  smtpHost: s.smtpHost,
  smtpPort: s.smtpPort,
  smtpSecure: s.smtpSecure,
  smtpUser: s.smtpUser,
  smtpPass: secret(s.smtpPass, "SMTP_PASS").value,
});

/**
 * Destinatários salvos: "user:<id>" (telefone/e-mail vêm do cadastro do usuário na hora do envio) ou um número/e-mail avulso.
 */
export async function resolveRecipients(s: Settings): Promise<{ phones: string[]; emails: string[] }> {
  const ids = (list: string[]) => list.filter((x) => x.startsWith("user:")).map((x) => Number(x.slice(5))).filter((n) => Number.isInteger(n));
  const wIds = ids(s.whatsappRecipients);
  const eIds = ids(s.emailRecipients);
  const all = [...new Set([...wIds, ...eIds])];
  const rows = all.length ? await db.select({ id: users.id, phone: users.phone, email: users.email }).from(users).where(inArray(users.id, all)) : [];
  const by = new Map(rows.map((r) => [r.id, r]));
  const phones = new Set<string>();
  const emails = new Set<string>();
  for (const r of s.whatsappRecipients) {
    if (r.startsWith("user:")) {
      const p = by.get(Number(r.slice(5)))?.phone;
      if (p) phones.add(p);
    } else if (/^\d{12,15}$/.test(r)) phones.add(r);
  }
  for (const r of s.emailRecipients) {
    if (r.startsWith("user:")) {
      const e = by.get(Number(r.slice(5)))?.email;
      if (e) emails.add(e);
    } else if (r.includes("@")) emails.add(r);
  }
  return { phones: [...phones], emails: [...emails] };
}

/* ---------- Dados do resumo ---------- */

export type Digest = {
  rangeLabel: string;
  events: { title: string; typeName: string; when: string; stores: string[]; materials: { name: string; quantity: number }[] }[];
  lowStock: { name: string; section: string; quantity: number; limit: number | null }[];
  returns: { name: string; quantity: number; eventTitle: string; endDate: string; daysLate: number }[];
  inspections: { name: string; kind: string; days: number | null; overdueDays: number }[];
  /** Algum bloco habilitado tem conteúdo? */
  hasContent: boolean;
};

const brDay = (iso: string) => iso.split("-").reverse().join("/");
const todayBr = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const dayNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const shift = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Espelha occursOn de src/calendar-lib.ts (mantenha em sincronia). */
function occursOn(a: typeof activities.$inferSelect, day: string) {
  if (a.recurrence === "yearly") return a.date.slice(5) === day.slice(5);
  if (!a.recurrence || a.recurrence === "none") return a.date <= day && day <= (a.endDate ?? a.date);
  if (day < a.date || (a.repeatUntil && day > a.repeatUntil)) return false;
  const diff = dayNum(day) - dayNum(a.date);
  switch (a.recurrence) {
    case "daily":
      return true;
    case "weekdays": {
      const dow = (dayNum(day) + 4) % 7;
      return dow >= 1 && dow <= 5;
    }
    case "weekly":
      return diff % 7 === 0;
    case "biweekly":
      return diff % 14 === 0;
    case "monthly": {
      const [y, m, d] = day.split("-").map(Number);
      return d === Math.min(Number(a.date.slice(8)), new Date(Date.UTC(y, m, 0)).getUTCDate());
    }
    default:
      return false;
  }
}

/** Monta os blocos habilitados uma única vez (os mesmos dados servem WhatsApp e e-mail). */
export async function buildDigest(s: Settings): Promise<Digest> {
  const sec = s.enabledSections;
  const cats = new Set(s.enabledCategories);
  const today = todayBr();
  const end = shift(today, 6);
  const d: Digest = { rangeLabel: `${brDay(today)} a ${brDay(end)}`, events: [], lowStock: [], returns: [], inspections: [], hasContent: false };

  if (sec.includeEvents) {
    const [acts, types] = await Promise.all([
      db.select().from(activities).where(activitiesWindowWhere(today, end)),
      db.select().from(activityTypes),
    ]);
    const typeName = new Map(types.map((t) => [t.id, t.name]));
    const week = Array.from({ length: 7 }, (_, i) => shift(today, i));
    const items: { a: typeof activities.$inferSelect; first: string }[] = [];
    for (const a of acts) {
      const first = week.find((day) => occursOn(a, day));
      if (first) items.push({ a, first });
    }
    items.sort((x, y) => x.first.localeCompare(y.first) || x.a.title.localeCompare(y.a.title, "pt-BR"));
    let linked = new Map<number, { name: string; quantity: number }[]>();
    if (sec.includeEventMaterials && items.length) {
      const rows = await db
        .select({ activityId: materialReservations.activityId, quantity: materialReservations.quantity, name: materials.name, section: materials.section })
        .from(materialReservations)
        .innerJoin(materials, eq(materialReservations.materialId, materials.id))
        .where(and(eq(materialReservations.status, "reservado"), inArray(materialReservations.activityId, items.map((i) => i.a.id))));
      for (const r of rows) {
        if (r.activityId === null || !cats.has(r.section)) continue;
        linked.set(r.activityId, [...(linked.get(r.activityId) ?? []), { name: r.name, quantity: r.quantity }]);
      }
    }
    d.events = items.map(({ a, first }) => ({
      title: a.title,
      typeName: typeName.get(a.typeId) ?? "",
      when: a.recurrence === "none" && a.endDate && a.endDate !== a.date ? `${brDay(a.date)} a ${brDay(a.endDate)}` : brDay(first),
      stores: a.stores,
      materials: linked.get(a.id) ?? [],
    }));
  }

  if (sec.includeLowStock) {
    const lowSecs = LOW_SECTIONS.filter((k) => cats.has(k));
    if (lowSecs.length) {
      const rows = await db
        .select({ name: materials.name, section: materials.section, quantity: materials.quantity, limit: materials.lowStockLimit, enabled: materials.lowStockEnabled })
        .from(materials)
        .where(
          and(
            inArray(materials.section, lowSecs),
            or(eq(materials.quantity, 0), and(eq(materials.lowStockEnabled, true), sql`${materials.quantity} <= ${materials.lowStockLimit}`)),
          ),
        )
        .orderBy(materials.name);
      d.lowStock = rows
        .map((r) => ({ name: r.name, section: r.section, quantity: r.quantity, limit: r.limit }))
        .sort((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name, "pt-BR"));
    }
  }

  if (sec.includePendingReturns) {
    const rows = await db
      .select({ r: materialReservations, name: materials.name, section: materials.section })
      .from(materialReservations)
      .innerJoin(materials, eq(materialReservations.materialId, materials.id))
      .where(and(eq(materialReservations.status, "reservado"), sql`${materialReservations.endDate} <= ${end}`))
      .orderBy(materialReservations.endDate);
    d.returns = rows
      .filter((x) => cats.has(x.section))
      .map(({ r, name }) => ({ name, quantity: r.quantity, eventTitle: r.eventTitle, endDate: r.endDate, daysLate: Math.max(0, dayNum(today) - dayNum(r.endDate)) }));
  }

  if (sec.includeOverdueInspections) {
    const late = (last: Date | string | null, daysLimit: number) => last === null || Date.now() - new Date(last).getTime() > daysLimit * 86_400_000;
    const days = (last: Date | string | null) => (last ? Math.floor((Date.now() - new Date(last).getTime()) / 86_400_000) : null);
    const insSecs = INSPECTION_SECTIONS.filter((k) => cats.has(k));
    const [inspDays, mats, vehs] = await Promise.all([
      loadInspectionDays(),
      insSecs.length
        ? db
            .select({ name: materials.name, section: materials.section, last: sql<Date | null>`max(${materialInspections.inspectedAt})` })
            .from(materials)
            .leftJoin(materialInspections, eq(materialInspections.materialId, materials.id))
            .where(inArray(materials.section, insSecs))
            .groupBy(materials.id)
        : Promise.resolve([] as { name: string; section: string; last: Date | null }[]),
      cats.has("plotagens")
        ? db
            .select({ plate: vehicles.plate, model: vehicles.model, last: sql<Date | null>`max(${inspections.inspectedAt})` })
            .from(vehicles)
            .leftJoin(inspections, eq(inspections.vehicleId, vehicles.id))
            .groupBy(vehicles.id)
        : Promise.resolve([] as { plate: string; model: string; last: Date | null }[]),
    ]);
    const matLimit = (section: string) => inspDays[section as InspectionSectionKey] ?? INSPECTION_DAYS[section] ?? OVERDUE_DAYS;
    const vehLimit = inspDays.plotagens ?? OVERDUE_DAYS;
    d.inspections = [
      ...mats
        .filter((m) => late(m.last, matLimit(m.section)))
        .map((m) => ({
          name: m.name,
          kind: SECTION_LABEL[m.section] ?? m.section,
          days: days(m.last),
          overdueDays: matLimit(m.section),
        })),
      ...vehs
        .filter((v) => late(v.last, vehLimit))
        .map((v) => ({ name: `${v.plate} · ${v.model}`, kind: "Plotagem", days: days(v.last), overdueDays: vehLimit })),
    ].sort((a, b) => (b.days ?? 99999) - (a.days ?? 99999));
  }

  d.hasContent = d.events.length + d.lowStock.length + d.returns.length + d.inspections.length > 0;
  return d;
}

/* ---------- Formatação ---------- */

export const WHATSAPP_BODY_LIMIT = 1024;
/** Espaço reservado para o texto fixo do template (o limite de 1.024 vale para o corpo inteiro). */
const TEMPLATE_RESERVE = 140;

/**
 * Texto da variável {{1}} do template. A Meta não aceita quebra de linha, tab nem 4+ espaços seguidos em parâmetros,
 * então os blocos são separados por " | ". Cada bloco mostra a contagem + até 4 itens e "e mais X".
 */
export function whatsappSummary(d: Digest, maxLen = WHATSAPP_BODY_LIMIT - TEMPLATE_RESERVE): string {
  const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const block = <T,>(title: string, list: T[], fmt: (x: T) => string, top = 4) => {
    if (!list.length) return "";
    const shown = list.slice(0, top).map(fmt).join("; ");
    const more = list.length > top ? ` e mais ${list.length - top}` : "";
    return `${title} (${list.length}): ${shown}${more}`;
  };
  const parts = [
    block("Eventos", d.events, (e) => `${clip(e.title, 40)} ${e.when}${e.materials.length ? ` [${e.materials.slice(0, 2).map((m) => `${m.quantity}x ${clip(m.name, 24)}`).join(", ")}${e.materials.length > 2 ? "…" : ""}]` : ""}`),
    block("Estoque baixo", d.lowStock, (x) => `${clip(x.name, 32)} ${x.quantity === 0 ? "sem estoque" : `${x.quantity} un`}`),
    block("Retornos", d.returns, (x) => `${clip(x.name, 32)} ${x.daysLate > 0 ? `ATRASADO ${x.daysLate}d` : brDay(x.endDate)}`),
    block("Vistorias vencidas", d.inspections, (x) => `${clip(x.name, 32)} ${x.days === null ? "nunca" : `${x.days}d`} (+${x.overdueDays}d)`),
  ].filter(Boolean);
  let text = parts.join(" | ").replace(/\s+/g, " ").trim();
  if (text.length > maxLen) text = `${text.slice(0, maxLen - 1).trimEnd()}…`;
  return text;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function emailContent(d: Digest, s: Settings): { subject: string; html: string; text: string } {
  const sec = s.enabledSections;
  const h2 = (t: string, n: number) => `<h2 style="margin:26px 0 8px;font-size:16px;color:#141414">${esc(t)} <span style="color:#6b675d;font-weight:600">(${n})</span></h2>`;
  const li = (inner: string) => `<li style="margin:5px 0;line-height:1.45">${inner}</li>`;
  const html: string[] = [];
  const text: string[] = [`Resumo semanal — ${d.rangeLabel}`, ""];

  if (sec.includeEvents && d.events.length) {
    html.push(h2("Eventos e atividades da semana", d.events.length));
    html.push(
      `<ul style="padding-left:20px;margin:0">${d.events
        .map((e) => {
          const mats = sec.includeEventMaterials && e.materials.length ? `<br><span style="color:#55524a">Materiais: ${e.materials.map((m) => `${m.quantity}× ${esc(m.name)}`).join(", ")}</span>` : "";
          return li(`<b>${esc(e.title)}</b> — ${esc(e.when)}${e.typeName ? ` · ${esc(e.typeName)}` : ""}${e.stores.length ? ` · ${esc(e.stores.join(", "))}` : ""}${mats}`);
        })
        .join("")}</ul>`,
    );
    text.push(`EVENTOS DA SEMANA (${d.events.length})`);
    for (const e of d.events) {
      text.push(`- ${e.title} — ${e.when}${e.typeName ? ` · ${e.typeName}` : ""}`);
      if (sec.includeEventMaterials && e.materials.length) text.push(`    Materiais: ${e.materials.map((m) => `${m.quantity}x ${m.name}`).join(", ")}`);
    }
    text.push("");
  }
  if (sec.includeLowStock && d.lowStock.length) {
    html.push(h2("Sem estoque ou baixo estoque", d.lowStock.length));
    html.push(`<ul style="padding-left:20px;margin:0">${d.lowStock.map((x) => li(`<b>${esc(x.name)}</b> (${esc(SECTION_LABEL[x.section] ?? x.section)}) — ${x.quantity === 0 ? '<b style="color:#b91c1c">sem estoque</b>' : `${x.quantity} un${x.limit !== null ? ` (limite ${x.limit})` : ""}`}`)).join("")}</ul>`);
    text.push(`ESTOQUE (${d.lowStock.length})`, ...d.lowStock.map((x) => `- ${x.name} (${SECTION_LABEL[x.section] ?? x.section}): ${x.quantity === 0 ? "sem estoque" : `${x.quantity} un`}`), "");
  }
  if (sec.includePendingReturns && d.returns.length) {
    html.push(h2("Itens que precisam retornar / desmontar", d.returns.length));
    html.push(`<ul style="padding-left:20px;margin:0">${d.returns.map((x) => li(`<b>${esc(x.name)}</b> × ${x.quantity} — ${esc(x.eventTitle || "evento")} · ${x.daysLate > 0 ? `<b style="color:#b91c1c">atrasado ${x.daysLate} dia${x.daysLate === 1 ? "" : "s"}</b> (era ${brDay(x.endDate)})` : `volta até ${brDay(x.endDate)}`}`)).join("")}</ul>`);
    text.push(`RETORNOS (${d.returns.length})`, ...d.returns.map((x) => `- ${x.name} x${x.quantity} — ${x.eventTitle || "evento"} · ${x.daysLate > 0 ? `ATRASADO ${x.daysLate}d` : `até ${brDay(x.endDate)}`}`), "");
  }
  if (sec.includeOverdueInspections && d.inspections.length) {
    html.push(h2("Vistorias vencidas", d.inspections.length));
    html.push(`<ul style="padding-left:20px;margin:0">${d.inspections.map((x) => li(`<b>${esc(x.name)}</b> (${esc(x.kind)} · prazo ${x.overdueDays}d) — ${x.days === null ? "nunca vistoriado" : `última vistoria há ${x.days} dias`}`)).join("")}</ul>`);
    text.push(`VISTORIAS (${d.inspections.length})`, ...d.inspections.map((x) => `- ${x.name} (${x.kind} · +${x.overdueDays}d): ${x.days === null ? "nunca" : `${x.days} dias`}`), "");
  }
  return {
    subject: `Resumo semanal — Grupo Revest (${d.rangeLabel})`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;padding:20px;color:#141414"><div style="background:#ffd400;padding:14px 18px;border-radius:10px"><b style="font-size:18px">Resumo semanal</b><br><span>${esc(d.rangeLabel)}</span></div>${html.join("")}<p style="margin-top:28px;color:#6b675d;font-size:12px">Enviado automaticamente pelo sistema do Grupo Revest.</p></div>`,
    text: text.join("\n"),
  };
}
