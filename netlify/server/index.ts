import { Hono } from "hono";
import { getStore } from "@netlify/blobs";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { activities, inspections, materialInspectionPhotos, materialInspections, materialPhotos, materialReservations, materials, photos, stockMovements, vehiclePhotos, vehicles } from "../../db/schema.js";
import { authMiddleware, authRoutes, currentUser, str, type Env } from "./auth.js";
import { calendarRoutes, type EventLinks } from "./calendar.js";

const CONDITIONS = ["otimo", "bom", "regular", "danificado", "sem_plotagem"] as const;
const ANGLES = ["frente", "traseira", "lateral_esquerda", "lateral_direita", "teto", "detalhe", "outro"] as const;
/**
 * Abas de inventário. `categories`: tipos disponíveis (vazio = a aba não tem tipos).
 * `movements`: controla entrada/saída de quantidade. `condition`: usa estado de conservação.
 * `inspections`: o estado vem de vistorias periódicas com fotos (como as plotagens), em vez de edição manual.
 * `reservations`: itens reservados para eventos do calendário (saem do estoque e só voltam na confirmação de retorno).
 * Mantenha em sincronia com SECTIONS em src/lib.ts.
 */
const SECTIONS: Record<string, { categories: string[]; movements: boolean; condition: boolean; inspections: boolean; reservations: boolean }> = {
  materiais: { categories: ["inflavel", "tenda", "lona", "banner", "display", "outro"], movements: true, condition: true, inspections: false, reservations: true },
  brindes: { categories: [], movements: true, condition: false, inspections: false, reservations: false },
  ferramentas: { categories: [], movements: false, condition: true, inspections: false, reservations: false },
  estruturas: { categories: [], movements: false, condition: true, inspections: false, reservations: false },
  consumiveis: { categories: [], movements: true, condition: false, inspections: false, reservations: false },
  comunicacao_visual: { categories: ["lona", "painel_rodoviario"], movements: false, condition: true, inspections: true, reservations: false },
};
/** Itens que podem ser vinculados a um evento do calendário (têm controle de saldo). */
const LINK_SECTIONS = Object.keys(SECTIONS).filter((k) => SECTIONS[k].movements);
/** Retirada pelo QR Code: só itens de baixa direta. Materiais de MKT passam pela reserva para evento. */
const QR_SECTIONS = LINK_SECTIONS.filter((k) => !SECTIONS[k].reservations);
const MATERIAL_CONDITIONS = ["otimo", "bom", "regular", "danificado"] as const;
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

const photoStore = getStore({ name: "wrap-photos", consistency: "strong" });

const app = new Hono<Env>().basePath("/api");
app.use("*", authMiddleware);
authRoutes(app as unknown as Hono<Env>);
calendarRoutes(app as unknown as Hono<Env>, { validate: validateEventLinks, apply: applyEventLinks, release: releaseEventReservations } satisfies EventLinks);

const toId = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

app.onError((err, c) => {
  console.error(err);
  const message = String((err as any)?.message ?? "");
  if (message.includes("unique") || (err as any)?.code === "23505" || (err as any)?.cause?.code === "23505") {
    return c.json({ error: "Já existe um veículo com essa placa." }, 409);
  }
  return c.json({ error: "Erro interno. Tente novamente." }, 500);
});

/* ---------- Veículos ---------- */

app.get("/vehicles", async (c) => {
  const [allVehicles, allInspections, basePhotos, legacyPhotos] = await Promise.all([
    db.select().from(vehicles).orderBy(vehicles.plate),
    db.select().from(inspections).orderBy(desc(inspections.inspectedAt), desc(inspections.id)),
    // Fotos "base" do veículo: a primeira (por ordem de capa) é a capa do card.
    db.select({ vehicleId: vehiclePhotos.vehicleId, id: vehiclePhotos.id }).from(vehiclePhotos).orderBy(vehiclePhotos.sortOrder, vehiclePhotos.id),
    // Veículos antigos, sem foto base: capa provisória = foto mais antiga de vistoria (não muda a cada vistoria nova).
    db
      .select({ vehicleId: inspections.vehicleId, id: sql<number>`min(${photos.id})::int`, n: sql<number>`count(*)::int` })
      .from(photos)
      .innerJoin(inspections, eq(photos.inspectionId, inspections.id))
      .groupBy(inspections.vehicleId),
  ]);

  const latestByVehicle = new Map<number, (typeof allInspections)[number]>();
  const countByVehicle = new Map<number, number>();
  for (const insp of allInspections) {
    if (!latestByVehicle.has(insp.vehicleId)) latestByVehicle.set(insp.vehicleId, insp);
    countByVehicle.set(insp.vehicleId, (countByVehicle.get(insp.vehicleId) ?? 0) + 1);
  }
  const baseByVehicle = new Map<number, number[]>();
  for (const p of basePhotos) baseByVehicle.set(p.vehicleId, [...(baseByVehicle.get(p.vehicleId) ?? []), p.id]);
  const legacyByVehicle = new Map(legacyPhotos.map((p) => [p.vehicleId, p]));

  return c.json(
    allVehicles.map((v) => {
      const latest = latestByVehicle.get(v.id);
      const base = baseByVehicle.get(v.id);
      const legacy = legacyByVehicle.get(v.id);
      return {
        ...v,
        inspectionCount: countByVehicle.get(v.id) ?? 0,
        latestInspection: latest ? { id: latest.id, condition: latest.condition, inspectedAt: latest.inspectedAt } : null,
        // Capa e total de fotos do card: só as fotos do veículo (as de vistoria só entram quando ainda não há foto base).
        coverPhoto: base?.length ? { kind: "base" as const, id: base[0] } : legacy ? { kind: "inspection" as const, id: legacy.id } : null,
        photoCount: base?.length ? base.length : legacy?.n ?? 0,
      };
    }),
  );
});

app.post("/vehicles", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const plate = str(body.plate, 12).toUpperCase();
  const model = str(body.model, 120);
  if (!plate || !model) return c.json({ error: "Placa e modelo são obrigatórios." }, 400);

  const [created] = await db
    .insert(vehicles)
    .values({ plate, model, unit: str(body.unit, 120), driver: str(body.driver, 120), notes: str(body.notes, 2000) })
    .returning();
  return c.json(created, 201);
});

