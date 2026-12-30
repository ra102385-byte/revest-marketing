import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, CalendarClock, CalendarPlus, ClipboardCheck, ImagePlus, MapPin } from "lucide-react";
import { api, type InspectionPhoto, type MaterialDetail, type MaterialInspection, type MaterialPhoto, type MaterialSummary, type Movement, type Reservation } from "../api";
import { useAuth } from "../auth";
import { ConditionBadge } from "./ui";
import { AddMaterialPhotosModal, MaterialForm } from "./MaterialForm";
import { AddInspectionPhotosModal, MaterialInspectionForm } from "./MaterialInspectionForm";
import { InspectionGallery, InspectionList, NoInspections } from "./InspectionKit";
import { Lightbox } from "./Lightbox";
import { MovementModal } from "./MovementModal";
import { ReservationModal } from "./ReservationModal";
import { DetailError, DetailLoading, DetailModal } from "./DetailModal";
import { materialSummary } from "./detailSummary";
import { useToast } from "./toast";
import { useConfirm } from "./confirm";
import { ItemHistory } from "./ItemHistory";
import {
  categoryLabel,
  daysSince,
  formatDate,
  formatDateTime,
  inspectionPhotoOriginalUrl,
  inspectionPhotoUrl,
  materialPhotoOriginalUrl,
  isLowStockItem,
  materialPhotoUrl,
  sectionInspectionDays,
  type SectionConfig,
} from "../lib";

/**
 * Detalhe de um item de inventário em modal, por cima da listagem (que continua montada). Busca só
 * `GET /api/materials/:id` (+ movimentações, quando a seção tem estoque) e avisa a lista pai por
 * `onUpdated` / `onDeleted`, sem recarregar a listagem.
 */
