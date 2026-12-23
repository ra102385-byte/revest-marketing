import { useState, type FormEvent } from "react";
import { api, type Material, type MaterialInput } from "../api";
import { ALL_CATEGORIES, MATERIAL_CONDITIONS, sectionByKey, type SectionConfig } from "../lib";
import { Field, Modal } from "./ui";
import { PhotoPicker, uploadAll, type PendingPhoto } from "./PhotoPicker";

export function MaterialForm({
  section: sectionProp,
  material,
  onClose,
  onSaved,
}: {
  /** Obrigatório ao cadastrar; ao editar vem do próprio item. */
  section?: SectionConfig;
  material?: Material;
  onClose: () => void;
  onSaved: (m: Material, failedUploads: number) => void;
}) {
  const section = sectionProp ?? sectionByKey(material!.section);
  const categories = ALL_CATEGORIES.filter((c) => section.categories.includes(c.value));
  const [form, setForm] = useState<MaterialInput>({
    section: section.key,
    name: material?.name ?? "",
    category: material?.category ?? section.categories[0] ?? "outro",
    condition: material?.condition ?? "bom",
    quantity: material?.quantity ?? (section.movements ? 0 : 1),
    location: material?.location ?? "",
    notes: material?.notes ?? "",
  });
  // Baixo estoque configurável por item (Brindes e Consumíveis).
  const [lowOn, setLowOn] = useState(material?.lowStockEnabled ?? false);
  const [lowLimit, setLowLimit] = useState<number | "">(material?.lowStockLimit ?? "");
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [progress, setProgress] = useState<Record<string, "uploading" | "done" | "error">>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof MaterialInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const done = Object.values(progress).filter((s) => s !== "uploading").length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const input: MaterialInput = { ...form, quantity: Number(form.quantity) || 0 };
      if (section.lowStock) {
        if (lowOn && lowLimit === "") throw new Error("Informe o limite do alerta de baixo estoque.");
        input.lowStockEnabled = lowOn;
        input.lowStockLimit = lowOn ? Number(lowLimit) : null;
      }
      if (material && section.movements) delete (input as Partial<MaterialInput>).quantity; // saldo só muda por entrada/saída
      const saved = material ? await api.updateMaterial(material.id, input) : await api.createMaterial(input);
      const failed = photos.length ? await uploadAll(saved.id, photos, (id, f) => api.uploadMaterialPhoto(id, f), setProgress) : 0;
      onSaved(saved, failed);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={material ? `Editar ${section.singular}` : `${section.feminine ? "Nova" : "Novo"} ${section.singular}`}
      subtitle={section.label}
      onClose={saving ? () => {} : onClose}
      wide={!material}
    >
      <form onSubmit={submit} className="form">
        <div className={categories.length ? "form-row" : ""}>
          <Field label="Nome *">
            <input className="input" value={form.name} onChange={set("name")} placeholder={section.nameHint} required autoFocus disabled={saving} />
          </Field>
          {categories.length > 0 && (
            <Field label="Tipo">
              <select className="input" value={form.category} onChange={set("category")} disabled={saving}>
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        {section.condition && !section.inspections && (
          <div className="field">
            <span className="field-label">Estado de conservação</span>
            <div className="condition-picker condition-picker-4" role="radiogroup">
              {MATERIAL_CONDITIONS.map((c) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={form.condition === c.value}
                  key={c.value}
                  className={`condition-opt condition-${c.value} ${form.condition === c.value ? "is-selected" : ""}`}
                  onClick={() => setForm((f) => ({ ...f, condition: c.value }))}
                  disabled={saving}
                >
                  <span className="badge-dot" />
                  <strong>{c.label}</strong>
                  <small>{c.hint}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="form-row">
          {!(material && section.movements) && (
            <Field label={section.movements ? "Quantidade inicial" : "Quantidade"} hint={section.movements ? "Depois, use entradas e saídas para alterar o saldo." : undefined}>
              <input
                type="number"
                min={0}
                className="input"
                value={form.quantity}
                onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value === "" ? ("" as any) : Number(e.target.value) }))}
                disabled={saving}
              />
            </Field>
          )}
          <Field label="Onde está guardado">
            <input className="input" value={form.location} onChange={set("location")} placeholder="Depósito, loja, com a equipe de eventos…" disabled={saving} />
          </Field>
        </div>
        {section.lowStock && (
          <div className="low-stock-box">
            <label className="check">
              <input type="checkbox" checked={lowOn} onChange={(e) => setLowOn(e.target.checked)} disabled={saving} />
              Avisar quando o estoque deste item ficar baixo
            </label>
            {lowOn && (
              <Field label="Limite de baixo estoque *" hint="O item entra no contador “Baixo estoque” quando o saldo for igual ou menor que este número.">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  className="input"
                  value={lowLimit}
                  onChange={(e) => setLowLimit(e.target.value === "" ? "" : Math.max(0, Math.floor(Number(e.target.value))))}
                  placeholder="Ex.: 500"
                  required
                  disabled={saving}
                />
              </Field>
            )}
          </div>
        )}
        <Field label="Observações">
          <textarea
            className="input"
            rows={3}
            value={form.notes}
            onChange={set("notes")}
            placeholder="Medidas, fornecedor, data de compra, campanha…"
            disabled={saving}
          />
        </Field>
        {!material && (
          <div className="field">
            <span className="field-label">Fotos ({photos.length})</span>
            <PhotoPicker
              photos={photos}
              onChange={setPhotos}
              disabled={saving}
              progress={progress}
              showAngle={false}
              hint={section.photoHint}
            />
          </div>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving
              ? photos.length
                ? `Enviando fotos ${done}/${photos.length}…`
                : "Salvando…"
              : material
                ? "Salvar alterações"
                : `Cadastrar ${section.singular}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AddMaterialPhotosModal({ materialId, onClose, onSaved }: { materialId: number; onClose: () => void; onSaved: (failed: number) => void }) {
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [progress, setProgress] = useState<Record<string, "uploading" | "done" | "error">>({});
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    const failed = await uploadAll(materialId, photos, (id, f) => api.uploadMaterialPhoto(id, f), setProgress);
    onSaved(failed);
  }

  return (
    <Modal title="Adicionar fotos" subtitle="As fotos são anexadas a este material" onClose={saving ? () => {} : onClose} wide>
      <div className="form">
        <PhotoPicker
          photos={photos}
          onChange={setPhotos}
          disabled={saving}
          progress={progress}
          showAngle={false}
          hint="ou escolha várias de uma vez"
        />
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
