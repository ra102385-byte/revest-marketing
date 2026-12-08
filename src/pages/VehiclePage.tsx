import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Calendar, ClipboardCheck, ImagePlus, MapPin, Pencil, Trash2, User } from "lucide-react";
import { api, type Inspection, type Photo, type VehicleDetail } from "../api";
import { ConditionBadge, EmptyState, Plate } from "../components/ui";
import { VehicleForm } from "../components/VehicleForm";
import { AddPhotosModal, InspectionForm } from "../components/InspectionForm";
import { Lightbox } from "../components/Lightbox";
import { useToast } from "../components/toast";
import { angleLabel, conditionLabel, daysSince, formatDate, navigate, OVERDUE_DAYS, photoUrl, relativeDays } from "../lib";

export function VehiclePage({ id }: { id: number }) {
  const [vehicle, setVehicle] = useState<VehicleDetail | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [addingTo, setAddingTo] = useState<number | null>(null);
  const [viewer, setViewer] = useState<{ inspection: Inspection; index: number } | null>(null);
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
    toast("Vistoria excluída.");
    load();
  }

  async function removePhoto(p: Photo) {
    if (!confirm("Excluir esta foto?")) return;
    await api.deletePhoto(p.id);
    setViewer(null);
    toast("Foto excluída.");
    load();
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

  const [latest, ...history] = vehicle.inspections;
  const overdue = latest && daysSince(latest.inspectedAt) > OVERDUE_DAYS;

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
            <ImagePlus size={18} /> Nova vistoria
          </button>
        </div>
      </section>
      {vehicle.notes && <p className="notes">{vehicle.notes}</p>}

      {!latest ? (
        <EmptyState
          icon={<ImagePlus size={34} />}
          title="Nenhuma vistoria ainda"
          text="Registre a primeira vistoria com fotos da frente, laterais, traseira e detalhes da plotagem."
          action={
            <button className="btn btn-primary" onClick={() => setInspecting(true)}>
              <ImagePlus size={18} /> Registrar vistoria
            </button>
          }
        />
      ) : (
        <>
          <section className={`current current-${latest.condition}`}>
            <div className="current-info">
              <span className="eyebrow">Estado atual da plotagem</span>
              <h2>{conditionLabel(latest.condition)}</h2>
              <p className={overdue ? "overdue" : "muted"}>
                Vistoria de {formatDate(latest.inspectedAt)} ({relativeDays(latest.inspectedAt)})
                {overdue && ` — recomendada nova vistoria`}
              </p>
              {latest.inspector && <p className="muted">Por {latest.inspector}</p>}
              {latest.notes && <blockquote>{latest.notes}</blockquote>}
              <div className="current-actions">
                <button className="btn btn-dark btn-sm" onClick={() => setAddingTo(latest.id)}>
                  <ImagePlus size={15} /> Adicionar fotos
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => removeInspection(latest)}>
                  <Trash2 size={15} /> Excluir vistoria
                </button>
              </div>
            </div>
            <PhotoGrid photos={latest.photos} large onOpen={(index) => setViewer({ inspection: latest, index })} onAdd={() => setAddingTo(latest.id)} />
          </section>

          {history.length > 0 && (
            <section className="history">
              <h2 className="section-title">Histórico de vistorias</h2>
              <ol className="timeline">
                {history.map((insp) => (
                  <li key={insp.id} className="timeline-item">
                    <span className={`timeline-dot dot-${insp.condition}`} />
                    <div className="timeline-card">
                      <header>
                        <div>
                          <ConditionBadge condition={insp.condition} />
                          <span className="timeline-date">
                            <Calendar size={14} /> {formatDate(insp.inspectedAt)}
                          </span>
                          {insp.inspector && <span className="muted">· {insp.inspector}</span>}
                        </div>
                        <div className="timeline-tools">
                          <button className="icon-btn icon-btn-sm" onClick={() => setAddingTo(insp.id)} aria-label="Adicionar fotos">
                            <ImagePlus size={16} />
                          </button>
                          <button className="icon-btn icon-btn-sm" onClick={() => removeInspection(insp)} aria-label="Excluir vistoria">
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </header>
                      {insp.notes && <p className="timeline-notes">{insp.notes}</p>}
                      <PhotoGrid photos={insp.photos} onOpen={(index) => setViewer({ inspection: insp, index })} />
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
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
      {viewer && (
        <Lightbox
          photos={viewer.inspection.photos}
          startIndex={viewer.index}
          caption={`${vehicle.plate} · ${formatDate(viewer.inspection.inspectedAt)}`}
          onClose={() => setViewer(null)}
          onDelete={removePhoto}
        />
      )}
    </>
  );
}

function PhotoGrid({ photos, large, onOpen, onAdd }: { photos: Photo[]; large?: boolean; onOpen: (i: number) => void; onAdd?: () => void }) {
  if (photos.length === 0)
    return (
      <button className="photos-empty" onClick={onAdd} disabled={!onAdd}>
        <ImagePlus size={24} strokeWidth={1.5} />
        Nenhuma foto nesta vistoria{onAdd ? " — clique para adicionar" : ""}
      </button>
    );
  return (
    <ul className={`photo-grid ${large ? "photo-grid-lg" : ""}`}>
      {photos.map((p, i) => (
        <li key={p.id}>
          <button onClick={() => onOpen(i)} aria-label={`Ver foto: ${angleLabel(p.angle)}`}>
            <img src={photoUrl(p.id, large ? 560 : 320, large ? 420 : 240)} alt={angleLabel(p.angle)} loading="lazy" />
            <span className="photo-tag">{angleLabel(p.angle)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