app.get("/vehicles/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Veículo não encontrado." }, 404);

  const [vehicle] = await db.select().from(vehicles).where(eq(vehicles.id, id));
  if (!vehicle) return c.json({ error: "Veículo não encontrado." }, 404);

  const vehicleInspections = await db
    .select()
    .from(inspections)
    .where(eq(inspections.vehicleId, id))
    .orderBy(desc(inspections.inspectedAt), desc(inspections.id));

  const ids = vehicleInspections.map((i) => i.id);
  const vehiclePhotos = ids.length
    ? await db.select().from(photos).where(inArray(photos.inspectionId, ids)).orderBy(photos.id)
    : [];

  const basePhotos = await db.select().from(vehiclePhotos).where(eq(vehiclePhotos.vehicleId, id)).orderBy(vehiclePhotos.sortOrder, vehiclePhotos.id);

  return c.json({
    ...vehicle,
    photos: basePhotos.map((p) => ({ id: p.id, createdAt: p.createdAt })),
    inspections: vehicleInspections.map((i) => ({
      ...i,
      photos: vehiclePhotos
        .filter((p) => p.inspectionId === i.id)
        .map((p) => ({ id: p.id, angle: p.angle, createdAt: p.createdAt })),
    })),
  });
});

app.patch("/vehicles/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Veículo não encontrado." }, 404);
  const body = await c.req.json().catch(() => ({}));

  const updates: Partial<typeof vehicles.$inferInsert> = {};
  if (body.plate !== undefined) updates.plate = str(body.plate, 12).toUpperCase();
  if (body.model !== undefined) updates.model = str(body.model, 120);
  if (body.unit !== undefined) updates.unit = str(body.unit, 120);
  if (body.driver !== undefined) updates.driver = str(body.driver, 120);
  if (body.notes !== undefined) updates.notes = str(body.notes, 2000);
  if (updates.plate === "" || updates.model === "") return c.json({ error: "Placa e modelo são obrigatórios." }, 400);

  const [updated] = await db.update(vehicles).set(updates).where(eq(vehicles.id, id)).returning();
  if (!updated) return c.json({ error: "Veículo não encontrado." }, 404);
  return c.json(updated);
});

app.delete("/vehicles/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Veículo não encontrado." }, 404);

  const rows = await db
    .select({ blobKey: photos.blobKey })
    .from(photos)
    .innerJoin(inspections, eq(photos.inspectionId, inspections.id))
    .where(eq(inspections.vehicleId, id));
  const baseRows = await db.select({ blobKey: vehiclePhotos.blobKey }).from(vehiclePhotos).where(eq(vehiclePhotos.vehicleId, id));
  await db.delete(vehicles).where(eq(vehicles.id, id));
  await Promise.all([...rows, ...baseRows].map((r) => photoStore.delete(r.blobKey)));
  return c.json({ ok: true });
});

/* ---------- Vistorias ---------- */

app.post("/vehicles/:id/inspections", async (c) => {
  const vehicleId = toId(c.req.param("id"));
  if (!vehicleId) return c.json({ error: "Veículo não encontrado." }, 404);
  const body = await c.req.json().catch(() => ({}));

  const condition = str(body.condition, 30);
  if (!CONDITIONS.includes(condition as any)) return c.json({ error: "Estado da plotagem inválido." }, 400);

  const [vehicle] = await db.select({ id: vehicles.id }).from(vehicles).where(eq(vehicles.id, vehicleId));
  if (!vehicle) return c.json({ error: "Veículo não encontrado." }, 404);

  const date = body.inspectedAt ? new Date(body.inspectedAt) : new Date();
  const [created] = await db
    .insert(inspections)
    .values({
      vehicleId,
      condition,
      inspector: str(body.inspector, 120),
      notes: str(body.notes, 4000),
      inspectedAt: Number.isNaN(date.getTime()) ? new Date() : date,
    })
    .returning();
  return c.json(created, 201);
});

app.delete("/inspections/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Vistoria não encontrada." }, 404);
  const rows = await db.select({ blobKey: photos.blobKey }).from(photos).where(eq(photos.inspectionId, id));
  await db.delete(inspections).where(eq(inspections.id, id));
  await Promise.all(rows.map((r) => photoStore.delete(r.blobKey)));
  return c.json({ ok: true });
});

/* ---------- Fotos ---------- */

app.post("/inspections/:id/photos", async (c) => {
  const inspectionId = toId(c.req.param("id"));
  if (!inspectionId) return c.json({ error: "Vistoria não encontrada." }, 404);

  const [inspection] = await db.select({ id: inspections.id }).from(inspections).where(eq(inspections.id, inspectionId));
  if (!inspection) return c.json({ error: "Vistoria não encontrada." }, 404);

  const form = await c.req.formData();
  const file = form.get("photo");
  if (!(file instanceof File)) return c.json({ error: "Envie uma foto." }, 400);
  if (!file.type.startsWith("image/")) return c.json({ error: "O arquivo precisa ser uma imagem." }, 400);
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "Foto muito grande (máx. 6 MB)." }, 413);

  const angleRaw = str(form.get("angle"), 30);
  const angle = ANGLES.includes(angleRaw as any) ? angleRaw : "outro";
  const blobKey = `inspections/${inspectionId}/${crypto.randomUUID()}`;

  await photoStore.set(blobKey, await file.arrayBuffer());
  const [created] = await db
    .insert(photos)
    .values({ inspectionId, blobKey, angle, contentType: file.type })
    .returning();
  return c.json({ id: created.id, angle: created.angle, createdAt: created.createdAt }, 201);
});

app.get("/photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.notFound();
  const [photo] = await db.select().from(photos).where(eq(photos.id, id));
  if (!photo) return c.notFound();
  const data = await photoStore.get(photo.blobKey, { type: "stream" });
  if (!data) return c.notFound();
  return new Response(data, {
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
});

app.delete("/photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(photos).where(eq(photos.id, id)).returning();
  if (photo) await photoStore.delete(photo.blobKey);
  return c.json({ ok: true });
});

/* ---------- Fotos base do veículo (cadastro, separadas das vistorias) ---------- */

