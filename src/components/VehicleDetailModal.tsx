import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardCheck, ImagePlus, MapPin, User } from "lucide-react";
import { api, type Inspection, type Photo, type VehicleDetail, type VehiclePhoto, type VehicleSummary } from "../api";
import { useAuth } from "../auth";
import { Plate } from "./ui";
import { VehicleForm } from "./VehicleForm";
import { AddPhotosModal, InspectionForm } from "./InspectionForm";
import { AddBasePhotosModal } from "./AddBasePhotosModal";
import { InspectionGallery, InspectionList, NoInspections } from "./InspectionKit";
import { Lightbox } from "./Lightbox";
import { DetailError, DetailLoading, DetailModal } from "./DetailModal";
import { vehicleSummary } from "./detailSummary";
import { useToast } from "./toast";
import { useConfirm } from "./confirm";
import { ItemHistory } from "./ItemHistory";
import { ANGLES, angleLabel, type Angle, daysSince, formatDate, photoOriginalUrl, photoUrl, sectionInspectionDays, vehiclePhotoOriginalUrl, vehiclePhotoUrl } from "../lib";

/**
 * Detalhe do veículo em modal, por cima da listagem (que continua montada). Busca só `GET /api/vehicles/:id`
 * e avisa a lista pai por `onUpdated` / `onDeleted`, sem recarregar a listagem.
 */
