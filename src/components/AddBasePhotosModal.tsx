import { useState } from "react";
import { PhotoPicker, uploadAll, type PendingPhoto } from "./PhotoPicker";
import { Modal } from "./ui";

/** Adiciona fotos "base" (cadastro) a um item ou veículo — não é vistoria. */
export function AddBasePhotosModal({
  title = "Adicionar fotos",
  subtitle,
  upload,
  onClose,
  onSaved,
}: {
  title?: string;
  subtitle?: string;
  upload: (file: File) => Promise<unknown>;
  onClose: () => void;
  onSaved: (failed: number) => void;
}) {
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [progress, setProgress] = useState<Record<string, "uploading" | "done" | "error">>({});
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    const failed = await uploadAll(0, photos, (_id, f) => upload(f), setProgress);
    onSaved(failed);
  }

  return (
    <Modal title={title} subtitle={subtitle} onClose={saving ? () => {} : onClose} wide>
      <div className="form">
        <PhotoPicker photos={photos} onChange={setPhotos} disabled={saving} progress={progress} showAngle={false} hint="ou escolha várias de uma vez" />
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={saving || photos.length === 0} onClick={submit}>
            {saving ? "Enviando…" : `Enviar ${photos.length || ""} foto${photos.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