/** sort_order para uma foto virar a primeira (capa): um a menos que o menor atual. */
async function frontVehicleSort(vehicleId: number) {
  const [r] = await db.select({ m: sql<number>`coalesce(min(${vehiclePhotos.sortOrder}), 0)::int` }).from(vehiclePhotos).where(eq(vehiclePhotos.vehicleId, vehicleId));
  return r.m - 1;
}

app.post("/vehicles/:id/photos", async (c) => {
  const vehicleId = toId(c.req.param("id"));
  if (!vehicleId) return c.json({ error: "Veículo não encontrado." }, 404);
  const [vehicle] = await db.select({ id: vehicles.id }).from(vehicles).where(eq(vehicles.id, vehicleId));
  if (!vehicle) return c.json({ error: "Veículo não encontrado." }, 404);

  const form = await c.req.formData();
  const file = form.get("photo");
  if (!(file instanceof File)) return c.json({ error: "Envie uma foto." }, 400);
  if (!file.type.startsWith("image/")) return c.json({ error: "O arquivo precisa ser uma imagem." }, 400);
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "Foto muito grande (máx. 6 MB)." }, 413);

  const blobKey = `vehicle-photos/${vehicleId}/${crypto.randomUUID()}`;
  await photoStore.set(blobKey, await file.arrayBuffer());
  const [created] = await db.insert(vehiclePhotos).values({ vehicleId, blobKey, contentType: file.type }).returning();
  return c.json({ id: created.id, createdAt: created.createdAt }, 201);
});

app.get("/vehicle-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.notFound();
  const [photo] = await db.select().from(vehiclePhotos).where(eq(vehiclePhotos.id, id));
  if (!photo) return c.notFound();
  const data = await photoStore.get(photo.blobKey, { type: "stream" });
  if (!data) return c.notFound();
  return new Response(data, { headers: { "Content-Type": photo.contentType, "Cache-Control": "public, max-age=31536000, immutable" } });
});

app.delete("/vehicle-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(vehiclePhotos).where(eq(vehiclePhotos.id, id)).returning();
  if (photo) await photoStore.delete(photo.blobKey);
  return c.json({ ok: true });
});

/** Foto base vira a capa (passa para a frente). */
app.post("/vehicle-photos/:id/make-cover", async (c) => {
  const id = toId(c.req.param("id"));
  const [photo] = id ? await db.select().from(vehiclePhotos).where(eq(vehiclePhotos.id, id)) : [];
  if (!photo) return c.json({ error: "Foto não encontrada." }, 404);
  await db.update(vehiclePhotos).set({ sortOrder: await frontVehicleSort(photo.vehicleId) }).where(eq(vehiclePhotos.id, photo.id));
  return c.json({ ok: true });
});

/** Foto de vistoria escolhida como capa: é COPIADA para as fotos do veículo (a vistoria fica como está). */
app.post("/photos/:id/make-cover", async (c) => {
  const id = toId(c.req.param("id"));
  const [row] = id
    ? await db.select({ photo: photos, vehicleId: inspections.vehicleId }).from(photos).innerJoin(inspections, eq(photos.inspectionId, inspections.id)).where(eq(photos.id, id))
    : [];
  if (!row) return c.json({ error: "Foto não encontrada." }, 404);
  const data = await photoStore.get(row.photo.blobKey, { type: "arrayBuffer" });
  if (!data) return c.json({ error: "Arquivo da foto não encontrado." }, 404);
  const blobKey = `vehicle-photos/${row.vehicleId}/${crypto.randomUUID()}`;
  await photoStore.set(blobKey, data);
  const [created] = await db
    .insert(vehiclePhotos)
    .values({ vehicleId: row.vehicleId, blobKey, contentType: row.photo.contentType, sortOrder: await frontVehicleSort(row.vehicleId) })
    .returning();
  return c.json({ id: created.id, createdAt: created.createdAt }, 201);
});

/* ---------- Materiais de marketing ---------- */

const materialFields = (body: any, partial: boolean, section: string) => {
  const cfg = SECTIONS[section];
  const out: Partial<typeof materials.$inferInsert> = {};
  if (!partial || body.name !== undefined) out.name = str(body.name, 160);
  if (!partial || body.category !== undefined) {
    const v = str(body.category, 30);
    out.category = cfg.categories.length ? (cfg.categories.includes(v) ? v : cfg.categories[cfg.categories.length - 1] === "outro" ? "outro" : cfg.categories[0]) : "outro";
  }
  // Nas abas com vistoria, o estado vem da vistoria mais recente (ver syncMaterialCondition).
  if (cfg.condition && !cfg.inspections && (!partial || body.condition !== undefined)) {
    const v = str(body.condition, 30);
    out.condition = MATERIAL_CONDITIONS.includes(v as any) ? v : "bom";
  }
  // Nas abas com movimentação, a quantidade só muda por entradas e saídas.
  if (!cfg.movements || !partial) {
    if (!partial || body.quantity !== undefined) {
      const n = Math.floor(Number(body.quantity));
      out.quantity = Number.isFinite(n) ? Math.min(Math.max(n, 0), 1_000_000) : cfg.movements ? 0 : 1;
    }
  }
  if (!partial || body.location !== undefined) out.location = str(body.location, 160);
  if (!partial || body.notes !== undefined) out.notes = str(body.notes, 4000);
  return out;
};

type MovementResult = { ok: true; movement: typeof stockMovements.$inferSelect } | { ok: false; status: 400 | 404 | 409; error: string };

