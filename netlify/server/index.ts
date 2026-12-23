import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getStore } from "@netlify/blobs";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { activities, auditLog, inspections, materialInspectionPhotos, materialInspections, materialPhotos, materialReservations, materials, photos, stockMovements, vehiclePhotos, vehicles } from "../../db/schema.ts";
import { authMiddleware, authRoutes, currentUser, str, type Env } from "./auth.ts";
import { calendarRoutes, type EventLinks } from "./calendar.ts";
import { auditMiddleware } from "./audit.ts";
import { preferencesRoutes } from "./preferences.ts";
import { notificationRoutes } from "./notifications.ts";
import { trelloRoutes } from "./trello.ts";

const CONDITIONS = ["otimo", "bom", "regular", "danificado", "sem_plotagem"] as const;
const ANGLES = ["frente", "traseira", "lateral_esquerda", "lateral_direita", "teto", "detalhe", "outro"] as const;
/**
 * Abas de inventário. `categories`: tipos disponíveis (vazio = a aba não tem tipos).
 * `movements`: controla entrada/saída de quantidade. `condition`: usa estado de conservação.
 * `inspections`: o estado vem de vistorias periódicas com fotos (como as plotagens), em vez de edição manual.
 * `reservations`: itens reservados para eventos do calendário. A reserva vale só nas datas do evento (disponibilidade por data);
 * o saldo físico do item não é descontado. `lowStock`: cada item pode ter seu próprio limite de "Baixo estoque".
 * Mantenha em sincronia com SECTIONS em src/lib.ts.
 */
const SECTIONS: Record<string, { categories: string[]; movements: boolean; condition: boolean; inspections: boolean; reservations: boolean; lowStock?: boolean }> = {
  materiais: { categories: ["inflavel", "tenda", "lona", "banner", "display", "outro"], movements: true, condition: true, inspections: false, reservations: true },
  brindes: { categories: [], movements: true, condition: false, inspections: false, reservations: false, lowStock: true },
  ferramentas: { categories: [], movements: false, condition: true, inspections: false, reservations: false },
  estruturas: { categories: [], movements: false, condition: true, inspections: false, reservations: false },
  consumiveis: { categories: [], movements: true, condition: false, inspections: false, reservations: false, lowStock: true },
  comunicacao_visual: { categories: ["lona", "painel_rodoviario"], movements: false, condition: true, inspections: true, reservations: false },
};
/** Itens que podem ser vinculados a um evento do calendário (têm controle de saldo). */
const LINK_SECTIONS = Object.keys(SECTIONS).filter((k) => SECTIONS[k].movements);
/** Retirada pelo QR Code: só itens de baixa direta. Materiais de MKT passam pela reserva para evento. */
const QR_SECTIONS = LINK_SECTIONS.filter((k) => !SECTIONS[k].reservations);
const MATERIAL_CONDITIONS = ["otimo", "bom", "regular", "danificado"] as const;
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/avif"]);

function isAllowedImageFile(file: File, bytes: Uint8Array) {
  const type = (file.type || "").toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(type)) return false;
  if (bytes.length < 12) return false;
  // Bloqueia conteúdo SVG/HTML mesmo se o MIME vier mascarado.
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 64)).trimStart().toLowerCase();
  if (head.startsWith("<svg") || head.startsWith("<?xml") || head.startsWith("<!doctype html") || head.startsWith("<html")) return false;
  return true;
}

const photoHeaders = (contentType: string) => ({
  "Content-Type": ALLOWED_IMAGE_TYPES.has(contentType.toLowerCase()) ? contentType : "application/octet-stream",
  "Cache-Control": "public, max-age=31536000, immutable",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
});

async function deleteBlobs(keys: string[]) {
  if (!keys.length) return;
  const results = await Promise.allSettled(keys.map((k) => photoStore.delete(k)));
  for (let i = 0; i < results.length; i++) {
    if (results[i].status === "rejected") console.error("Falha ao remover blob:", keys[i], (results[i] as PromiseRejectedResult).reason);
  }
}

async function storeBlobAndInsert<T>(blobKey: string, data: ArrayBuffer, insertFn: () => Promise<T>): Promise<T> {
  await photoStore.set(blobKey, data);
  try {
    return await insertFn();
  } catch (err) {
    await photoStore.delete(blobKey).catch((e) => console.error("Falha ao limpar blob órfão:", blobKey, e));
    throw err;
  }
}

function parseInspectedAt(raw: unknown): Date | null {
  if (raw === undefined || raw === null || raw === "") return new Date();
  const date = new Date(String(raw));
  return Number.isNaN(date.getTime()) ? null : date;
}

/* Rate limit simples em memória para a rota pública de QR Code (com poda de expirados). */
const qrHits = new Map<string, { n: number; resetAt: number }>();
const QR_LIMIT = 30;
const QR_WINDOW_MS = 10 * 60_000;
function checkQrRate(ip: string) {
  const now = Date.now();
  if (qrHits.size > 500) for (const [k, v] of qrHits) if (v.resetAt <= now) qrHits.delete(k);
  const cur = qrHits.get(ip);
  if (!cur || cur.resetAt <= now) {
    qrHits.set(ip, { n: 1, resetAt: now + QR_WINDOW_MS });
    return true;
  }
  if (cur.n >= QR_LIMIT) return false;
  cur.n++;
  return true;
}

const photoStore = getStore({ name: "wrap-photos", consistency: "strong" });

const app = new Hono<Env>().basePath("/api");
app.use(
  "*",
  bodyLimit({
    maxSize: 8 * 1024 * 1024,
    onError: (c) => c.json({ error: "Requisição muito grande (máx. 8 MB)." }, 413),
  }),
);
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  if (!c.res.headers.has("Cache-Control") && !/^\/api\/(photos|vehicle-photos|material-photos|material-inspection-photos)\/\d+$/.test(c.req.path)) {
    c.header("Cache-Control", "no-store");
  }
});
app.use("*", authMiddleware);
app.use("*", auditMiddleware);
authRoutes(app as unknown as Hono<Env>);
preferencesRoutes(app as unknown as Hono<Env>);
notificationRoutes(app as unknown as Hono<Env>);
trelloRoutes(app as unknown as Hono<Env>);
calendarRoutes(app as unknown as Hono<Env>, { validate: validateEventLinks, apply: applyEventLinks, release: releaseEventReservations } satisfies EventLinks);

const toId = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

