import type { Angle, Condition, InspectionDaysBySection, MaterialCategory, MaterialCondition, SectionKey } from "./lib";
import { compressImage } from "./lib";

export type Vehicle = {
  id: number;
  plate: string;
  model: string;
  unit: string;
  driver: string;
  notes: string;
  createdAt: string;
};

export type VehicleSummary = Vehicle & {
  inspectionCount: number;
  latestInspection: { id: number; condition: Condition; inspectedAt: string } | null;
  /** Capa do card: 1ª foto do veículo (base). Veículos antigos, sem foto base, usam a foto mais antiga de vistoria. */
  coverPhoto: { kind: "base" | "inspection"; id: number } | null;
  /** Total de fotos do veículo (base; ou de vistoria enquanto não houver foto base). */
  photoCount: number;
};

/** Foto base do veículo (cadastro, sem ligação com vistoria). */
export type VehiclePhoto = { id: number; createdAt: string };

export type Photo = { id: number; angle: Angle; createdAt: string };

export type Inspection = {
  id: number;
  vehicleId: number;
  condition: Condition;
  inspector: string;
  notes: string;
  inspectedAt: string;
  createdAt: string;
  photos: Photo[];
};

export type VehicleDetail = Vehicle & { photos: VehiclePhoto[]; inspections: Inspection[] };

export type Material = {
  id: number;
  section: SectionKey;
  name: string;
  category: MaterialCategory;
  condition: MaterialCondition;
  quantity: number;
  location: string;
  notes: string;
  /** Brindes e Consumíveis: alerta de "Baixo estoque" configurado no próprio item (saldo ≤ limite). */
  lowStockEnabled: boolean;
  lowStockLimit: number | null;
  createdAt: string;
  updatedAt: string;
};
export type MaterialSummary = Material & {
  photoCount: number;
  coverPhotoIds: number[];
  /** Só em Materiais de MKT: quantidade reservada para eventos, em evento hoje e se há retorno atrasado. */
  reservedQty: number;
  inEventQty: number;
  needsReturn: boolean;
  /** Só nas abas com vistoria (Comunicação visual). */
  inspectionCount: number;
  latestInspection: { id: number; condition: MaterialCondition; inspectedAt: string; photoCount: number } | null;
};
export type MaterialPhoto = { id: number; createdAt: string };
/** Foto de vistoria de Comunicação visual: a nota de localização é a legenda na galeria. */
export type InspectionPhoto = { id: number; url: string; notaLocalizacao: string; createdAt: string };
export type MaterialInspection = {
  id: number;
  materialId: number;
  condition: MaterialCondition;
  inspector: string;
  notes: string;
  inspectedAt: string;
  createdAt: string;
  photos: InspectionPhoto[];
};
export type Reservation = {
  id: number;
  materialId: number;
  activityId: number | null;
  eventTitle: string;
  quantity: number;
  startDate: string;
  endDate: string;
  status: "reservado" | "devolvido";
  reservedBy: string;
  returnedBy: string;
  returnedAt: string | null;
  createdAt: string;
  /** Reservada e com a data final do evento já vencida, sem retorno confirmado. */
  needsReturn: boolean;
};
/** Quadro "Controle de Materiais": materiais de MKT e suas reservas abertas. */
export type BoardItem = { id: number; name: string; quantity: number; coverPhotoId: number | null; location: string; category: string };
export type BoardData = { items: BoardItem[]; reservations: Reservation[] };
export type ImportActivitiesInput = { typeId: number; text: string; repeatYearly: boolean; stores: string[]; responsibles: string[] };
export type ReservationInput = { activityId: number; quantity: number; startDate: string; endDate: string; person?: string };
export type MaterialDetail = Material & { photos: MaterialPhoto[]; inspections: MaterialInspection[]; reservations: Reservation[] };
export type MaterialInspectionInput = { condition: MaterialCondition; inspector: string; notes: string; inspectedAt: string };
export type MaterialInput = Pick<Material, "name" | "category" | "condition" | "quantity" | "location" | "notes"> & { section?: SectionKey; lowStockEnabled?: boolean; lowStockLimit?: number | null };