/** Aplica uma entrada/saída de forma atômica (o saldo nunca fica negativo) e registra no histórico. */
async function applyMovement(input: {
  materialId: number;
  type: unknown;
  quantity: unknown;
  person: string;
  notes: string;
  source: "app" | "qr";
}): Promise<MovementResult> {
  const type = input.type === "entrada" || input.type === "saida" ? input.type : null;
  const qty = Math.floor(Number(input.quantity));
  if (!type) return { ok: false, status: 400, error: "Escolha entrada ou saída." };
  if (!Number.isFinite(qty) || qty < 1 || qty > 1_000_000) return { ok: false, status: 400, error: "Informe uma quantidade maior que zero." };

  const [item] = await db.select().from(materials).where(eq(materials.id, input.materialId));
  if (!item || !SECTIONS[item.section]?.movements) return { ok: false, status: 404, error: "Item não encontrado." };

  const delta = type === "entrada" ? qty : -qty;
  const [updated] = await db
    .update(materials)
    .set({ quantity: sql`${materials.quantity} + ${delta}`, updatedAt: new Date() })
    .where(and(eq(materials.id, item.id), sql`${materials.quantity} + ${delta} >= 0`))
    .returning({ quantity: materials.quantity });
  if (!updated) {
    const [now] = await db.select({ quantity: materials.quantity }).from(materials).where(eq(materials.id, item.id));
    return { ok: false, status: 409, error: `Saldo insuficiente: há ${now?.quantity ?? 0} em estoque.` };
  }
  const [movement] = await db
    .insert(stockMovements)
    .values({ materialId: item.id, type, quantity: qty, balanceAfter: updated.quantity, person: input.person, notes: input.notes, source: input.source })
    .returning();
  return { ok: true, movement };
}

/** Data de hoje (AAAA-MM-DD) no fuso de Brasília — as datas de reserva são texto, sem fuso. */
const todayBr = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const isoDay = (v: unknown): string | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
};
const brDay = (iso: string) => iso.split("-").reverse().join("/");
const period = (start: string, end: string) => (start === end ? brDay(start) : `${brDay(start)} a ${brDay(end)}`);

const reservationOut = (r: typeof materialReservations.$inferSelect) => ({
  id: r.id,
  materialId: r.materialId,
  activityId: r.activityId,
  eventTitle: r.eventTitle,
  quantity: r.quantity,
  startDate: r.startDate,
  endDate: r.endDate,
  status: r.status,
  reservedBy: r.reservedBy,
  returnedBy: r.returnedBy,
  returnedAt: r.returnedAt,
  createdAt: r.createdAt,
  /** Reservada, e a data final do evento já passou sem a confirmação de retorno. */
  needsReturn: r.status === "reservado" && r.endDate < todayBr(),
});

type ReserveResult =
  | { ok: true; reservation: typeof materialReservations.$inferSelect }
  | { ok: false; status: 400 | 404 | 409; error: string };

/** Reserva um Material de MKT para um evento: deduz do estoque (saída) e registra a reserva. */
async function reserveMaterial(input: {
  materialId: number;
  activityId: number | null;
  eventTitle: string;
  quantity: number;
  startDate: string;
  endDate: string;
  person: string;
}): Promise<ReserveResult> {
  const [item] = await db.select({ id: materials.id, section: materials.section }).from(materials).where(eq(materials.id, input.materialId));
  if (!item || !SECTIONS[item.section]?.reservations) return { ok: false, status: 404, error: "Item não encontrado." };

  const move = await applyMovement({
    materialId: item.id,
    type: "saida",
    quantity: input.quantity,
    person: input.person,
    notes: `Reservado — ${input.eventTitle} (${period(input.startDate, input.endDate)})`,
    source: "app",
  });
  if (!move.ok) return move;
  try {
    const [reservation] = await db
      .insert(materialReservations)
      .values({
        materialId: item.id,
        activityId: input.activityId,
        eventTitle: input.eventTitle,
        quantity: input.quantity,
        startDate: input.startDate,
        endDate: input.endDate,
        reservedBy: input.person,
      })
      .returning();
    return { ok: true, reservation };
  } catch (err) {
    // Não deixa o estoque deduzido sem reserva: estorna a saída.
    await applyMovement({ materialId: item.id, type: "entrada", quantity: input.quantity, person: input.person, notes: "Estorno — falha ao registrar a reserva", source: "app" });
    throw err;
  }
}

/** Valida os itens vinculados a um evento ANTES de criá-lo (tipo, quantidade e saldo). */
async function validateEventLinks(raw: unknown) {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: true as const, links: [] };
  if (raw.length > 40) return { ok: false as const, error: "Itens demais vinculados ao evento." };
  const wanted = new Map<number, number>();
  for (const r of raw) {
    const id = toId(String((r as any)?.materialId));
    const qty = Math.floor(Number((r as any)?.quantity));
    if (!id) return { ok: false as const, error: "Escolha o item em todas as linhas de materiais." };
    if (!Number.isFinite(qty) || qty < 1) return { ok: false as const, error: "Informe uma quantidade maior que zero em todos os materiais." };
    wanted.set(id, (wanted.get(id) ?? 0) + qty);
  }
  const rows = await db.select().from(materials).where(inArray(materials.id, [...wanted.keys()]));
  const links: { materialId: number; quantity: number; name: string; section: string }[] = [];
  for (const [id, quantity] of wanted) {
    const m = rows.find((x) => x.id === id);
    if (!m || !LINK_SECTIONS.includes(m.section)) return { ok: false as const, error: "Um dos materiais escolhidos não existe mais." };
    if (m.quantity < quantity) return { ok: false as const, error: `Saldo insuficiente de "${m.name}": há ${m.quantity} em estoque.` };
    links.push({ materialId: id, quantity, name: m.name, section: m.section });
  }
  return { ok: true as const, links };
}

/**
 * Salva a baixa dos itens de um evento recém-criado.
 * Consumíveis e brindes: baixa definitiva (saída única, sem devolução). Materiais de MKT: saem do estoque e ficam
 * "Reservados" até a confirmação manual de retorno. Se algum item falhar, tudo é desfeito.
 */
async function applyEventLinks(
  links: { materialId: number; quantity: number; name: string; section: string }[],
  activity: { id: number; title: string; date: string; endDate: string | null },
  person: string,
) {
  const done: { link: (typeof links)[number]; reservationId?: number }[] = [];
  const summary: string[] = [];
  const rollback = async () => {
    for (const d of done) {
      if (d.reservationId) await db.delete(materialReservations).where(eq(materialReservations.id, d.reservationId));
      await applyMovement({ materialId: d.link.materialId, type: "entrada", quantity: d.link.quantity, person, notes: `Estorno — falha ao salvar o evento ${activity.title}`, source: "app" });
    }
  };
  for (const link of links) {
    let failure: { status: 400 | 404 | 409; error: string } | null = null;
    if (SECTIONS[link.section]?.reservations) {
      const r = await reserveMaterial({
        materialId: link.materialId,
        activityId: activity.id,
        eventTitle: activity.title,
        quantity: link.quantity,
        startDate: activity.date,
        endDate: activity.endDate ?? activity.date,
        person,
      }).catch(() => ({ ok: false as const, status: 400 as const, error: "Não foi possível reservar o item." }));
      if (r.ok) {
        done.push({ link, reservationId: r.reservation.id });
        summary.push(`${link.quantity}× ${link.name} (reservado)`);
      } else failure = r;
    } else {
      const r = await applyMovement({ materialId: link.materialId, type: "saida", quantity: link.quantity, person, notes: `Evento — ${activity.title}`, source: "app" });
      if (r.ok) {
        done.push({ link });
        summary.push(`${link.quantity}× ${link.name} (baixa)`);
      } else failure = r;
    }
    if (failure) {
      await rollback();
      return { ok: false as const, status: failure.status, error: `${link.name}: ${failure.error}` };
    }
  }
  return { ok: true as const, summary };
}