app.onError((err, c) => {
  console.error(err);
  if ((err as any)?.status === 401) return c.json({ error: "Faça login para continuar." }, 401);
  const code = (err as any)?.code ?? (err as any)?.cause?.code;
  const constraint = String((err as any)?.constraint ?? (err as any)?.cause?.constraint ?? "");
  const message = String((err as any)?.message ?? "");
  if (code === "23505" || message.includes("unique")) {
    if (constraint.includes("vehicles_plate") || message.includes("vehicles_plate")) {
      return c.json({ error: "Já existe um veículo com essa placa." }, 409);
    }
    if (constraint.includes("users_username") || message.includes("users_username")) {
      return c.json({ error: "Já existe um usuário com esse login." }, 409);
    }
    return c.json({ error: "Já existe um registro com esses dados." }, 409);
  }
  return c.json({ error: "Erro interno. Tente novamente." }, 500);
});

/* ---------- Veículos ---------- */

app.get("/vehicles", async (c) => {
  const [allVehicles, allInspections, basePhotos, legacyPhotos] = await Promise.all([
    db.select().from(vehicles).orderBy(vehicles.plate),
    db
      .select({
        id: inspections.id,
        vehicleId: inspections.vehicleId,
        condition: inspections.condition,
        inspectedAt: inspections.inspectedAt,
      })
      .from(inspections)
      .orderBy(desc(inspections.inspectedAt), desc(inspections.id)),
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
  // (não chamar de `vehiclePhotos`: isso escondia a tabela de mesmo nome na consulta abaixo e quebrava o detalhe do veículo)
  const inspectionPhotos = ids.length
    ? await db.select().from(photos).where(inArray(photos.inspectionId, ids)).orderBy(photos.id)
    : [];

  const basePhotos = await db.select().from(vehiclePhotos).where(eq(vehiclePhotos.vehicleId, id)).orderBy(vehiclePhotos.sortOrder, vehiclePhotos.id);

  return c.json({
    ...vehicle,
    photos: basePhotos.map((p) => ({ id: p.id, createdAt: p.createdAt })),
    inspections: vehicleInspections.map((i) => ({
      ...i,
      photos: inspectionPhotos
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
  const [deleted] = await db.delete(vehicles).where(eq(vehicles.id, id)).returning({ id: vehicles.id });
  if (!deleted) return c.json({ error: "Veículo não encontrado." }, 404);
  await deleteBlobs([...rows, ...baseRows].map((r) => r.blobKey));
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

  const date = parseInspectedAt(body.inspectedAt);
  if (!date) return c.json({ error: "Data da vistoria inválida." }, 400);
  const [created] = await db
    .insert(inspections)
    .values({
      vehicleId,
      condition,
      inspector: str(body.inspector, 120),
      notes: str(body.notes, 4000),
      inspectedAt: date,
    })
    .returning();
  return c.json(created, 201);
});

app.delete("/inspections/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Vistoria não encontrada." }, 404);
  const rows = await db.select({ blobKey: photos.blobKey }).from(photos).where(eq(photos.inspectionId, id));
  const [deleted] = await db.delete(inspections).where(eq(inspections.id, id)).returning({ id: inspections.id });
  if (!deleted) return c.json({ error: "Vistoria não encontrada." }, 404);
  await deleteBlobs(rows.map((r) => r.blobKey));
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
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "Foto muito grande (máx. 6 MB)." }, 413);
  const bytes = await file.arrayBuffer();
  if (!isAllowedImageFile(file, new Uint8Array(bytes))) return c.json({ error: "Formato não permitido. Envie JPEG, PNG, WebP, GIF, HEIC ou AVIF." }, 400);

  const angleRaw = str(form.get("angle"), 30);
  const angle = ANGLES.includes(angleRaw as any) ? angleRaw : "outro";
  const blobKey = `inspections/${inspectionId}/${crypto.randomUUID()}`;

  const [created] = await storeBlobAndInsert(blobKey, bytes, () =>
    db.insert(photos).values({ inspectionId, blobKey, angle, contentType: file.type.toLowerCase() }).returning(),
  );
  return c.json({ id: created.id, angle: created.angle, createdAt: created.createdAt }, 201);
});

/** Busca global (cabeçalho): materiais de todas as abas, plotagens e atividades do calendário. */
app.get("/search", async (c) => {
  const q = str(c.req.query("q"), 60);
  if (q.length < 2) return c.json({ materials: [], vehicles: [], activities: [] });
  const like = `%${q.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
  const [mats, vehs, acts] = await Promise.all([
    db
      .select({ id: materials.id, name: materials.name, section: materials.section, category: materials.category, location: materials.location, quantity: materials.quantity })
      .from(materials)
      .where(or(ilike(materials.name, like), ilike(materials.category, like), ilike(materials.location, like), ilike(materials.notes, like)))
      .orderBy(materials.name)
      .limit(24),
    db
      .select({ id: vehicles.id, plate: vehicles.plate, model: vehicles.model, unit: vehicles.unit, driver: vehicles.driver })
      .from(vehicles)
      .where(or(ilike(vehicles.plate, like), ilike(vehicles.model, like), ilike(vehicles.driver, like), ilike(vehicles.unit, like), ilike(vehicles.notes, like)))
      .orderBy(vehicles.plate)
      .limit(8),
    db
      .select()
      .from(activities)
      .where(or(ilike(activities.title, like), ilike(activities.notes, like), sql`array_to_string(${activities.stores}, ' ') ilike ${like}`, sql`array_to_string(${activities.responsibles}, ' ') ilike ${like}`))
      .orderBy(desc(activities.date), activities.title)
      .limit(8),
  ]);

  const matIds = mats.map((m) => m.id);
  const vehIds = vehs.map((v) => v.id);
  const [matCovers, vehBaseCovers, vehLegacyCovers] = await Promise.all([
    matIds.length
      ? db
          .select({ materialId: materialPhotos.materialId, id: materialPhotos.id })
          .from(materialPhotos)
          .where(inArray(materialPhotos.materialId, matIds))
          .orderBy(materialPhotos.sortOrder, materialPhotos.id)
      : Promise.resolve([]),
    vehIds.length
      ? db
          .select({ vehicleId: vehiclePhotos.vehicleId, id: vehiclePhotos.id })
          .from(vehiclePhotos)
          .where(inArray(vehiclePhotos.vehicleId, vehIds))
          .orderBy(vehiclePhotos.sortOrder, vehiclePhotos.id)
      : Promise.resolve([]),
    vehIds.length
      ? db
          .select({ vehicleId: inspections.vehicleId, id: sql<number>`min(${photos.id})::int` })
          .from(photos)
          .innerJoin(inspections, eq(photos.inspectionId, inspections.id))
          .where(inArray(inspections.vehicleId, vehIds))
          .groupBy(inspections.vehicleId)
      : Promise.resolve([]),
  ]);

  const matCoverBy = new Map<number, number>();
  for (const p of matCovers) if (!matCoverBy.has(p.materialId)) matCoverBy.set(p.materialId, p.id);
  const vehBaseBy = new Map<number, number>();
  for (const p of vehBaseCovers) if (!vehBaseBy.has(p.vehicleId)) vehBaseBy.set(p.vehicleId, p.id);
  const vehLegacyBy = new Map(vehLegacyCovers.map((p) => [p.vehicleId, p.id]));

  return c.json({
    materials: mats.map((m) => ({ ...m, coverPhotoId: matCoverBy.get(m.id) ?? null })),
    vehicles: vehs.map((v) => {
      const baseId = vehBaseBy.get(v.id);
      const legacyId = vehLegacyBy.get(v.id);
      return {
        ...v,
        coverPhoto: baseId ? { kind: "base" as const, id: baseId } : legacyId ? { kind: "inspection" as const, id: legacyId } : null,
      };
    }),
    activities: acts,
  });
});

/**
 * Pendências do sistema numa chamada só: retornos de material atrasados, itens em baixo estoque, vistorias atrasadas
 * (mais de OVERDUE_DAYS dias) ou nunca feitas, e saídas de material dos próximos dias. A regra de cada uma é a mesma
 * dos contadores das abas.
 */
app.get("/pending", async (c) => {
  const today = todayBr();
  const soon = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const OVERDUE_MS = 30 * 86_400_000;
  const inspSections = Object.keys(SECTIONS).filter((k) => SECTIONS[k].inspections);
  const lowSections = Object.keys(SECTIONS).filter((k) => SECTIONS[k].lowStock);

  const [returns, upcoming, low, matInsp, vehInsp] = await Promise.all([
    db
      .select({ r: materialReservations, name: materials.name })
      .from(materialReservations)
      .innerJoin(materials, eq(materialReservations.materialId, materials.id))
      .where(and(eq(materialReservations.status, "reservado"), sql`${materialReservations.endDate} < ${today}`))
      .orderBy(materialReservations.endDate),
    db
      .select({ r: materialReservations, name: materials.name })
      .from(materialReservations)
      .innerJoin(materials, eq(materialReservations.materialId, materials.id))
      .where(and(eq(materialReservations.status, "reservado"), sql`${materialReservations.startDate} >= ${today}`, sql`${materialReservations.startDate} <= ${soon}`))
      .orderBy(materialReservations.startDate),
    db
      .select({ id: materials.id, name: materials.name, section: materials.section, quantity: materials.quantity, limit: materials.lowStockLimit })
      .from(materials)
      .where(and(inArray(materials.section, lowSections), eq(materials.lowStockEnabled, true), sql`${materials.quantity} <= ${materials.lowStockLimit}`))
      .orderBy(materials.name),
    inspSections.length
      ? db
          .select({ id: materials.id, name: materials.name, section: materials.section, last: sql<Date | null>`max(${materialInspections.inspectedAt})` })
          .from(materials)
          .leftJoin(materialInspections, eq(materialInspections.materialId, materials.id))
          .where(inArray(materials.section, inspSections))
          .groupBy(materials.id)
      : Promise.resolve([]),
    db
      .select({ id: vehicles.id, plate: vehicles.plate, model: vehicles.model, last: sql<Date | null>`max(${inspections.inspectedAt})` })
      .from(vehicles)
      .leftJoin(inspections, eq(inspections.vehicleId, vehicles.id))
      .groupBy(vehicles.id),
  ]);

  const daysAgo = (d: Date | string | null) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000) : null);
  const lateInsp = (rows: { id: number; last: Date | string | null }[]) =>
    rows.filter((r) => r.last === null || Date.now() - new Date(r.last).getTime() > OVERDUE_MS);

  const lateMatInsp = lateInsp(matInsp as any) as { id: number; name: string; section: string; last: Date | string | null }[];
  const lateVehInsp = lateInsp(vehInsp as any) as { id: number; plate: string; model: string; last: Date | string | null }[];

  // Busca capas apenas dos itens retornados nas pendências (em paralelo).
  const matIds = [...new Set([...returns.map((x) => x.r.materialId), ...upcoming.map((x) => x.r.materialId), ...low.map((x) => x.id), ...lateMatInsp.map((x) => x.id)])];
  const vehIds = lateVehInsp.map((v) => v.id);
  const [matCovers, vehBaseCovers, vehLegacyCovers] = await Promise.all([
    matIds.length
      ? db
          .select({ materialId: materialPhotos.materialId, id: materialPhotos.id })
          .from(materialPhotos)
          .where(inArray(materialPhotos.materialId, matIds))
          .orderBy(materialPhotos.sortOrder, materialPhotos.id)
      : Promise.resolve([]),
    vehIds.length
      ? db
          .select({ vehicleId: vehiclePhotos.vehicleId, id: vehiclePhotos.id })
          .from(vehiclePhotos)
          .where(inArray(vehiclePhotos.vehicleId, vehIds))
          .orderBy(vehiclePhotos.sortOrder, vehiclePhotos.id)
      : Promise.resolve([]),
    vehIds.length
      ? db
          .select({ vehicleId: inspections.vehicleId, id: sql<number>`min(${photos.id})::int` })
          .from(photos)
          .innerJoin(inspections, eq(photos.inspectionId, inspections.id))
          .where(inArray(inspections.vehicleId, vehIds))
          .groupBy(inspections.vehicleId)
      : Promise.resolve([]),
  ]);

  const matCoverBy = new Map<number, number>();
  for (const p of matCovers) if (!matCoverBy.has(p.materialId)) matCoverBy.set(p.materialId, p.id);
  const vehBaseBy = new Map<number, number>();
  for (const p of vehBaseCovers) if (!vehBaseBy.has(p.vehicleId)) vehBaseBy.set(p.vehicleId, p.id);
  const vehLegacyBy = new Map(vehLegacyCovers.map((p) => [p.vehicleId, p.id]));

  return c.json({
    returns: returns.map(({ r, name }) => ({
      reservationId: r.id,
      materialId: r.materialId,
      materialName: name,
      quantity: r.quantity,
      eventTitle: r.eventTitle,
      startDate: r.startDate,
      endDate: r.endDate,
      daysLate: Math.max(1, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.endDate}T00:00:00Z`)) / 86_400_000)),
      coverPhotoId: matCoverBy.get(r.materialId) ?? null,
    })),
    upcoming: upcoming.map(({ r, name }) => ({
      reservationId: r.id,
      materialId: r.materialId,
      materialName: name,
      quantity: r.quantity,
      eventTitle: r.eventTitle,
      startDate: r.startDate,
      endDate: r.endDate,
      coverPhotoId: matCoverBy.get(r.materialId) ?? null,
    })),
    lowStock: low.map((m) => ({ ...m, coverPhotoId: matCoverBy.get(m.id) ?? null })),
    materialInspections: lateMatInsp
      .map((m) => ({ id: m.id, name: m.name, section: m.section, days: daysAgo(m.last), coverPhotoId: matCoverBy.get(m.id) ?? null }))
      .sort((a, b) => (b.days ?? 99999) - (a.days ?? 99999)),
    vehicleInspections: lateVehInsp
      .map((v) => {
        const baseId = vehBaseBy.get(v.id);
        const legacyId = vehLegacyBy.get(v.id);
        return {
          id: v.id,
          plate: v.plate,
          model: v.model,
          days: daysAgo(v.last),
          coverPhotoId: baseId ?? legacyId ?? null,
          coverPhotoKind: baseId ? ("base" as const) : legacyId ? ("inspection" as const) : undefined,
        };
      })
      .sort((a, b) => (b.days ?? 99999) - (a.days ?? 99999)),
  });
});

