export type Condition = "otimo" | "bom" | "regular" | "danificado" | "sem_plotagem";
export type Angle = "frente" | "traseira" | "lateral_esquerda" | "lateral_direita" | "teto" | "detalhe" | "outro";

export const CONDITIONS: { value: Condition; label: string; hint: string }[] = [
  { value: "otimo", label: "Ótimo", hint: "Sem desgaste visível" },
  { value: "bom", label: "Bom", hint: "Pequenos sinais de uso" },
  { value: "regular", label: "Regular", hint: "Desbotado ou bordas soltando" },
  { value: "danificado", label: "Danificado", hint: "Rasgos, bolhas ou partes faltando" },
  { value: "sem_plotagem", label: "Sem plotagem", hint: "Veículo sem adesivação" },
];

export const ANGLES: { value: Angle; label: string }[] = [
  { value: "frente", label: "Frente" },
  { value: "traseira", label: "Traseira" },
  { value: "lateral_esquerda", label: "Lateral esquerda" },
  { value: "lateral_direita", label: "Lateral direita" },
  { value: "teto", label: "Teto" },
  { value: "detalhe", label: "Detalhe / avaria" },
  { value: "outro", label: "Outro" },
];

export const conditionLabel = (c: string) => CONDITIONS.find((x) => x.value === c)?.label ?? c;
export const angleLabel = (a: string) => ANGLES.find((x) => x.value === a)?.label ?? a;

/** Imagem otimizada pelo Netlify Image CDN. */
export const photoUrl = (id: number, w = 800, h?: number) =>
  `/.netlify/images?url=${encodeURIComponent(`/api/photos/${id}`)}&w=${w}${h ? `&h=${h}&fit=cover` : ""}&fm=webp&q=78`;
export const photoOriginalUrl = (id: number) => `/api/photos/${id}`;

/** Fotos "base" do veículo (cadastro), separadas das fotos de vistoria. */
export const vehiclePhotoUrl = (id: number, w = 800, h?: number) =>
  `/.netlify/images?url=${encodeURIComponent(`/api/vehicle-photos/${id}`)}&w=${w}${h ? `&h=${h}&fit=cover` : ""}&fm=webp&q=78`;
export const vehiclePhotoOriginalUrl = (id: number) => `/api/vehicle-photos/${id}`;

export const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "—";

export const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

export const relativeDays = (iso: string) => {
  const d = daysSince(iso);
  if (d <= 0) return "hoje";
  if (d === 1) return "ontem";
  if (d < 30) return `há ${d} dias`;
  const m = Math.floor(d / 30);
  if (m < 12) return `há ${m} ${m === 1 ? "mês" : "meses"}`;
  const y = Math.floor(d / 365);
  return `há ${y} ${y === 1 ? "ano" : "anos"}`;
};

/** Vistoria padrão com mais de 30 dias é considerada atrasada (Plotagens e Comunicação visual); Materiais de MKT usa 90 dias. */
export const OVERDUE_DAYS = 30;
export type InspectionSectionKey = "comunicacao_visual" | "materiais" | "plotagens";
export type InspectionDaysBySection = Record<InspectionSectionKey, number>;
export const DEFAULT_INSPECTION_DAYS: InspectionDaysBySection = {
  comunicacao_visual: 30,
  materiais: 90,
  plotagens: 30,
};

/**
 * Retorna o prazo em dias para considerar a vistoria atrasada.
 * Aceita a configuração da seção (`SectionConfig`) ou a chave (`"plotagens"` / `SectionKey`) e um mapa opcional
 * vindo do servidor (`inspectionDaysBySection`), mantendo os padrões atuais como fallback (30d / 90d).
 */
export function sectionInspectionDays(
  s: Pick<SectionConfig, "key" | "inspectionDays"> | Pick<SectionConfig, "inspectionDays"> | InspectionSectionKey,
  configured?: Partial<InspectionDaysBySection> | null,
): number {
  if (typeof s === "string") {
    return configured?.[s] ?? DEFAULT_INSPECTION_DAYS[s] ?? OVERDUE_DAYS;
  }
  const key = "key" in s ? s.key : undefined;
  if (key && (key === "comunicacao_visual" || key === "materiais")) {
    return configured?.[key] ?? s.inspectionDays ?? DEFAULT_INSPECTION_DAYS[key];
  }
  return s.inspectionDays ?? OVERDUE_DAYS;
}

