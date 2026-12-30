import { api, type ActivityType, type MaterialSummary, type VehicleSummary } from "../../api";
import { SECTIONS, sectionByKey, type SectionKey } from "../../lib";
import { loadSuppliers, saveSuppliers, SEED, type Supplier, type SupplierCategory, type SuppliersPayload } from "../../suppliers";
import type { ExportDataset } from "./exporters";
import type { ExistingSnapshot } from "./parsers";
import type { ExportScope, ImportExecutionResult, ImportMode, ImportPreview, IoModule, MaterialSubtab } from "./types";

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const INVENTORY_SECTIONS: SectionKey[] = SECTIONS.map((s) => s.key);

function safeLoadSuppliers(): SuppliersPayload {
  try {
    return loadSuppliers();
  } catch {
    return SEED;
  }
}

/** Busca os dados existentes de um módulo para prévia e detecção de duplicatas. */
export async function fetchExistingSnapshot(module: IoModule, subtab?: MaterialSubtab): Promise<ExistingSnapshot> {
  if (module === "calendar") {
    const [activities, activityTypes] = await Promise.all([
      api.listActivities("1900-01-01", "2100-12-31"),
      api.listTypes(),
    ]);
    return { activities, activityTypes };
  }
  if (module === "suppliers") {
    return { suppliers: safeLoadSuppliers() };
  }
  if (subtab === "plotagens") {
    const vehicles = await api.listVehicles();
    return { vehicles };
  }
  const sectionsToFetch = subtab ? [subtab as SectionKey] : INVENTORY_SECTIONS;
  const results = await Promise.all(sectionsToFetch.map((s) => api.listMaterials(s)));
  const materialsBySection: Partial<Record<SectionKey, MaterialSummary[]>> = {};
  sectionsToFetch.forEach((s, idx) => {
    materialsBySection[s] = results[idx];
  });
  return { materialsBySection };
}

/** Busca o conjunto completo de dados para exportação conforme o escopo escolhido. */
export async function fetchExportDataset(scope: ExportScope, subtab: MaterialSubtab | "all"): Promise<ExportDataset> {
  const dataset: ExportDataset = {};

  const tasks: Promise<void>[] = [];

  if (scope === "all" || scope === "calendar") {
    tasks.push(
      Promise.all([api.listTypes(), api.calendarStores(), api.listActivities("1900-01-01", "2100-12-31")]).then(
        ([types, stores, activities]) => {
          dataset.calendar = { types, stores, activities };
        },
      ),
    );
  }

  if (scope === "all" || scope === "materials") {
    const fetchAllSubs = scope === "all" || subtab === "all";
    const secKeys: SectionKey[] = fetchAllSubs
      ? INVENTORY_SECTIONS
      : subtab === "plotagens"
        ? []
        : [subtab as SectionKey];
    const fetchVehicles = fetchAllSubs || subtab === "plotagens";

    tasks.push(
      Promise.all([
        Promise.all(secKeys.map((s) => api.listMaterials(s))),
        fetchVehicles ? api.listVehicles() : Promise.resolve(undefined),
      ]).then(([secLists, vehicles]) => {
        const sections: Partial<Record<SectionKey, MaterialSummary[]>> = {};
        secKeys.forEach((s, i) => {
          sections[s] = secLists[i];
        });
        dataset.materials = {
          sections,
          ...(vehicles ? { vehicles } : {}),
        };
      }),
    );
  }

  if (scope === "all" || scope === "suppliers") {
    dataset.suppliers = safeLoadSuppliers();
  }

  await Promise.all(tasks);
  return dataset;
}

/** Filtra no cliente um ExportDataset completo conforme o escopo e a subaba escolhidos. */
export function filterExportDataset(
  fullDataset: ExportDataset,
  scope: ExportScope,
  subtab: MaterialSubtab | "all",
): ExportDataset {
  if (scope === "all") return fullDataset;
  if (scope === "calendar") return { calendar: fullDataset.calendar };
  if (scope === "suppliers") return { suppliers: fullDataset.suppliers };
  if (subtab === "all") return { materials: fullDataset.materials };
  if (subtab === "plotagens") {
    return {
      materials: {
        sections: {},
        ...(fullDataset.materials?.vehicles ? { vehicles: fullDataset.materials.vehicles } : {}),
      },
    };
  }
  const secKey = subtab as SectionKey;
  return {
    materials: {
      sections: {
        [secKey]: fullDataset.materials?.sections?.[secKey] ?? [],
      },
    },
  };
}