/** "Quem alterou e quando" de um item (material ou veículo): do mais recente para o mais antigo. */
app.get("/item-history", async (c) => {
  const entity = c.req.query("entity");
  const id = toId(c.req.query("id") ?? "");
  if (!id || (entity !== "material" && entity !== "veiculo")) return c.json({ error: "Item inválido." }, 400);
  const rows = await db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, entity), eq(auditLog.entityId, id)))
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(100);
  return c.json(rows);
});

/** Troca o ângulo (opção pré-definida) de uma foto de vistoria de plotagem, mesmo depois de salva. */
app.patch("/photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const angleRaw = str(body.angle, 30);
  if (!ANGLES.includes(angleRaw as any)) return c.json({ error: "Escolha uma das opções disponíveis." }, 400);
  const [updated] = await db.update(photos).set({ angle: angleRaw }).where(eq(photos.id, id)).returning();
  if (!updated) return c.json({ error: "Foto não encontrada." }, 404);
  return c.json({ id: updated.id, angle: updated.angle, createdAt: updated.createdAt });
});

app.get("/photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.notFound();
  const [photo] = await db.select().from(photos).where(eq(photos.id, id));
  if (!photo) return c.notFound();
  const data = await photoStore.get(photo.blobKey, { type: "stream" });
  if (!data) return c.notFound();
  return new Response(data, { headers: photoHeaders(photo.contentType) });
});

