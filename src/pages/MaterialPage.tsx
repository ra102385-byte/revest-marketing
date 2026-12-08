import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowDownToLine, ArrowLeft, ArrowUpFromLine, Boxes, Calendar, CalendarClock, CalendarPlus, ClipboardCheck, ImagePlus, MapPin, Megaphone, Pencil, Trash2 } from "lucide-react";
import { api, type MaterialDetail, type MaterialInspection, type MaterialPhoto, type Movement, type Reservation } from "../api";
import { ConditionBadge, EmptyState } from "../components/ui";
import { AddMaterialPhotosModal, MaterialForm } from "../components/MaterialForm";
import { AddInspectionPhotosModal, MaterialInspectionForm } from "../components/MaterialInspectionForm";
import { Lightbox } from "../components/Lightbox";
import { MovementModal } from "../components/MovementModal";
import { ReservationModal } from "../components/ReservationModal";
import { useToast } from "../components/toast";
import {
  categoryLabel,
  conditionLabel,
  daysSince,
  formatDate,
  formatDateTime,
  inspectionPhotoOriginalUrl,
  inspectionPhotoUrl,
  materialPhotoOriginalUrl,
  materialPhotoUrl,
  navigate,
  OVERDUE_DAYS,
  relativeDays,
  type SectionConfig,
} from "../lib";