export type Movement = {
  id: number;
  type: "entrada" | "saida";
  quantity: number;
  balanceAfter: number;
  person: string;
  notes: string;
  source: "app" | "qr";
  createdAt: string;
};
export type MovementInput = { type: "entrada" | "saida"; quantity: number; person: string; notes: string };
/** Item de estoque para escolha (retirada por QR e vínculo com eventos), com a foto de capa quando houver. */
export type PublicItem = { id: number; name: string; section: SectionKey; quantity: number; coverPhotoId: number | null; location?: string; /** Materiais de MKT: livre no período pedido (reserva por data). */ available?: number };
export type MaterialAvailability = { quantity: number; reserved: number; available: number; conflicts: Reservation[] };

export type Role = "admin" | "editor";
/** `phone` e `email` só vêm para administradores. */
export type AppUser = { id: number; name: string; username: string; role: Role; phone?: string | null; email?: string | null };
export type UserInput = { name: string; username: string; password?: string; role: Role; phone: string; email: string };

export type Theme = "gradient" | "cream" | "white" | "dark";
export type TabsLayout = "extended" | "compact";
export type ItemSize = "small" | "medium" | "large";
export type CalendarWidth = "compact" | "medium" | "full";
export type Preferences = { theme: Theme; tabsLayout: TabsLayout; itemSize: ItemSize; calendarWidth: CalendarWidth; autoFillName: boolean; calendarHiddenTypes: number[] };

export type NotificationSections = {
  includeEvents: boolean;
  includeEventMaterials: boolean;
  includeLowStock: boolean;
  includePendingReturns: boolean;
  includeOverdueInspections: boolean;
};
export type SecretSource = "db" | "env" | "none";
/** Administrador: configuração completa, sem nenhum segredo em texto aberto. */
export type NotificationSettings = {
  whatsappEnabled: boolean;
  whatsappPhoneNumberId: string;
  whatsappTemplateName: string;
  hasToken: boolean;
  tokenSource: SecretSource;
  whatsappRecipients: string[];
  emailEnabled: boolean;
  emailProvider: "resend" | "smtp";
  emailFrom: string;
  hasEmailApiKey: boolean;
  emailApiKeySource: SecretSource;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  hasSmtpPass: boolean;
  smtpPassSource: SecretSource;
  emailRecipients: string[];
  enabledSections: NotificationSections;
  enabledCategories: string[];
  scheduleDay: number;
  scheduleHour: number;
  lastSentAt: string | null;
  lastEmailSentAt: string | null;
  lastWhatsappCount: number;
  lastEmailCount: number;
};
/** Segredos só são enviados quando preenchidos; vazio mantém o salvo. */
export type NotificationSettingsInput = Partial<Omit<NotificationSettings, "hasToken" | "tokenSource" | "hasEmailApiKey" | "emailApiKeySource" | "hasSmtpPass" | "smtpPassSource" | "lastSentAt" | "lastEmailSentAt" | "lastWhatsappCount" | "lastEmailCount">> & {
  whatsappAccessToken?: string;
  emailApiKey?: string;
  smtpPass?: string;
};
export type AuthStatus = { user: AppUser | null; needsSetup: boolean; inspectionDaysBySection?: InspectionDaysBySection };
export type InspectionSettings = { inspectionDaysBySection: InspectionDaysBySection };

export type ActivityType = {
  /** Quantas atividades usam este tipo (só na listagem de tipos). */
  activityCount?: number; id: number; name: string; color: string; createdAt: string };
