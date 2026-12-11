import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ClipboardCheck, ImagePlus, MapPin, Pencil, Trash2, User } from "lucide-react";
import { api, type Inspection, type Photo, type VehiclePhoto, type VehicleDetail } from "../api";
import { EmptyState, Plate } from "../components/ui";
import { VehicleForm } from "../components/VehicleForm";
import { AddPhotosModal, InspectionForm } from "../components/InspectionForm";
import { AddBasePhotosModal } from "../components/AddBasePhotosModal";
import { InspectionGallery, InspectionList, NoInspections } from "../components/InspectionKit";
import { Lightbox } from "../components/Lightbox";
import { useToast } from "../components/toast";
import { angleLabel, daysSince, formatDate, navigate, OVERDUE_DAYS, photoOriginalUrl, photoUrl, vehiclePhotoOriginalUrl, vehiclePhotoUrl } from "../lib";

export function VehiclePage({ id }: { id: number }) {
  const [vehicle, setVehicle] = useState<VehicleDetail | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [addingTo, setAddingTo] = useState<number | null>(null);
  const [galleryId, setGalleryId] = useState<number | null>(null); // vistoria aberta na galeria
  const [addingBase, setAddingBase] = useState(false);
  const [baseViewer, setBaseViewer] = useState<number | null>(null);
  const toast = useToast();

  const load = useCallback(() => api.getVehicle(id).then(setVehicle).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const uploadedToast = (failed: number) =>
    failed ? toast(`${failed} foto(s) não puderam ser enviadas. Tente novamente.`, "error") : toast("Vistoria salva com sucesso.");

  async function removeVehicle() {
    if (!vehicle || !confirm(`Excluir o veículo ${vehicle.plate} e todas as vistorias e fotos?`)) return;
    await api.deleteVehicle(vehicle.id);
    toast(`Veículo ${vehicle.plate} excluído.`);
    navigate("/plotagens");
  }

  async function removeInspection(insp: Inspection) {
    if (!confirm(`Excluir a vistoria de ${formatDate(insp.inspectedAt)} e suas ${insp.photos.length} fotos?`)) return;
    await api.deleteInspection(insp.id);
    setGalleryId(null);
    toast("Vistoria excluída.");
    load();
  }

  async function removeInspectionPhoto(p: Photo) {
    if (!confirm("Excluir esta foto da vistoria?")) return;
    await api.deletePhoto(p.id);
    toast("Foto excluída.");
    load();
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
    if (!confirm("Excluir esta foto do veículo?")) return;
    await api.deleteVehiclePhoto(p.id);
    setBaseViewer(null);
    toast("Foto excluída.");
    load();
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

  if (error)
    return (
      <EmptyState
        icon={<ClipboardCheck size={32} />}
        title="Veículo não encontrado"
        text={error}
        action={
          <button className="btn btn-dark" onClick={() => navigate("/plotagens")}>
            Voltar para a frota
          </button>
        }
      />
    );
  if (!vehicle) return <div className="detail-skeleton skeleton" />;

  const latest = vehicle.inspections[0];
  const overdue = !!latest && daysSince(latest.inspectedAt) > OVERDUE_DAYS;
  const gallery = vehicle.inspections.find((i) => i.id === galleryId) ?? null;

  return (
    <>
      <button className="back" onClick={() => navigate("/plotagens")}>
        <ArrowLeft size={18} /> Frota
      </button>

      <section className="detail-head">
        <div className="detail-id">
          <Plate plate={vehicle.plate} size="lg" />
          <div>
            <h1>{vehicle.model}</h1>
            <div className="meta">
              {vehicle.unit && (
                <span>
                  <MapPin size={15} /> {vehicle.unit}
                </span>
              )}
              {vehicle.driver && (
                <span>
                  <User size={15} /> {vehicle.driver}
                </span>
              )}
              <span>
                <ClipboardCheck size={15} /> {vehicle.inspections.length} vistoria{vehicle.inspections.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>
        </div>
        <div className="detail-actions">
          <button className="btn btn-ghost" onClick={() => setEditing(true)}>
            <Pencil size={16} /> Editar
          </button>
          <button className="btn btn-ghost btn-danger" onClick={removeVehicle}>
            <Trash2 size={16} /> Excluir
          </button>
          <button className="btn btn-primary" onClick={() => setInspecting(true)}>
            <ClipboardCheck size={18} /> Nova vistoria
          </button>
        </div>
      </section>
      {vehicle.notes && <p className="notes">{vehicle.notes}</p>}

      {/* Seção 1 — fotos do veículo (cadastro base, sem vistorias). A primeira é a capa do card. */}
      <div className="section-head">
        <h2 className="section-title">
          Fotos do veículo <span className="muted">({vehicle.photos.length})</span>
        </h2>
        <button className="btn btn-ghost btn-sm" onClick={() => setAddingBase(true)}>
          <ImagePlus size={15} /> Adicionar fotos
        </button>
      </div>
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
      <div className="section-head">
        <h2 className="section-title">
          Vistorias <span className="muted">({vehicle.inspections.length})</span>
        </h2>
        <button className="btn btn-primary btn-sm" onClick={() => setInspecting(true)}>
          <ClipboardCheck size={15} /> Nova vistoria
        </button>
      </div>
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

      {editing && (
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
      {inspecting && (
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
      {addingBase && (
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
      {gallery && (
        <InspectionGallery
          inspection={gallery}
          subtitle={`${vehicle.plate} · ${vehicle.model}`}
          srcFor={photoUrl}
          originalFor={photoOriginalUrl}
          captionFor={(p) => angleLabel(p.angle)}
          onClose={() => setGalleryId(null)}
          onAddPhotos={() => setAddingTo(gallery.id)}
          onDeleteInspection={() => removeInspection(gallery)}
          onDeletePhoto={removeInspectionPhoto}
          onMakeCover={makeInspectionCover}
        />
      )}
      {baseViewer !== null && (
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
