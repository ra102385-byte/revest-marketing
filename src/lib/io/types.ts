import type { Activity, ActivityType, MaterialInput, MaterialSummary, VehicleInput, VehicleSummary } from "../../api";
import type { SectionKey } from "../../lib";
import type { Supplier, SupplierCategory, SuppliersPayload } from "../../suppliers";

/** Módulos suportados pelo Importador/Exportador Universal. */
export type IoModule = "calendar" | "materials" | "suppliers";

/** Destino selecionado pelo usuário no Importador (inclui detecção automática). */
export type ImportTarget = "auto" | IoModule;

/** Subabas de Materiais (as 6 seções de inventário + Plotagens). */
export type MaterialSubtab = SectionKey | "plotagens";

/** Escopo de exportação. */
export type ExportScope = "all" | "calendar" | "materials" | "suppliers";

/** Formatos de arquivo/texto suportados. */
export type IoFormat = "json" | "csv" | "tsv" | "text";

/** Modo de gravação na importação. */
export type ImportMode = "merge" | "replace";

export const MATERIAL_SUBTABS: { key: MaterialSubtab; label: string }[] = [
  { key: "brindes", label: "Brindes" },
  { key: "comunicacao_visual", label: "Comunicação visual" },
  { key: "consumiveis", label: "Consumíveis" },
  { key: "estruturas", label: "Estruturas" },
  { key: "ferramentas", label: "Ferramentas" },
  { key: "materiais", label: "Materiais de MKT" },
  { key: "plotagens", label: "Plotagens" },
];

export const subtabLabel = (key: MaterialSubtab): string =>
  MATERIAL_SUBTABS.find((s) => s.key === key)?.label ?? key;

/** Estrutura do backup JSON versionado gerado pelo sistema (round-trip completo). */
export type RevestBackupV1 = {
  app: "revest-marketing";
  version: 1;
  exportedAt: string;
  scope: ExportScope;
  subtab?: MaterialSubtab | "all";
  data: {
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
};

/** Resultado da detecção automática de formato e módulo/subaba. */
export type DetectionResult = {
  format: IoFormat;
  module: IoModule | null;
  subtab: MaterialSubtab | null;
  confidence: "high" | "medium" | "low";
  reason: string;
  isBackup: boolean;
  /** Quando for backup JSON com múltiplos módulos. */
  backupModules?: IoModule[];
};

/** Item de atividade normalizado para prévia e importação estruturada. */
export type ParsedCalendarRow = {
  line: number;
  title: string;
  date: string; // YYYY-MM-DD
  endDate: string | null;
  recurrence: Activity["recurrence"];
  repeatUntil: string | null;
  typeId?: number;
  typeName?: string;
  stores: string[];
  responsibles: string[];
  notes: string;
  rawLine?: string;
};

/** Item de material normalizado para prévia e importação. */
export type ParsedMaterialRow = {
  line: number;
  subtab: SectionKey;
  input: MaterialInput;
};

/** Item de veículo (Plotagens) normalizado para prévia e importação. */
export type ParsedVehicleRow = {
  line: number;
  input: VehicleInput;
};

/** Item de fornecedor normalizado para prévia e importação. */
export type ParsedSupplierRow = {
  line: number;
  supplier: Supplier;
  categoryName?: string;
};

export type RowIssue = {
  line: number;
  severity: "error" | "warning";
  message: string;
  raw?: string;
};

export type ImportPreview = {
  module: IoModule;
  subtab?: MaterialSubtab;
  format: IoFormat;
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  updateCount: number;
  newCount: number;
  issues: RowIssue[];
  /** Amostra das primeiras linhas válidas para conferência visual. */
  sample: { label: string; detail: string; status: "novo" | "duplicado" | "atualizar" }[];
  calendarRows?: ParsedCalendarRow[];
  calendarTypes?: ActivityType[];
  materialRows?: ParsedMaterialRow[];
  vehicleRows?: ParsedVehicleRow[];
  supplierRows?: ParsedSupplierRow[];
  supplierCategories?: SupplierCategory[];
  /** Se o texto veio no formato clássico de lista do Calendário (Título;DD/MM). */
  isClassicCalendarText?: boolean;
};

export type ImportExecutionResult = {
  added: number;
  updated: number;
  skipped: number;
  removed: number;
  errors: string[];
};
