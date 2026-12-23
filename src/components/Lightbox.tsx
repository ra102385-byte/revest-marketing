import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ImageUp, Trash2, X } from "lucide-react";
import type { Photo } from "../api";
import { angleLabel, photoOriginalUrl, photoUrl } from "../lib";
import { useBodyScrollLock } from "./scrollLock";

type LightboxPhoto = { id: number; angle?: string };

export function Lightbox<P extends LightboxPhoto = Photo>({
  photos,
  startIndex,
  caption,
  onClose,
  onDelete,
  onMakeCover,
  srcFor = photoUrl,
  originalFor = photoOriginalUrl,
  labelFor = (p) => (p.angle ? angleLabel(p.angle) : "Foto"),
}: {
  photos: P[];
  startIndex: number;
  caption?: string;
  onClose: () => void;
  onDelete?: (p: P) => void;
  /** Define esta foto como capa do item/veículo (só quando fizer sentido). */
  onMakeCover?: (p: P) => void;
  srcFor?: (id: number, w: number, h?: number) => string;
  originalFor?: (id: number) => string;
  labelFor?: (p: P) => string;
}) {
  const [i, setI] = useState(startIndex);
  const photo = photos[i];
  const go = (d: number) => {
    if (photos.length <= 1) return;
    setI((x) => (x + d + photos.length) % photos.length);
  };

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const lenRef = useRef(photos.length);
  lenRef.current = photos.length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key === "ArrowRight" && lenRef.current > 1) setI((x) => (x + 1) % lenRef.current);
      if (e.key === "ArrowLeft" && lenRef.current > 1) setI((x) => (x - 1 + lenRef.current) % lenRef.current);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useBodyScrollLock();

  if (!photo) return null;
  return (
    <div className="lightbox" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <header className="lightbox-head">
        <div>
          <strong>{labelFor(photo)}</strong>
          <span>
            {i + 1} de {photos.length}
            {caption ? ` · ${caption}` : ""}
          </span>
        </div>
        <div className="lightbox-tools">
          <a className="icon-btn icon-btn-light" href={originalFor(photo.id)} target="_blank" rel="noreferrer" aria-label="Abrir original">
            <Download size={19} />
          </a>
          {onMakeCover && (
            <button className="icon-btn icon-btn-light" onClick={() => onMakeCover(photo)} aria-label="Definir como capa" title="Definir como capa">
              <ImageUp size={19} />
            </button>
          )}
          {onDelete && (
            <button className="icon-btn icon-btn-light" onClick={() => onDelete(photo)} aria-label="Excluir foto">
              <Trash2 size={19} />
            </button>
          )}
          <button className="icon-btn icon-btn-light" onClick={onClose} aria-label="Fechar">
            <X size={22} />
          </button>
        </div>
      </header>
      <div className="lightbox-stage" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        {photos.length > 1 && (
          <button className="lightbox-nav lightbox-prev" onClick={() => go(-1)} aria-label="Anterior">
            <ChevronLeft size={28} />
          </button>
        )}
        <img key={photo.id} src={srcFor(photo.id, 1800)} alt={labelFor(photo)} />
        {photos.length > 1 && (
          <button className="lightbox-nav lightbox-next" onClick={() => go(1)} aria-label="Próxima">
            <ChevronRight size={28} />
          </button>
        )}
      </div>
      {photos.length > 1 && (
        <div className="lightbox-strip">
          {photos.map((p, idx) => (
            <button key={p.id} className={idx === i ? "is-active" : ""} onClick={() => setI(idx)}>
              <img src={srcFor(p.id, 120, 90)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