/**
 * Evento excluído: as reservas de Materiais de MKT ainda abertas voltam sozinhas ao estoque
 * (entrada registrada nas movimentações). Consumíveis e brindes já foram consumidos e não voltam.
 */
async function releaseEventReservations(activityId: number, person: string) {
  const open = await db
    .select({ r: materialReservations, name: materials.name })
    .from(materialReservations)
    .innerJoin(materials, eq(materialReservations.materialId, materials.id))
    .where(and(eq(materialReservations.activityId, activityId), eq(materialReservations.status, "reservado")));
  const summary: string[] = [];
  for (const { r, name } of open) {
    const [closed] = await db
      .update(materialReservations)
      .set({ status: "devolvido", returnedAt: new Date(), returnedBy: `${person} (evento excluído)` })
      .where(and(eq(materialReservations.id, r.id), eq(materialReservations.status, "reservado")))
      .returning();
    if (!closed) continue;
    const back = await applyMovement({
      materialId: r.materialId,
      type: "entrada",
      quantity: r.quantity,
      person,
      notes: `Retorno automático — evento excluído (${r.eventTitle})`,
      source: "app",
    });
    if (!back.ok) {
      await db.update(materialReservations).set({ status: "reservado", returnedAt: null, returnedBy: "" }).where(eq(materialReservations.id, r.id));
      return { ok: false as const, error: `${name}: ${back.error}` };
    }
    summary.push(`${r.quantity}× ${name}`);
  }
  return { ok: true as const, summary };
}

const materialPhotoOut = (p: typeof materialPhotos.$inferSelect) => ({ id: p.id, createdAt: p.createdAt });
/** Foto de vistoria de Comunicação visual: { id, url, notaLocalizacao } (a nota é a legenda na galeria). */
const inspectionPhotoOut = (p: typeof materialInspectionPhotos.$inferSelect) => ({
  id: p.id,
  url: `/api/material-inspection-photos/${p.id}`,
  notaLocalizacao: p.locationNote,
  createdAt: p.createdAt,
});

app.get("/materials", async (c) => {
  const section = str(c.req.query("section"), 30) || "materiais";
  if (!SECTIONS[section]) return c.json({ error: "Seção inválida." }, 400);
  const all = await db.select().from(materials).where(eq(materials.section, section)).orderBy(materials.name);
  const ids = all.map((m) => m.id);
  const cfg = SECTIONS[section];
  // Fotos, vistorias e reservas dependem só dos ids: buscam juntas em vez de uma depois da outra.
  const [allPhotos, inspectionRows, activeReservations] = await Promise.all([
    ids.length ? db.select().from(materialPhotos).where(inArray(materialPhotos.materialId, ids)).orderBy(materialPhotos.sortOrder, materialPhotos.id) : Promise.resolve([]),
    cfg.inspections && ids.length
      ? db.select().from(materialInspections).where(inArray(materialInspections.materialId, ids)).orderBy(desc(materialInspections.inspectedAt), desc(materialInspections.id))
      : Promise.resolve([]),
    cfg.reservations && ids.length
      ? db.select().from(materialReservations).where(and(inArray(materialReservations.materialId, ids), eq(materialReservations.status, "reservado")))
      : Promise.resolve([]),
  ]);
  const byMaterial = new Map<number, number[]>();
  for (const p of allPhotos) {
    const list = byMaterial.get(p.materialId) ?? [];
    list.push(p.id);
    byMaterial.set(p.materialId, list);
  }

  // Abas com vistoria: devolve a vistoria mais recente de cada item (o "estado atual").
  const latestByMaterial = new Map<number, typeof materialInspections.$inferSelect>();
  const countByMaterial = new Map<number, number>();
  const inspectionPhotoCount = new Map<number, number>();
  if (inspectionRows.length) {
    for (const r of inspectionRows) {
      if (!latestByMaterial.has(r.materialId)) latestByMaterial.set(r.materialId, r);
      countByMaterial.set(r.materialId, (countByMaterial.get(r.materialId) ?? 0) + 1);
    }
    const latestIds = [...latestByMaterial.values()].map((r) => r.id);
    if (latestIds.length) {
      const ph = await db.select({ inspectionId: materialInspectionPhotos.inspectionId }).from(materialInspectionPhotos).where(inArray(materialInspectionPhotos.inspectionId, latestIds));
      for (const p of ph) inspectionPhotoCount.set(p.inspectionId, (inspectionPhotoCount.get(p.inspectionId) ?? 0) + 1);
    }
  }

  // Abas com reserva (Materiais de MKT): quanto está reservado e se há retorno atrasado.
  const reservedByMaterial = new Map<number, { qty: number; needsReturn: boolean }>();
  if (activeReservations.length) {
    const today = todayBr();
    for (const r of activeReservations) {
      const cur = reservedByMaterial.get(r.materialId) ?? { qty: 0, needsReturn: false };
      cur.qty += r.quantity;
      cur.needsReturn ||= r.endDate < today;
      reservedByMaterial.set(r.materialId, cur);
    }
  }

  return c.json(
    all.map((m) => {
      const ids = byMaterial.get(m.id) ?? [];
      const latest = latestByMaterial.get(m.id);
      const reserved = reservedByMaterial.get(m.id);
      return {
        ...m,
        reservedQty: reserved?.qty ?? 0,
        needsReturn: reserved?.needsReturn ?? false,
        photoCount: ids.length,
        coverPhotoIds: ids.slice(0, 4),
        inspectionCount: countByMaterial.get(m.id) ?? 0,
        latestInspection: latest
          ? { id: latest.id, condition: latest.condition, inspectedAt: latest.inspectedAt, photoCount: inspectionPhotoCount.get(latest.id) ?? 0 }
          : null,
      };
    }),
  );
});