export function MaterialPage({ id, section }: { id: number; section: SectionConfig }) {
  const base = `/${section.slug}`;
  const [material, setMaterial] = useState<MaterialDetail | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [movements, setMovements] = useState<Movement[] | null>(null);
  const [moving, setMoving] = useState<"entrada" | "saida" | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [reserving, setReserving] = useState(false);
  const [addingTo, setAddingTo] = useState<number | null>(null);
  const [inspViewer, setInspViewer] = useState<{ inspection: MaterialInspection; index: number } | null>(null);
  const toast = useToast();

  const loadMovements = useCallback(() => {
    if (section.movements) api.listMovements(id).then(setMovements).catch(() => setMovements([]));
  }, [id, section.movements]);
  useEffect(() => {
    loadMovements();
  }, [loadMovements]);

  const load = useCallback(() => api.getMaterial(id).then(setMaterial).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  async function removeMaterial() {
    if (!material || !confirm(`Excluir o material "${material.name}" e todas as suas fotos?`)) return;
    try {
      await api.deleteMaterial(material.id);
      toast("Item excluído.");
      navigate(base);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removePhoto(p: MaterialPhoto) {
    if (!confirm("Excluir esta foto?")) return;
    try {
      await api.deleteMaterialPhoto(p.id);
      setViewer(null);
      toast("Foto excluída.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function confirmReturn(r: Reservation) {
    if (!confirm(`Confirmar o retorno de ${r.quantity} un de “${material?.name}” (${r.eventTitle || "evento"})? A quantidade volta ao estoque.`)) return;
    try {
      await api.returnReservation(r.id);
      toast("Retorno confirmado. Quantidade devolvida ao estoque.");
      load();
      loadMovements();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeInspection(insp: MaterialInspection) {
    if (!confirm(`Excluir a vistoria de ${formatDate(insp.inspectedAt)} e suas ${insp.photos.length} fotos?`)) return;
    try {
      await api.deleteMaterialInspection(insp.id);
      toast("Vistoria excluída.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeInspectionPhoto(p: MaterialPhoto) {
    if (!confirm("Excluir esta foto?")) return;
    try {
      await api.deleteInspectionPhoto(p.id);
      setInspViewer(null);
      toast("Foto excluída.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  if (error)
    return (
      <EmptyState
        icon={<Megaphone size={32} />}
        title="Item não encontrado"
        text={error}
        action={
          <button className="btn btn-dark" onClick={() => navigate(base)}>
            Voltar para a lista
          </button>
        }
      />
    );
  if (!material) return <div className="detail-skeleton skeleton" />;

  const hasInspections = section.inspections;
  const [latest, ...history] = material.inspections ?? [];
  const overdue = !!latest && daysSince(latest.inspectedAt) > OVERDUE_DAYS;
  const reservations = material.reservations ?? [];
  const activeReservations = reservations.filter((r) => r.status === "reservado");
  const reservedQty = activeReservations.reduce((n, r) => n + r.quantity, 0);
  const needsReturn = activeReservations.some((r) => r.needsReturn);

  return (
    <>
      <button className="back" onClick={() => navigate(base)}>
        <ArrowLeft size={18} /> {section.label}
      </button>

      <section className="detail-head">
        <div className="detail-id">
          <div>
            {section.categories.length > 0 && <span className="category-tag category-tag-lg">{categoryLabel(material.category)}</span>}
            <h1>{material.name}</h1>
            <div className="meta">
              {section.condition && <ConditionBadge condition={hasInspections ? latest?.condition : material.condition} />}
              {section.reservations && reservedQty > 0 && (
                <span className={`badge ${needsReturn ? "badge-return" : "badge-reserved"}`}>
                  {needsReturn ? <AlertTriangle size={14} /> : <CalendarClock size={14} />}
                  {needsReturn ? "Precisa retornar" : "Reservado"}
                </span>
              )}
              <span>
                <Boxes size={15} /> {material.quantity} unidade{material.quantity === 1 ? "" : "s"}{section.movements ? " em estoque" : ""}
              </span>
              {material.location && (
                <span>
                  <MapPin size={15} /> {material.location}
                </span>
              )}
              {hasInspections && (
                <span>
                  <ClipboardCheck size={15} /> {material.inspections.length} vistoria{material.inspections.length === 1 ? "" : "s"}
                </span>
              )}
              <span>
                <Calendar size={15} /> Atualizado em {formatDate(material.updatedAt)}
              </span>
            </div>
          </div>
        </div>
        <div className="detail-actions">
          <button className="btn btn-ghost" onClick={() => setEditing(true)}>
            <Pencil size={16} /> Editar
          </button>
          <button className="btn btn-ghost btn-danger" onClick={removeMaterial}>
            <Trash2 size={16} /> Excluir
          </button>
          {hasInspections ? (
            <>
              <button className="btn btn-ghost" onClick={() => setAdding(true)}>
                <ImagePlus size={16} /> Fotos do item
              </button>
              <button className="btn btn-primary" onClick={() => setInspecting(true)}>
                <ClipboardCheck size={18} /> Nova vistoria
              </button>
            </>
          ) : (
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <ImagePlus size={18} /> Adicionar fotos
            </button>
          )}
        </div>
      </section>
      {material.notes && <p className="notes">{material.notes}</p>}

      {hasInspections &&
        (!latest ? (
          <EmptyState
            icon={<ClipboardCheck size={34} />}
            title="Nenhuma vistoria ainda"
            text="Como fica exposto, este item precisa ser vistoriado de tempos em tempos. Registre a primeira vistoria com fotos e o estado atual."
            action={
              <button className="btn btn-primary" onClick={() => setInspecting(true)}>
                <ClipboardCheck size={18} /> Registrar vistoria
              </button>
            }
          />
        ) : (
          <>
            <section className={`current current-${latest.condition}`}>
              <div className="current-info">
                <span className="eyebrow">Estado atual do item</span>
                <h2>{conditionLabel(latest.condition)}</h2>
                <p className={overdue ? "overdue" : "muted"}>
                  Vistoria de {formatDate(latest.inspectedAt)} ({relativeDays(latest.inspectedAt)})
                  {overdue && " — recomendada nova vistoria"}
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
              <InspectionPhotoGrid photos={latest.photos} large onOpen={(index) => setInspViewer({ inspection: latest, index })} onAdd={() => setAddingTo(latest.id)} />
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
                        <InspectionPhotoGrid photos={insp.photos} onOpen={(index) => setInspViewer({ inspection: insp, index })} />
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </>
        ))}

      {section.movements && (
        <>
          <section className={`stock-panel ${material.quantity === 0 ? "is-empty" : ""}`}>
            <div className="stock-balance">
              <span className="stock-label">Saldo em estoque</span>
              <span className="stock-num">{material.quantity}</span>
              {section.reservations && reservedQty > 0 && <span className="stock-reserved">+ {reservedQty} reservado{reservedQty === 1 ? "" : "s"} para eventos (fora do estoque)</span>}
            </div>
            <div className="stock-actions">
              <button className="btn btn-dark" onClick={() => setMoving("saida")} disabled={material.quantity === 0}>
                <ArrowUpFromLine size={17} /> Registrar saída
              </button>
              {section.reservations && (
                <button className="btn btn-ghost" onClick={() => setReserving(true)} disabled={material.quantity === 0}>
                  <CalendarPlus size={17} /> Reservar para evento
                </button>
              )}
              <button className="btn btn-primary" onClick={() => setMoving("entrada")}>
                <ArrowDownToLine size={17} /> Registrar entrada
              </button>
            </div>
          </section>
          {section.reservations && reservations.length > 0 && (
            <>
              <h2 className="section-title">
                Reservas para eventos <span className="muted">({activeReservations.length} ativa{activeReservations.length === 1 ? "" : "s"})</span>
              </h2>
              <ul className="res-list">
                {reservations.map((r) => (
                  <li key={r.id} className={`res-item ${r.needsReturn ? "is-late" : ""} ${r.status === "devolvido" ? "is-done" : ""}`}>
                    <div className="res-main">
                      <strong>{r.eventTitle || "Evento removido"}</strong>
                      <span className="muted">
                        {formatDate(r.startDate + "T12:00:00")}
                        {r.endDate !== r.startDate ? ` a ${formatDate(r.endDate + "T12:00:00")}` : ""} · {r.quantity} un · por {r.reservedBy || "—"}
                      </span>
                      {r.status === "devolvido" && r.returnedAt && (
                        <span className="muted">
                          Retorno confirmado em {formatDate(r.returnedAt)} por {r.returnedBy || "—"}
                        </span>
                      )}
                    </div>
                    <span className={`badge ${r.status === "devolvido" ? "badge-none" : r.needsReturn ? "badge-return" : "badge-reserved"}`}>
                      {r.status === "devolvido" ? "Devolvido" : r.needsReturn ? "Precisa retornar" : "Reservado"}
                    </span>
                    {r.status === "reservado" && (
                      <button className={`btn btn-sm ${r.needsReturn ? "btn-primary" : "btn-ghost"}`} onClick={() => confirmReturn(r)}>
                        Confirmar retorno
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h2 className="section-title">
            Movimentações <span className="muted">({movements?.length ?? 0})</span>
          </h2>
          {movements && movements.length === 0 && <p className="muted">Nenhuma movimentação registrada.</p>}
          {movements && movements.length > 0 && (
            <div className="table-wrap">
              <table className="move-table">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Tipo</th>
                    <th className="num">Qtd.</th>
                    <th className="num">Saldo</th>
                    <th>Responsável</th>
                    <th>Observação</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((m) => (
                    <tr key={m.id}>
                      <td>{formatDateTime(m.createdAt)}</td>
                      <td>
                        <span className={`move-badge move-badge-${m.type}`}>{m.type === "entrada" ? "Entrada" : "Saída"}</span>
                      </td>
                      <td className="num">{m.type === "entrada" ? "+" : "−"}{m.quantity}</td>
                      <td className="num">{m.balanceAfter}</td>
                      <td>
                        {m.person || "—"}
                        {m.source === "qr" && <span className="qr-tag">QR</span>}
                      </td>
                      <td className="muted">{m.notes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <h2 className="section-title">
        {hasInspections ? "Fotos do item" : "Fotos"} <span className="muted">({material.photos.length})</span>
      </h2>
      {material.photos.length === 0 ? (
        <button className="photos-empty" onClick={() => setAdding(true)}>
          <ImagePlus size={24} strokeWidth={1.5} />
          Nenhuma foto deste material — clique para adicionar
        </button>
      ) : (
        <ul className="photo-grid photo-grid-lg">
          {material.photos.map((p, i) => (
            <li key={p.id}>
              <button onClick={() => setViewer(i)} aria-label={`Ver foto ${i + 1}`}>
                <img src={materialPhotoUrl(p.id, 560, 420)} alt={`${material.name} — foto ${i + 1}`} loading="lazy" />
                <span className="photo-tag">{formatDate(p.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <MaterialForm
          material={material}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            toast("Material atualizado.");
            load();
          }}
        />
      )}
      {adding && (
        <AddMaterialPhotosModal
          materialId={material.id}
          onClose={() => setAdding(false)}
          onSaved={(failed) => {
            setAdding(false);
            failed ? toast(`${failed} foto(s) falharam no envio.`, "error") : toast("Fotos adicionadas.");
            load();
          }}
        />
      )}
      {reserving && (
        <ReservationModal
          materialId={material.id}
          name={material.name}
          balance={material.quantity}
          onClose={() => setReserving(false)}
          onSaved={() => {
            setReserving(false);
            toast("Reserva registrada.");
            load();
            loadMovements();
          }}
        />
      )}
      {moving && (
        <MovementModal
          materialId={material.id}
          name={material.name}
          balance={material.quantity}
          initialType={moving}
          onClose={() => setMoving(null)}
          onSaved={(m) => {
            setMoving(null);
            toast(m.type === "entrada" ? "Entrada registrada." : "Saída registrada.");
            load();
            loadMovements();
          }}
        />
      )}
      {inspecting && (
        <MaterialInspectionForm
          materialId={material.id}
          name={material.name}
          onClose={() => setInspecting(false)}
          onSaved={(failed) => {
            setInspecting(false);
            failed ? toast(`${failed} foto(s) não puderam ser enviadas. Tente novamente.`, "error") : toast("Vistoria salva com sucesso.");
            load();
          }}
        />
      )}
      {addingTo !== null && (
        <AddInspectionPhotosModal
          inspectionId={addingTo}
          onClose={() => setAddingTo(null)}
          onSaved={(failed) => {
            setAddingTo(null);
            failed ? toast(`${failed} foto(s) falharam no envio.`, "error") : toast("Fotos adicionadas.");
            load();
          }}
        />
      )}
      {inspViewer && (
        <Lightbox
          photos={inspViewer.inspection.photos}
          startIndex={inspViewer.index}
          caption={`${material.name} · ${formatDate(inspViewer.inspection.inspectedAt)}`}
          onClose={() => setInspViewer(null)}
          onDelete={removeInspectionPhoto}
          srcFor={inspectionPhotoUrl}
          originalFor={inspectionPhotoOriginalUrl}
          labelFor={(p) => `Vistoria · ${formatDate(p.createdAt)}`}
        />
      )}
      {viewer !== null && (
        <Lightbox
          photos={material.photos}
          startIndex={viewer}
          caption={material.name}
          onClose={() => setViewer(null)}
          onDelete={removePhoto}
          srcFor={materialPhotoUrl}
          originalFor={materialPhotoOriginalUrl}
          labelFor={(p) => `${section.label} · ${formatDate(p.createdAt)}`}
        />
      )}
    </>
  );
}

function InspectionPhotoGrid({ photos, large, onOpen, onAdd }: { photos: MaterialPhoto[]; large?: boolean; onOpen: (i: number) => void; onAdd?: () => void }) {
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
          <button onClick={() => onOpen(i)} aria-label={`Ver foto ${i + 1} da vistoria`}>
            <img src={inspectionPhotoUrl(p.id, large ? 560 : 320, large ? 420 : 240)} alt={`Vistoria — foto ${i + 1}`} loading="lazy" />
          </button>
        </li>
      ))}
    </ul>
  );
}