app.delete("/photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(photos).where(eq(photos.id, id)).returning();
  if (!photo) return c.json({ error: "Foto não encontrada." }, 404);
  await deleteBlobs([photo.blobKey]);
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
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "Foto muito grande (máx. 6 MB)." }, 413);
  const bytes = await file.arrayBuffer();
  if (!isAllowedImageFile(file, new Uint8Array(bytes))) return c.json({ error: "Formato não permitido. Envie JPEG, PNG, WebP, GIF, HEIC ou AVIF." }, 400);

  const blobKey = `vehicle-photos/${vehicleId}/${crypto.randomUUID()}`;
  const [created] = await storeBlobAndInsert(blobKey, bytes, () =>
    db.insert(vehiclePhotos).values({ vehicleId, blobKey, contentType: file.type.toLowerCase() }).returning(),
  );
  return c.json({ id: created.id, createdAt: created.createdAt }, 201);
});

app.get("/vehicle-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.notFound();
  const [photo] = await db.select().from(vehiclePhotos).where(eq(vehiclePhotos.id, id));
  if (!photo) return c.notFound();
  const data = await photoStore.get(photo.blobKey, { type: "stream" });
  if (!data) return c.notFound();
  return new Response(data, { headers: photoHeaders(photo.contentType) });
});

app.delete("/vehicle-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(vehiclePhotos).where(eq(vehiclePhotos.id, id)).returning();
  if (!photo) return c.json({ error: "Foto não encontrada." }, 404);
  await deleteBlobs([photo.blobKey]);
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
  const [created] = await storeBlobAndInsert(blobKey, data, async () =>
    db
      .insert(vehiclePhotos)
      .values({ vehicleId: row.vehicleId, blobKey, contentType: row.photo.contentType, sortOrder: await frontVehicleSort(row.vehicleId) })
      .returning(),
  );
  return c.json({ id: created.id, createdAt: created.createdAt }, 201);
});

/* ---------- Materiais de marketing ---------- */