export type Recurrence = "none" | "daily" | "weekdays" | "weekly" | "biweekly" | "monthly" | "yearly";
export type Activity = {
  id: number;
  title: string;
  typeId: number;
  date: string;
  endDate: string | null;
  recurrence: Recurrence;
  /** Última data da repetição (sem fim se vazio). Não vale para "yearly". */
  repeatUntil: string | null;
  stores: string[];
  responsibles: string[];
  notes: string;
  doneDates: string[];
  createdBy: string;
};
export type ActivityInput = {
  title: string;
  typeId: number;
  date: string;
  endDate: string | null;
  recurrence: Recurrence;
  repeatUntil?: string | null;
  stores: string[];
  responsibles: string[];
  notes: string;
  /** Materiais vinculados ao evento (só na criação): consumíveis/brindes dão baixa; MKT fica reservado. */
  materials?: { materialId: number; quantity: number }[];
};
export type AuditEntry = {
  id: number;
  userName: string;
  /** criou | editou | excluiu | importou, ou texto livre (ex.: "adicionou foto") nas ações de materiais e veículos. */
  action: string;
  entity: "atividade" | "tipo" | "material" | "veiculo" | "configuracao";
  entityName: string;
  changes: { field: string; from: string; to: string }[];
  createdAt: string;
};

export type SearchResults = {
  materials: { id: number; name: string; section: SectionKey; category: string; location: string; quantity: number; coverPhotoId?: number | null }[];
  vehicles: { id: number; plate: string; model: string; unit: string; driver: string; coverPhoto?: { kind: "base" | "inspection"; id: number } | null }[];
  activities?: Activity[];
};
export type PendingReservation = {
  reservationId: number;
  materialId: number;
  materialName: string;
  quantity: number;
  eventTitle: string;
  startDate: string;
  endDate: string;
  daysLate?: number;
  coverPhotoId?: number | null;
};
export type PendingData = {
  returns: PendingReservation[];
  upcoming: PendingReservation[];
  lowStock: { id: number; name: string; section: SectionKey; quantity: number; limit: number | null; coverPhotoId?: number | null }[];
  materialInspections: { id: number; name: string; section: SectionKey; days: number | null; overdueDays?: number; coverPhotoId?: number | null }[];
  vehicleInspections: { id: number; plate: string; model: string; days: number | null; overdueDays?: number; coverPhotoId?: number | null; coverPhotoKind?: "base" | "inspection" }[];
};

export type VehicleInput = Pick<Vehicle, "plate" | "model" | "unit" | "driver" | "notes">;
export type InspectionInput = { condition: Condition; inspector: string; notes: string; inspectedAt: string };

// Dados que quase nunca mudam (lojas, tipos de atividade, usuários) ficam 60 s em memória: abrir o Calendário
// de novo não refaz essas chamadas. Qualquer gravação (POST/PATCH/PUT/DELETE) limpa o cache na hora.
const CACHEABLE = new Set(["/api/calendar/stores", "/api/calendar/types", "/api/users"]); // (a lista de usuários não traz dados pessoais para editor)
const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; data: unknown }>();
let cacheGen = 0;

// Listagens (veículos / itens de cada aba): ficam em memória enquanto o app está aberto. Voltar a uma aba
// mostra a lista na hora e só consulta o servidor (e portanto o banco) se ela tiver mais de LIST_FRESH_MS.
// Qualquer gravação feita por este app limpa tudo. Alterações de outras pessoas aparecem em até LIST_FRESH_MS.
export const LIST_FRESH_MS = 90_000;
const LIST_KEEP_MS = 10 * 60_000;
const listCache = new Map<string, { at: number; data: unknown }>();
let listGen = 0;
export const listStore = {
  /** Lista guardada (para exibir de imediato) e se ainda está fresca. */
  peek<T>(key: string): { data: T; fresh: boolean } | null {
    const hit = listCache.get(key);
    if (!hit || Date.now() - hit.at > LIST_KEEP_MS) return null;
    return { data: hit.data as T, fresh: Date.now() - hit.at < LIST_FRESH_MS };
  },
  generation: () => listGen,
  /** Só grava se nenhuma gravação aconteceu desde o início da busca (`gen`). */
  put(key: string, data: unknown, gen: number) {
    if (gen === listGen) listCache.set(key, { at: Date.now(), data });
  },
  /** Reflete edições locais (ex.: modal) na lista guardada, mantendo a data da busca. */
  touch(key: string, data: unknown) {
    const hit = listCache.get(key);
    if (hit) hit.data = data;
  },
};