app.post("/materials", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const section = str(body.section, 30) || "materiais";
  if (!SECTIONS[section]) return c.json({ error: "Seção inválida." }, 400);
  const values = materialFields(body, false, section);
  if (!values.name) return c.json({ error: "O nome é obrigatório." }, 400);
  const [created] = await db
    .insert(materials)
    .values({ ...(values as typeof materials.$inferInsert), section })
    .returning();
  if (SECTIONS[section].movements && created.quantity > 0) {
    await db.insert(stockMovements).values({
      materialId: created.id,
      type: "entrada",
      quantity: created.quantity,
      balanceAfter: created.quantity,
      person: currentUser(c).name,
      notes: "Estoque inicial",
      source: "app",
    });
  }
  return c.json(created, 201);
});

app.get("/materials/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Material não encontrado." }, 404);
  const [material] = await db.select().from(materials).where(eq(materials.id, id));
  if (!material) return c.json({ error: "Material não encontrado." }, 404);
  const list = await db.select().from(materialPhotos).where(eq(materialPhotos.materialId, id)).orderBy(materialPhotos.sortOrder, materialPhotos.id);

  let inspectionList: unknown[] = [];
  if (SECTIONS[material.section]?.inspections) {
    const rows = await db
      .select()
      .from(materialInspections)
      .where(eq(materialInspections.materialId, id))
      .orderBy(desc(materialInspections.inspectedAt), desc(materialInspections.id));
    const rowIds = rows.map((r) => r.id);
    const ph = rowIds.length ? await db.select().from(materialInspectionPhotos).where(inArray(materialInspectionPhotos.inspectionId, rowIds)).orderBy(materialInspectionPhotos.id) : [];
    inspectionList = rows.map((r) => ({ ...r, photos: ph.filter((p) => p.inspectionId === r.id).map(inspectionPhotoOut) }));
  }

  let reservationList: unknown[] = [];
  if (SECTIONS[material.section]?.reservations) {
    const rows = await db.select().from(materialReservations).where(eq(materialReservations.materialId, id)).orderBy(desc(materialReservations.startDate), desc(materialReservations.id));
    reservationList = rows.map(reservationOut);
  }
  return c.json({ ...material, photos: list.map(materialPhotoOut), inspections: inspectionList, reservations: reservationList });
});

app.patch("/materials/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Material não encontrado." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const [current] = await db.select({ section: materials.section }).from(materials).where(eq(materials.id, id));
  if (!current) return c.json({ error: "Item não encontrado." }, 404);
  const updates = materialFields(body, true, current.section);
  if (updates.name === "") return c.json({ error: "O nome é obrigatório." }, 400);
  const [updated] = await db
    .update(materials)
    .set({ ...updates, updatedAt: new Date() })
    .where(eq(materials.id, id))
    .returning();
  if (!updated) return c.json({ error: "Material não encontrado." }, 404);
  return c.json(updated);
});

app.delete("/materials/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Material não encontrado." }, 404);
  const rows = await db.select({ blobKey: materialPhotos.blobKey }).from(materialPhotos).where(eq(materialPhotos.materialId, id));
  const inspectionRows = await db
    .select({ blobKey: materialInspectionPhotos.blobKey })
    .from(materialInspectionPhotos)
    .innerJoin(materialInspections, eq(materialInspectionPhotos.inspectionId, materialInspections.id))
    .where(eq(materialInspections.materialId, id));
  await db.delete(materials).where(eq(materials.id, id));
  await Promise.all([...rows, ...inspectionRows].map((r) => photoStore.delete(r.blobKey)));
  return c.json({ ok: true });
});

app.post("/materials/:id/photos", async (c) => {
  const materialId = toId(c.req.param("id"));
  if (!materialId) return c.json({ error: "Material não encontrado." }, 404);
  const [material] = await db.select({ id: materials.id }).from(materials).where(eq(materials.id, materialId));
  if (!material) return c.json({ error: "Material não encontrado." }, 404);

  const form = await c.req.formData();
  const file = form.get("photo");
  if (!(file instanceof File)) return c.json({ error: "Envie uma foto." }, 400);
  if (!file.type.startsWith("image/")) return c.json({ error: "O arquivo precisa ser uma imagem." }, 400);
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "Foto muito grande (máx. 6 MB)." }, 413);

  const blobKey = `materials/${materialId}/${crypto.randomUUID()}`;
  await photoStore.set(blobKey, await file.arrayBuffer());
  const [created] = await db.insert(materialPhotos).values({ materialId, blobKey, contentType: file.type }).returning();
  await db.update(materials).set({ updatedAt: new Date() }).where(eq(materials.id, materialId));
  return c.json(materialPhotoOut(created), 201);
});

app.get("/material-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.notFound();
  const [photo] = await db.select().from(materialPhotos).where(eq(materialPhotos.id, id));
  if (!photo) return c.notFound();
  const data = await photoStore.get(photo.blobKey, { type: "stream" });
  if (!data) return c.notFound();
  return new Response(data, {
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
});

app.delete("/material-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(materialPhotos).where(eq(materialPhotos.id, id)).returning();
  if (photo) await photoStore.delete(photo.blobKey);
  return c.json({ ok: true });
});

/* ---------- Vistorias de itens (Comunicação visual) ---------- */

/** Mantém a coluna `condition` do item igual à da vistoria mais recente (usada em ordenação e totais). */
async function syncMaterialCondition(materialId: number) {
  const [latest] = await db
    .select({ condition: materialInspections.condition })
    .from(materialInspections)
    .where(eq(materialInspections.materialId, materialId))
    .orderBy(desc(materialInspections.inspectedAt), desc(materialInspections.id))
    .limit(1);
  await db
    .update(materials)
    .set({ ...(latest ? { condition: latest.condition } : {}), updatedAt: new Date() })
    .where(eq(materials.id, materialId));
}