export function MaterialDetailModal({
  id,
  section,
  summary,
  onClose,
  onUpdated,
  onDeleted,
}: {
  id: number;
  section: SectionConfig;
  /** Resumo vindo da listagem: mostra o título na hora, enquanto o detalhe carrega. */
  summary?: MaterialSummary | null;
  onClose: () => void;
  onUpdated: (m: MaterialSummary) => void;
  onDeleted: (id: number) => void;
}) {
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
  const [galleryId, setGalleryId] = useState<number | null>(null); // vistoria aberta na galeria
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

  const loadMovements = useCallback(() => {
    if (section.movements) api.listMovements(id).then((m) => alive.current && setMovements(m)).catch(() => alive.current && setMovements([]));
  }, [id, section.movements]);
  useEffect(() => {
    setMovements(null);
    loadMovements();
  }, [loadMovements]);

  /** Recarrega só este item e reflete o resultado no card da lista pai. */
  const load = useCallback(
    () =>
      api
        .getMaterial(id)
        .then((d) => {
          if (!alive.current) return;
          setMaterial(d);
          onUpdatedRef.current(materialSummary(d));
        })
        .catch((e) => alive.current && setError(e.message)),
    [id],
  );
  useEffect(() => {
    setMaterial(null);
    setError("");
    load();
  }, [load]);

  async function removeMaterial() {
    if (!material || !(await ask(`Excluir o material "${material.name}" e todas as suas fotos?`))) return;
    try {
      await api.deleteMaterial(material.id);
      toast("Item excluído.");
      onDeleted(material.id);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removePhoto(p: MaterialPhoto) {
    if (!(await ask("Excluir esta foto?"))) return;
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
    if (!(await ask(`Confirmar o retorno de ${r.quantity} un de “${material?.name}” (${r.eventTitle || "evento"})? O item volta a ficar livre.`))) return;
    try {
      await api.returnReservation(r.id);
      toast("Retorno confirmado.");
      load();
      loadMovements();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeInspection(insp: MaterialInspection) {
    if (!(await ask(`Excluir a vistoria de ${formatDate(insp.inspectedAt)} e suas ${insp.photos.length} fotos?`))) return;
    try {
      await api.deleteMaterialInspection(insp.id);
      setGalleryId(null);
      toast("Vistoria excluída.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  /** Ação explícita: a foto da vistoria vira capa do item (é copiada para as fotos do item). */
  async function makeInspectionCover(p: InspectionPhoto) {
    try {
      await api.makeMaterialInspectionPhotoCover(p.id);
      toast("Foto definida como capa do item.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function makeCover(p: MaterialPhoto) {
    try {
      await api.makeMaterialPhotoCover(p.id);
      setViewer(null);
      toast("Foto definida como capa.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function removeInspectionPhoto(p: InspectionPhoto) {
    if (!(await ask("Excluir esta foto da vistoria?"))) return;
    try {
      await api.deleteInspectionPhoto(p.id);
      toast("Foto excluída.");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const { inspectionDays } = useAuth();
  const hasInspections = section.inspections;
  const inspections = material?.inspections ?? [];
  const latest = inspections[0];
  const gallery = inspections.find((i) => i.id === galleryId) ?? null;
  const overdue = !!latest && daysSince(latest.inspectedAt) > sectionInspectionDays(section, inspectionDays);
  const reservations = material?.reservations ?? [];
  const activeReservations = reservations.filter((r) => r.status === "reservado");
  const reservedQty = activeReservations.reduce((n, r) => n + r.quantity, 0);
  const needsReturn = activeReservations.some((r) => r.needsReturn);
  const locked = editing || adding || moving !== null || inspecting || reserving || addingTo !== null || galleryId !== null || viewer !== null;

  if (error)
    return (
      <DetailModal title="Item não encontrado" onClose={onClose}>
        <DetailError text={error} onClose={onClose} />
      </DetailModal>
    );

  const head = material ?? summary ?? null;
  const headCondition = hasInspections ? (material ? latest?.condition : summary?.latestInspection?.condition) : head?.condition;
  const headReserved = material ? reservedQty : summary?.reservedQty ?? 0;
  const headNeedsReturn = material ? needsReturn : summary?.needsReturn ?? false;

  return (
    <>
      <DetailModal
        title={head ? head.name : "Carregando…"}
        tags={
          head && (
            <>
              {section.categories.length > 0 && <span className="category-tag">{categoryLabel(head.category)}</span>}
              {head.location && (
                <span className="dm-chip">
                  <MapPin size={13} /> {head.location}
                </span>
              )}
              {section.condition && (material || summary) && <ConditionBadge condition={headCondition ?? null} />}
              {section.reservations && headReserved > 0 && (
                <span className={`badge ${headNeedsReturn ? "badge-return" : "badge-reserved"}`}>
                  {headNeedsReturn ? <AlertTriangle size={14} /> : <CalendarClock size={14} />}
                  {headNeedsReturn ? "Precisa retornar" : "Reservado"}
                </span>
              )}
              {!section.movements && (
                <span className="dm-chip">
                  {head.quantity} unidade{head.quantity === 1 ? "" : "s"}
                </span>
              )}
              {hasInspections && material && (
                <span className="dm-chip">
                  <ClipboardCheck size={13} /> {inspections.length} vistoria{inspections.length === 1 ? "" : "s"}
                </span>
              )}
              {material && <span className="dm-chip">Atualizado em {formatDate(material.updatedAt)}</span>}
            </>
          )
        }
        onEdit={material ? () => setEditing(true) : undefined}
        onDelete={material ? removeMaterial : undefined}
        onClose={onClose}
        locked={locked}
      >
        {!material ? (
          <DetailLoading />
        ) : (
          <>
            <div className="dm-actionbar">
              {hasInspections ? (
                <>
                  <button className="btn btn-primary btn-sm" onClick={() => setInspecting(true)}>
                    <ClipboardCheck size={15} /> Nova vistoria
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
                    <ImagePlus size={15} /> Fotos do item
                  </button>
                </>
              ) : (
                <button className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
                  <ImagePlus size={15} /> Adicionar fotos
                </button>
              )}
            </div>
            {material.notes && <p className="notes">{material.notes}</p>}

            {section.movements && (
              <>
                <section className={`stock-panel ${material.quantity === 0 ? "is-empty" : section.lowStock && isLowStockItem(material) ? "is-low" : ""}`}>
                  <div className="stock-balance">
                    <span className="stock-label">Saldo em estoque</span>
                    <span className="stock-num">{material.quantity}</span>
                    {material.quantity > 0 && section.lowStock && isLowStockItem(material) && (
                      <span className="stock-low">
                        <AlertTriangle size={14} /> Baixo estoque (limite deste item: {material.lowStockLimit?.toLocaleString("pt-BR")} un)
                      </span>
                    )}
                    {section.reservations && reservedQty > 0 && <span className="stock-reserved">{reservedQty} un reservada{reservedQty === 1 ? "" : "s"} para eventos — indisponível{reservedQty === 1 ? "" : "is"} só nas datas reservadas</span>}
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
                    <h3 className="dm-section">
                      Reservas para eventos <span className="muted">({activeReservations.length} ativa{activeReservations.length === 1 ? "" : "s"})</span>
                    </h3>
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
                <h3 className="dm-section">
                  Movimentações <span className="muted">({movements?.length ?? 0})</span>
                </h3>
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


            <h3 className="dm-section">
              {hasInspections ? "Fotos do item" : "Fotos"} <span className="muted">({material.photos.length})</span>
            </h3>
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
                      <img src={materialPhotoUrl(p.id, 560, 420)} alt={`${material.name} — foto ${i + 1}`} loading="lazy" decoding="async" />
                      <span className="photo-tag">{i === 0 ? "Capa" : formatDate(p.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}


            {/* Vistorias (Comunicação visual): as fotos de cada vistoria abrem ao clicar no card. */}
            {hasInspections && (
              <>
                <div className="section-head">
                  <h3 className="dm-section">
                    Vistorias <span className="muted">({inspections.length})</span>
                  </h3>
                  <button className="btn btn-primary btn-sm" onClick={() => setInspecting(true)}>
                    <ClipboardCheck size={15} /> Nova vistoria
                  </button>
                </div>
                {!latest ? (
                  <NoInspections
                    text="Como fica exposto, este item precisa ser vistoriado de tempos em tempos. Registre a primeira vistoria com fotos e o estado atual."
                    action={
                      <button className="btn btn-primary" onClick={() => setInspecting(true)}>
                        <ClipboardCheck size={18} /> Registrar vistoria
                      </button>
                    }
                  />
                ) : (
                  <InspectionList inspections={inspections} thumbFor={(p) => inspectionPhotoUrl(p.id, 240, 180)} onOpen={(i) => setGalleryId(i.id)} subject="do item" overdue={overdue} />
                )}
              </>
            )}

            <ItemHistory entity="material" id={material.id} refreshKey={`${material.updatedAt}|${material.photos.length}|${inspections.length}|${(material.reservations ?? []).length}`} />
          </>
        )}
      </DetailModal>

      {material && (
        <>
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
            {gallery && (
              <InspectionGallery
                inspection={gallery}
                subtitle={material.name}
                srcFor={inspectionPhotoUrl}
                originalFor={inspectionPhotoOriginalUrl}
                captionFor={(p) => p.notaLocalizacao}
                captionEditor={{
                  kind: "text",
                  label: "Observação de localização",
                  placeholder: "Ex.: quadra 1",
                  maxLength: 120,
                  valueFor: (p) => p.notaLocalizacao,
                  onSave: async (p, value) => {
                    await api.updateInspectionPhotoNote(p.id, value);
                    toast(value ? "Observação salva." : "Observação removida.");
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
            {viewer !== null && (
              <Lightbox
                photos={material.photos}
                startIndex={viewer}
                caption={material.name}
                onClose={() => setViewer(null)}
                onDelete={removePhoto}
                onMakeCover={makeCover}
                srcFor={materialPhotoUrl}
                originalFor={materialPhotoOriginalUrl}
                labelFor={(p) => `${section.label} · ${formatDate(p.createdAt)}`}
              />
            )}
        </>
      )}
    </>
  );
}
