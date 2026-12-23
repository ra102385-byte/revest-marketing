import { useAuth } from "../auth";
import { useAutoName } from "../preferences";
import { useState, type FormEvent } from "react";
import { api, type MaterialInspection } from "../api";
import { MATERIAL_CONDITIONS, type MaterialCondition } from "../lib";
import { todayYmd } from "../calendar-lib";
import { Field, Modal } from "./ui";
import { PhotoPicker, uploadAll, type PendingPhoto } from "./PhotoPicker";

/** Nova vistoria de um item de Comunicação visual (lona, painel…): estado, fotos, data, responsável e observações. */
export function MaterialInspectionForm({
  materialId,
  name,
  onClose,
  onSaved,
}: {
  materialId: number;
  name: string;
  onClose: () => void;
  onSaved: (failedUploads: number) => void;
}) {
  const [condition, setCondition] = useState<MaterialCondition | null>(null);
  const [date, setDate] = useState(() => todayYmd());
  const { user } = useAuth();
  // Sem localStorage compartilhado: o nome vem do usuário logado e só se a preferência "preenchimento automático" estiver ligada.
  const [inspector, setInspector] = useState(useAutoName(user.name));
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [progress, setProgress] = useState<Record<string, "uploading" | "done" | "error">>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const done = Object.values(progress).filter((s) => s !== "uploading").length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!condition) return setError("Selecione o estado atual do item.");
    setSaving(true);
    setError("");
    try {
      const inspection: MaterialInspection = await api.createMaterialInspection(materialId, {
        condition,
        inspector,
        notes,
        inspectedAt: new Date(`${date}T12:00:00`).toISOString(),
      });
      const failed = await uploadAll(inspection.id, photos, (id, f, _a, note) => api.uploadInspectionPhoto(id, f, note), setProgress);
      onSaved(failed);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Nova vistoria" subtitle={`Registre o estado atual de “${name}”`} onClose={saving ? () => {} : onClose} wide>
      <form onSubmit={submit} className="form">
        <div className="field">
          <span className="field-label">Estado atual *</span>
          <div className="condition-picker condition-picker-4" role="radiogroup">
            {MATERIAL_CONDITIONS.map((c) => (
              <button
                type="button"
                role="radio"
                aria-checked={condition === c.value}
                key={c.value}
                className={`condition-opt condition-${c.value} ${condition === c.value ? "is-selected" : ""}`}
                onClick={() => setCondition(c.value)}
                disabled={saving}
              >
                <span className="badge-dot" />
                <strong>{c.label}</strong>
                <small>{c.hint}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field-label">Fotos ({photos.length})</span>
          <PhotoPicker
            photos={photos}
            onChange={setPhotos}
            disabled={saving}
            progress={progress}
            showAngle={false}
            showNote
            hint="ou escolha várias de uma vez — visão geral, cantos, ilhoses, trechos desbotados ou rasgados"
          />
        </div>

        <div className="form-row">
          <Field label="Data da vistoria">
            <input type="date" className="input" value={date} max={todayYmd()} onChange={(e) => setDate(e.target.value)} disabled={saving} />
          </Field>
          <Field label="Responsável pela vistoria">
            <input className="input" value={inspector} onChange={(e) => setInspector(e.target.value)} placeholder="Seu nome" disabled={saving} />
          </Field>
        </div>
        <Field label="Observações">
          <textarea
            className="input"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex.: ilhós solto no canto direito, cor desbotada, lona com mofo…"
            disabled={saving}
          />
        </Field>

        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? (photos.length ? `Enviando fotos ${done}/${photos.length}…` : "Salvando…") : "Salvar vistoria"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Anexa mais fotos a uma vistoria já registrada. */
export function AddInspectionPhotosModal({ inspectionId, onClose, onSaved }: { inspectionId: number; onClose: () => void; onSaved: (failed: number) => void }) {
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [progress, setProgress] = useState<Record<string, "uploading" | "done" | "error">>({});
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    const failed = await uploadAll(inspectionId, photos, (id, f, _a, note) => api.uploadInspectionPhoto(id, f, note), setProgress);
    onSaved(failed);
  }

  return (
    <Modal title="Adicionar fotos" subtitle="As fotos são anexadas a esta vistoria" onClose={saving ? () => {} : onClose} wide>
      <div className="form">
        <PhotoPicker photos={photos} onChange={setPhotos} disabled={saving} progress={progress} showAngle={false} showNote hint="ou escolha várias de uma vez" />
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
