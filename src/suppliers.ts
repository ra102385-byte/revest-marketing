export type SupplierCategory = { id: string; name: string; color: string };
export type Supplier = {
  id: string;
  name: string;
  categoryId: string;
  tags: string[];
  phone: string;
  whatsapp?: string; // se ausente, o botão do WhatsApp usa `phone`
  contactPerson: string;
  city: string;
  favorite: boolean;
  createdAt: string; // YYYY-MM-DD
};
export type SuppliersPayload = { supplierCategories: SupplierCategory[]; suppliers: Supplier[] };

const cat = (slug: string, name: string, color: string) => ({ id: `cat-${slug}`, name, color });
const sup = (id: string, name: string, c: string, contactPerson: string, phone: string, tags: string[], wa = false): Supplier => ({
  id, name, categoryId: `cat-${c}`, tags, phone, ...(wa ? { whatsapp: phone } : {}), contactPerson, city: "Maringá", favorite: false, createdAt: "2026-12-21",
});

export const SEED: SuppliersPayload = {
  supplierCategories: [
    cat("outdoor", "Outdoor", "#3b82f6"), cat("grafica", "Gráfica", "#f59e0b"), cat("comunicacao-visual", "Comunicação Visual", "#10b981"),
    cat("agencia", "Agência", "#8b5cf6"), cat("brindes", "Brindes", "#ec4899"), cat("comida", "Comida", "#ef4444"),
    cat("eventos", "Eventos", "#06b6d4"), cat("radio", "Rádio", "#84cc16"), cat("tv", "TV", "#f97316"),
  ],
  suppliers: [
    sup("37614280-4447-4d71-a106-e0e1de797f85", "Pama", "grafica", "Gisele", "+55 44 8827-2217", ["papelaria", "rótulo", "Etiqueta", "Preço", "folder", "flyer", "embalagem", "sacola"], true),
    sup("1f3f1921-287e-4e4b-91d6-e1555060ff40", "Nova I", "agencia", "Alessandro", "+55 44 9820-0809", ["Marketing Digital", "Artes", "Performance", "Tráfego Pago"], true),
    sup("bb0242df-965b-4a75-ad84-2f52e305da76", "Lettera", "agencia", "Moira", "+55 44 9952-4652", ["Marketing Digital", "Performance", "artes", "Campanhas", "tráfego pago"]),
    sup("469d4332-703b-4955-bc3a-ff52bd275cac", "Decision", "comunicacao-visual", "Elisângela", "+55 44 9106-1167", ["lona", "banner", "placa", "adesivo"]),
  ],
};

const KEY = "revest:suppliers";

/** Valida o formato do .json; lança erro com mensagem legível. */
export function parsePayload(data: any): SuppliersPayload {
  const str = (v: unknown) => typeof v === "string" && v.length > 0;
  if (!Array.isArray(data?.supplierCategories) || !Array.isArray(data?.suppliers)) throw new Error("O arquivo precisa ter supplierCategories e suppliers.");
  if (!data.supplierCategories.every((c: any) => str(c?.id) && str(c.name) && str(c.color))) throw new Error("Há categoria sem id, nome ou cor.");
  if (!data.suppliers.every((s: any) => str(s?.id) && str(s.name))) throw new Error("Há fornecedor sem id ou nome.");
  return {
    supplierCategories: data.supplierCategories,
    suppliers: data.suppliers.map((s: any) => ({
      ...s, categoryId: s.categoryId ?? "", tags: Array.isArray(s.tags) ? s.tags.map(String) : [], phone: s.phone ?? "",
      contactPerson: s.contactPerson ?? "", city: s.city ?? "", favorite: !!s.favorite, createdAt: s.createdAt ?? "",
    })),
  };
}

/** Mescla por id: o que vem do arquivo atualiza o existente, sem duplicar. */
const byId = <T extends { id: string }>(a: T[], b: T[]) => [...new Map([...a, ...b].map((x) => [x.id, x])).values()];
export const mergePayload = (a: SuppliersPayload, b: SuppliersPayload): SuppliersPayload => ({
  supplierCategories: byId(a.supplierCategories, b.supplierCategories),
  suppliers: byId(a.suppliers, b.suppliers),
});

// Persistência neste navegador. Para compartilhar entre usuários, trocar estas duas funções por chamadas à API.
export function loadSuppliers(): SuppliersPayload {
  const raw = localStorage.getItem(KEY);
  return raw ? parsePayload(JSON.parse(raw)) : SEED;
}
export const saveSuppliers = (data: SuppliersPayload) => localStorage.setItem(KEY, JSON.stringify(data));