/** Limpa todos os caches em memória do navegador (usado ao sair ou expirar a sessão). */
export function clearClientCache() {
  cache.clear();
  cacheGen++;
  listCache.clear();
  listGen++;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const isGet = !init?.method || init.method === "GET";
  if (!isGet) {
    cache.clear();
    cacheGen++;
    listCache.clear();
    listGen++;
  } else if (CACHEABLE.has(url)) {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data as T;
    const gen = cacheGen;
    const data = await fetchJson<T>(url, init);
    if (gen === cacheGen) cache.set(url, { at: Date.now(), data });
    return data;
  }
  return fetchJson<T>(url, init);
}

/** Mensagens que dizem o que houve e o que fazer (em vez de "Erro interno"). */
function friendlyError(status: number, serverMessage?: string) {
  if (status === 413) return "O arquivo é grande demais. Tente uma foto menor.";
  if (status === 429) return "Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.";
  if (status >= 500)
    return "O sistema teve um problema ao processar o pedido. Tente de novo em instantes; se continuar, avise o administrador.";
  return serverMessage ?? `Não foi possível concluir (erro ${status}). Tente de novo.`;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("Sem conexão com o servidor. Verifique a internet e tente de novo.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith("/api/auth/")) window.dispatchEvent(new Event("auth:expired"));
  if (!res.ok) throw new Error(friendlyError(res.status, data?.error));
  return data as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  listVehicles: () => request<VehicleSummary[]>("/api/vehicles"),
  getVehicle: (id: number) => request<VehicleDetail>(`/api/vehicles/${id}`),
  createVehicle: (input: VehicleInput) => request<Vehicle>("/api/vehicles", json("POST", input)),
  updateVehicle: (id: number, input: Partial<VehicleInput>) => request<Vehicle>(`/api/vehicles/${id}`, json("PATCH", input)),
  deleteVehicle: (id: number) => request(`/api/vehicles/${id}`, { method: "DELETE" }),
  createInspection: (vehicleId: number, input: InspectionInput) =>
    request<Inspection>(`/api/vehicles/${vehicleId}/inspections`, json("POST", input)),
  deleteInspection: (id: number) => request(`/api/inspections/${id}`, { method: "DELETE" }),
  deletePhoto: (id: number) => request(`/api/photos/${id}`, { method: "DELETE" }),
  updatePhotoAngle: (id: number, angle: Angle) => request<Photo>(`/api/photos/${id}`, json("PATCH", { angle })),
  async uploadVehiclePhoto(vehicleId: number, file: File) {
    const blob = await compressImage(file);
    const form = new FormData();
    form.append("photo", blob, file.name.replace(/\.\w+$/, "") + (blob.type === "image/jpeg" ? ".jpg" : ""));
    return request<VehiclePhoto>(`/api/vehicles/${vehicleId}/photos`, { method: "POST", body: form });
  },
  deleteVehiclePhoto: (id: number) => request(`/api/vehicle-photos/${id}`, { method: "DELETE" }),
  /** Foto base vira a capa. */
  makeVehiclePhotoCover: (id: number) => request(`/api/vehicle-photos/${id}/make-cover`, { method: "POST" }),
  /** Foto de vistoria vira a capa (é copiada para as fotos do veículo; a vistoria não muda). */
  makeInspectionPhotoCover: (id: number) => request(`/api/photos/${id}/make-cover`, { method: "POST" }),
  async uploadPhoto(inspectionId: number, file: File, angle: Angle) {
    const blob = await compressImage(file);
    const form = new FormData();
    form.append("photo", blob, file.name.replace(/\.\w+$/, "") + (blob.type === "image/jpeg" ? ".jpg" : ""));
    form.append("angle", angle);
    return request<Photo>(`/api/inspections/${inspectionId}/photos`, { method: "POST", body: form });
  },

  listMaterials: (section: SectionKey) => request<MaterialSummary[]>(`/api/materials?section=${section}`),
  getMaterial: (id: number) => request<MaterialDetail>(`/api/materials/${id}`),
  createMaterial: (input: MaterialInput) => request<Material>("/api/materials", json("POST", input)),
  updateMaterial: (id: number, input: Partial<MaterialInput>) => request<Material>(`/api/materials/${id}`, json("PATCH", input)),
  deleteMaterial: (id: number) => request(`/api/materials/${id}`, { method: "DELETE" }),
  deleteMaterialPhoto: (id: number) => request(`/api/material-photos/${id}`, { method: "DELETE" }),
  makeMaterialPhotoCover: (id: number) => request(`/api/material-photos/${id}/make-cover`, { method: "POST" }),
  makeMaterialInspectionPhotoCover: (id: number) => request(`/api/material-inspection-photos/${id}/make-cover`, { method: "POST" }),
  async uploadMaterialPhoto(materialId: number, file: File) {
    const blob = await compressImage(file);
    const form = new FormData();
    form.append("photo", blob, file.name.replace(/\.\w+$/, "") + (blob.type === "image/jpeg" ? ".jpg" : ""));
    return request<MaterialPhoto>(`/api/materials/${materialId}/photos`, { method: "POST", body: form });
  },

  createMaterialInspection: (materialId: number, input: MaterialInspectionInput) =>
    request<MaterialInspection>(`/api/materials/${materialId}/inspections`, json("POST", input)),
  deleteMaterialInspection: (id: number) => request(`/api/material-inspections/${id}`, { method: "DELETE" }),
  deleteInspectionPhoto: (id: number) => request(`/api/material-inspection-photos/${id}`, { method: "DELETE" }),
  updateInspectionPhotoNote: (id: number, notaLocalizacao: string) =>
    request<InspectionPhoto>(`/api/material-inspection-photos/${id}`, json("PATCH", { notaLocalizacao })),
  async uploadInspectionPhoto(inspectionId: number, file: File, notaLocalizacao = "") {
    const blob = await compressImage(file);
    const form = new FormData();
    form.append("photo", blob, file.name.replace(/\.\w+$/, "") + (blob.type === "image/jpeg" ? ".jpg" : ""));
    form.append("notaLocalizacao", notaLocalizacao);
    return request<InspectionPhoto>(`/api/material-inspections/${inspectionId}/photos`, { method: "POST", body: form });
  },

  materialsBoard: () => request<BoardData>("/api/materials-board"),
  importActivities: (input: ImportActivitiesInput) =>
    request<{ added: number; skipped: number; invalid: string[] }>("/api/calendar/activities/import", json("POST", input)),
  /** Com datas, os Materiais de MKT trazem `available` (livre naquele período). */
  stockItems: (start?: string, end?: string) => request<PublicItem[]>(start ? `/api/stock-items?start=${start}&end=${end || start}` : "/api/stock-items"),
  materialAvailability: (id: number, start: string, end: string) => request<MaterialAvailability>(`/api/materials/${id}/availability?start=${start}&end=${end}`),
  createReservation: (materialId: number, input: ReservationInput) =>
    request<Reservation>(`/api/materials/${materialId}/reservations`, json("POST", input)),
  returnReservation: (id: number) => request<Reservation>(`/api/reservations/${id}/return`, { method: "POST" }),

  listMovements: (materialId: number) => request<Movement[]>(`/api/materials/${materialId}/movements`),
  createMovement: (materialId: number, input: MovementInput) =>
    request<Movement>(`/api/materials/${materialId}/movements`, json("POST", input)),
  publicItems: () => request<PublicItem[]>("/api/public/stock-items"),
  publicMovement: (input: MovementInput & { materialId: number }) =>
    request<Movement>("/api/public/stock-movements", json("POST", input)),

  authStatus: () => request<AuthStatus>("/api/auth/status"),
  login: (username: string, password: string) => request<AppUser>("/api/auth/login", json("POST", { username, password })),
  setup: (input: { name: string; username: string; password: string }) => request<AppUser>("/api/auth/setup", json("POST", input)),
  logout: () => request("/api/auth/logout", { method: "POST" }),
  listUsers: () => request<AppUser[]>("/api/users"),
  createUser: (input: UserInput & { password: string }) => request<AppUser>("/api/users", json("POST", input)),
  updateUser: (id: number, input: Partial<UserInput>) => request<AppUser>(`/api/users/${id}`, json("PATCH", input)),
  deleteUser: (id: number) => request(`/api/users/${id}`, { method: "DELETE" }),

  getPreferences: () => request<Preferences>("/api/preferences"),
  savePreferences: (input: Partial<Preferences>) => request<Preferences>("/api/preferences", json("PUT", input)),
  resetPreferences: () => request<Preferences>("/api/preferences/reset", { method: "POST" }),

  notificationSettings: () => request<NotificationSettings | { whatsappEnabled: boolean; emailEnabled: boolean }>("/api/notifications/settings"),
  saveNotificationSettings: (input: NotificationSettingsInput) => request<NotificationSettings>("/api/notifications/settings", json("PUT", input)),
  inspectionSettings: () => request<InspectionSettings>("/api/settings/inspections"),
  saveInspectionSettings: (inspectionDaysBySection: InspectionDaysBySection) =>
    request<InspectionSettings>("/api/settings/inspections", json("PUT", { inspectionDaysBySection })),
  testWhatsapp: (input: { testPhone: string; phoneNumberId?: string; templateName?: string; accessToken?: string }) =>
    request<{ ok: true; messageId: string | null }>("/api/notifications/test", json("POST", input)),
  testEmail: (input: { testEmail: string; provider?: "resend" | "smtp"; from?: string; apiKey?: string; smtpHost?: string; smtpPort?: number; smtpSecure?: boolean; smtpUser?: string; smtpPass?: string }) =>
    request<{ ok: true; id: string | null }>("/api/notifications/test-email", json("POST", input)),

  calendarStores: () => request<string[]>("/api/calendar/stores"),
  listTypes: () => request<ActivityType[]>("/api/calendar/types"),
  createType: (input: { name: string; color: string }) => request<ActivityType>("/api/calendar/types", json("POST", input)),
  updateType: (id: number, input: { name?: string; color?: string }) => request<ActivityType>(`/api/calendar/types/${id}`, json("PATCH", input)),
  deleteType: (id: number) => request(`/api/calendar/types/${id}`, { method: "DELETE" }),
  listActivities: (from: string, to: string) => request<Activity[]>(`/api/calendar/activities?from=${from}&to=${to}`),
  createActivity: (input: ActivityInput) => request<Activity>("/api/calendar/activities", json("POST", input)),
  updateActivity: (id: number, input: Partial<ActivityInput>) => request<Activity>(`/api/calendar/activities/${id}`, json("PATCH", input)),
  setActivityDone: (id: number, date: string, value: boolean) =>
    request<Activity>(`/api/calendar/activities/${id}`, json("PATCH", { done: { date, value } })),
  setActivityDoneBatch: (id: number, dates: string[], value: boolean) =>
    request<Activity>(`/api/calendar/activities/${id}`, json("PATCH", { done: { dates, value } })),
  deleteActivity: (id: number) => request(`/api/calendar/activities/${id}`, { method: "DELETE" }),
  seedBirthdays: () => request<{ added: number; skipped: number }>("/api/calendar/birthdays/seed", { method: "POST" }),
  importBirthdays: (text: string) =>
    request<{ added: number; skipped: number; invalid: string[] }>("/api/calendar/birthdays/import", json("POST", { text })),
  search: (q: string, signal?: AbortSignal) => request<SearchResults>(`/api/search?q=${encodeURIComponent(q)}`, { signal }),
  pending: () => request<PendingData>("/api/pending"),
  /** Quem alterou e quando: histórico de um material ou veículo. */
  itemHistory: (entity: "material" | "veiculo", id: number) => request<AuditEntry[]>(`/api/item-history?entity=${entity}&id=${id}`),
  history: (user: string, before?: number) =>
    request<{ items: AuditEntry[]; hasMore: boolean }>(
      `/api/calendar/history?limit=40${user ? `&user=${encodeURIComponent(user)}` : ""}${before ? `&before=${before}` : ""}`,
    ),
};