/** Redimensiona e comprime a foto no navegador antes do envio (máx. 1920px, JPEG). */
export async function compressImage(file: File, maxSide = 1920, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export function navigate(to: string, replace = false) {
  if (replace) window.history.replaceState({}, "", to);
  else window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}

/* ---------- Inventário (materiais, brindes, ferramentas…) ---------- */

export type MaterialCategory = "inflavel" | "tenda" | "lona" | "banner" | "display" | "painel_rodoviario" | "outro";
export type MaterialCondition = "otimo" | "bom" | "regular" | "danificado";
export type SectionKey = "materiais" | "brindes" | "ferramentas" | "estruturas" | "consumiveis" | "comunicacao_visual";

export const ALL_CATEGORIES: { value: MaterialCategory; label: string }[] = [
  { value: "inflavel", label: "Inflável" },
  { value: "tenda", label: "Tenda" },
  { value: "lona", label: "Lona" },
  { value: "banner", label: "Banner / faixa" },
  { value: "display", label: "Display / totem" },
  { value: "painel_rodoviario", label: "Painel rodoviário" },
  { value: "outro", label: "Outro" },
];

export type SectionConfig = {
  key: SectionKey;
  slug: string;
  /** Nome na aba e nos títulos. */
  label: string;
  singular: string;
  /** Gênero gramatical de `singular` para concordância ("Nova ferramenta", "a primeira estrutura"). */
  feminine?: boolean;
  /** Categorias (tipos) da aba; vazio = a aba não tem tipos nem opção de ordenar. */
  categories: MaterialCategory[];
  /** Entrada/saída de quantidade, com histórico e QR Code. */
  movements: boolean;
  /** Usa estado de conservação. */
  condition: boolean;
  /** O estado vem de vistorias periódicas com fotos (como as plotagens), não de edição manual. */
  inspections: boolean;
  /** Prazo em dias para considerar a vistoria atrasada (padrão: 30; Materiais de MKT: 90). */
  inspectionDays?: number;
  /** Itens reservados para eventos do calendário (saem do estoque até a confirmação de retorno). */
  reservations: boolean;
  /** Cada item pode ter o seu próprio alerta de "Baixo estoque" (liga/desliga + limite), configurado no cadastro. */
  lowStock?: boolean;
  eyebrow: string;
  headline: [string, string];
  intro: string;
  nameHint: string;
  photoHint: string;
};

/** Em ordem alfabética (é a ordem das abas). Mantenha em sincronia com SECTIONS em netlify/server/index.ts. */
export const SECTIONS: SectionConfig[] = [
  {
    key: "brindes", slug: "brindes", label: "Brindes", singular: "brinde", categories: [], movements: true, condition: false, inspections: false, reservations: false, lowStock: true,
    eyebrow: "Brindes", headline: ["Brindes no estoque,", "sempre contados."], intro: "Controle os brindes com entradas e saídas, saiba o saldo atual e quem retirou.",
    nameHint: "Caneta personalizada, ecobag, chaveiro…", photoHint: "ou escolha várias de uma vez — o brinde, a embalagem, detalhes",
  },
  {
    key: "comunicacao_visual", slug: "comunicacao-visual", label: "Comunicação visual", singular: "item", categories: ["lona", "painel_rodoviario"], movements: false, condition: true, inspections: true, inspectionDays: 30, reservations: false,
    eyebrow: "Comunicação visual", headline: ["Lonas e painéis,", "tudo catalogado."], intro: "Cadastre lonas e painéis rodoviários com fotos, medidas e onde estão guardados.",
    nameHint: "Lona fachada Black Friday 6x3 m", photoHint: "ou escolha várias de uma vez — peça completa, detalhes, medidas",
  },
  {
    key: "consumiveis", slug: "consumiveis", label: "Consumíveis", singular: "consumível", categories: [], movements: true, condition: false, inspections: false, reservations: false, lowStock: true,
    eyebrow: "Consumíveis", headline: ["Copos e guardanapos,", "sem faltar nos eventos."], intro: "Cadastre os consumíveis dos eventos e acompanhe o saldo a cada entrada e saída.",
    nameHint: "Copo descartável 200 ml, guardanapo…", photoHint: "ou escolha várias de uma vez — o item e a embalagem",
  },
  {
    key: "estruturas", slug: "estruturas", label: "Estruturas", singular: "estrutura", feminine: true, categories: [], movements: false, condition: true, inspections: false, reservations: false,
    eyebrow: "Estruturas", headline: ["Bases e varetas,", "cada peça no seu lugar."], intro: "Controle bases de windbanner, varetas e outras estruturas, com fotos e estado de conservação.",
    nameHint: "Base de windbanner, vareta de windbanner…", photoHint: "ou escolha várias de uma vez — peça montada, detalhes",
  },
  {
    key: "ferramentas", slug: "ferramentas", label: "Ferramentas", singular: "ferramenta", feminine: true, categories: [], movements: false, condition: true, inspections: false, reservations: false,
    eyebrow: "Ferramentas", headline: ["Alicates e furadeiras,", "à mão quando precisar."], intro: "Cadastre as ferramentas com fotos, estado e onde ficam guardadas.",
    nameHint: "Furadeira, alicate, marreta, caixa de ferramentas…", photoHint: "ou escolha várias de uma vez — ferramenta, acessórios, maleta",
  },
  {
    key: "materiais", slug: "materiais", label: "Materiais de MKT", singular: "material", categories: ["inflavel", "tenda", "lona", "banner", "display", "outro"], movements: true, condition: true, inspections: true, inspectionDays: 90, reservations: true,
    eyebrow: "Materiais de marketing", headline: ["Infláveis, tendas e lonas,", "tudo à vista."], intro: "Cadastre os materiais de marketing com fotos e saiba o que existe, onde está guardado e em que estado.",
    nameHint: "Inflável boneco 6 m", photoHint: "ou escolha várias de uma vez — material montado, detalhes, embalagem",
  },
];

export const sectionByKey = (k: string) => SECTIONS.find((s) => s.key === k) ?? SECTIONS[SECTIONS.length - 1];
export const sectionBySlug = (slug: string) => SECTIONS.find((s) => s.slug === slug);

/** Mantida para compatibilidade: categorias da aba de materiais. */
export const MATERIAL_CATEGORIES = ALL_CATEGORIES.filter((c) => sectionByKey("materiais").categories.includes(c.value));

export const MATERIAL_CONDITIONS: { value: MaterialCondition; label: string; hint: string }[] = [
  { value: "otimo", label: "Ótimo", hint: "Como novo" },
  { value: "bom", label: "Bom", hint: "Pequenos sinais de uso" },
  { value: "regular", label: "Regular", hint: "Desgastado, mas utilizável" },
  { value: "danificado", label: "Danificado", hint: "Precisa de reparo ou troca" },
];

export const categoryLabel = (c: string) => ALL_CATEGORIES.find((x) => x.value === c)?.label ?? c;

export const materialPhotoUrl = (id: number, w = 800, h?: number) =>
  `/.netlify/images?url=${encodeURIComponent(`/api/material-photos/${id}`)}&w=${w}${h ? `&h=${h}&fit=cover` : ""}&fm=webp&q=78`;
export const materialPhotoOriginalUrl = (id: number) => `/api/material-photos/${id}`;

export const inspectionPhotoUrl = (id: number, w = 800, h?: number) =>
  `/.netlify/images?url=${encodeURIComponent(`/api/material-inspection-photos/${id}`)}&w=${w}${h ? `&h=${h}&fit=cover` : ""}&fm=webp&q=78`;
export const inspectionPhotoOriginalUrl = (id: number) => `/api/material-inspection-photos/${id}`;

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Comparador alfabético em português (ignora acentos e maiúsculas). */
export const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

/** Baixo estoque configurado no próprio item: ligado, com limite, e saldo igual ou abaixo dele. */
export const isLowStockItem = (m: { quantity: number; lowStockEnabled: boolean; lowStockLimit: number | null }) =>
  m.lowStockEnabled && m.lowStockLimit !== null && m.quantity <= m.lowStockLimit;

/** 5544991234567 → (44) 99123-4567 (só para exibir; o valor guardado são os dígitos com DDI). */
export function formatPhone(p: string | null | undefined) {
  const d = (p ?? "").replace(/\D/g, "");
  const n = d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return p ?? "";
}
