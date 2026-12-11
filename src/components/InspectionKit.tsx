import { useState, type ReactNode } from "react";
import { Camera, ClipboardCheck, ImagePlus, Trash2 } from "lucide-react";
import type { Condition, MaterialCondition } from "../lib";
import { formatDate, relativeDays } from "../lib";
import { Lightbox } from "./Lightbox";
import { ConditionBadge, Modal } from "./ui";

/** O que a lista e a galeria precisam saber de uma vistoria (veículo ou item de Comunicação visual). */
export type InspRow = {
  id: number;
  condition: Condition | MaterialCondition;
  inspector: string;
  notes: string;
  inspectedAt: string;
  photos: { id: number }[];
};

/**
 * Histórico de vistorias em cards. As fotos NÃO aparecem na lista: só uma miniatura de prévia e o total.
 * A galeria completa abre ao clicar no card (`onOpen`).
 */
export function InspectionList<I extends InspRow>({
  inspections,
  thumbFor,
  onOpen,
  subject,
  overdue,
}: {
  inspections: I[];
  /** Miniatura da primeira foto da vistoria. */
  thumbFor: (photo: I["photos"][number]) => string;
  onOpen: (i: I) => void;
  /** Ex.: "da plotagem", "do item". */
  subject: string;
  /** A vistoria mais recente já passou do prazo? */
  overdue: boolean;
}) {
  return (
    <ol className="insp-list">
      {inspections.map((i, idx) => (
        <li key={i.id}>
          <button className={`insp-card insp-${i.condition} ${idx === 0 ? "is-latest" : ""}`} onClick={() => onOpen(i)} title="Abrir a galeria desta vistoria">
            <span className="insp-thumb">
              {i.photos[0] ? <img src={thumbFor(i.photos[0])} alt="" loading="lazy" decoding="async" /> : <Camera size={22} strokeWidth={1.5} />}
            </span>
            <span className="insp-main">
              {idx === 0 && <span className="eyebrow">Estado atual {subject}</span>}
              <span className="insp-top">
                <ConditionBadge condition={i.condition} />
                <span className="insp-date">
                  {formatDate(i.inspectedAt)}
                  {idx === 0 && ` (${relativeDays(i.inspectedAt)})`}
                </span>
                {i.inspector && <span className="muted">· {i.inspector}</span>}
              </span>
              {idx === 0 && overdue && <span className="overdue">Recomendada nova vistoria</span>}
              {i.notes && <span className="insp-notes">{i.notes}</span>}
              <span className="insp-photos">
                <Camera size={14} /> {i.photos.length} foto{i.photos.length === 1 ? "" : "s"} · ver galeria
              </span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Galeria completa de UMA vistoria (abre ao clicar no card): estado, observações e todas as fotos com legenda. */
export function InspectionGallery<P extends { id: number }>({
  inspection,
  subtitle,
  srcFor,
  originalFor,
  captionFor,
  onClose,
  onAddPhotos,
  onDeleteInspection,
  onDeletePhoto,
  onMakeCover,
}: {
  inspection: InspRow & { photos: P[] };
  subtitle: string;
  srcFor: (id: number, w: number, h?: number) => string;
  originalFor: (id: number) => string;
  /** Legenda de cada foto (ângulo fixo nos veículos; localização em Comunicação visual). Vazio = sem legenda. */
  captionFor: (p: P) => string;
  onClose: () => void;
  onAddPhotos: () => void;
  onDeleteInspection: () => void;
  onDeletePhoto: (p: P) => void;
  /** Usar uma foto desta vistoria como capa do item (ação explícita). */
  onMakeCover: (p: P) => void;
}) {
  const [viewer, setViewer] = useState<number | null>(null);
  const photos = inspection.photos as unknown as P[];
  return (
    <Modal title={`Vistoria de ${formatDate(inspection.inspectedAt)}`} subtitle={subtitle} onClose={() => viewer === null && onClose()} wide>
      <div className="insp-detail">
        <div className="insp-top">
          <ConditionBadge condition={inspection.condition} />
          <span className="muted">{relativeDays(inspection.inspectedAt)}</span>
          {inspection.inspector && <span className="muted">· Por {inspection.inspector}</span>}
        </div>
        {inspection.notes && <blockquote className="insp-quote">{inspection.notes}</blockquote>}
        <div className="insp-actions">
          <button className="btn btn-dark btn-sm" onClick={onAddPhotos}>
            <ImagePlus size={15} /> Adicionar fotos
          </button>
          <button className="btn btn-ghost btn-sm btn-danger" onClick={onDeleteInspection}>
            <Trash2 size={15} /> Excluir vistoria
          </button>
        </div>

        {photos.length === 0 ? (
          <button className="photos-empty" onClick={onAddPhotos}>
            <ImagePlus size={24} strokeWidth={1.5} />
            Nenhuma foto nesta vistoria — clique para adicionar
          </button>
        ) : (
          <ul className="photo-grid photo-grid-lg">
            {photos.map((p, i) => {
              const caption = captionFor(p);
              return (
                <li key={p.id}>
                  <button onClick={() => setViewer(i)} aria-label={caption ? `Ver foto: ${caption}` : `Ver foto ${i + 1}`}>
                    <img src={srcFor(p.id, 560, 420)} alt={caption} loading="lazy" decoding="async" />
                    {caption && <span className="photo-tag">{caption}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {viewer !== null && (
        <Lightbox
          photos={photos}
          startIndex={viewer}
          caption={formatDate(inspection.inspectedAt)}
          onClose={() => setViewer(null)}
          onDelete={(p) => {
            setViewer(null);
            onDeletePhoto(p);
          }}
          onMakeCover={(p) => {
            setViewer(null);
            onMakeCover(p);
          }}
          srcFor={srcFor}
          originalFor={originalFor}
          labelFor={(p) => captionFor(p as unknown as P)}
        />
      )}
    </Modal>
  );
}

/** Estado vazio de "Vistorias". */
export function NoInspections({ text, action }: { text: string; action: ReactNode }) {
  return (
    <div className="insp-empty">
      <ClipboardCheck size={30} strokeWidth={1.5} />
      <strong>Nenhuma vistoria ainda</strong>
      <p className="muted">{text}</p>
      {action}
    </div>
  );
}
