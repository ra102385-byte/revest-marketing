import type { SectionKey } from "../../lib";
import { MATERIAL_SUBTABS, type DetectionResult, type IoFormat, type IoModule, type MaterialSubtab, type RevestBackupV1 } from "./types";

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Remove BOM UTF-8 caso exista. */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Verifica se um objeto JSON é um backup versionado gerado pelo próprio sistema. */
export function isRevestBackup(obj: unknown): obj is RevestBackupV1 {
  if (!obj || typeof obj !== "object") return false;
  const o = obj as Record<string, unknown>;
  return o.app === "revest-marketing" && o.version === 1 && typeof o.data === "object" && o.data !== null;
}

/** Infere subaba de materiais a partir de um texto (nome de coluna, valor ou nome do arquivo). */
export function inferSubtabFromHint(hint: string): MaterialSubtab | null {
  const n = norm(hint);
  if (!n) return null;
  if (n.includes("plotagem") || n.includes("plotagens") || n.includes("veiculo") || n.includes("frota")) return "plotagens";
  if (n.includes("brinde")) return "brindes";
  if (n.includes("comunicacao") || n.includes("visual") || n.includes("painel")) return "comunicacao_visual";
  if (n.includes("consumivel") || n.includes("consumiveis")) return "consumiveis";
  if (n.includes("estrutura")) return "estruturas";
  if (n.includes("ferramenta")) return "ferramentas";
  if (n.includes("materiais de mkt") || n === "materiais" || n.includes("marketing")) return "materiais";
  for (const s of MATERIAL_SUBTABS) {
    if (n === s.key || n === norm(s.label)) return s.key;
  }
  return null;
}

/** Detecta o delimitador predominante em um texto tabular. */
export function detectDelimiter(text: string): "\t" | ";" | "," {
  const firstLine = stripBom(text).split(/\r?\n/).find((l) => l.trim().length > 0) ?? "";
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  if (tabs >= semis && tabs >= commas && tabs > 0) return "\t";
  if (semis >= commas && semis > 0) return ";";
  if (commas > 0) return ",";
  return ";";
}

function detectFormat(raw: string, fileName?: string): IoFormat {
  const text = stripBom(raw).trim();
  const ext = fileName?.split(".").pop()?.toLowerCase();
  if (ext === "json" || text.startsWith("{") || text.startsWith("[")) {
    try {
      JSON.parse(text);
      return "json";
    } catch {
      /* segue para detecção textual */
    }
  }
  if (ext === "tsv" || text.includes("\t")) return "tsv";
  if (ext === "csv") return "csv";
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  if (firstLine.includes(",") && !firstLine.includes(";")) return "csv";
  return "text";
}

