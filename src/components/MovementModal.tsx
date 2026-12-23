import { useState, type FormEvent } from "react";
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { api, type Movement } from "../api";
import { useAuth } from "../auth";
import { useAutoName } from "../preferences";
import { Field, Modal } from "./ui";

export function MovementModal({
  materialId,
  name,
  balance,
  initialType = "saida",
  onClose,
  onSaved,
}: {
  materialId: number;
  name: string;
  balance: number;
  initialType?: "entrada" | "saida";
  onClose: () => void;
  onSaved: (m: Movement) => void;
}) {
  const { user } = useAuth();
  const [type, setType] = useState<"entrada" | "saida">(initialType);
  const [quantity, setQuantity] = useState<number | "">(1);
  const autoName = useAutoName(user.name);
  const [person, setPerson] = useState(autoName);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const qty = Number(quantity) || 0;
  const after = type === "entrada" ? balance + qty : balance - qty;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      onSaved(await api.createMovement(materialId, { type, quantity: qty, person, notes }));
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Registrar movimentação" subtitle={name} onClose={saving ? () => {} : onClose}>
      <form onSubmit={submit} className="form">
        <div className="move-toggle" role="radiogroup" aria-label="Tipo de movimentação">
          <button type="button" role="radio" aria-checked={type === "saida"} className={`move-opt move-saida ${type === "saida" ? "is-selected" : ""}`} onClick={() => setType("saida")}>
            <ArrowUpFromLine size={18} /> Saída
          </button>
          <button type="button" role="radio" aria-checked={type === "entrada"} className={`move-opt move-entrada ${type === "entrada" ? "is-selected" : ""}`} onClick={() => setType("entrada")}>
            <ArrowDownToLine size={18} /> Entrada
          </button>
        </div>
        <div className="form-row">
          <Field label="Quantidade *">
            <input
              type="number"
              min={1}
              className="input"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value === "" ? "" : Number(e.target.value))}
              required
              autoFocus
              disabled={saving}
            />
          </Field>
          <Field label="Responsável *">
            <input className="input" value={person} onChange={(e) => setPerson(e.target.value)} required disabled={saving} />
          </Field>
        </div>
        <Field label="Observação">
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Evento, loja, motivo…" disabled={saving} />
        </Field>
        <p className={`move-preview ${after < 0 ? "is-bad" : ""}`}>
          Saldo: <b>{balance}</b> → <b>{after}</b>
          {after < 0 && " (saldo insuficiente)"}
        </p>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={saving || qty < 1 || after < 0 || !person.trim()}>
            {saving ? "Salvando…" : type === "entrada" ? "Registrar entrada" : "Registrar saída"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
