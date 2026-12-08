import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, type Activity, type ActivityType } from "../api";
import { brDate, todayYmd } from "../calendar-lib";
import { Field, Modal } from "./ui";

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Reserva um Material de MKT para um evento do calendário. Sempre há um evento vinculado:
 * ou um evento já existente, ou um novo evento criado aqui mesmo. A quantidade sai do estoque.
 */
export function ReservationModal({
  materialId,
  name,
  balance,
  onClose,
  onSaved,
}: {
  materialId: number;
  name: string;
  balance: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const today = todayYmd();
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [events, setEvents] = useState<Activity[] | null>(null);
  const [types, setTypes] = useState<ActivityType[]>([]);
  const [activityId, setActivityId] = useState<number | "">("");
  const [title, setTitle] = useState("");
  const [typeId, setTypeId] = useState<number | "">("");
  const [quantity, setQuantity] = useState<number | "">(1);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Eventos únicos (sem repetição) que ainda não terminaram.
    api
      .listActivities(today, addDays(today, 365))
      .then((list) => {
        const open = list.filter((a) => a.recurrence === "none" && (a.endDate ?? a.date) >= today).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "pt-BR"));
        setEvents(open);
        // Sem eventos para escolher: já abre criando um novo.
        if (open.length === 0) chooseMode("new");
      })
      .catch((e) => {
        setEvents([]);
        setError(e.message);
      });
    api
      .listTypes()
      .then((list) => {
        setTypes(list);
        setTypeId((cur) => cur || (list.find((t) => t.name === "Eventos") ?? list[0])?.id || "");
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today]);

  function chooseMode(m: "existing" | "new") {
    setMode(m);
    setError("");
    if (m === "new") {
      setStartDate((d) => d || today);
      setEndDate((d) => d || today);
    } else {
      const a = events?.find((x) => x.id === activityId);
      setStartDate(a?.date ?? "");
      setEndDate(a ? a.endDate ?? a.date : "");
    }
  }

  const selected = useMemo(() => events?.find((a) => a.id === activityId), [events, activityId]);

  function pick(id: number | "") {
    setActivityId(id);
    const a = events?.find((x) => x.id === id);
    if (a) {
      setStartDate(a.date);
      setEndDate(a.endDate ?? a.date);
    }
  }

  const qty = Number(quantity) || 0;
  const datesOk = !!startDate && !!endDate && endDate >= startDate;
  const valid = datesOk && qty >= 1 && qty <= balance && (mode === "existing" ? !!selected : !!title.trim() && !!typeId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setSaving(true);
    setError("");
    try {
      if (mode === "existing" && selected) {
        await api.createReservation(materialId, { activityId: selected.id, quantity: qty, startDate, endDate });
      } else {
        // Novo evento no calendário: o servidor cria o evento e já reserva o material (tudo ou nada).
        await api.createActivity({
          title: title.trim(),
          typeId: Number(typeId),
          date: startDate,
          endDate: endDate !== startDate ? endDate : null,
          recurrence: "none",
          stores: [],
          responsibles: [],
          notes: "",
          materials: [{ materialId, quantity: qty }],
        });
      }
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Reservar para evento" subtitle={`${name} — saldo atual: ${balance}`} onClose={saving ? () => {} : onClose}>
      <form onSubmit={submit} className="form">
        <div className="chips chips-tight" role="radiogroup" aria-label="Evento">
          <button type="button" role="radio" aria-checked={mode === "existing"} className={`chip ${mode === "existing" ? "is-active" : ""}`} onClick={() => chooseMode("existing")} disabled={saving}>
            Evento existente
          </button>
          <button type="button" role="radio" aria-checked={mode === "new"} className={`chip ${mode === "new" ? "is-active" : ""}`} onClick={() => chooseMode("new")} disabled={saving}>
            Novo evento
          </button>
        </div>

        {mode === "existing" ? (
          <Field label="Vincular a um evento *">
            <select className="input" value={activityId} onChange={(e) => pick(e.target.value ? Number(e.target.value) : "")} required disabled={saving || !events}>
              <option value="">{events ? (events.length ? "Escolha o evento do calendário" : "Nenhum evento em andamento ou futuro") : "Carregando…"}</option>
              {events?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} — {brDate(a.date)}
                  {a.endDate ? ` a ${brDate(a.endDate)}` : ""}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="form-row">
            <Field label="Nome do evento *">
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Feira de Inverno — Maringá" required autoFocus disabled={saving} />
            </Field>
            <Field label="Tipo *">
              <select className="input" value={typeId} onChange={(e) => setTypeId(Number(e.target.value))} required disabled={saving}>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}

        <div className="form-row">
          <Field label="Data de início *">
            <input type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} required disabled={saving} />
          </Field>
          <Field label="Data de fim *">
            <input type="date" className="input" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} required disabled={saving} />
          </Field>
        </div>
        <Field label="Quantidade *">
          <input className="input" type="number" inputMode="numeric" min={1} max={balance} value={quantity} onChange={(e) => setQuantity(e.target.value === "" ? "" : Number(e.target.value))} required disabled={saving} />
        </Field>
        <p className="muted res-note">
          {mode === "new" ? "O evento será criado no Calendário. " : ""}A quantidade sai do estoque agora e só volta quando você confirmar o retorno (ou se o evento for excluído).
        </p>

        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={saving || !valid}>
            {saving ? "Reservando…" : "Reservar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
