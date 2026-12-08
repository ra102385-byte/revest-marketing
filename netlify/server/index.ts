import { Hono } from "hono";
import { getStore } from "@netlify/blobs";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { inspections, materialInspectionPhotos, materialInspections, materialPhotos, materials, photos, stockMovements, vehicles } from "../../db/schema.js";
import { authMiddleware, authRoutes, currentUser, str, type Env } from "./auth.js";
import { calendarRoutes } from "./calendar.js";

const CONDITIONS = ["otimo", "bom", "regular", "danificado", "sem_plotagem"] as const;
const ANGLES = ["frente", "traseira", "lateral_esquerda", "lateral_direita", "teto", "detalhe", "outro"] as const;
/**
 * Abas de inventário. `categories`: tipos disponíveis (vazio = a aba não tem tipos).
 * `movements`: controla entrada/saída de quantidade. `condition`: usa estado de conservação.
 * `inspections`: o estado vem de vistorias periódicas com fotos (como as plotagens), em vez de edição manual.
 * Mantenha em sincronia com SECTIONS em src/lib.ts.
 */
const SECTIONS: Record<string, { categories: string[]; movements: boolean; condition: boolean; inspections: boolean }> = {
  materiais: { categories: ["inflavel", "tenda", "lona", "banner", "display", "outro"], movements: true, condition: true, inspections: false },
  brindes: { categories: [], movements: true, condition: false, inspections: false },
  ferramentas: { categories: [], movements: false, condition: true, inspections: false },
  estruturas: { categories: [], movements: false, condition: true, inspections: false },
  consumiveis: { categories: [], movements: true, condition: false, inspections: false },
  comunicacao_visual: { categories: ["lona", "painel_rodoviario"], movements: false, condition: true, inspections: true },
};
const QR_SECTIONS = Object.keys(SECTIONS).filter((k) => SECTIONS[k].movements);
const MATERIAL_CONDITIONS = ["otimo", "bom", "regular", "danificado"] as const;
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

const photoStore = getStore({ name: "wrap-photos", consistency: "strong" });

