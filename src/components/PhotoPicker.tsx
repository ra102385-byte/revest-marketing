import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Trash2 } from "lucide-react";
import { ANGLES, type Angle } from "../lib";

export type PendingPhoto = { key: string; file: File; url: string; angle: Angle; /** Localização da foto (só Comunicação visual). */ note?: string };

const DEFAULT_ORDER: Angle[] = ["frente", "lateral_direita", "traseira", "lateral_esquerda", "teto"];

export function PhotoPicker({
  photos,
  onChange,
  disabled,
  progress,
  showAngle = true,
  showNote = false,
  hint = "ou escolha várias de uma vez — frente, laterais, traseira e detalhes",
}: {
  photos: PendingPhoto[];
  onChange: (p: PendingPhoto[]) => void;
  disabled?: boolean;
  progress?: Record<string, "uploading" | "done" | "error">;
  showAngle?: boolean;
  /** Mostra, abaixo de cada miniatura, o campo "Localização" (vira a legenda da foto na galeria). */
  showNote?: boolean;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<string[]>([]);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];
    };
  }, []);

  function add(files: FileList | File[] | null) {
    if (!files) return;
    const images = Array.from(files).filter((f) => f.type.startsWith("image/"));
    const next = images.map((file, i) => {
      const url = URL.createObjectURL(file);
      urlsRef.current.push(url);
      return {
        key: `${Date.now()}-${i}-${file.name}`,
        file,
        url,
        angle: DEFAULT_ORDER[photos.length + i] ?? ("detalhe" as Angle),
      };
    });
    onChange([...photos, ...next]);
  }

  function remove(key: string) {
    const p = photos.find((x) => x.key === key);
    if (p) {
      URL.revokeObjectURL(p.url);
      urlsRef.current = urlsRef.current.filter((u) => u !== p.url);
    }
    onChange(photos.filter((x) => x.key !== key));
  }

  return (
    <div className="picker">
      <div
        className={`dropzone ${dragging ? "dropzone-active" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) add(e.dataTransfer.files);
        }}
      >
        <ImagePlus size={28} strokeWidth={1.6} />
        <div>
          <strong>Arraste as fotos aqui</strong>
          <span>{hint}</span>
        </div>
        <div className="dropzone-actions">
          <button type="button" className="btn btn-dark btn-sm" disabled={disabled} onClick={() => inputRef.current?.click()}>
            <ImagePlus size={16} /> Escolher fotos
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={() => cameraRef.current?.click()}>
            <Camera size={16} /> Câmera
          </button>
        </div>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
      </div>

      {photos.length > 0 && (
        <ul className="pending-grid">
          {photos.map((p) => (
            <li key={p.key} className={`pending pending-${progress?.[p.key] ?? "idle"}`}>
              <img src={p.url} alt="" />
              {progress?.[p.key] && (
                <span className="pending-status">
                  {progress[p.key] === "uploading" ? "Enviando…" : progress[p.key] === "done" ? "Enviada" : "Falhou"}
                </span>
              )}
              <div className="pending-bar">
                {showAngle ? (
                <select
                  value={p.angle}
                  disabled={disabled}
                  onChange={(e) => onChange(photos.map((x) => (x.key === p.key ? { ...x, angle: e.target.value as Angle } : x)))}
                  aria-label="Ângulo da foto"
                >
                  {ANGLES.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </select>
                ) : (
                  <span className="pending-name">{p.file.name}</span>
                )}
                <button type="button" className="icon-btn icon-btn-sm" disabled={disabled} onClick={() => remove(p.key)} aria-label="Remover foto">
                  <Trash2 size={15} />
                </button>
              </div>
              {showNote && (
                <input
                  className="input pending-note"
                  value={p.note ?? ""}
                  maxLength={120}
                  disabled={disabled}
                  onChange={(e) => onChange(photos.map((x) => (x.key === p.key ? { ...x, note: e.target.value } : x)))}
                  placeholder="Localização (ex: Quadra 1, Entrada)"
                  aria-label="Localização da foto"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Envia as fotos em sequência, atualizando o progresso de cada uma. Retorna quantas falharam. */
export async function uploadAll(
  inspectionId: number,
  photos: PendingPhoto[],
  upload: (id: number, f: File, a: Angle, note?: string) => Promise<unknown>,
  setProgress: (fn: (p: Record<string, "uploading" | "done" | "error">) => Record<string, "uploading" | "done" | "error">) => void,
) {
  let failed = 0;
  let next = 0;
  // Até 3 fotos ao mesmo tempo (comprime e envia): bem mais rápido que uma a uma, sem sobrecarregar o celular.
  const worker = async () => {
    while (next < photos.length) {
      const p = photos[next++];
      setProgress((s) => ({ ...s, [p.key]: "uploading" }));
      try {
        await upload(inspectionId, p.file, p.angle, p.note);
        setProgress((s) => ({ ...s, [p.key]: "done" }));
      } catch {
        failed++;
        setProgress((s) => ({ ...s, [p.key]: "error" }));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, photos.length) }, worker));
  return failed;
}
