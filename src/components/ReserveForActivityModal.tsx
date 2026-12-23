import { useAuth } from "../auth";
import { useAutoName } from "../preferences";
import { useEffect, useState, type FormEvent } from "react";
import { api, type Activity, type MaterialAvailability, type PublicItem } from "../api";
import { brDate } from "../calendar-lib";
import { AvailabilityCalendar } from "./AvailabilityCalendar";
import { ItemPicker } from "./ItemPicker";
import { useToast } from "./toast";
import { Field, Modal, QtyStepper } from "./ui";

/**
 * Reservar material direto da atividade, no Calendário: o evento e as datas já vêm da atividade, só falta escolher o
 * material e a quantidade. A disponibilidade é a do período do evento (reserva por data).
 */
export function ReserveForActivityModal({ activity, onClose, onSaved }: { activity: Activity; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const start = activity.date;
  const end = activity.endDate ?? activity.date;
  const [items, setItems] = useState<PublicItem[] | null>(null);
  const [itemId, setItemId] = useState<number | "">("");
  const [quantity, setQuantity] = useState<number | "">(1);
  const [avail, setAvail] = useState<MaterialAvailability | null>(null);
  const { user } = useAuth();
  const [person, setPerson] = useState(useAutoName(user.name));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .stockItems(start, end)
      .then((all) => setItems(all.filter((i) => i.section === "materiais")))
      .catch((e) => {
        setItems([]);
        setError(e.message);
      });
  }, [start, end]);

  useEffect(() => {
    setAvail(null);
    if (itemId === "") return;
    let alive = true;
    api.materialAvailability(itemId, start, end).then((a) => alive && setAvail(a)).catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [itemId, start, end]);

  const free = avail?.available ?? 0;
  const qty = Number(quantity) || 0;
  const valid = itemId !== "" && !!avail && qty >= 1 && qty <= free;
  const period = end !== start ? `${brDate(start)} a ${brDate(end)}` : brDate(start);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setSaving(true);
    setError("");
    try {
      await api.createReservation(itemId, { activityId: activity.id, quantity: qty, startDate: start, endDate: end, person: person.trim() || undefined });
      toast("Material reservado para o evento.");
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Reservar material" subtitle={`${activity.title} — ${period}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Material *">
          <ItemPicker items={items} value={itemId} onChange={(id) => { setItemId(id); setQuantity(1); }} disabled={saving} disableEmpty placeholder="Escolha o material" />
        </Field>
        {itemId !== "" && (
          <>
            <AvailabilityCalendar materialId={itemId} total={avail?.quantity ?? 0} start={start} end={end} />
            <div className={`res-avail ${avail && (free === 0 || qty > free) ? "is-short" : ""}`} aria-live="polite">
              {!avail ? "Verificando disponibilidade…" : <><b>{free} un livre{free === 1 ? "" : "s"}</b> de {avail.quantity} em {period}.</>}
            </div>
            <Field label="Quantidade *">
              <QtyStepper value={quantity} onChange={setQuantity} min={1} max={Math.max(free, 1)} disabled={saving || free === 0} />
            </Field>
          </>
        )}
        <Field label="Responsável">
          <input className="input" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Quem está reservando" disabled={saving} />
        </Field>
        <p className="muted res-note">A reserva vale só para as datas do evento. O material continua disponível em outras datas.</p>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={!valid || saving}>
            {saving ? "Reservando…" : "Reservar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