/** Detecta automaticamente formato, módulo (Calendário, Materiais, Fornecedores) e subaba. */
export function detectImportType(raw: string, fileName?: string): DetectionResult {
  const text = stripBom(raw).trim();
  if (!text) {
    return {
      format: "text",
      module: null,
      subtab: null,
      confidence: "low",
      reason: "Cole ou selecione um arquivo para detectar o destino.",
      isBackup: false,
    };
  }

  const format = detectFormat(text, fileName);

  if (format === "json") {
    try {
      const parsed = JSON.parse(text);
      if (isRevestBackup(parsed)) {
        const mods: IoModule[] = [];
        if (parsed.data.calendar) mods.push("calendar");
        if (parsed.data.materials) mods.push("materials");
        if (parsed.data.suppliers) mods.push("suppliers");

        let subtab: MaterialSubtab | null = null;
        if (parsed.subtab && parsed.subtab !== "all") {
          subtab = parsed.subtab;
        } else if (parsed.data.materials) {
          const secKeys = Object.keys(parsed.data.materials.sections ?? {}) as SectionKey[];
          if (secKeys.length === 1 && !(parsed.data.materials.vehicles?.length)) {
            subtab = secKeys[0];
          } else if (secKeys.length === 0 && (parsed.data.materials.vehicles?.length ?? 0) > 0) {
            subtab = "plotagens";
          }
        }

        const primary: IoModule | null =
          parsed.scope !== "all" ? parsed.scope : mods[0] ?? null;

        return {
          format: "json",
          module: primary,
          subtab,
          confidence: "high",
          reason:
            mods.length > 1
              ? "Backup completo do sistema detectado pelos metadados."
              : `Backup do sistema detectado (${primary === "calendar" ? "Calendário" : primary === "suppliers" ? "Fornecedores" : "Materiais"}).`,
          isBackup: true,
          backupModules: mods,
        };
      }

      // JSON legado de Fornecedores (supplierCategories + suppliers)
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.suppliers) && Array.isArray(parsed.supplierCategories)) {
        return {
          format: "json",
          module: "suppliers",
          subtab: null,
          confidence: "high",
          reason: "Arquivo JSON de Fornecedores identificado pelas chaves supplierCategories e suppliers.",
          isBackup: false,
        };
      }

      // JSON em array genérico
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : null;
      if (arr && arr.length > 0 && typeof arr[0] === "object") {
        const keys = new Set(Object.keys(arr[0]).map(norm));
        if (keys.has("plate") || keys.has("placa")) {
          return { format: "json", module: "materials", subtab: "plotagens", confidence: "high", reason: "JSON com campo de placa identificado como Plotagens.", isBackup: false };
        }
        if (keys.has("date") || keys.has("data") || keys.has("typeid") || keys.has("recurrence")) {
          return { format: "json", module: "calendar", subtab: null, confidence: "high", reason: "JSON com campos de data/recorrência identificado como Calendário.", isBackup: false };
        }
        if (keys.has("phone") || keys.has("telefone") || keys.has("categoryid") || keys.has("contactperson")) {
          return { format: "json", module: "suppliers", subtab: null, confidence: "high", reason: "JSON com campos de contato/telefone identificado como Fornecedores.", isBackup: false };
        }
        if (keys.has("quantity") || keys.has("quantidade") || keys.has("section") || keys.has("subaba")) {
          const sec = arr[0].section ? inferSubtabFromHint(String(arr[0].section)) : null;
          return { format: "json", module: "materials", subtab: sec ?? "materiais", confidence: "medium", reason: "JSON com campos de estoque identificado como Materiais.", isBackup: false };
        }
      }
    } catch {
      /* cai para texto */
    }
  }

  // Análise de texto / CSV / TSV
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const first = lines[0] ?? "";
  const sep = detectDelimiter(text);
  const cols = first.split(sep).map(norm);
  const headerJoined = cols.join(" ");

  // 1. Verifica cabeçalhos explícitos
  const hasPlateHeader = cols.some((c) => c === "placa" || c === "plate");
  const hasModelHeader = cols.some((c) => c === "modelo" || c === "model" || c === "motorista" || c === "driver");
  if (hasPlateHeader && hasModelHeader) {
    return { format, module: "materials", subtab: "plotagens", confidence: "high", reason: "Cabeçalho com placa e modelo identificado como Plotagens.", isBackup: false };
  }

  const hasSupplierHeader =
    cols.some((c) => c === "telefone" || c === "phone" || c === "whatsapp" || c === "contato" || c === "cidade" || c === "tags" || c === "favorito");
  const hasQtyHeader = cols.some((c) => c === "quantidade" || c === "qtd" || c === "quantity" || c === "saldo" || c === "localizacao" || c === "subaba" || c === "secao");

  if (hasSupplierHeader && !hasQtyHeader) {
    return { format, module: "suppliers", subtab: null, confidence: "high", reason: "Colunas de contato/cidade/telefone identificadas como Fornecedores.", isBackup: false };
  }

  if (hasQtyHeader) {
    const subHint = inferSubtabFromHint(fileName ?? "") ?? inferSubtabFromHint(headerJoined) ?? "materiais";
    return { format, module: "materials", subtab: subHint, confidence: "high", reason: "Colunas de item/quantidade identificadas como Materiais.", isBackup: false };
  }

  const hasCalendarHeader = cols.some((c) => c === "titulo" || c === "title" || c === "recorrencia" || c === "lojas" || c === "responsaveis") &&
    cols.some((c) => c === "data" || c === "date" || c === "inicio");
  if (hasCalendarHeader) {
    return { format, module: "calendar", subtab: null, confidence: "high", reason: "Cabeçalho com título e data identificado como Calendário.", isBackup: false };
  }

  // 2. Verifica padrão de linhas sem cabeçalho
  // Padrão Calendário: Título;DD/MM ou Cidade;UF;DD/MM
  const dateRegex = /^(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{4}|\d{2}))?$/;
  const isoRegex = /^\d{4}-\d{2}-\d{2}$/;
  let calendarHits = 0;
  let plateHits = 0;
  let phoneHits = 0;
  let numericQtyHits = 0;

  for (const l of lines.slice(0, 10)) {
    const parts = l.split(sep).map((p) => p.trim());
    const last = parts[parts.length - 1] ?? "";
    if (parts.length >= 2 && (dateRegex.test(last) || isoRegex.test(last) || isoRegex.test(parts[1] ?? ""))) {
      calendarHits++;
    }
    if (/^[A-Z]{3}-?\d[A-Z0-9]\d{2}$/i.test(parts[0] ?? "")) {
      plateHits++;
    }
    if (parts.some((p) => /\(\d{2}\)\s*\d{4,5}-?\d{4}|\+\d{2}\s*\d{2}/.test(p))) {
      phoneHits++;
    }
    if (parts.length >= 2 && /^\d+$/.test(parts[1] ?? "")) {
      numericQtyHits++;
    }
  }

  if (plateHits > 0) {
    return { format, module: "materials", subtab: "plotagens", confidence: "medium", reason: "Padrão de placa veicular detectado (Plotagens).", isBackup: false };
  }
  if (calendarHits > 0) {
    return { format, module: "calendar", subtab: null, confidence: "high", reason: "Formato Título;DD/MM detectado (Calendário).", isBackup: false };
  }
  if (phoneHits > 0) {
    return { format, module: "suppliers", subtab: null, confidence: "medium", reason: "Telefones detectados nas linhas (Fornecedores).", isBackup: false };
  }
  if (numericQtyHits > 0) {
    return { format, module: "materials", subtab: inferSubtabFromHint(fileName ?? "") ?? "materiais", confidence: "medium", reason: "Padrão item;quantidade detectado (Materiais).", isBackup: false };
  }

  // Fallback pelo nome do arquivo
  const fileSub = inferSubtabFromHint(fileName ?? "");
  if (fileSub) {
    return { format, module: "materials", subtab: fileSub, confidence: "low", reason: "Sugerido pelo nome do arquivo.", isBackup: false };
  }

  return {
    format,
    module: "calendar",
    subtab: null,
    confidence: "low",
    reason: "Formato genérico; confirme o destino antes de importar.",
    isBackup: false,
  };
}
