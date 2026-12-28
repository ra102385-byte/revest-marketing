import type { Activity, ActivityType, MaterialSummary, VehicleSummary } from "../../api";
import { categoryLabel, conditionLabel, sectionByKey, type SectionKey } from "../../lib";
import type { SuppliersPayload } from "../../suppliers";
import { subtabLabel, type ExportScope, type MaterialSubtab, type RevestBackupV1 } from "./types";

const UTF8_BOM = "\uFEFF";

export type ExportDataset = {
  calendar?: {
    types: ActivityType[];
    stores: string[];
    activities: Activity[];
  };
  materials?: {
    sections?: Partial<Record<SectionKey, MaterialSummary[]>>;
    vehicles?: VehicleSummary[];
  };
  suppliers?: SuppliersPayload;
};

/** Escapa uma célula para CSV/TSV compatível com Excel e Google Sheets. */
function escapeCell(value: unknown, delimiter: string): string {
  const s = String(value ?? "");
  if (s.includes('"') || s.includes("\n") || s.includes("\r") || s.includes(delimiter)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Gera conteúdo CSV (;) ou TSV (\t) com BOM UTF-8. */
export function buildDelimitedContent(headers: string[], rows: unknown[][], delimiter: ";" | "\t"): string {
  const lines = [
    headers.map((h) => escapeCell(h, delimiter)).join(delimiter),
    ...rows.map((r) => r.map((c) => escapeCell(c, delimiter)).join(delimiter)),
  ];
  return UTF8_BOM + lines.join("\r\n");
}

/** Gera o JSON versionado completo com metadados para round-trip perfeito no Importador. */
export function buildBackupJson(scope: ExportScope, subtab: MaterialSubtab | "all", data: ExportDataset): string {
  const payload: RevestBackupV1 = {
    app: "revest-marketing",
    version: 1,
    exportedAt: new Date().toISOString(),
    scope,
    ...(scope === "materials" ? { subtab } : {}),
    data,
  };
  return JSON.stringify(payload, null, 2);
}

/** Gera string exportável no formato escolhido (json, csv ou tsv). */
export function formatExportOutput(params: {
  scope: ExportScope;
  subtab: MaterialSubtab | "all";
  format: "json" | "csv" | "tsv";
  dataset: ExportDataset;
}): { content: string; filename: string; mime: string; itemCount: number } {
  const { scope, subtab, format, dataset } = params;
  const today = new Date().toLocaleDateString("en-CA");
  const ext = format;

  if (format === "json") {
    const calCount = dataset.calendar?.activities.length ?? 0;
    const matCount = Object.values(dataset.materials?.sections ?? {}).reduce((sum, l) => sum + (l?.length ?? 0), 0);
    const vehCount = dataset.materials?.vehicles?.length ?? 0;
    const supCount = dataset.suppliers?.suppliers.length ?? 0;
    const suffix = scope === "materials" && subtab !== "all" ? `-${subtab}` : "";
    return {
      content: buildBackupJson(scope, subtab, dataset),
      filename: `revest-${scope}${suffix}-${today}.json`,
      mime: "application/json;charset=utf-8",
      itemCount: calCount + matCount + vehCount + supCount,
    };
  }

  const delimiter: ";" | "\t" = format === "tsv" ? "\t" : ";";
  const mime = format === "tsv" ? "text/tab-separated-values;charset=utf-8" : "text/csv;charset=utf-8";

  if (scope === "calendar") {
    const typesMap = new Map((dataset.calendar?.types ?? []).map((t) => [t.id, t.name]));
    const acts = dataset.calendar?.activities ?? [];
    const headers = ["titulo", "tipo", "data", "data_fim", "recorrencia", "repetir_ate", "lojas", "responsaveis", "notas"];
    const rows = acts.map((a) => [
      a.title,
      typesMap.get(a.typeId) ?? "",
      a.date,
      a.endDate ?? "",
      a.recurrence,
      a.repeatUntil ?? "",
      a.stores.join(" | "),
      a.responsibles.join(" | "),
      a.notes,
    ]);
    return {
      content: buildDelimitedContent(headers, rows, delimiter),
      filename: `revest-calendario-${today}.${ext}`,
      mime,
      itemCount: acts.length,
    };
  }

  if (scope === "suppliers") {
    const catsMap = new Map((dataset.suppliers?.supplierCategories ?? []).map((c) => [c.id, c.name]));
    const sups = dataset.suppliers?.suppliers ?? [];
    const headers = ["nome", "categoria", "cidade", "telefone", "whatsapp", "contato", "tags", "favorito"];
    const rows = sups.map((s) => [
      s.name,
      catsMap.get(s.categoryId) ?? "",
      s.city,
      s.phone,
      s.whatsapp ?? "",
      s.contactPerson,
      s.tags.join(", "),
      s.favorite ? "Sim" : "Não",
    ]);
    return {
      content: buildDelimitedContent(headers, rows, delimiter),
      filename: `revest-fornecedores-${today}.${ext}`,
      mime,
      itemCount: sups.length,
    };
  }

  if (scope === "materials" && subtab === "plotagens") {
    const vehicles = dataset.materials?.vehicles ?? [];
    const headers = ["placa", "modelo", "unidade", "motorista", "estado_atual", "observacoes"];
    const rows = vehicles.map((v) => [
      v.plate,
      v.model,
      v.unit,
      v.driver,
      v.latestInspection ? conditionLabel(v.latestInspection.condition) : "Sem vistoria",
      v.notes,
    ]);
    return {
      content: buildDelimitedContent(headers, rows, delimiter),
      filename: `revest-plotagens-${today}.${ext}`,
      mime,
      itemCount: vehicles.length,
    };
  }

  // Materiais (uma subaba ou todas as 7)
  if (scope === "materials") {
    const headers = [
      "subaba",
      "nome",
      "quantidade",
      "categoria",
      "estado",
      "localizacao",
      "alerta_baixo_estoque",
      "limite_baixo_estoque",
      "notas",
    ];
    const rows: unknown[][] = [];
    for (const [secKey, list] of Object.entries(dataset.materials?.sections ?? {})) {
      const label = sectionByKey(secKey).label;
      for (const m of list ?? []) {
        rows.push([
          label,
          m.name,
          m.quantity,
          categoryLabel(m.category),
          conditionLabel(m.condition),
          m.location,
          m.lowStockEnabled ? "Sim" : "Não",
          m.lowStockLimit ?? "",
          m.notes,
        ]);
      }
    }
    if (subtab === "all" && dataset.materials?.vehicles?.length) {
      for (const v of dataset.materials.vehicles) {
        rows.push([
          subtabLabel("plotagens"),
          `${v.plate} — ${v.model}`,
          1,
          "Veículo",
          v.latestInspection ? conditionLabel(v.latestInspection.condition) : "Sem vistoria",
          v.unit,
          "Não",
          "",
          [v.driver ? `Motorista: ${v.driver}` : "", v.notes].filter(Boolean).join(" | "),
        ]);
      }
    }
    return {
      content: buildDelimitedContent(headers, rows, delimiter),
      filename: `revest-materiais-${subtab}-${today}.${ext}`,
      mime,
      itemCount: rows.length,
    };
  }

  // Tudo (all) em CSV/TSV: tabela unificada legível
  const headers = ["modulo", "subaba", "titulo_nome", "detalhe_principal", "quantidade", "data_ou_cidade", "observacoes"];
  const rows: unknown[][] = [];
  const typesMap = new Map((dataset.calendar?.types ?? []).map((t) => [t.id, t.name]));
  for (const a of dataset.calendar?.activities ?? []) {
    rows.push(["Calendário", typesMap.get(a.typeId) ?? "", a.title, a.stores.join(", "), 1, a.date, a.notes]);
  }
  for (const [secKey, list] of Object.entries(dataset.materials?.sections ?? {})) {
    const label = sectionByKey(secKey).label;
    for (const m of list ?? []) {
      rows.push(["Materiais", label, m.name, m.location, m.quantity, conditionLabel(m.condition), m.notes]);
    }
  }
  for (const v of dataset.materials?.vehicles ?? []) {
    rows.push(["Materiais", "Plotagens", `${v.plate} — ${v.model}`, v.unit, 1, v.driver, v.notes]);
  }
  const catsMap = new Map((dataset.suppliers?.supplierCategories ?? []).map((c) => [c.id, c.name]));
  for (const s of dataset.suppliers?.suppliers ?? []) {
    rows.push(["Fornecedores", catsMap.get(s.categoryId) ?? "", s.name, s.phone, 1, s.city, s.tags.join(", ")]);
  }
  return {
    content: buildDelimitedContent(headers, rows, delimiter),
    filename: `revest-backup-completo-${today}.${ext}`,
    mime,
    itemCount: rows.length,
  };
}

/** Dispara download de um texto como arquivo no navegador. */
export function downloadTextFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Copia texto para a área de transferência com fallback. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback abaixo */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
