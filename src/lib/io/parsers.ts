import type { Activity, ActivityType, MaterialSummary, VehicleSummary } from "../../api";
import { ALL_CATEGORIES, MATERIAL_CONDITIONS, sectionByKey, type MaterialCategory, type MaterialCondition, type SectionKey } from "../../lib";
import type { Supplier, SupplierCategory, SuppliersPayload } from "../../suppliers";
import { detectDelimiter, inferSubtabFromHint, isRevestBackup, stripBom } from "./detectType";
import type {
  ImportPreview,
  IoFormat,
  IoModule,
  MaterialSubtab,
  ParsedCalendarRow,
  ParsedMaterialRow,
  ParsedSupplierRow,
  ParsedVehicleRow,
  RowIssue,
} from "./types";

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const VALID_RECURRENCES = new Set(["none", "daily", "weekdays", "weekly", "biweekly", "monthly", "yearly"]);

/** Faz parse de CSV/TSV respeitando aspas duplas e quebras de linha internas. */
export function parseDelimitedRows(raw: string, delimiter: string): string[][] {
  const text = stripBom(raw);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

/** Converte DD/MM[/AAAA] ou AAAA-MM-DD para ISO (AAAA-MM-DD). */
function parseFlexibleDate(val: string, defaultYear: number): { iso: string; hasYear: boolean } | null {
  const v = val.trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(`${v}T12:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
    return { iso: v, hasYear: true };
  }
  const m = v.match(/^(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{4}|\d{2}))?$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : defaultYear;
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return null;
  return { iso, hasYear: Boolean(m[3]) };
}

function normalizeCategory(raw: string): MaterialCategory {
  const n = norm(raw);
  const found = ALL_CATEGORIES.find((c) => c.value === n || norm(c.label) === n);
  return found ? found.value : "outro";
}

function normalizeCondition(raw: string): MaterialCondition {
  const n = norm(raw);
  const found = MATERIAL_CONDITIONS.find((c) => c.value === n || norm(c.label) === n);
  return found ? found.value : "bom";
}

function parseBool(raw: unknown): boolean {
  if (typeof raw === "boolean") return raw;
  const n = norm(String(raw ?? ""));
  return n === "sim" || n === "true" || n === "1" || n === "yes" || n === "s";
}

function splitList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  if (typeof raw !== "string") return [];
  return raw
    .split(/[|,]/g)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Mapeia linha de cabeçalho para índices por aliases normalizados. */
function buildColMap(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  headers.forEach((h, i) => {
    map[norm(h)] = i;
  });
  return map;
}

function pick(row: string[], colMap: Record<string, number>, aliases: string[]): string {
  for (const a of aliases) {
    const idx = colMap[norm(a)];
    if (idx !== undefined && row[idx] !== undefined) return row[idx].trim();
  }
  return "";
}

export type ExistingSnapshot = {
  activities?: Activity[];
  activityTypes?: ActivityType[];
  materialsBySection?: Partial<Record<SectionKey, MaterialSummary[]>>;
  vehicles?: VehicleSummary[];
  suppliers?: SuppliersPayload;
};

export type CalendarParseOptions = {
  typeId?: number | "";
  typeName?: string;
  isBirthday?: boolean;
  repeatYearly: boolean;
  stores: string[];
  responsibles: string[];
};

/** Analisa a entrada e gera a prévia completa com validação e detecção de duplicatas. */
export function buildImportPreview(params: {
  rawText: string;
  format: IoFormat;
  module: IoModule;
  subtab?: MaterialSubtab;
  calendarOpts?: CalendarParseOptions;
  existing: ExistingSnapshot;
}): ImportPreview {
  const { rawText, format, module, subtab = "materiais", calendarOpts, existing } = params;
  const text = stripBom(rawText).trim();
  const issues: RowIssue[] = [];

  if (!text) {
    return { module, subtab, format, totalRows: 0, validCount: 0, duplicateCount: 0, updateCount: 0, newCount: 0, issues: [], sample: [] };
  }

  /* ==================== CALENDÁRIO ==================== */
  if (module === "calendar") {
    const existingActs = existing.activities ?? [];
    const thisYear = new Date().getFullYear();
    const fullKeys = new Set(existingActs.map((a) => `${a.title.toLowerCase()}|${a.date}`));
    const yearlyKeys = new Set(existingActs.filter((a) => a.recurrence === "yearly").map((a) => `${a.title.toLowerCase()}|${a.date.slice(5)}`));

    const rows: ParsedCalendarRow[] = [];
    let calendarTypes: ActivityType[] | undefined;

    if (format === "json") {
      try {
        const parsed = JSON.parse(text);
        let items: any[] = [];
        if (isRevestBackup(parsed) && parsed.data.calendar) {
          items = parsed.data.calendar.activities ?? [];
          calendarTypes = parsed.data.calendar.types;
        } else if (Array.isArray(parsed)) {
          items = parsed;
        } else if (Array.isArray(parsed?.activities)) {
          items = parsed.activities;
          calendarTypes = parsed.types;
        } else {
          issues.push({ line: 1, severity: "error", message: "JSON não contém atividades de calendário." });
        }

        items.forEach((item, idx) => {
          const line = idx + 1;
          const title = String(item.title ?? item.titulo ?? "").trim();
          const rawDate = String(item.date ?? item.data ?? "").trim();
          const parsedDate = parseFlexibleDate(rawDate, thisYear);
          if (!title || !parsedDate) {
            issues.push({ line, severity: "error", message: "Título ou data inválida." });
            return;
          }
          const rec = VALID_RECURRENCES.has(String(item.recurrence ?? "none")) ? (item.recurrence as Activity["recurrence"]) : "none";
          const endParsed = item.endDate || item.dataFim ? parseFlexibleDate(String(item.endDate ?? item.dataFim), thisYear) : null;
          const untilParsed = item.repeatUntil ? parseFlexibleDate(String(item.repeatUntil), thisYear) : null;
          const typeName = calendarTypes?.find((t) => t.id === item.typeId)?.name ?? item.typeName;
          rows.push({
            line,
            title: title.slice(0, 200),
            date: parsedDate.iso,
            endDate: endParsed?.iso ?? null,
            recurrence: rec,
            repeatUntil: untilParsed?.iso ?? null,
            typeId: typeof item.typeId === "number" ? item.typeId : undefined,
            typeName,
            stores: splitList(item.stores ?? item.lojas),
            responsibles: splitList(item.responsibles ?? item.responsaveis),
            notes: String(item.notes ?? item.notas ?? ""),
          });
        });
      } catch {
        issues.push({ line: 1, severity: "error", message: "JSON inválido. Verifique a sintaxe do arquivo." });
      }
    } else {
      const sep = format === "tsv" ? "\t" : detectDelimiter(text);
      const table = parseDelimitedRows(text, sep);
      const firstNorm = (table[0] ?? []).map(norm);
      const hasHeader =
        firstNorm.some((c) => c === "titulo" || c === "title") &&
        firstNorm.some((c) => c === "data" || c === "date" || c === "inicio");

      if (hasHeader) {
        const colMap = buildColMap(table[0]);
        for (let i = 1; i < table.length; i++) {
          const r = table[i];
          const line = i + 1;
          const title = pick(r, colMap, ["titulo", "title", "atividade"]);
          const dateRaw = pick(r, colMap, ["data", "date", "inicio"]);
          const repeat = calendarOpts?.repeatYearly ?? false;
          const parsedDate = parseFlexibleDate(dateRaw, repeat ? 2000 : thisYear);
          if (!title || !parsedDate) {
            issues.push({ line, severity: "error", message: "Título ou data inválida.", raw: r.join(sep) });
            continue;
          }
          const recRaw = norm(pick(r, colMap, ["recorrencia", "recurrence", "repeticao"]));
          const rec: Activity["recurrence"] = VALID_RECURRENCES.has(recRaw)
            ? (recRaw as Activity["recurrence"])
            : repeat
              ? "yearly"
              : "none";
          const endRaw = pick(r, colMap, ["data_fim", "data fim", "enddate", "fim"]);
          const endParsed = endRaw ? parseFlexibleDate(endRaw, thisYear) : null;
          const typeName = pick(r, colMap, ["tipo", "type"]);
          const stores = splitList(pick(r, colMap, ["lojas", "stores"]));
          const responsibles = splitList(pick(r, colMap, ["responsaveis", "responsibles"]));
          rows.push({
            line,
            title: title.slice(0, 200),
            date: parsedDate.iso,
            endDate: endParsed?.iso ?? null,
            recurrence: rec,
            repeatUntil: null,
            typeName: typeName || undefined,
            stores: stores.length ? stores : calendarOpts?.stores ?? [],
            responsibles: responsibles.length ? responsibles : calendarOpts?.responsibles ?? [],
            notes: pick(r, colMap, ["notas", "notes", "observacoes"]),
          });
        }
      } else {
        // Formato clássico: Título;DD/MM[/AAAA] ou Cidade;UF;DD/MM
        const lines = text.split(/\r?\n/);
        const repeat = calendarOpts?.repeatYearly ?? true;
        const isBirthday = calendarOpts?.isBirthday ?? false;
        lines.forEach((raw, idx) => {
          const lineStr = raw.trim();
          if (!lineStr) return;
          const lineNum = idx + 1;
          const lineSep = lineStr.includes("\t") ? "\t" : lineStr.includes(";") ? ";" : ",";
          const parts = lineStr.split(lineSep).map((p) => p.trim()).filter((p, i, a) => p || i === a.length - 1);
          if (parts.length < 2) {
            issues.push({ line: lineNum, severity: "error", message: "Use Título;DD/MM ou Cidade;UF;DD/MM.", raw: lineStr });
            return;
          }
          const datePart = parts[parts.length - 1];
          const cols = parts.slice(0, -1).filter(Boolean);
          const parsedDate = parseFlexibleDate(datePart, repeat ? 2000 : thisYear);
          if (!parsedDate || !cols.length) {
            issues.push({ line: lineNum, severity: "error", message: "Data inválida ou título ausente.", raw: lineStr });
            return;
          }
          const title = isBirthday
            ? `Aniversário de ${cols[0].replace(/^Anivers[áa]rio de\s+/i, "")}`
            : cols.slice(0, 2).join(" - ");
          rows.push({
            line: lineNum,
            title: title.slice(0, 200),
            date: parsedDate.iso,
            endDate: null,
            recurrence: repeat ? "yearly" : "none",
            repeatUntil: null,
            stores: calendarOpts?.stores ?? [],
            responsibles: calendarOpts?.responsibles ?? [],
            notes: "",
            rawLine: lineStr,
          });
        });

        return summarizeCalendar(rows, issues, fullKeys, yearlyKeys, format, true, calendarTypes);
      }
    }

    return summarizeCalendar(rows, issues, fullKeys, yearlyKeys, format, false, calendarTypes);
  }

  /* ==================== MATERIAIS: PLOTAGENS ==================== */
  if (module === "materials" && subtab === "plotagens") {
    const existingVehicles = existing.vehicles ?? [];
    const byPlate = new Map(existingVehicles.map((v) => [v.plate.toUpperCase(), v]));
    const rows: ParsedVehicleRow[] = [];

    if (format === "json") {
      try {
        const parsed = JSON.parse(text);
        const items: any[] = isRevestBackup(parsed)
          ? parsed.data.materials?.vehicles ?? []
          : Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.vehicles)
              ? parsed.vehicles
              : [];
        items.forEach((item, idx) => {
          const line = idx + 1;
          const plate = String(item.plate ?? item.placa ?? "").trim().toUpperCase();
          const model = String(item.model ?? item.modelo ?? "").trim();
          if (!plate || !model) {
            issues.push({ line, severity: "error", message: "Placa e modelo são obrigatórios." });
            return;
          }
          rows.push({
            line,
            input: {
              plate,
              model,
              unit: String(item.unit ?? item.unidade ?? "").trim(),
              driver: String(item.driver ?? item.motorista ?? "").trim(),
              notes: String(item.notes ?? item.observacoes ?? "").trim(),
            },
          });
        });
      } catch {
        issues.push({ line: 1, severity: "error", message: "JSON inválido." });
      }
    } else {
      const sep = format === "tsv" ? "\t" : detectDelimiter(text);
      const table = parseDelimitedRows(text, sep);
      const firstNorm = (table[0] ?? []).map(norm);
      const hasHeader = firstNorm.some((c) => c === "placa" || c === "plate" || c === "modelo" || c === "model");
      const colMap = hasHeader ? buildColMap(table[0]) : null;
      const start = hasHeader ? 1 : 0;

      for (let i = start; i < table.length; i++) {
        const r = table[i];
        const line = i + 1;
        const plate = (colMap ? pick(r, colMap, ["placa", "plate"]) : r[0] ?? "").trim().toUpperCase();
        const model = (colMap ? pick(r, colMap, ["modelo", "model"]) : r[1] ?? "").trim();
        if (!plate || !model) {
          issues.push({ line, severity: "error", message: "Placa e modelo são obrigatórios.", raw: r.join(sep) });
          continue;
        }
        rows.push({
          line,
          input: {
            plate,
            model,
            unit: colMap ? pick(r, colMap, ["unidade", "unit", "loja"]) : (r[2] ?? "").trim(),
            driver: colMap ? pick(r, colMap, ["motorista", "driver", "condutor"]) : (r[3] ?? "").trim(),
            notes: colMap ? pick(r, colMap, ["observacoes", "notas", "notes"]) : (r[4] ?? "").trim(),
          },
        });
      }
    }

    const seen = new Set<string>();
    let duplicateCount = 0;
    let updateCount = 0;
    let newCount = 0;
    const sample: ImportPreview["sample"] = [];

    for (const row of rows) {
      const key = row.input.plate.toUpperCase();
      if (seen.has(key)) {
        duplicateCount++;
        issues.push({ line: row.line, severity: "warning", message: `Placa ${key} repetida no arquivo.` });
        continue;
      }
      seen.add(key);
      const exists = byPlate.has(key);
      if (exists) updateCount++;
      else newCount++;
      if (sample.length < 6) {
        sample.push({
          label: `${row.input.plate} — ${row.input.model}`,
          detail: [row.input.unit, row.input.driver].filter(Boolean).join(" · ") || "Sem unidade/motorista",
          status: exists ? "atualizar" : "novo",
        });
      }
    }

    return {
      module: "materials",
      subtab: "plotagens",
      format,
      totalRows: rows.length + issues.filter((i) => i.severity === "error").length,
      validCount: rows.length,
      duplicateCount,
      updateCount,
      newCount,
      issues,
      sample,
      vehicleRows: rows,
    };
  }

  /* ==================== MATERIAIS: 6 SEÇÕES DE INVENTÁRIO ==================== */
  if (module === "materials") {
    const defaultSec: SectionKey = subtab === "plotagens" ? "materiais" : subtab;
    const rows: ParsedMaterialRow[] = [];

    if (format === "json") {
      try {
        const parsed = JSON.parse(text);
        if (isRevestBackup(parsed) && parsed.data.materials?.sections) {
          for (const [secKey, list] of Object.entries(parsed.data.materials.sections)) {
            if (!list) continue;
            const targetSec = (subtab && subtab !== "plotagens" && parsed.subtab === "all" ? (secKey as SectionKey) : (secKey as SectionKey));
            list.forEach((item, idx) => {
              const name = String(item.name ?? "").trim();
              if (!name) {
                issues.push({ line: idx + 1, severity: "error", message: "Item sem nome." });
                return;
              }
              rows.push({
                line: idx + 1,
                subtab: targetSec,
                input: {
                  section: targetSec,
                  name,
                  category: normalizeCategory(String(item.category ?? "outro")),
                  condition: normalizeCondition(String(item.condition ?? "bom")),
                  quantity: Math.max(0, Number(item.quantity ?? 0) || 0),
                  location: String(item.location ?? ""),
                  notes: String(item.notes ?? ""),
                  lowStockEnabled: Boolean(item.lowStockEnabled),
                  lowStockLimit: item.lowStockLimit ?? null,
                },
              });
            });
          }
        } else {
          const items: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
          items.forEach((item, idx) => {
            const line = idx + 1;
            const name = String(item.name ?? item.nome ?? item.item ?? "").trim();
            if (!name) {
              issues.push({ line, severity: "error", message: "Nome do item é obrigatório." });
              return;
            }
            const secHint = item.section ? inferSubtabFromHint(String(item.section)) : null;
            const sec: SectionKey = secHint && secHint !== "plotagens" ? secHint : defaultSec;
            rows.push({
              line,
              subtab: sec,
              input: {
                section: sec,
                name,
                category: normalizeCategory(String(item.category ?? item.categoria ?? "outro")),
                condition: normalizeCondition(String(item.condition ?? item.estado ?? "bom")),
                quantity: Math.max(0, Number(item.quantity ?? item.quantidade ?? 1) || 0),
                location: String(item.location ?? item.localizacao ?? ""),
                notes: String(item.notes ?? item.notas ?? ""),
                lowStockEnabled: parseBool(item.lowStockEnabled),
                lowStockLimit: item.lowStockLimit != null ? Number(item.lowStockLimit) : null,
              },
            });
          });
        }
      } catch {
        issues.push({ line: 1, severity: "error", message: "JSON inválido." });
      }
    } else {
      const sep = format === "tsv" ? "\t" : detectDelimiter(text);
      const table = parseDelimitedRows(text, sep);
      const firstNorm = (table[0] ?? []).map(norm);
      const hasHeader = firstNorm.some((c) => ["nome", "name", "item", "material", "quantidade", "qtd", "quantity"].includes(c));
      const colMap = hasHeader ? buildColMap(table[0]) : null;
      const start = hasHeader ? 1 : 0;

      for (let i = start; i < table.length; i++) {
        const r = table[i];
        const line = i + 1;
        const name = (colMap ? pick(r, colMap, ["nome", "name", "item", "material"]) : r[0] ?? "").trim();
        if (!name) {
          issues.push({ line, severity: "error", message: "Nome do item é obrigatório.", raw: r.join(sep) });
          continue;
        }
        const qtyRaw = colMap ? pick(r, colMap, ["quantidade", "qtd", "quantity", "saldo"]) : r[1] ?? "1";
        const qty = qtyRaw === "" ? 1 : Number(qtyRaw);
        if (Number.isNaN(qty) || qty < 0) {
          issues.push({ line, severity: "error", message: `Quantidade inválida: "${qtyRaw}".`, raw: r.join(sep) });
          continue;
        }
        const subRaw = colMap ? pick(r, colMap, ["subaba", "secao", "section", "aba"]) : "";
        const subHint = subRaw ? inferSubtabFromHint(subRaw) : null;
        const sec: SectionKey = subHint && subHint !== "plotagens" ? subHint : defaultSec;
        const catRaw = colMap ? pick(r, colMap, ["categoria", "category", "tipo"]) : r[2] ?? "outro";
        const condRaw = colMap ? pick(r, colMap, ["estado", "condicao", "condition"]) : "bom";
        const locRaw = colMap ? pick(r, colMap, ["localizacao", "local", "location", "unidade"]) : r[3] ?? "";
        const notesRaw = colMap ? pick(r, colMap, ["notas", "notes", "observacoes", "obs"]) : "";
        const limitRaw = colMap ? pick(r, colMap, ["limite_baixo_estoque", "baixo_estoque_limite", "estoque_minimo"]) : "";
        const alertRaw = colMap ? pick(r, colMap, ["alerta_baixo_estoque", "baixo_estoque"]) : "";
        const limitNum = limitRaw !== "" && !Number.isNaN(Number(limitRaw)) ? Math.max(0, Number(limitRaw)) : null;

        rows.push({
          line,
          subtab: sec,
          input: {
            section: sec,
            name,
            category: normalizeCategory(catRaw),
            condition: normalizeCondition(condRaw),
            quantity: Math.floor(qty),
            location: locRaw,
            notes: notesRaw,
            lowStockEnabled: parseBool(alertRaw) || limitNum !== null,
            lowStockLimit: limitNum,
          },
        });
      }
    }

    let updateCount = 0;
    let newCount = 0;
    let duplicateCount = 0;
    const seen = new Set<string>();
    const sample: ImportPreview["sample"] = [];

    for (const row of rows) {
      const list = existing.materialsBySection?.[row.subtab] ?? [];
      const existingNames = new Set(list.map((m) => norm(m.name)));
      const key = `${row.subtab}:${norm(row.input.name)}`;
      if (seen.has(key)) {
        duplicateCount++;
        issues.push({ line: row.line, severity: "warning", message: `Item "${row.input.name}" repetido no arquivo.` });
        continue;
      }
      seen.add(key);
      const exists = existingNames.has(norm(row.input.name));
      if (exists) updateCount++;
      else newCount++;
      if (sample.length < 6) {
        const cfg = sectionByKey(row.subtab);
        sample.push({
          label: row.input.name,
          detail: `${cfg.label} · Qtd: ${row.input.quantity}${row.input.location ? ` · ${row.input.location}` : ""}`,
          status: exists ? "atualizar" : "novo",
        });
      }
    }

    return {
      module: "materials",
      subtab: defaultSec,
      format,
      totalRows: rows.length + issues.filter((i) => i.severity === "error").length,
      validCount: rows.length,
      duplicateCount,
      updateCount,
      newCount,
      issues,
      sample,
      materialRows: rows,
    };
  }

  /* ==================== FORNECEDORES ==================== */
  const existingSup = existing.suppliers ?? { supplierCategories: [], suppliers: [] };
  const catById = new Map(existingSup.supplierCategories.map((c) => [c.id, c]));
  const catByName = new Map(existingSup.supplierCategories.map((c) => [norm(c.name), c]));
  const existingByName = new Map(existingSup.suppliers.map((s) => [norm(s.name), s]));
  const existingById = new Map(existingSup.suppliers.map((s) => [s.id, s]));
  const rows: ParsedSupplierRow[] = [];
  let supplierCategories: SupplierCategory[] | undefined;

  if (format === "json") {
    try {
      const parsed = JSON.parse(text);
      let items: any[] = [];
      if (isRevestBackup(parsed) && parsed.data.suppliers) {
        items = parsed.data.suppliers.suppliers ?? [];
        supplierCategories = parsed.data.suppliers.supplierCategories;
      } else if (Array.isArray(parsed?.suppliers)) {
        items = parsed.suppliers;
        supplierCategories = Array.isArray(parsed.supplierCategories) ? parsed.supplierCategories : undefined;
      } else if (Array.isArray(parsed)) {
        items = parsed;
      } else {
        issues.push({ line: 1, severity: "error", message: "JSON não contém fornecedores." });
      }

      const incomingCatMap = new Map((supplierCategories ?? []).map((c) => [c.id, c]));
      items.forEach((item, idx) => {
        const line = idx + 1;
        const name = String(item.name ?? item.nome ?? "").trim();
        if (!name) {
          issues.push({ line, severity: "error", message: "Nome do fornecedor é obrigatório." });
          return;
        }
        const catId = String(item.categoryId ?? "");
        const catName = String(item.category ?? item.categoria ?? incomingCatMap.get(catId)?.name ?? catById.get(catId)?.name ?? "");
        rows.push({
          line,
          categoryName: catName || undefined,
          supplier: {
            id: String(item.id || crypto.randomUUID()),
            name,
            categoryId: catId || catByName.get(norm(catName))?.id || "",
            tags: splitList(item.tags),
            phone: String(item.phone ?? item.telefone ?? ""),
            whatsapp: item.whatsapp ? String(item.whatsapp) : undefined,
            contactPerson: String(item.contactPerson ?? item.contato ?? ""),
            city: String(item.city ?? item.cidade ?? ""),
            favorite: parseBool(item.favorite ?? item.favorito),
            createdAt: String(item.createdAt || new Date().toLocaleDateString("en-CA")),
          },
        });
      });
    } catch {
      issues.push({ line: 1, severity: "error", message: "JSON inválido." });
    }
  } else {
    const sep = format === "tsv" ? "\t" : detectDelimiter(text);
    const table = parseDelimitedRows(text, sep);
    const firstNorm = (table[0] ?? []).map(norm);
    const hasHeader = firstNorm.some((c) => ["nome", "name", "fornecedor", "telefone", "phone", "cidade", "categoria"].includes(c));
    const colMap = hasHeader ? buildColMap(table[0]) : null;
    const start = hasHeader ? 1 : 0;

    for (let i = start; i < table.length; i++) {
      const r = table[i];
      const line = i + 1;
      const name = (colMap ? pick(r, colMap, ["nome", "name", "fornecedor"]) : r[0] ?? "").trim();
      if (!name) {
        issues.push({ line, severity: "error", message: "Nome do fornecedor é obrigatório.", raw: r.join(sep) });
        continue;
      }
      const catName = colMap ? pick(r, colMap, ["categoria", "category"]) : (r[1] ?? "").trim();
      const city = colMap ? pick(r, colMap, ["cidade", "city"]) : (r[2] ?? "").trim();
      const phone = colMap ? pick(r, colMap, ["telefone", "phone", "fone"]) : (r[3] ?? "").trim();
      const whatsapp = colMap ? pick(r, colMap, ["whatsapp", "zap"]) : "";
      const contactPerson = colMap ? pick(r, colMap, ["contato", "contactperson", "responsavel"]) : (r[4] ?? "").trim();
      const tagsRaw = colMap ? pick(r, colMap, ["tags", "etiquetas"]) : (r[5] ?? "").trim();
      const favRaw = colMap ? pick(r, colMap, ["favorito", "favorite"]) : "";
      const matchedCat = catByName.get(norm(catName));

      rows.push({
        line,
        categoryName: catName || undefined,
        supplier: {
          id: existingByName.get(norm(name))?.id ?? crypto.randomUUID(),
          name,
          categoryId: matchedCat?.id ?? "",
          tags: splitList(tagsRaw),
          phone,
          ...(whatsapp ? { whatsapp } : {}),
          contactPerson,
          city,
          favorite: parseBool(favRaw),
          createdAt: new Date().toLocaleDateString("en-CA"),
        },
      });
    }
  }

  let updateCount = 0;
  let newCount = 0;
  let duplicateCount = 0;
  const seen = new Set<string>();
  const sample: ImportPreview["sample"] = [];

  for (const row of rows) {
    const key = norm(row.supplier.name);
    if (seen.has(key)) {
      duplicateCount++;
      issues.push({ line: row.line, severity: "warning", message: `Fornecedor "${row.supplier.name}" repetido no arquivo.` });
      continue;
    }
    seen.add(key);
    const exists = existingById.has(row.supplier.id) || existingByName.has(key);
    if (exists) updateCount++;
    else newCount++;
    if (sample.length < 6) {
      sample.push({
        label: row.supplier.name,
        detail: [row.categoryName, row.supplier.city, row.supplier.phone].filter(Boolean).join(" · ") || "Sem detalhes",
        status: exists ? "atualizar" : "novo",
      });
    }
  }

  return {
    module: "suppliers",
    format,
    totalRows: rows.length + issues.filter((i) => i.severity === "error").length,
    validCount: rows.length,
    duplicateCount,
    updateCount,
    newCount,
    issues,
    sample,
    supplierRows: rows,
    supplierCategories,
  };
}

function summarizeCalendar(
  rows: ParsedCalendarRow[],
  issues: RowIssue[],
  fullKeys: Set<string>,
  yearlyKeys: Set<string>,
  format: IoFormat,
  isClassicCalendarText: boolean,
  calendarTypes?: ActivityType[],
): ImportPreview {
  let duplicateCount = 0;
  let newCount = 0;
  const seenFull = new Set<string>();
  const sample: ImportPreview["sample"] = [];

  for (const r of rows) {
    const key = `${r.title.toLowerCase()}|${r.date}`;
    const mdKey = `${r.title.toLowerCase()}|${r.date.slice(5)}`;
    const isDupInSystem =
      r.recurrence === "yearly" ? yearlyKeys.has(mdKey) || fullKeys.has(key) : fullKeys.has(key) || yearlyKeys.has(mdKey);
    const isDupInFile = seenFull.has(key);
    seenFull.add(key);

    if (isDupInSystem || isDupInFile) duplicateCount++;
    else newCount++;

    if (sample.length < 6) {
      sample.push({
        label: r.title,
        detail: `${r.date.split("-").reverse().join("/")}${r.recurrence === "yearly" ? " (todo ano)" : ""}`,
        status: isDupInSystem || isDupInFile ? "duplicado" : "novo",
      });
    }
  }

  return {
    module: "calendar",
    format,
    totalRows: rows.length + issues.filter((i) => i.severity === "error").length,
    validCount: rows.length,
    duplicateCount,
    updateCount: 0,
    newCount,
    issues,
    sample,
    calendarRows: rows,
    calendarTypes,
    isClassicCalendarText,
  };
}