const materialFields = (body: any, partial: boolean, section: string, current?: { lowStockEnabled: boolean; lowStockLimit: number | null }) => {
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
  // Baixo estoque configurável por item (só Brindes e Consumíveis): liga/desliga + limite próprio.
  if (cfg.lowStock && (!partial || body.lowStockEnabled !== undefined || body.lowStockLimit !== undefined)) {
    const enabled = body.lowStockEnabled !== undefined ? body.lowStockEnabled === true : (current?.lowStockEnabled ?? false);
    const rawLimit = body.lowStockLimit !== undefined ? body.lowStockLimit : current?.lowStockLimit;
    const limit = Math.floor(Number(rawLimit));
    out.lowStockEnabled = enabled;
    out.lowStockLimit = enabled && Number.isFinite(limit) && rawLimit !== "" && rawLimit !== null ? Math.min(Math.max(limit, 0), 1_000_000) : null;
  }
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

  return db.transaction(async (tx) => {
    const [item] = await tx.select().from(materials).where(eq(materials.id, input.materialId));
    if (!item || !SECTIONS[item.section]?.movements) return { ok: false as const, status: 404 as const, error: "Item não encontrado." };

    const delta = type === "entrada" ? qty : -qty;
    const [updated] = await tx
      .update(materials)
      .set({ quantity: sql`${materials.quantity} + ${delta}`, updatedAt: new Date() })
      .where(and(eq(materials.id, item.id), sql`${materials.quantity} + ${delta} >= 0`))
      .returning({ quantity: materials.quantity });
    if (!updated) {
      const [now] = await tx.select({ quantity: materials.quantity }).from(materials).where(eq(materials.id, item.id));
      return { ok: false as const, status: 409 as const, error: `Saldo insuficiente: há ${now?.quantity ?? 0} em estoque.` };
    }
    const [movement] = await tx
      .insert(stockMovements)
      .values({ materialId: item.id, type, quantity: qty, balanceAfter: updated.quantity, person: input.person, notes: input.notes, source: input.source })
      .returning();
    return { ok: true as const, movement };
  });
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

const dayNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const MAX_RESERVATION_DAYS = 400;

/**
 * Disponibilidade por data: só as datas já reservadas (início e fim do evento, inclusive) ficam ocupadas — sem folga
 * antes ou depois. Retorna o saldo físico, o máximo de unidades reservadas ao mesmo tempo dentro do período pedido
 * e quanto sobra livre para esse período inteiro.
 */
async function availabilityFor(materialId: number, start: string, end: string, ignoreReservationId?: number) {
  const [item] = await db.select({ quantity: materials.quantity }).from(materials).where(eq(materials.id, materialId));
  const rows = await db
    .select()
    .from(materialReservations)
    .where(and(eq(materialReservations.materialId, materialId), eq(materialReservations.status, "reservado"), sql`${materialReservations.startDate} <= ${end}`, sql`${materialReservations.endDate} >= ${start}`));
  const overlapping = rows.filter((r) => r.id !== ignoreReservationId);
  const first = dayNum(start);
  const days = dayNum(end) - first + 1;
  const load = new Array<number>(Math.max(days, 1)).fill(0);
  for (const r of overlapping) {
    const from = Math.max(dayNum(r.startDate), first);
    const to = Math.min(dayNum(r.endDate), first + days - 1);
    for (let d = from; d <= to; d++) load[d - first] += r.quantity;
  }
  const peak = Math.max(0, ...load);
  const quantity = item?.quantity ?? 0;
  return { quantity, peak, available: Math.max(0, quantity - peak), conflicts: overlapping };
}

/** Mensagem de conflito para o usuário (datas e eventos que ocupam o item). */
const conflictMessage = (name: string, a: Awaited<ReturnType<typeof availabilityFor>>, start: string, end: string) => {
  const who = a.conflicts.slice(0, 3).map((r) => `${r.eventTitle || "evento"} (${period(r.startDate, r.endDate)}, ${r.quantity} un)`).join("; ");
  return `${name}: só há ${a.available} un livres em ${period(start, end)} (saldo ${a.quantity}, já reservadas ${a.peak}).${who ? ` Reservado para: ${who}.` : ""}`;
};

type ReserveResult =
  | { ok: true; reservation: typeof materialReservations.$inferSelect }
  | { ok: false; status: 400 | 404 | 409; error: string };

/** Reserva um Material de MKT para um evento, só nas datas do evento: o saldo do item não é descontado. */
async function reserveMaterial(input: {
  materialId: number;
  activityId: number | null;
  eventTitle: string;
  quantity: number;
  startDate: string;
  endDate: string;
  person: string;
}): Promise<ReserveResult> {
  if (dayNum(input.endDate) - dayNum(input.startDate) + 1 > MAX_RESERVATION_DAYS) return { ok: false, status: 400, error: "Período de reserva longo demais." };

  return db.transaction(async (tx) => {
    // Bloqueia a linha do material durante a checagem+inserção: evita duas reservas simultâneas furarem o saldo.
    const locked = await tx.execute(sql`select id, name, section, quantity from materials where id = ${input.materialId} for update`);
    const item = (locked as unknown as { rows?: { id: number; name: string; section: string; quantity: number }[] }).rows?.[0]
      ?? (Array.isArray(locked) ? (locked as { id: number; name: string; section: string; quantity: number }[])[0] : undefined);
    if (!item || !SECTIONS[item.section]?.reservations) return { ok: false as const, status: 404 as const, error: "Item não encontrado." };

    const overlapping = await tx
      .select()
      .from(materialReservations)
      .where(and(eq(materialReservations.materialId, item.id), eq(materialReservations.status, "reservado"), sql`${materialReservations.startDate} <= ${input.endDate}`, sql`${materialReservations.endDate} >= ${input.startDate}`));
    const first = dayNum(input.startDate);
    const days = dayNum(input.endDate) - first + 1;
    const load = new Array<number>(Math.max(days, 1)).fill(0);
    for (const r of overlapping) {
      const from = Math.max(dayNum(r.startDate), first);
      const to = Math.min(dayNum(r.endDate), first + days - 1);
      for (let d = from; d <= to; d++) load[d - first] += r.quantity;
    }
    const peak = Math.max(0, ...load);
    const available = Math.max(0, item.quantity - peak);
    if (input.quantity > available) {
      return { ok: false as const, status: 409 as const, error: conflictMessage(item.name, { quantity: item.quantity, peak, available, conflicts: overlapping }, input.startDate, input.endDate) };
    }

    const [reservation] = await tx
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
    return { ok: true as const, reservation };
  });
}

/** Valida os itens vinculados a um evento ANTES de criá-lo (tipo, quantidade e saldo). */
async function validateEventLinks(raw: unknown, dates?: { date: string; endDate: string | null }) {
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
    if (SECTIONS[m.section]?.reservations) {
      // Materiais de MKT: vale a disponibilidade nas datas do evento, não o saldo total.
      if (dates) {
        const start = dates.date;
        const end = dates.endDate ?? dates.date;
        const a = await availabilityFor(m.id, start, end);
        if (quantity > a.available) return { ok: false as const, error: conflictMessage(m.name, a, start, end) };
      } else if (m.quantity < quantity) return { ok: false as const, error: `Saldo insuficiente de "${m.name}": há ${m.quantity} em estoque.` };
    } else if (m.quantity < quantity) return { ok: false as const, error: `Saldo insuficiente de "${m.name}": há ${m.quantity} em estoque.` };
    links.push({ materialId: id, quantity, name: m.name, section: m.section });
  }
  return { ok: true as const, links };
}