/** Executa a importação nos endpoints reais (ou adapter localStorage para Fornecedores). */
export async function executeImport(params: {
  preview: ImportPreview;
  mode: ImportMode;
  rawText: string;
  calendarOpts?: {
    typeId: number | "";
    repeatYearly: boolean;
    stores: string[];
    responsibles: string[];
  };
}): Promise<ImportExecutionResult> {
  const { preview, mode, rawText, calendarOpts } = params;
  const result: ImportExecutionResult = { added: 0, updated: 0, skipped: 0, removed: 0, errors: [] };

  /* ==================== CALENDÁRIO ==================== */
  if (preview.module === "calendar") {
    // Fluxo clássico de lista (Título;DD/MM): usa endpoint em lote dedicado quando em modo mesclar
    if (preview.isClassicCalendarText && mode === "merge") {
      if (!calendarOpts?.typeId) {
        throw new Error("Escolha o tipo de atividade para importar a lista.");
      }
      const r = await api.importActivities({
        typeId: Number(calendarOpts.typeId),
        text: rawText,
        repeatYearly: calendarOpts.repeatYearly,
        stores: calendarOpts.stores,
        responsibles: calendarOpts.responsibles,
      });
      result.added = r.added;
      result.skipped = r.skipped;
      if (r.invalid?.length) {
        result.errors.push(`${r.invalid.length} linha(s) ignorada(s) pelo servidor.`);
      }
      window.dispatchEvent(new Event("calendar:refresh"));
      return result;
    }

    const [existingActs, existingTypes] = await Promise.all([
      api.listActivities("1900-01-01", "2100-12-31"),
      api.listTypes(),
    ]);

    if (mode === "replace") {
      for (const act of existingActs) {
        await api.deleteActivity(act.id);
        result.removed++;
      }
    }

    // Mapeia tipos por nome para resolver backups/CSVs
    const typesByName = new Map<string, ActivityType>(existingTypes.map((t) => [norm(t.name), t]));
    const ensureTypeId = async (typeName?: string, backupTypeId?: number): Promise<number> => {
      if (calendarOpts?.typeId) return Number(calendarOpts.typeId);
      if (typeName) {
        const hit = typesByName.get(norm(typeName));
        if (hit) return hit.id;
        const fromBackup = preview.calendarTypes?.find((t) => norm(t.name) === norm(typeName));
        const created = await api.createType({ name: typeName, color: fromBackup?.color ?? "#3b82f6" });
        typesByName.set(norm(created.name), created);
        return created.id;
      }
      if (backupTypeId && existingTypes.some((t) => t.id === backupTypeId)) return backupTypeId;
      if (existingTypes[0]) return existingTypes[0].id;
      const fallback = await api.createType({ name: "Geral", color: "#3b82f6" });
      return fallback.id;
    };

    const currentActs = mode === "replace" ? [] : existingActs;
    const fullKeys = new Set(currentActs.map((a) => `${a.title.toLowerCase()}|${a.date}`));
    const yearlyKeys = new Set(currentActs.filter((a) => a.recurrence === "yearly").map((a) => `${a.title.toLowerCase()}|${a.date.slice(5)}`));

    for (const row of preview.calendarRows ?? []) {
      const key = `${row.title.toLowerCase()}|${row.date}`;
      const mdKey = `${row.title.toLowerCase()}|${row.date.slice(5)}`;
      const dup =
        row.recurrence === "yearly" ? yearlyKeys.has(mdKey) || fullKeys.has(key) : fullKeys.has(key) || yearlyKeys.has(mdKey);

      if (dup && mode === "merge") {
        result.skipped++;
        continue;
      }

      try {
        const typeId = await ensureTypeId(row.typeName, row.typeId);
        await api.createActivity({
          title: row.title,
          typeId,
          date: row.date,
          endDate: row.endDate,
          recurrence: row.recurrence,
          repeatUntil: row.repeatUntil,
          stores: row.stores,
          responsibles: row.responsibles,
          notes: row.notes,
        });
        fullKeys.add(key);
        if (row.recurrence === "yearly") yearlyKeys.add(mdKey);
        result.added++;
      } catch (e) {
        result.errors.push(`Linha ${row.line} (${row.title}): ${(e as Error).message}`);
      }
    }

    window.dispatchEvent(new Event("calendar:refresh"));
    return result;
  }

  /* ==================== MATERIAIS: PLOTAGENS ==================== */
  if (preview.module === "materials" && preview.subtab === "plotagens") {
    const existingVehicles: VehicleSummary[] = await api.listVehicles();
    if (mode === "replace") {
      for (const v of existingVehicles) {
        await api.deleteVehicle(v.id);
        result.removed++;
      }
    }

    const byPlate = new Map((mode === "replace" ? [] : existingVehicles).map((v) => [v.plate.toUpperCase(), v]));
    const seen = new Set<string>();

    for (const row of preview.vehicleRows ?? []) {
      const plate = row.input.plate.toUpperCase();
      if (seen.has(plate)) {
        result.skipped++;
        continue;
      }
      seen.add(plate);
      const existing = byPlate.get(plate);
      try {
        if (existing && mode === "merge") {
          await api.updateVehicle(existing.id, row.input);
          result.updated++;
        } else {
          await api.createVehicle(row.input);
          result.added++;
        }
      } catch (e) {
        result.errors.push(`Linha ${row.line} (${plate}): ${(e as Error).message}`);
      }
    }

    window.dispatchEvent(new Event("inventory:refresh"));
    return result;
  }

  /* ==================== MATERIAIS: 6 SEÇÕES DE INVENTÁRIO ==================== */
  if (preview.module === "materials") {
    const rows = preview.materialRows ?? [];
    const affectedSections = Array.from(new Set(rows.map((r) => r.subtab)));
    if (affectedSections.length === 0 && preview.subtab && preview.subtab !== "plotagens") {
      affectedSections.push(preview.subtab as SectionKey);
    }

    const existingBySec = new Map<SectionKey, MaterialSummary[]>();
    await Promise.all(
      affectedSections.map(async (sec) => {
        existingBySec.set(sec, await api.listMaterials(sec));
      }),
    );

    if (mode === "replace") {
      for (const sec of affectedSections) {
        for (const m of existingBySec.get(sec) ?? []) {
          await api.deleteMaterial(m.id);
          result.removed++;
        }
        existingBySec.set(sec, []);
      }
    }

    const seen = new Set<string>();
    for (const row of rows) {
      const key = `${row.subtab}:${norm(row.input.name)}`;
      if (seen.has(key)) {
        result.skipped++;
        continue;
      }
      seen.add(key);

      const list = existingBySec.get(row.subtab) ?? [];
      const existing = list.find((m) => norm(m.name) === norm(row.input.name));

      try {
        if (existing && mode === "merge") {
          await api.updateMaterial(existing.id, row.input);
          const cfg = sectionByKey(row.subtab);
          // Em seções com movimentação, PATCH ignora quantity; ajustamos via movimentação se houver diferença.
          if (cfg.movements && row.input.quantity !== existing.quantity) {
            const diff = row.input.quantity - existing.quantity;
            await api.createMovement(existing.id, {
              type: diff > 0 ? "entrada" : "saida",
              quantity: Math.abs(diff),
              person: "Importação",
              notes: "Ajuste por importação em lote",
            });
          }
          result.updated++;
        } else {
          await api.createMaterial(row.input);
          result.added++;
        }
      } catch (e) {
        result.errors.push(`Linha ${row.line} (${row.input.name}): ${(e as Error).message}`);
      }
    }

    window.dispatchEvent(new Event("inventory:refresh"));
    return result;
  }

  /* ==================== FORNECEDORES (localStorage adapter) ==================== */
  const current = safeLoadSuppliers();
  const baseCategories: SupplierCategory[] = [...current.supplierCategories];
  const catByName = new Map(baseCategories.map((c) => [norm(c.name), c]));

  // Incorpora categorias vindas de backup JSON
  for (const c of preview.supplierCategories ?? []) {
    if (!baseCategories.some((x) => x.id === c.id) && !catByName.has(norm(c.name))) {
      baseCategories.push(c);
      catByName.set(norm(c.name), c);
    }
  }

  const nextSuppliers: Supplier[] = mode === "replace" ? [] : [...current.suppliers];
  if (mode === "replace") {
    result.removed = current.suppliers.length;
  }

  const seenNames = new Set<string>();
  const palette = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#06b6d4"];

  for (const row of preview.supplierRows ?? []) {
    const key = norm(row.supplier.name);
    if (seenNames.has(key)) {
      result.skipped++;
      continue;
    }
    seenNames.add(key);

    let categoryId = row.supplier.categoryId;
    if (!categoryId && row.categoryName) {
      const existingCat = catByName.get(norm(row.categoryName));
      if (existingCat) {
        categoryId = existingCat.id;
      } else {
        const newCat: SupplierCategory = {
          id: `cat-${norm(row.categoryName).replace(/[^a-z0-9]+/g, "-")}`,
          name: row.categoryName,
          color: palette[baseCategories.length % palette.length],
        };
        baseCategories.push(newCat);
        catByName.set(norm(newCat.name), newCat);
        categoryId = newCat.id;
      }
    }

    const normalizedSupplier: Supplier = { ...row.supplier, categoryId };
    const idx = nextSuppliers.findIndex((s) => s.id === normalizedSupplier.id || norm(s.name) === key);

    if (idx >= 0 && mode === "merge") {
      nextSuppliers[idx] = { ...nextSuppliers[idx], ...normalizedSupplier, id: nextSuppliers[idx].id };
      result.updated++;
    } else {
      nextSuppliers.push(normalizedSupplier);
      result.added++;
    }
  }

  saveSuppliers({ supplierCategories: baseCategories, suppliers: nextSuppliers });
  window.dispatchEvent(new Event("suppliers:refresh"));
  return result;
}