const app = new Hono<Env>().basePath("/api");
app.use("*", authMiddleware);
authRoutes(app as unknown as Hono<Env>);
calendarRoutes(app as unknown as Hono<Env>);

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
  const allVehicles = await db.select().from(vehicles).orderBy(vehicles.plate);
  const allInspections = await db.select().from(inspections).orderBy(desc(inspections.inspectedAt), desc(inspections.id));

  const latestByVehicle = new Map<number, (typeof allInspections)[number]>();
  const countByVehicle = new Map<number, number>();
  for (const insp of allInspections) {
    if (!latestByVehicle.has(insp.vehicleId)) latestByVehicle.set(insp.vehicleId, insp);
    countByVehicle.set(insp.vehicleId, (countByVehicle.get(insp.vehicleId) ?? 0) + 1);
  }

  const latestIds = [...latestByVehicle.values()].map((i) => i.id);
  const latestPhotos = latestIds.length
    ? await db.select().from(photos).where(inArray(photos.inspectionId, latestIds)).orderBy(photos.id)
    : [];
  const photosByInspection = new Map<number, typeof latestPhotos>();
  for (const p of latestPhotos) {
    const list = photosByInspection.get(p.inspectionId) ?? [];
    list.push(p);
    photosByInspection.set(p.inspectionId, list);
  }

  return c.json(
    allVehicles.map((v) => {
      const latest = latestByVehicle.get(v.id);
      const latestPhotoList = latest ? photosByInspection.get(latest.id) ?? [] : [];
      return {
        ...v,
        inspectionCount: countByVehicle.get(v.id) ?? 0,
        latestInspection: latest
          ? {
              id: latest.id,
              condition: latest.condition,
              inspectedAt: latest.inspectedAt,
              photoCount: latestPhotoList.length,
            }
          : null,
        coverPhotoIds: latestPhotoList.slice(0, 4).map((p) => p.id),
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

  return c.json({
    ...vehicle,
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
  await db.delete(vehicles).where(eq(vehicles.id, id));
  await Promise.all(rows.map((r) => photoStore.delete(r.blobKey)));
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

const materialPhotoOut = (p: typeof materialPhotos.$inferSelect) => ({ id: p.id, createdAt: p.createdAt });

app.get("/materials", async (c) => {
  const section = str(c.req.query("section"), 30) || "materiais";
  if (!SECTIONS[section]) return c.json({ error: "Seção inválida." }, 400);
  const all = await db.select().from(materials).where(eq(materials.section, section)).orderBy(materials.name);
  const ids = all.map((m) => m.id);
  const allPhotos = ids.length ? await db.select().from(materialPhotos).where(inArray(materialPhotos.materialId, ids)).orderBy(materialPhotos.id) : [];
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
  if (SECTIONS[section].inspections && ids.length) {
    const rows = await db
      .select()
      .from(materialInspections)
      .where(inArray(materialInspections.materialId, ids))
      .orderBy(desc(materialInspections.inspectedAt), desc(materialInspections.id));
    for (const r of rows) {
      if (!latestByMaterial.has(r.materialId)) latestByMaterial.set(r.materialId, r);
      countByMaterial.set(r.materialId, (countByMaterial.get(r.materialId) ?? 0) + 1);
    }
    const latestIds = [...latestByMaterial.values()].map((r) => r.id);
    if (latestIds.length) {
      const ph = await db.select({ inspectionId: materialInspectionPhotos.inspectionId }).from(materialInspectionPhotos).where(inArray(materialInspectionPhotos.inspectionId, latestIds));
      for (const p of ph) inspectionPhotoCount.set(p.inspectionId, (inspectionPhotoCount.get(p.inspectionId) ?? 0) + 1);
    }
  }

  return c.json(
    all.map((m) => {
      const ids = byMaterial.get(m.id) ?? [];
      const latest = latestByMaterial.get(m.id);
      return {
        ...m,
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
  const list = await db.select().from(materialPhotos).where(eq(materialPhotos.materialId, id)).orderBy(materialPhotos.id);

  let inspectionList: unknown[] = [];
  if (SECTIONS[material.section]?.inspections) {
    const rows = await db
      .select()
      .from(materialInspections)
      .where(eq(materialInspections.materialId, id))
      .orderBy(desc(materialInspections.inspectedAt), desc(materialInspections.id));
    const rowIds = rows.map((r) => r.id);
    const ph = rowIds.length ? await db.select().from(materialInspectionPhotos).where(inArray(materialInspectionPhotos.inspectionId, rowIds)).orderBy(materialInspectionPhotos.id) : [];
    inspectionList = rows.map((r) => ({ ...r, photos: ph.filter((p) => p.inspectionId === r.id).map(materialPhotoOut) }));
  }
  return c.json({ ...material, photos: list.map(materialPhotoOut), inspections: inspectionList });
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
  const [created] = await db.insert(materialInspectionPhotos).values({ inspectionId, blobKey, contentType: file.type }).returning();
  return c.json(materialPhotoOut(created), 201);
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

app.delete("/material-inspection-photos/:id", async (c) => {
  const id = toId(c.req.param("id"));
  if (!id) return c.json({ error: "Foto não encontrada." }, 404);
  const [photo] = await db.delete(materialInspectionPhotos).where(eq(materialInspectionPhotos.id, id)).returning();
  if (photo) await photoStore.delete(photo.blobKey);
  return c.json({ ok: true });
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

app.get("/public/stock-items", async (c) => {
  const rows = await db
    .select({ id: materials.id, name: materials.name, section: materials.section, quantity: materials.quantity })
    .from(materials)
    .where(inArray(materials.section, QR_SECTIONS))
    .orderBy(materials.name);
  return c.json(rows);
});

app.post("/public/stock-movements", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const person = str(body.person, 120);
  const materialId = toId(String(body.materialId));
  if (!person) return c.json({ error: "Informe o seu nome." }, 400);
  if (!materialId) return c.json({ error: "Escolha o item." }, 400);
  const result = await applyMovement({ materialId, type: body.type, quantity: body.quantity, person, notes: str(body.notes, 500), source: "qr" });
  if (!result.ok) return c.json({ error: result.error }, result.status);
  return c.json({ ...movementOut(result.movement) }, 201);
});

app.notFound((c) => c.json({ error: "Não encontrado." }, 404));

export const config = { path: "/api/*" };

export default app;
