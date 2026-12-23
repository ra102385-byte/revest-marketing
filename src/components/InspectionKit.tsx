import { useState, type ReactNode } from "react";
import { Camera, Check, ClipboardCheck, ImagePlus, Pencil, Trash2, X } from "lucide-react";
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

/** Como a legenda das fotos pode ser editada depois de salva: texto livre ou escolha entre opções pré-definidas. */
export type CaptionEditor<P> = {
  kind: "text" | "select";
  /** Só para kind = "select": as opções permitidas. */
  options?: { value: string; label: string }[];
  /** Valor atual (texto ou value da opção). */
  valueFor: (p: P) => string;
  /** Rótulo do campo e placeholder (texto livre). */
  label: string;
  placeholder?: string;
  maxLength?: number;
  /** Persiste o novo valor; deve lançar erro se falhar. */
  onSave: (p: P, value: string) => Promise<void>;
};

/** Edição da legenda de uma foto, direto no card (lápis → campo → confirmar). */
function CaptionEdit<P>({ photo, editor }: { photo: P; editor: CaptionEditor<P> }) {
  const current = editor.valueFor(photo);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(current);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  function open() {
    setValue(current);
    setErr("");
    setEditing(true);
  }
  async function save() {
    if (editor.kind === "select" && !value) return setErr("Escolha uma opção.");
    setSaving(true);
    setErr("");
    try {
      await editor.onSave(photo, value.trim());
      setEditing(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!editing)
    return (
      <button type="button" className="photo-edit-btn" onClick={open} aria-label={`${current ? "Editar" : "Adicionar"} ${editor.label.toLowerCase()}`}>
        <Pencil size={13} /> {current ? "Editar" : `Adicionar ${editor.label.toLowerCase()}`}
      </button>
    );

  return (
    <div className="photo-edit">
      {editor.kind === "select" ? (
        <select className="input" value={value} onChange={(e) => setValue(e.target.value)} disabled={saving} aria-label={editor.label} autoFocus>
          {!value && <option value="">Escolha…</option>}
          {editor.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="input"
          value={value}
          maxLength={editor.maxLength ?? 120}
          placeholder={editor.placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setEditing(false);
            }
          }}
          disabled={saving}
          aria-label={editor.label}
          autoFocus
        />
      )}
      <div className="photo-edit-actions">
        <button type="button" className="btn btn-dark btn-sm" onClick={save} disabled={saving}>
          <Check size={14} /> Salvar
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)} disabled={saving}>
          <X size={14} /> Cancelar
        </button>
      </div>
      {err && <span className="photo-edit-err">{err}</span>}
    </div>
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
  captionEditor,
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
  /** Se informado, cada foto ganha um botão para adicionar/editar a legenda mesmo depois de salva. */
  captionEditor?: CaptionEditor<P>;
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
                <li key={p.id} className={captionEditor ? "has-caption-edit" : undefined}>
                  <button onClick={() => setViewer(i)} aria-label={caption ? `Ver foto: ${caption}` : `Ver foto ${i + 1}`}>
                    <img src={srcFor(p.id, 560, 420)} alt={caption} loading="lazy" decoding="async" />
                    {caption && <span className="photo-tag">{caption}</span>}
                  </button>
                  {captionEditor && <CaptionEdit photo={p} editor={captionEditor} />}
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
