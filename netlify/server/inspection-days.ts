import { eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { appSettings } from "../../db/schema.ts";

export type InspectionSectionKey = "comunicacao_visual" | "materiais" | "plotagens";
export type InspectionDaysBySection = Record<InspectionSectionKey, number>;

export const INSPECTION_SECTION_KEYS: InspectionSectionKey[] = ["comunicacao_visual", "plotagens", "materiais"];

export const INSPECTION_SECTION_LABELS: Record<InspectionSectionKey, string> = {
  comunicacao_visual: "Comunicação visual",
  plotagens: "Plotagens",
  materiais: "Materiais de MKT",
};

export const DEFAULT_INSPECTION_DAYS: InspectionDaysBySection = {
  comunicacao_visual: 30,
  materiais: 90,
  plotagens: 30,
};

export const MIN_INSPECTION_DAYS = 7;
export const MAX_INSPECTION_DAYS = 365;
const SETTING_KEY = "inspection_days_by_section";

const isValidDays = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= MIN_INSPECTION_DAYS && v <= MAX_INSPECTION_DAYS;

/** Normaliza o JSON salvo em app_settings, mantendo os padrões (30d / 90d) como fallback. */
export function parseInspectionDays(raw: unknown): InspectionDaysBySection {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    comunicacao_visual: isValidDays(obj.comunicacao_visual) ? obj.comunicacao_visual : DEFAULT_INSPECTION_DAYS.comunicacao_visual,
    materiais: isValidDays(obj.materiais) ? obj.materiais : DEFAULT_INSPECTION_DAYS.materiais,
    plotagens: isValidDays(obj.plotagens) ? obj.plotagens : DEFAULT_INSPECTION_DAYS.plotagens,
  };
}

/** Valida a entrada do endpoint PUT /api/settings/inspections (inteiros entre 7 e 365). */
export function validateInspectionDaysInput(
  raw: unknown,
): { ok: true; value: InspectionDaysBySection } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Informe os prazos de vistoria por seção." };
  }
  const obj = raw as Record<string, unknown>;
  const out = { ...DEFAULT_INSPECTION_DAYS };
  for (const key of INSPECTION_SECTION_KEYS) {
    const val = Number(obj[key]);
    if (!Number.isInteger(val) || val < MIN_INSPECTION_DAYS || val > MAX_INSPECTION_DAYS) {
      return {
        ok: false,
        error: `Prazo inválido para ${INSPECTION_SECTION_LABELS[key]}. Informe um número inteiro entre ${MIN_INSPECTION_DAYS} e ${MAX_INSPECTION_DAYS} dias.`,
      };
    }
    out[key] = val;
  }
  return { ok: true, value: out };
}

/** Lê os prazos configurados em app_settings (com fallback nos padrões 30d / 90d). */
export async function loadInspectionDays(): Promise<InspectionDaysBySection> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, SETTING_KEY));
  if (!row) return { ...DEFAULT_INSPECTION_DAYS };
  try {
    return parseInspectionDays(JSON.parse(row.value));
  } catch {
    return { ...DEFAULT_INSPECTION_DAYS };
  }
}

/** Salva os prazos de vistoria em app_settings. */
export async function saveInspectionDays(next: InspectionDaysBySection): Promise<InspectionDaysBySection> {
  const normalized = parseInspectionDays(next);
  const value = JSON.stringify(normalized);
  await db
    .insert(appSettings)
    .values({ key: SETTING_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
  return normalized;
}
