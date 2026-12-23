import type { MiddlewareHandler } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { auditLog, inspections, materialInspectionPhotos, materialInspections, materialPhotos, materials, photos, vehiclePhotos, vehicles } from "../../db/schema.ts";
import type { Env, SessionUser } from "./auth.ts";

/**
 * Histórico de alterações de materiais e veículos ("quem alterou e quando"), gravado na mesma tabela do histórico
 * do calendário (audit_log). Fica num middleware para não depender de cada rota lembrar de registrar: depois de
 * uma gravação bem-sucedida, a regra correspondente à rota descreve o que aconteceu. Falha ao registrar nunca
 * derruba a ação do usuário.
 */

type Change = { field: string; from: string; to: string };
type Subject = { entity: "material" | "veiculo"; id: number; name: string };
type Ctx = { m: RegExpMatchArray; before: any; body: any };
type Rule = {
  method: string;
  re: RegExp;
  /** Lê o que for preciso ANTES da rota executar (valor antigo, ou o dono de uma foto que será apagada). */
  before?: (m: RegExpMatchArray) => Promise<any>;
  /** Precisa da resposta JSON da rota (ex.: id do item recém-criado)? */
  needsBody?: boolean;
  /** Descreve a alteração; retorna null para não registrar nada. */
  describe: (x: Ctx) => { action: string; subject: Subject | null; changes?: Change[] } | null;
};

const CONDITION: Record<string, string> = { otimo: "Ótimo", bom: "Bom", regular: "Regular", danificado: "Danificado", sem_plotagem: "Sem plotagem" };
const ANGLE: Record<string, string> = { frente: "Frente", traseira: "Traseira", lateral_esquerda: "Lateral esquerda", lateral_direita: "Lateral direita", teto: "Teto", detalhe: "Detalhe / avaria", outro: "Outro" };
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "(vazio)" : String(v));

/** Campos comparados quando um item é editado: [campo, rótulo, formatador]. */
const MATERIAL_FIELDS: [string, string, (v: any, row: any) => string][] = [
  ["name", "Nome", show],
  ["category", "Tipo", show],
  ["condition", "Estado", (v) => (v ? CONDITION[v] ?? v : "(vazio)")],
  ["location", "Local", show],
  ["notes", "Observações", show],
  ["lowStockEnabled", "Alerta de baixo estoque", (v, r) => (v ? `ligado (limite ${r.lowStockLimit ?? "?"})` : "desligado")],
  ["lowStockLimit", "Limite de baixo estoque", show],
];
const VEHICLE_FIELDS: [string, string, (v: any, row: any) => string][] = [
  ["plate", "Placa", show],
  ["model", "Modelo", show],
  ["unit", "Unidade", show],
  ["driver", "Motorista", show],
  ["notes", "Observações", show],
];

function diff(fields: typeof MATERIAL_FIELDS, before: any, after: any): Change[] {
  if (!before || !after) return [];
  const out: Change[] = [];
  for (const [key, label, fmt] of fields) {
    if (!(key in after)) continue;
    const a = fmt(before[key], before);
    const b = fmt(after[key], after);
    if (a !== b) out.push({ field: label, from: a, to: b });
  }
  return out;
}

/* ----- buscas do "dono" do que foi alterado ----- */
const material = async (id: number): Promise<Subject | null> => {
  const [r] = await db.select({ name: materials.name }).from(materials).where(eq(materials.id, id));
  return r ? { entity: "material", id, name: r.name } : null;
};
const vehicle = async (id: number): Promise<Subject | null> => {
  const [r] = await db.select({ plate: vehicles.plate, model: vehicles.model }).from(vehicles).where(eq(vehicles.id, id));
  return r ? { entity: "veiculo", id, name: `${r.plate} — ${r.model}` } : null;
};
const materialOfInspection = async (inspId: number) => {
  const [r] = await db.select({ id: materialInspections.materialId }).from(materialInspections).where(eq(materialInspections.id, inspId));
  return r ? material(r.id) : null;
};
const vehicleOfInspection = async (inspId: number) => {
  const [r] = await db.select({ id: inspections.vehicleId }).from(inspections).where(eq(inspections.id, inspId));
  return r ? vehicle(r.id) : null;
};
const num = (s: string) => Number(s);