/**
 * Salva a baixa dos itens de um evento recém-criado.
 * Consumíveis e brindes: baixa definitiva (saída única, sem devolução). Materiais de MKT: reservados só nas datas do evento
 * (o saldo não é descontado) e "Reservados" até a confirmação manual de retorno. Se algum item falhar, tudo é desfeito.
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
      if (d.reservationId) {
        // Reserva por data não mexeu no saldo: basta apagá-la.
        await db.delete(materialReservations).where(eq(materialReservations.id, d.reservationId));
        continue;
      }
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
 * Evento excluído: as reservas de Materiais de MKT ainda abertas são liberadas (as datas voltam a ficar livres).
 * Consumíveis e brindes já foram consumidos e não voltam.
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
    if (closed) summary.push(`${r.quantity}× ${name}`);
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
  // Fotos, vistorias, contagem de fotos das vistorias e reservas buscam juntas em paralelo.
  const [allPhotos, inspectionRows, inspectionPhotoCounts, activeReservations] = await Promise.all([
    ids.length
      ? db
          .select({ id: materialPhotos.id, materialId: materialPhotos.materialId })
          .from(materialPhotos)
          .where(inArray(materialPhotos.materialId, ids))
          .orderBy(materialPhotos.sortOrder, materialPhotos.id)
      : Promise.resolve([]),
    cfg.inspections && ids.length
      ? db
          .select({
            id: materialInspections.id,
            materialId: materialInspections.materialId,
            condition: materialInspections.condition,
            inspectedAt: materialInspections.inspectedAt,
          })
          .from(materialInspections)
          .where(inArray(materialInspections.materialId, ids))
          .orderBy(desc(materialInspections.inspectedAt), desc(materialInspections.id))
      : Promise.resolve([]),
    cfg.inspections && ids.length
      ? db
          .select({ inspectionId: materialInspectionPhotos.inspectionId, n: sql<number>`count(*)::int` })
          .from(materialInspectionPhotos)
          .innerJoin(materialInspections, eq(materialInspectionPhotos.inspectionId, materialInspections.id))
          .where(inArray(materialInspections.materialId, ids))
          .groupBy(materialInspectionPhotos.inspectionId)
      : Promise.resolve([]),
    cfg.reservations && ids.length
      ? db
          .select({
            materialId: materialReservations.materialId,
            quantity: materialReservations.quantity,
            endDate: materialReservations.endDate,
          })
          .from(materialReservations)
          .where(and(inArray(materialReservations.materialId, ids), eq(materialReservations.status, "reservado")))
      : Promise.resolve([]),
  ]);
  const byMaterial = new Map<number, number[]>();
  for (const p of allPhotos) {
    const list = byMaterial.get(p.materialId) ?? [];
    list.push(p.id);
    byMaterial.set(p.materialId, list);
  }

  // Abas com vistoria: devolve a vistoria mais recente de cada item (o "estado atual").
  const latestByMaterial = new Map<number, (typeof inspectionRows)[number]>();
  const countByMaterial = new Map<number, number>();
  const inspectionPhotoCount = new Map(inspectionPhotoCounts.map((p) => [p.inspectionId, p.n]));
  for (const r of inspectionRows) {
    if (!latestByMaterial.has(r.materialId)) latestByMaterial.set(r.materialId, r);
    countByMaterial.set(r.materialId, (countByMaterial.get(r.materialId) ?? 0) + 1);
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
  if (values.lowStockEnabled && values.lowStockLimit == null) return c.json({ error: "Informe o limite do alerta de baixo estoque." }, 400);
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(materials)
      .values({ ...(values as typeof materials.$inferInsert), section })
      .returning();
    if (SECTIONS[section].movements && row.quantity > 0) {
      await tx.insert(stockMovements).values({
        materialId: row.id,
        type: "entrada",
        quantity: row.quantity,
        balanceAfter: row.quantity,
        person: currentUser(c).name,
        notes: "Estoque inicial",
        source: "app",
      });
    }
    return row;
  });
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
  const [current] = await db
    .select({ section: materials.section, lowStockEnabled: materials.lowStockEnabled, lowStockLimit: materials.lowStockLimit })
    .from(materials)
    .where(eq(materials.id, id));
  if (!current) return c.json({ error: "Item não encontrado." }, 404);
  const updates = materialFields(body, true, current.section, current);
  if (updates.name === "") return c.json({ error: "O nome é obrigatório." }, 400);
  if (updates.lowStockEnabled && updates.lowStockLimit == null) return c.json({ error: "Informe o limite do alerta de baixo estoque." }, 400);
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
  const [openRes] = await db
    .select({ id: materialReservations.id })
    .from(materialReservations)
    .where(and(eq(materialReservations.materialId, id), eq(materialReservations.status, "reservado")))
    .limit(1);
  if (openRes) return c.json({ error: "Este item possui reservas abertas. Confirme o retorno ou remova o vínculo antes de excluir." }, 409);

  const rows = await db.select({ blobKey: materialPhotos.blobKey }).from(materialPhotos).where(eq(materialPhotos.materialId, id));
  const inspectionRows = await db
    .select({ blobKey: materialInspectionPhotos.blobKey })
    .from(materialInspectionPhotos)
    .innerJoin(materialInspections, eq(materialInspectionPhotos.inspectionId, materialInspections.id))
    .where(eq(materialInspections.materialId, id));
  const [deleted] = await db.delete(materials).where(eq(materials.id, id)).returning({ id: materials.id });
  if (!deleted) return c.json({ error: "Material não encontrado." }, 404);
  await deleteBlobs([...rows, ...inspectionRows].map((r) => r.blobKey));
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
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "Foto muito grande (máx. 6 MB)." }, 413);
  const bytes = await file.arrayBuffer();
  if (!isAllowedImageFile(file, new Uint8Array(bytes))) return c.json({ error: "Formato não permitido. Envie JPEG, PNG, WebP, GIF, HEIC ou AVIF." }, 400);

  const blobKey = `materials/${materialId}/${crypto.randomUUID()}`;
  const [created] = await storeBlobAndInsert(blobKey, bytes, () =>
    db.insert(materialPhotos).values({ materialId, blobKey, contentType: file.type.toLowerCase() }).returning(),
  );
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
  return new Response(data, { headers: photoHeaders(photo.contentType) });
});

app.delete("/material-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(materialPhotos).where(eq(materialPhotos.id, id)).returning();
  if (!photo) return c.json({ error: "Foto não encontrada." }, 404);
  await deleteBlobs([photo.blobKey]);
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
    .set({ condition: latest?.condition ?? "bom", updatedAt: new Date() })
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

  const date = parseInspectedAt(body.inspectedAt);
  if (!date) return c.json({ error: "Data da vistoria inválida." }, 400);
  const [created] = await db
    .insert(materialInspections)
    .values({
      materialId,
      condition,
      inspector: str(body.inspector, 120),
      notes: str(body.notes, 4000),
      inspectedAt: date,
    })
    .returning();
  await syncMaterialCondition(materialId);
  return c.json(created, 201);
});

app.delete("/material-inspections/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Vistoria não encontrada." }, 404);
  const [insp] = await db.select({ materialId: materialInspections.materialId }).from(materialInspections).where(eq(materialInspections.id, id));
  if (!insp) return c.json({ error: "Vistoria não encontrada." }, 404);
  const rows = await db.select({ blobKey: materialInspectionPhotos.blobKey }).from(materialInspectionPhotos).where(eq(materialInspectionPhotos.inspectionId, id));
  await db.delete(materialInspections).where(eq(materialInspections.id, id));
  await deleteBlobs(rows.map((r) => r.blobKey));
  await syncMaterialCondition(insp.materialId);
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
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "Foto muito grande (máx. 6 MB)." }, 413);
  const bytes = await file.arrayBuffer();
  if (!isAllowedImageFile(file, new Uint8Array(bytes))) return c.json({ error: "Formato não permitido. Envie JPEG, PNG, WebP, GIF, HEIC ou AVIF." }, 400);

  const blobKey = `material-inspections/${inspectionId}/${crypto.randomUUID()}`;
  const [created] = await storeBlobAndInsert(blobKey, bytes, () =>
    db
      .insert(materialInspectionPhotos)
      .values({ inspectionId, blobKey, contentType: file.type.toLowerCase(), locationNote: str(form.get("notaLocalizacao"), 120) })
      .returning(),
  );
  return c.json(inspectionPhotoOut(created), 201);
});

/** Adiciona/edita a observação de localização (texto livre) de uma foto de vistoria, mesmo depois de salva. */
app.patch("/material-inspection-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const body = await c.req.json().catch(() => ({}));
  const [updated] = await db
    .update(materialInspectionPhotos)
    .set({ locationNote: str(body.notaLocalizacao, 120) })
    .where(eq(materialInspectionPhotos.id, id))
    .returning();
  if (!updated) return c.json({ error: "Foto não encontrada." }, 404);
  return c.json(inspectionPhotoOut(updated));
});

