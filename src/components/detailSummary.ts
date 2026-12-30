import type { MaterialDetail, MaterialSummary, VehicleDetail, VehicleSummary } from "../api";
import { todayYmd } from "../calendar-lib";

/**
 * Converte o detalhe de um item (GET /api/vehicles/:id, /api/materials/:id) no formato da listagem, para o modal
 * atualizar o card na lista pai sem refazer o GET da listagem. Espelha as regras do servidor
 * (GET /api/vehicles e GET /api/materials em netlify/server/index.ts).
 */
export function vehicleSummary(d: VehicleDetail): VehicleSummary {
  const { photos, inspections, ...vehicle } = d;
  const latest = inspections[0];
  // Capa/contagem: só as fotos base; veículos antigos sem foto base usam a foto de vistoria mais antiga.
  const inspectionPhotos = inspections.flatMap((i) => i.photos);
  const legacyCover = inspectionPhotos.length ? Math.min(...inspectionPhotos.map((p) => p.id)) : null;
  return {
    ...vehicle,
    inspectionCount: inspections.length,
    latestInspection: latest ? { id: latest.id, condition: latest.condition, inspectedAt: latest.inspectedAt } : null,
    coverPhoto: photos.length ? { kind: "base", id: photos[0].id } : legacyCover !== null ? { kind: "inspection", id: legacyCover } : null,
    photoCount: photos.length ? photos.length : inspectionPhotos.length,
  };
}

export function materialSummary(d: MaterialDetail): MaterialSummary {
  const { photos, inspections = [], reservations = [], ...material } = d;
  const latest = inspections[0];
  const today = todayYmd();
  const active = reservations.filter((r) => r.status === "reservado");
  return {
    ...material,
    photoCount: photos.length,
    coverPhotoIds: photos.slice(0, 4).map((p) => p.id),
    reservedQty: active.reduce((n, r) => n + r.quantity, 0),
    inEventQty: active.filter((r) => r.startDate <= today && r.endDate >= today).reduce((n, r) => n + r.quantity, 0),
    needsReturn: active.some((r) => r.needsReturn),
    inspectionCount: inspections.length,
    latestInspection: latest ? { id: latest.id, condition: latest.condition, inspectedAt: latest.inspectedAt, photoCount: latest.photos.length } : null,
  };
}
