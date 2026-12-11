import type { Angle, Condition, MaterialCategory, MaterialCondition, SectionKey } from "./lib";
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
  createdAt: string;
  updatedAt: string;
};
export type MaterialSummary = Material & {
  photoCount: number;
  coverPhotoIds: number[];
  /** Só em Materiais de MKT: quantidade reservada para eventos e se há retorno atrasado. */
  reservedQty: number;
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
export type ReservationInput = { activityId: number; quantity: number; startDate: string; endDate: string };
export type MaterialDetail = Material & { photos: MaterialPhoto[]; inspections: MaterialInspection[]; reservations: Reservation[] };
export type MaterialInspectionInput = { condition: MaterialCondition; inspector: string; notes: string; inspectedAt: string };
export type MaterialInput = Pick<Material, "name" | "category" | "condition" | "quantity" | "location" | "notes"> & { section?: SectionKey };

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
export type PublicItem = { id: number; name: string; section: SectionKey; quantity: number; coverPhotoId: number | null; location?: string };

export type AppUser = { id: number; name: string; username: string };
export type AuthStatus = { user: AppUser | null; needsSetup: boolean };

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
  action: "criou" | "editou" | "excluiu" | "importou";
  entity: "atividade" | "tipo";
  entityName: string;
  changes: { field: string; from: string; to: string }[];
  createdAt: string;
};

export type VehicleInput = Pick<Vehicle, "plate" | "model" | "unit" | "driver" | "notes">;
export type InspectionInput = { condition: Condition; inspector: string; notes: string; inspectedAt: string };

// Dados que quase nunca mudam (lojas, tipos de atividade, usuários) ficam 60 s em memória: abrir o Calendário
// de novo não refaz essas chamadas. Qualquer gravação (POST/PATCH/PUT/DELETE) limpa o cache na hora.
const CACHEABLE = new Set(["/api/calendar/stores", "/api/calendar/types", "/api/users"]);
const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; data: unknown }>();
let cacheGen = 0;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const isGet = !init?.method || init.method === "GET";
  if (!isGet) {
    cache.clear();
    cacheGen++;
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

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith("/api/auth/")) window.dispatchEvent(new Event("auth:expired"));
  if (!res.ok) throw new Error(data?.error ?? `Erro ${res.status}`);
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
  stockItems: () => request<PublicItem[]>("/api/stock-items"),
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
  createUser: (input: { name: string; username: string; password: string }) => request<AppUser>("/api/users", json("POST", input)),
  deleteUser: (id: number) => request(`/api/users/${id}`, { method: "DELETE" }),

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
  deleteActivity: (id: number) => request(`/api/calendar/activities/${id}`, { method: "DELETE" }),
  seedBirthdays: () => request<{ added: number; skipped: number }>("/api/calendar/birthdays/seed", { method: "POST" }),
  importBirthdays: (text: string) =>
    request<{ added: number; skipped: number; invalid: string[] }>("/api/calendar/birthdays/import", json("POST", { text })),
  history: (user: string, before?: number) =>
    request<{ items: AuditEntry[]; hasMore: boolean }>(
      `/api/calendar/history?limit=40${user ? `&user=${encodeURIComponent(user)}` : ""}${before ? `&before=${before}` : ""}`,
    ),
};