app.get("/material-inspection-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.notFound();
  const [photo] = await db.select().from(materialInspectionPhotos).where(eq(materialInspectionPhotos.id, id));
  if (!photo) return c.notFound();
  const data = await photoStore.get(photo.blobKey, { type: "stream" });
  if (!data) return c.notFound();
  return new Response(data, { headers: photoHeaders(photo.contentType) });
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
  const [created] = await storeBlobAndInsert(blobKey, data, async () =>
    db
      .insert(materialPhotos)
      .values({ materialId: row.materialId, blobKey, contentType: row.photo.contentType, sortOrder: await frontMaterialSort(row.materialId) })
      .returning(),
  );
  await db.update(materials).set({ updatedAt: new Date() }).where(eq(materials.id, row.materialId));
  return c.json(materialPhotoOut(created), 201);
});

app.delete("/material-inspection-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(materialInspectionPhotos).where(eq(materialInspectionPhotos.id, id)).returning();
  if (!photo) return c.json({ error: "Foto não encontrada." }, 404);
  await deleteBlobs([photo.blobKey]);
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
  if (activity.recurrence !== "none") return c.json({ error: "Reservar materiais só vale para evento único (sem repetição)." }, 400);

  const startDate = isoDay(body.startDate);
  const endDate = isoDay(body.endDate);
  if (!startDate) return c.json({ error: "Informe a data de início." }, 400);
  if (!endDate) return c.json({ error: "Informe a data de fim." }, 400);
  if (endDate < startDate) return c.json({ error: "A data de fim não pode ser anterior à de início." }, 400);
  const quantity = Math.floor(Number(body.quantity));
  if (!Number.isFinite(quantity) || quantity < 1) return c.json({ error: "Informe uma quantidade maior que zero." }, 400);

  const result = await reserveMaterial({ materialId, activityId, eventTitle: activity.title, quantity, startDate, endDate, person: str(body.person, 120) || currentUser(c).name });
  if (!result.ok) return c.json({ error: result.error }, result.status);
  return c.json(reservationOut(result.reservation), 201);
});

/** Confirma o retorno: a reserva é encerrada. O saldo não muda (a reserva por data nunca o descontou). */
app.post("/reservations/:id/return", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Reserva não encontrada." }, 404);
  const user = currentUser(c);
  // Só uma chamada consegue encerrar a reserva (evita confirmar duas vezes).
  const [closed] = await db
    .update(materialReservations)
    .set({ status: "devolvido", returnedAt: new Date(), returnedBy: user.name })
    .where(and(eq(materialReservations.id, id), eq(materialReservations.status, "reservado")))
    .returning();
  if (!closed) {
    const [existing] = await db.select({ id: materialReservations.id }).from(materialReservations).where(eq(materialReservations.id, id));
    return c.json({ error: existing ? "Esta reserva já teve o retorno confirmado." : "Reserva não encontrada." }, existing ? 409 : 404);
  }
  return c.json(reservationOut(closed));
});