const RULES: Rule[] = [
  /* ----- materiais ----- */
  { method: "POST", re: /^\/materials$/, needsBody: true, describe: ({ body }) => (body?.id ? { action: "criou", subject: { entity: "material", id: body.id, name: body.name } } : null) },
  {
    method: "PATCH",
    re: /^\/materials\/(\d+)$/,
    needsBody: true,
    before: async (m) => (await db.select().from(materials).where(eq(materials.id, num(m[1]))))[0] ?? null,
    describe: ({ m, before, body }) => {
      const changes = diff(MATERIAL_FIELDS, before, body);
      return changes.length ? { action: "editou", subject: { entity: "material", id: num(m[1]), name: body?.name ?? before?.name ?? "" }, changes } : null;
    },
  },
  { method: "DELETE", re: /^\/materials\/(\d+)$/, before: (m) => material(num(m[1])), describe: ({ before }) => (before ? { action: "excluiu", subject: before } : null) },
  { method: "POST", re: /^\/materials\/(\d+)\/photos$/, before: (m) => material(num(m[1])), describe: ({ before }) => ({ action: "adicionou foto", subject: before }) },
  {
    method: "DELETE",
    re: /^\/material-photos\/(\d+)$/,
    before: async (m) => {
      const [r] = await db.select({ id: materialPhotos.materialId }).from(materialPhotos).where(eq(materialPhotos.id, num(m[1])));
      return r ? material(r.id) : null;
    },
    describe: ({ before }) => ({ action: "removeu foto", subject: before }),
  },
  { method: "POST", re: /^\/materials\/(\d+)\/inspections$/, before: (m) => material(num(m[1])), describe: ({ before }) => ({ action: "registrou vistoria", subject: before }) },
  { method: "DELETE", re: /^\/material-inspections\/(\d+)$/, before: (m) => materialOfInspection(num(m[1])), describe: ({ before }) => ({ action: "excluiu vistoria", subject: before }) },
  { method: "POST", re: /^\/material-inspections\/(\d+)\/photos$/, before: (m) => materialOfInspection(num(m[1])), describe: ({ before }) => ({ action: "adicionou foto à vistoria", subject: before }) },
  {
    method: "DELETE",
    re: /^\/material-inspection-photos\/(\d+)$/,
    before: async (m) => {
      const [r] = await db.select({ insp: materialInspectionPhotos.inspectionId }).from(materialInspectionPhotos).where(eq(materialInspectionPhotos.id, num(m[1])));
      return r ? materialOfInspection(r.insp) : null;
    },
    describe: ({ before }) => ({ action: "removeu foto da vistoria", subject: before }),
  },
  {
    method: "PATCH",
    re: /^\/material-inspection-photos\/(\d+)$/,
    needsBody: true,
    before: async (m) => {
      const [r] = await db.select().from(materialInspectionPhotos).where(eq(materialInspectionPhotos.id, num(m[1])));
      return r ? { subject: await materialOfInspection(r.inspectionId), from: r.locationNote } : null;
    },
    describe: ({ before, body }) => {
      if (!before?.subject || !body) return null;
      const to = body.notaLocalizacao ?? "";
      return before.from === to ? null : { action: "alterou observação de foto", subject: before.subject, changes: [{ field: "Observação de localização", from: show(before.from), to: show(to) }] };
    },
  },
  /* ----- veículos (plotagens) ----- */
  { method: "POST", re: /^\/vehicles$/, needsBody: true, describe: ({ body }) => (body?.id ? { action: "criou", subject: { entity: "veiculo", id: body.id, name: `${body.plate} — ${body.model}` } } : null) },
  {
    method: "PATCH",
    re: /^\/vehicles\/(\d+)$/,
    needsBody: true,
    before: async (m) => (await db.select().from(vehicles).where(eq(vehicles.id, num(m[1]))))[0] ?? null,
    describe: ({ m, before, body }) => {
      const changes = diff(VEHICLE_FIELDS, before, body);
      return changes.length ? { action: "editou", subject: { entity: "veiculo", id: num(m[1]), name: `${body?.plate ?? before?.plate} — ${body?.model ?? before?.model}` }, changes } : null;
    },
  },
  { method: "DELETE", re: /^\/vehicles\/(\d+)$/, before: (m) => vehicle(num(m[1])), describe: ({ before }) => (before ? { action: "excluiu", subject: before } : null) },
  { method: "POST", re: /^\/vehicles\/(\d+)\/inspections$/, before: (m) => vehicle(num(m[1])), describe: ({ before }) => ({ action: "registrou vistoria", subject: before }) },
  { method: "DELETE", re: /^\/inspections\/(\d+)$/, before: (m) => vehicleOfInspection(num(m[1])), describe: ({ before }) => ({ action: "excluiu vistoria", subject: before }) },
  { method: "POST", re: /^\/inspections\/(\d+)\/photos$/, before: (m) => vehicleOfInspection(num(m[1])), describe: ({ before }) => ({ action: "adicionou foto à vistoria", subject: before }) },
  {
    method: "DELETE",
    re: /^\/photos\/(\d+)$/,
    before: async (m) => {
      const [r] = await db.select({ insp: photos.inspectionId }).from(photos).where(eq(photos.id, num(m[1])));
      return r ? vehicleOfInspection(r.insp) : null;
    },
    describe: ({ before }) => ({ action: "removeu foto da vistoria", subject: before }),
  },
  {
    method: "PATCH",
    re: /^\/photos\/(\d+)$/,
    needsBody: true,
    before: async (m) => {
      const [r] = await db.select().from(photos).where(eq(photos.id, num(m[1])));
      return r ? { subject: await vehicleOfInspection(r.inspectionId), from: r.angle } : null;
    },
    describe: ({ before, body }) =>
      before?.subject && body && before.from !== body.angle
        ? { action: "alterou observação de foto", subject: before.subject, changes: [{ field: "Observação", from: ANGLE[before.from] ?? show(before.from), to: ANGLE[body.angle] ?? show(body.angle) }] }
        : null,
  },
  { method: "POST", re: /^\/vehicles\/(\d+)\/photos$/, before: (m) => vehicle(num(m[1])), describe: ({ before }) => ({ action: "adicionou foto", subject: before }) },
  {
    method: "DELETE",
    re: /^\/vehicle-photos\/(\d+)$/,
    before: async (m) => {
      const [r] = await db.select({ id: vehiclePhotos.vehicleId }).from(vehiclePhotos).where(eq(vehiclePhotos.id, num(m[1])));
      return r ? vehicle(r.id) : null;
    },
    describe: ({ before }) => ({ action: "removeu foto", subject: before }),
  },
];

export const auditMiddleware: MiddlewareHandler<Env> = async (c, next) => {
  const method = c.req.method;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return next();
  const path = new URL(c.req.url).pathname.replace(/^\/api/, "");
  let rule: Rule | undefined;
  let m: RegExpMatchArray | null = null;
  for (const r of RULES) {
    if (r.method !== method) continue;
    const hit = path.match(r.re);
    if (hit) {
      rule = r;
      m = hit;
      break;
    }
  }
  if (!rule || !m) return next();

  let before: any = null;
  try {
    before = (await rule.before?.(m)) ?? null;
  } catch (e) {
    console.error("audit(before)", e);
  }
  await next();
  if (c.res.status >= 400) return;
  try {
    const user = c.get("user") as SessionUser | null;
    if (!user) return;
    const body = rule.needsBody ? await c.res.clone().json().catch(() => null) : null;
    const d = rule.describe({ m, before, body });
    if (!d || !d.subject) return;
    await db.insert(auditLog).values({
      userId: user.id,
      userName: user.name,
      action: d.action,
      entity: d.subject.entity,
      entityId: d.subject.id,
      entityName: d.subject.name,
      changes: d.changes ?? [],
    });
  } catch (e) {
    console.error("audit", e);
  }
};