export function VehicleDetailModal({
  id,
  summary,
  onClose,
  onUpdated,
  onDeleted,
}: {
  id: number;
  /** Resumo vindo da listagem: mostra o título na hora, enquanto o detalhe carrega. */
  summary?: VehicleSummary | null;
  onClose: () => void;
  onUpdated: (v: VehicleSummary) => void;
  onDeleted: (id: number) => void;
}) {
  const [vehicle, setVehicle] = useState<VehicleDetail | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [addingTo, setAddingTo] = useState<number | null>(null);
  const [galleryId, setGalleryId] = useState<number | null>(null); // vistoria aberta na galeria
  const [addingBase, setAddingBase] = useState(false);
  const [baseViewer, setBaseViewer] = useState<number | null>(null);
  const toast = useToast();
  const ask = useConfirm();

  const onUpdatedRef = useRef(onUpdated);
  onUpdatedRef.current = onUpdated;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** Recarrega só este veículo e reflete o resultado no card da lista pai. */
  const load = useCallback(
    () =>
      api
        .getVehicle(id)
        .then((d) => {
          if (!alive.current) return;
          setVehicle(d);
          onUpdatedRef.current(vehicleSummary(d));
        })
        .catch((e) => alive.current && setError(e.message)),
    [id],
  );
  useEffect(() => {
    setVehicle(null);
    setError("");
    load();
  }, [load]);

  const uploadedToast = (failed: number) =>
    failed ? toast(`${failed} foto(s) não puderam ser enviadas. Tente novamente.`, "error") : toast("Vistoria salva com sucesso.");

  async function removeVehicle() {
    if (!vehicle || !(await ask(`Excluir o veículo ${vehicle.plate} e todas as vistorias e fotos?`))) return;
    try {
      await api.deleteVehicle(vehicle.id);
      toast(`Veículo ${vehicle.plate} excluído.`);
      onDeleted(vehicle.id);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeInspection(insp: Inspection) {
    if (!(await ask(`Excluir a vistoria de ${formatDate(insp.inspectedAt)} e suas ${insp.photos.length} fotos?`))) return;
    try {
      await api.deleteInspection(insp.id);
      setGalleryId(null);
      toast("Vistoria excluída.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeInspectionPhoto(p: Photo) {
    if (!(await ask("Excluir esta foto da vistoria?"))) return;
    try {
      await api.deletePhoto(p.id);
      toast("Foto excluída.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  /** Ação explícita: a foto da vistoria vira capa (é copiada para as fotos do veículo). */
  async function makeInspectionCover(p: Photo) {
    try {
      await api.makeInspectionPhotoCover(p.id);
      toast("Foto definida como capa do veículo.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeBasePhoto(p: VehiclePhoto) {
    if (!(await ask("Excluir esta foto do veículo?"))) return;
    try {
      await api.deleteVehiclePhoto(p.id);
      setBaseViewer(null);
      toast("Foto excluída.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function makeBaseCover(p: VehiclePhoto) {
    try {
      await api.makeVehiclePhotoCover(p.id);
      setBaseViewer(null);
      toast("Foto definida como capa.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const locked = editing || inspecting || addingTo !== null || galleryId !== null || addingBase || baseViewer !== null;
  const head = vehicle ?? summary ?? null;

  if (error)
    return (
      <DetailModal title="Veículo não encontrado" onClose={onClose}>
        <DetailError text={error} onClose={onClose} />
      </DetailModal>
    );

  const { inspectionDays } = useAuth();
  const latest = vehicle?.inspections[0];
  const overdue = !!latest && daysSince(latest.inspectedAt) > sectionInspectionDays("plotagens", inspectionDays);
  const gallery = vehicle?.inspections.find((i) => i.id === galleryId) ?? null;

  return (
    <>
      <DetailModal
        title={head ? head.model : "Carregando…"}
        tags={
          head && (
            <>
              <Plate plate={head.plate} size="sm" />
              {head.unit && (
                <span className="dm-chip">
                  <MapPin size={13} /> {head.unit}
                </span>
              )}
              {head.driver && (
                <span className="dm-chip">
                  <User size={13} /> {head.driver}
                </span>
              )}
              <span className="dm-chip">
                <ClipboardCheck size={13} /> {vehicle ? vehicle.inspections.length : summary?.inspectionCount ?? 0} vistoria
                {(vehicle ? vehicle.inspections.length : summary?.inspectionCount ?? 0) === 1 ? "" : "s"}
              </span>
            </>
          )
        }
        onEdit={vehicle ? () => setEditing(true) : undefined}
        onDelete={vehicle ? removeVehicle : undefined}
        onClose={onClose}
        locked={locked}
      >
        {!vehicle ? (
          <DetailLoading />
        ) : (
          <>
            <div className="dm-actionbar">
              <button className="btn btn-primary btn-sm" onClick={() => setInspecting(true)}>
                <ClipboardCheck size={15} /> Nova vistoria
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setAddingBase(true)}>
                <ImagePlus size={15} /> Adicionar fotos
              </button>
            </div>
            {vehicle.notes && <p className="notes">{vehicle.notes}</p>}

            {/* Seção 1 — fotos do veículo (cadastro base, sem vistorias). A primeira é a capa do card. */}
            <h3 className="dm-section">
              Fotos do veículo <span className="muted">({vehicle.photos.length})</span>
            </h3>
            {vehicle.photos.length === 0 ? (
              <button className="photos-empty" onClick={() => setAddingBase(true)}>
                <ImagePlus size={24} strokeWidth={1.5} />
                Nenhuma foto do veículo — clique para adicionar (a primeira será a capa)
              </button>
            ) : (
              <ul className="photo-grid photo-grid-lg">
                {vehicle.photos.map((p, i) => (
                  <li key={p.id}>
                    <button onClick={() => setBaseViewer(i)} aria-label={`Ver foto ${i + 1} do veículo`}>
                      <img src={vehiclePhotoUrl(p.id, 560, 420)} alt={`${vehicle.plate} — foto ${i + 1}`} loading="lazy" decoding="async" />
                      <span className="photo-tag">{i === 0 ? "Capa" : formatDate(p.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* Seção 2 — vistorias (estado de conservação). As fotos de cada vistoria abrem ao clicar no card. */}
            <h3 className="dm-section">
              Vistorias <span className="muted">({vehicle.inspections.length})</span>
            </h3>
            {!latest ? (
              <NoInspections
                text="Registre a primeira vistoria com o estado da plotagem e fotos da frente, laterais, traseira e detalhes."
                action={
                  <button className="btn btn-primary" onClick={() => setInspecting(true)}>
                    <ClipboardCheck size={18} /> Registrar vistoria
                  </button>
                }
              />
            ) : (
              <InspectionList inspections={vehicle.inspections} thumbFor={(p) => photoUrl(p.id, 240, 180)} onOpen={(i) => setGalleryId(i.id)} subject="da plotagem" overdue={overdue} />
            )}

            <ItemHistory entity="veiculo" id={vehicle.id} refreshKey={`${vehicle.photos.length}|${vehicle.inspections.length}|${vehicle.inspections.reduce((n, i) => n + i.photos.length, 0)}`} />
          </>
        )}
      </DetailModal>

      {vehicle && editing && (
        <VehicleForm
          vehicle={vehicle}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            toast("Veículo atualizado.");
            load();
          }}
        />
      )}
      {vehicle && inspecting && (
        <InspectionForm
          vehicleId={vehicle.id}
          plate={vehicle.plate}
          onClose={() => setInspecting(false)}
          onSaved={(failed) => {
            setInspecting(false);
            uploadedToast(failed);
            load();
          }}
        />
      )}
      {addingTo !== null && (
        <AddPhotosModal
          inspectionId={addingTo}
          onClose={() => setAddingTo(null)}
          onSaved={(failed) => {
            setAddingTo(null);
            failed ? toast(`${failed} foto(s) falharam no envio.`, "error") : toast("Fotos adicionadas.");
            load();
          }}
        />
      )}
      {vehicle && addingBase && (
        <AddBasePhotosModal
          subtitle={`Fotos de ${vehicle.plate} — não fazem parte de nenhuma vistoria`}
          upload={(f) => api.uploadVehiclePhoto(vehicle.id, f)}
          onClose={() => setAddingBase(false)}
          onSaved={(failed) => {
            setAddingBase(false);
            failed ? toast(`${failed} foto(s) falharam no envio.`, "error") : toast("Fotos adicionadas.");
            load();
          }}
        />
      )}
      {vehicle && gallery && (
        <InspectionGallery
          inspection={gallery}
          subtitle={`${vehicle.plate} · ${vehicle.model}`}
          srcFor={photoUrl}
          originalFor={photoOriginalUrl}
          captionFor={(p) => angleLabel(p.angle)}
          captionEditor={{
            kind: "select",
            label: "Observação",
            options: ANGLES,
            valueFor: (p) => p.angle,
            onSave: async (p, value) => {
              await api.updatePhotoAngle(p.id, value as Angle);
              toast("Observação atualizada.");
              load();
            },
          }}
          onClose={() => setGalleryId(null)}
          onAddPhotos={() => setAddingTo(gallery.id)}
          onDeleteInspection={() => removeInspection(gallery)}
          onDeletePhoto={removeInspectionPhoto}
          onMakeCover={makeInspectionCover}
        />
      )}
      {vehicle && baseViewer !== null && (
        <Lightbox
          photos={vehicle.photos}
          startIndex={baseViewer}
          caption={vehicle.plate}
          onClose={() => setBaseViewer(null)}
          onDelete={removeBasePhoto}
          onMakeCover={makeBaseCover}
          srcFor={vehiclePhotoUrl}
          originalFor={vehiclePhotoOriginalUrl}
          labelFor={(p) => (vehicle.photos[0]?.id === p.id ? "Capa do veículo" : "Foto do veículo")}
        />
      )}
    </>
  );
}
