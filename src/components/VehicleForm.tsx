import { useState, type FormEvent } from "react";
import { api, type Vehicle, type VehicleInput } from "../api";
import { Field, Modal } from "./ui";

export function VehicleForm({
  vehicle,
  onClose,
  onSaved,
}: {
  vehicle?: Vehicle;
  onClose: () => void;
  onSaved: (v: Vehicle) => void;
}) {
  const [form, setForm] = useState<VehicleInput>({
    plate: vehicle?.plate ?? "",
    model: vehicle?.model ?? "",
    unit: vehicle?.unit ?? "",
    driver: vehicle?.driver ?? "",
    notes: vehicle?.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof VehicleInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const saved = vehicle ? await api.updateVehicle(vehicle.id, form) : await api.createVehicle(form);
      onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title={vehicle ? "Editar veículo" : "Novo veículo"} subtitle="Dados de identificação do veículo da frota" onClose={onClose}>
      <form onSubmit={submit} className="form">
        <div className="form-row">
          <Field label="Placa *">
            <input
              className="input input-plate"
              value={form.plate}
              onChange={(e) => setForm((f) => ({ ...f, plate: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "") }))}
              placeholder="ABC1D23"
              maxLength={8}
              required
              autoFocus
            />
          </Field>
          <Field label="Modelo *">
            <input className="input" value={form.model} onChange={set("model")} placeholder="Fiat Fiorino 2023" required />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Unidade / setor">
            <input className="input" value={form.unit} onChange={set("unit")} placeholder="Filial Centro" />
          </Field>
          <Field label="Motorista responsável">
            <input className="input" value={form.driver} onChange={set("driver")} placeholder="Nome do motorista" />
          </Field>
        </div>
        <Field label="Observações">
          <textarea className="input" rows={3} value={form.notes} onChange={set("notes")} placeholder="Tipo de plotagem, fornecedor, data de aplicação…" />
        </Field>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? "Salvando…" : vehicle ? "Salvar alterações" : "Cadastrar veículo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