app.post("/materials/:id/inspections", async (c) => {
  const materialId = toId(c.req.param("id"));
  if (!materialId) return c.json({ error: "Item não encontrado." }, 404);
  const body = await c.req.json().catch(() => ({}));

  const condition = str(body.condition, 30);
  if (!MATERIAL_CONDITIONS.includes(condition as any)) return c.json({ error: "Estado inválido." }, 400);

  const [item] = await db.select({ id: materials.id, section: materials.section }).from(materials).where(eq(materials.id, materialId));
  if (!item) return c.json({ error: "Item não encontrado." }, 404);
  if (!SECTIONS[item.section]?.inspections) return c.json({ error: "Esta aba não usa vistorias." }, 400);

  const date = body.inspectedAt ? new Date(body.inspectedAt) : new Date();
  const [created] = await db
    .insert(materialInspections)
    .values({
      materialId,
      condition,
      inspector: str(body.inspector, 120),
      notes: str(body.notes, 4000),
      inspectedAt: Number.isNaN(date.getTime()) ? new Date() : date,
    })
    .returning();
  await syncMaterialCondition(materialId);
  return c.json(created, 201);
});

app.delete("/material-inspections/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Vistoria não encontrada." }, 404);
  const [insp] = await db.select({ materialId: materialInspections.materialId }).from(materialInspections).where(eq(materialInspections.id, id));
  const rows = await db.select({ blobKey: materialInspectionPhotos.blobKey }).from(materialInspectionPhotos).where(eq(materialInspectionPhotos.inspectionId, id));
  await db.delete(materialInspections).where(eq(materialInspections.id, id));
  await Promise.all(rows.map((r) => photoStore.delete(r.blobKey)));
  if (insp) await syncMaterialCondition(insp.materialId);
  return c.json({ ok: true });
});

app.post("/material-inspections/:id/photos", async (c) => {
  const inspectionId = toId(c.req.param("id"));
  if (!inspectionId) return c.json({ error: "Vistoria não encontrada." }, 404);
  const [inspection] = await db.select({ id: materialInspections.id }).from(materialInspections).where(eq(materialInspections.id, inspectionId));
  if (!inspection) return c.json({ error: "Vistoria não encontrada." }, 404);

  const form = await c.req.formData();
  const file = form.get("photo");
  if (!(file instanceof File)) return c.json({ error: "Envie uma foto." }, 400);
  if (!file.type.startsWith("image/")) return c.json({ error: "O arquivo precisa ser uma imagem." }, 400);
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "Foto muito grande (máx. 6 MB)." }, 413);

  const blobKey = `material-inspections/${inspectionId}/${crypto.randomUUID()}`;
  await photoStore.set(blobKey, await file.arrayBuffer());
  const [created] = await db
    .insert(materialInspectionPhotos)
    .values({ inspectionId, blobKey, contentType: file.type, locationNote: str(form.get("notaLocalizacao"), 120) })
    .returning();
  return c.json(inspectionPhotoOut(created), 201);
});

app.get("/material-inspection-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.notFound();
  const [photo] = await db.select().from(materialInspectionPhotos).where(eq(materialInspectionPhotos.id, id));
  if (!photo) return c.notFound();
  const data = await photoStore.get(photo.blobKey, { type: "stream" });
  if (!data) return c.notFound();
  return new Response(data, {
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
});

/** sort_order para uma foto do item virar a primeira (capa). */
async function frontMaterialSort(materialId: number) {
  const [r] = await db.select({ m: sql<number>`coalesce(min(${materialPhotos.sortOrder}), 0)::int` }).from(materialPhotos).where(eq(materialPhotos.materialId, materialId));
  return r.m - 1;
}

app.post("/material-photos/:id/make-cover", async (c) => {
  const id = toId(c.req.param("id"));
  const [photo] = id ? await db.select().from(materialPhotos).where(eq(materialPhotos.id, id)) : [];
  if (!photo) return c.json({ error: "Foto não encontrada." }, 404);
  await db.update(materialPhotos).set({ sortOrder: await frontMaterialSort(photo.materialId) }).where(eq(materialPhotos.id, photo.id));
  return c.json({ ok: true });
});

/** Foto de vistoria escolhida como capa: é COPIADA para as fotos do item (a vistoria fica como está). */
app.post("/material-inspection-photos/:id/make-cover", async (c) => {
  const id = toId(c.req.param("id"));
  const [row] = id
    ? await db
        .select({ photo: materialInspectionPhotos, materialId: materialInspections.materialId })
        .from(materialInspectionPhotos)
        .innerJoin(materialInspections, eq(materialInspectionPhotos.inspectionId, materialInspections.id))
        .where(eq(materialInspectionPhotos.id, id))
    : [];
  if (!row) return c.json({ error: "Foto não encontrada." }, 404);
  const data = await photoStore.get(row.photo.blobKey, { type: "arrayBuffer" });
  if (!data) return c.json({ error: "Arquivo da foto não encontrado." }, 404);
  const blobKey = `materials/${row.materialId}/${crypto.randomUUID()}`;
  await photoStore.set(blobKey, data);
  const [created] = await db
    .insert(materialPhotos)
    .values({ materialId: row.materialId, blobKey, contentType: row.photo.contentType, sortOrder: await frontMaterialSort(row.materialId) })
    .returning();
  await db.update(materials).set({ updatedAt: new Date() }).where(eq(materials.id, row.materialId));
  return c.json(materialPhotoOut(created), 201);
});

app.delete("/material-inspection-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(materialInspectionPhotos).where(eq(materialInspectionPhotos.id, id)).returning();
  if (photo) await photoStore.delete(photo.blobKey);
  return c.json({ ok: true });
});

/* ---------- Reservas de Materiais de MKT para eventos ---------- */