/** Disponibilidade de um material para um período (datas inclusivas), considerando só as reservas que se sobrepõem a ele. */
app.get("/materials/:id/availability", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Item não encontrado." }, 404);
  const start = isoDay(c.req.query("start"));
  const end = isoDay(c.req.query("end")) ?? start;
  if (!start || !end || end < start) return c.json({ error: "Período inválido." }, 400);
  if (dayNum(end) - dayNum(start) + 1 > MAX_RESERVATION_DAYS) return c.json({ error: "Período longo demais." }, 400);
  const [item] = await db.select({ section: materials.section }).from(materials).where(eq(materials.id, id));
  if (!item || !SECTIONS[item.section]?.reservations) return c.json({ error: "Item não encontrado." }, 404);
  const a = await availabilityFor(id, start, end);
  return c.json({ quantity: a.quantity, reserved: a.peak, available: a.available, conflicts: a.conflicts.map(reservationOut) });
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

/** Com ?start=&end=, os Materiais de MKT trazem `available` (livre no período); os demais, o saldo. */
app.get("/stock-items", async (c) => {
  const items = await stockItems(LINK_SECTIONS);
  const start = isoDay(c.req.query("start"));
  const end = isoDay(c.req.query("end")) ?? start;
  if (!start || !end || end < start || dayNum(end) - dayNum(start) + 1 > MAX_RESERVATION_DAYS) return c.json(items.map((i) => ({ ...i, available: i.quantity })));
  const reserveIds = items.filter((i) => SECTIONS[i.section]?.reservations).map((i) => i.id);
  const rows = reserveIds.length
    ? await db
        .select()
        .from(materialReservations)
        .where(and(inArray(materialReservations.materialId, reserveIds), eq(materialReservations.status, "reservado"), sql`${materialReservations.startDate} <= ${end}`, sql`${materialReservations.endDate} >= ${start}`))
    : [];
  const first = dayNum(start);
  const days = dayNum(end) - first + 1;
  const peakBy = new Map<number, number>();
  const loads = new Map<number, number[]>();
  for (const r of rows) {
    const load = loads.get(r.materialId) ?? new Array<number>(days).fill(0);
    for (let d = Math.max(dayNum(r.startDate), first); d <= Math.min(dayNum(r.endDate), first + days - 1); d++) load[d - first] += r.quantity;
    loads.set(r.materialId, load);
  }
  for (const [id, load] of loads) peakBy.set(id, Math.max(0, ...load));
  return c.json(items.map((i) => ({ ...i, available: SECTIONS[i.section]?.reservations ? Math.max(0, i.quantity - (peakBy.get(i.id) ?? 0)) : i.quantity })));
});

/**
 * Quadro "Controle de Materiais" (no Calendário): o status vem das reservas, não é um campo salvo.
 * Disponível = material com saldo; Em evento = reserva aberta dentro do prazo; Desmontar / Retornar = reserva vencida.
 */
app.get("/materials-board", async (c) => {
  const [rows, covers, reservations] = await Promise.all([
    db
      .select({
        id: materials.id,
        name: materials.name,
        quantity: materials.quantity,
        location: materials.location,
        category: materials.category,
      })
      .from(materials)
      .where(eq(materials.section, "materiais"))
      .orderBy(materials.name),
    db
      .select({ materialId: materialPhotos.materialId, id: materialPhotos.id })
      .from(materialPhotos)
      .innerJoin(materials, eq(materialPhotos.materialId, materials.id))
      .where(eq(materials.section, "materiais"))
      .orderBy(materialPhotos.sortOrder, materialPhotos.id),
    db
      .select()
      .from(materialReservations)
      .where(eq(materialReservations.status, "reservado"))
      .orderBy(materialReservations.endDate, materialReservations.id),
  ]);
  const coverBy = new Map<number, number>();
  for (const p of covers) if (!coverBy.has(p.materialId)) coverBy.set(p.materialId, p.id);
  return c.json({
    items: rows.map((r) => ({ ...r, coverPhotoId: coverBy.get(r.id) ?? null })),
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
  // Materiais de MKT: a saída direta não pode "furar" reservas abertas (incluindo vencidas ainda não devolvidas e futuras).
  const outQty = Math.floor(Number(body.quantity));
  if (body.type === "saida" && Number.isFinite(outQty) && outQty >= 1) {
    const [target] = await db.select({ section: materials.section }).from(materials).where(eq(materials.id, id));
    if (target && SECTIONS[target.section]?.reservations) {
      const outcome = await db.transaction(async (tx) => {
        const locked = await tx.execute(sql`select id, section, quantity from materials where id = ${id} for update`);
        const item = (locked as unknown as { rows?: { id: number; section: string; quantity: number }[] }).rows?.[0]
          ?? (Array.isArray(locked) ? (locked as { id: number; section: string; quantity: number }[])[0] : undefined);
        if (!item) return { ok: false as const, status: 404 as const, error: "Item não encontrado." };
        const openRes = await tx
          .select({ quantity: materialReservations.quantity, startDate: materialReservations.startDate, endDate: materialReservations.endDate })
          .from(materialReservations)
          .where(and(eq(materialReservations.materialId, id), eq(materialReservations.status, "reservado")));
        const today = todayBr();
        let peak = 0;
        if (openRes.length) {
          let overdueQty = 0;
          const active = openRes.filter((r) => {
            if (r.endDate < today) {
              overdueQty += r.quantity;
              return false;
            }
            return true;
          });
          let futurePeak = 0;
          if (active.length) {
            const points = active.flatMap((r) => [
              { d: r.startDate, delta: r.quantity },
              { d: new Date(Date.parse(`${r.endDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10), delta: -r.quantity },
            ]);
            points.sort((a, b) => a.d.localeCompare(b.d) || a.delta - b.delta);
            let cur = 0;
            for (const pt of points) {
              cur += pt.delta;
              if (cur > futurePeak) futurePeak = cur;
            }
          }
          peak = overdueQty + futurePeak;
        }
        const available = Math.max(0, item.quantity - peak);
        if (outQty > available) {
          return { ok: false as const, status: 409 as const, error: `Só dá para dar saída de ${available} un: ${peak} estão reservadas para eventos (pendentes ou futuros).` };
        }
        const [updated] = await tx
          .update(materials)
          .set({ quantity: sql`${materials.quantity} - ${outQty}`, updatedAt: new Date() })
          .where(and(eq(materials.id, id), sql`${materials.quantity} - ${outQty} >= 0`))
          .returning({ quantity: materials.quantity });
        if (!updated) return { ok: false as const, status: 409 as const, error: `Saldo insuficiente: há ${item.quantity} em estoque.` };
        const [movement] = await tx
          .insert(stockMovements)
          .values({ materialId: id, type: "saida", quantity: outQty, balanceAfter: updated.quantity, person, notes: str(body.notes, 500), source: "app" })
          .returning();
        return { ok: true as const, movement };
      });
      if (!outcome.ok) return c.json({ error: outcome.error }, outcome.status);
      return c.json(movementOut(outcome.movement), 201);
    }
  }
  const result = await applyMovement({ materialId: id, type: body.type, quantity: body.quantity, person, notes: str(body.notes, 500), source: "app" });
  if (!result.ok) return c.json({ error: result.error }, result.status);
  return c.json(movementOut(result.movement), 201);
});

/* ---------- Retirada pelo QR Code (sem login) ---------- */

app.get("/public/stock-items", async (c) => c.json(await stockItems(QR_SECTIONS)));

app.post("/public/stock-movements", async (c) => {
  const ip = c.req.header("x-nf-client-connection-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!checkQrRate(ip)) return c.json({ error: "Muitas solicitações seguidas. Aguarde alguns minutos e tente novamente." }, 429);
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