app.post("/materials/:id/reservations", async (c) => {
  const materialId = toId(c.req.param("id"));
  if (!materialId) return c.json({ error: "Item não encontrado." }, 404);
  const body = await c.req.json().catch(() => ({}));

  const activityId = toId(String(body.activityId));
  if (!activityId) return c.json({ error: "Vincule a reserva a um evento do calendário." }, 400);
  const [activity] = await db.select().from(activities).where(eq(activities.id, activityId));
  if (!activity) return c.json({ error: "Evento não encontrado." }, 404);

  const startDate = isoDay(body.startDate);
  const endDate = isoDay(body.endDate);
  if (!startDate) return c.json({ error: "Informe a data de início." }, 400);
  if (!endDate) return c.json({ error: "Informe a data de fim." }, 400);
  if (endDate < startDate) return c.json({ error: "A data de fim não pode ser anterior à de início." }, 400);
  const quantity = Math.floor(Number(body.quantity));
  if (!Number.isFinite(quantity) || quantity < 1) return c.json({ error: "Informe uma quantidade maior que zero." }, 400);

  const result = await reserveMaterial({ materialId, activityId, eventTitle: activity.title, quantity, startDate, endDate, person: currentUser(c).name });
  if (!result.ok) return c.json({ error: result.error }, result.status);
  return c.json(reservationOut(result.reservation), 201);
});

/** Confirma o retorno: a reserva é encerrada e a quantidade volta ao estoque (entrada). */
app.post("/reservations/:id/return", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Reserva não encontrada." }, 404);
  const user = currentUser(c);
  // Só uma chamada consegue encerrar a reserva (evita devolver duas vezes).
  const [closed] = await db
    .update(materialReservations)
    .set({ status: "devolvido", returnedAt: new Date(), returnedBy: user.name })
    .where(and(eq(materialReservations.id, id), eq(materialReservations.status, "reservado")))
    .returning();
  if (!closed) {
    const [existing] = await db.select({ id: materialReservations.id }).from(materialReservations).where(eq(materialReservations.id, id));
    return c.json({ error: existing ? "Esta reserva já teve o retorno confirmado." : "Reserva não encontrada." }, existing ? 409 : 404);
  }
  const back = await applyMovement({
    materialId: closed.materialId,
    type: "entrada",
    quantity: closed.quantity,
    person: user.name,
    notes: `Retorno — ${closed.eventTitle}`,
    source: "app",
  });
  if (!back.ok) {
    await db.update(materialReservations).set({ status: "reservado", returnedAt: null, returnedBy: "" }).where(eq(materialReservations.id, id));
    return c.json({ error: back.error }, back.status);
  }
  return c.json(reservationOut(closed));
});

/** Itens que podem ser vinculados a eventos (com foto de capa), para o formulário do calendário. */
async function stockItems(sections: string[]) {
  const rows = await db
    .select({ id: materials.id, name: materials.name, section: materials.section, quantity: materials.quantity, location: materials.location })
    .from(materials)
    .where(inArray(materials.section, sections))
    .orderBy(materials.name);
  const covers = rows.length
    ? await db
        .select({ materialId: materialPhotos.materialId, id: materialPhotos.id })
        .from(materialPhotos)
        .where(inArray(materialPhotos.materialId, rows.map((r) => r.id)))
        .orderBy(materialPhotos.sortOrder, materialPhotos.id)
    : [];
  const coverBy = new Map<number, number>();
  for (const c of covers) if (!coverBy.has(c.materialId)) coverBy.set(c.materialId, c.id);
  return rows.map((r) => ({ ...r, coverPhotoId: coverBy.get(r.id) ?? null }));
}

app.get("/stock-items", async (c) => c.json(await stockItems(LINK_SECTIONS)));

/**
 * Quadro "Controle de Materiais" (no Calendário): o status vem das reservas, não é um campo salvo.
 * Disponível = material com saldo; Em evento = reserva aberta dentro do prazo; Desmontar / Retornar = reserva vencida.
 */
app.get("/materials-board", async (c) => {
  const items = await stockItems(["materiais"]);
  const [meta, reservations] = await Promise.all([
    db.select({ id: materials.id, category: materials.category }).from(materials).where(eq(materials.section, "materiais")),
    db.select().from(materialReservations).where(eq(materialReservations.status, "reservado")).orderBy(materialReservations.endDate, materialReservations.id),
  ]);
  const catBy = new Map(meta.map((m) => [m.id, m.category]));
  return c.json({
    items: items.map(({ section: _s, ...i }) => ({ ...i, category: catBy.get(i.id) ?? "outro" })),
    reservations: reservations.map(reservationOut),
  });
});

/* ---------- Movimentação de estoque ---------- */

const movementOut = (m: typeof stockMovements.$inferSelect) => ({
  id: m.id,
  type: m.type,
  quantity: m.quantity,
  balanceAfter: m.balanceAfter,
  person: m.person,
  notes: m.notes,
  source: m.source,
  createdAt: m.createdAt,
});

app.get("/materials/:id/movements", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Item não encontrado." }, 404);
  const rows = await db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.materialId, id))
    .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
    .limit(500);
  return c.json(rows.map(movementOut));
});

app.post("/materials/:id/movements", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Item não encontrado." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const person = str(body.person, 120) || currentUser(c).name;
  const result = await applyMovement({ materialId: id, type: body.type, quantity: body.quantity, person, notes: str(body.notes, 500), source: "app" });
  if (!result.ok) return c.json({ error: result.error }, result.status);
  return c.json(movementOut(result.movement), 201);
});

/* ---------- Retirada pelo QR Code (sem login) ---------- */

app.get("/public/stock-items", async (c) => c.json(await stockItems(QR_SECTIONS)));

app.post("/public/stock-movements", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const person = str(body.person, 120);
  const materialId = toId(String(body.materialId));
  const notes = str(body.notes, 500);
  if (!person) return c.json({ error: "Informe o seu nome." }, 400);
  if (!materialId) return c.json({ error: "Escolha o item." }, 400);
  if (!notes) return c.json({ error: "Informe a observação (evento, loja…)." }, 400);
  // Materiais de MKT não saem pelo QR Code: são reservados para um evento.
  const [target] = await db.select({ section: materials.section }).from(materials).where(eq(materials.id, materialId));
  if (!target || !QR_SECTIONS.includes(target.section)) return c.json({ error: "Este item não pode ser retirado pelo QR Code." }, 400);
  const result = await applyMovement({ materialId, type: body.type, quantity: body.quantity, person, notes, source: "qr" });
  if (!result.ok) return c.json({ error: result.error }, result.status);
  return c.json({ ...movementOut(result.movement) }, 201);
});

app.notFound((c) => c.json({ error: "Não encontrado." }, 404));

export const config = { path: "/api/*" };

export default app;
