import { useAuth } from "../auth";
import { useAutoName } from "../preferences";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AvailabilityCalendar } from "./AvailabilityCalendar";
import { api, type Activity, type ActivityType, type MaterialAvailability } from "../api";
import { brDate, todayYmd } from "../calendar-lib";
import { Field, Modal } from "./ui";

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Reserva um Material de MKT para um evento do calendário. Sempre há um evento vinculado:
 * ou um evento já existente, ou um novo evento criado aqui mesmo. A reserva vale só nas datas do evento:
 * o item continua livre em qualquer outra data (a disponibilidade é checada no período escolhido).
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
  const { user } = useAuth();
  const [person, setPerson] = useState(useAutoName(user.name));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    // Eventos únicos (sem repetição) que ainda não terminaram.
    api
      .listActivities(today, addDays(today, 365))
      .then((list) => {
        if (!alive) return;
        const open = list.filter((a) => a.recurrence === "none" && (a.endDate ?? a.date) >= today).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "pt-BR"));
        setEvents(open);
        // Sem eventos para escolher: já abre criando um novo.
        if (open.length === 0) chooseMode("new");
      })
      .catch((e) => {
        if (!alive) return;
        setEvents([]);
        setError(e.message);
      });
    api
      .listTypes()
      .then((list) => {
        if (!alive) return;
        setTypes(list);
        setTypeId((cur) => cur || (list.find((t) => t.name === "Eventos") ?? list[0])?.id || "");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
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

  // Disponibilidade no período escolhido (só as datas reservadas ficam ocupadas, sem folga extra).
  const [avail, setAvail] = useState<MaterialAvailability | null>(null);
  const [availError, setAvailError] = useState("");
  useEffect(() => {
    setAvail(null);
    setAvailError("");
    if (!datesOk) return;
    let alive = true;
    api
      .materialAvailability(materialId, startDate, endDate)
      .then((a) => alive && setAvail(a))
      .catch((e) => alive && setAvailError(e.message));
    return () => {
      alive = false;
    };
  }, [materialId, startDate, endDate, datesOk]);
  const free = avail ? avail.available : balance;
  const valid = datesOk && !!avail && qty >= 1 && qty <= free && (mode === "existing" ? !!selected : !!title.trim() && !!typeId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setSaving(true);
    setError("");
    try {
      if (mode === "existing" && selected) {
        await api.createReservation(materialId, { activityId: selected.id, quantity: qty, startDate, endDate, person: person.trim() || undefined });
      } else {
        // Novo evento no calendário: o servidor cria o evento e já reserva o material (tudo ou nada).
        await api.createActivity({
          title: title.trim(),
          typeId: Number(typeId),
          date: startDate,
          endDate: endDate !== startDate ? endDate : null,
          recurrence: "none",
          stores: [],
          responsibles: person.trim() ? [person.trim()] : [],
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
    <Modal title="Reservar para evento" subtitle={`${name} — saldo: ${balance}`} onClose={saving ? () => {} : onClose}>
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
        <AvailabilityCalendar
          materialId={materialId}
          total={balance}
          start={startDate}
          end={endDate}
          onPick={
            mode === "new"
              ? (d) => {
                  // 1º clique = início; 2º clique (depois do início) = fim; clique antes do início recomeça.
                  if (!startDate || (startDate && endDate && endDate !== startDate) || d < startDate) {
                    setStartDate(d);
                    setEndDate(d);
                  } else setEndDate(d);
                }
              : undefined
          }
        />
        <Field label="Responsável">
          <input className="input" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Quem está reservando" disabled={saving} />
        </Field>
        <Field label="Quantidade *">
          <input className="input" type="number" inputMode="numeric" min={1} max={Math.max(free, 1)} value={quantity} onChange={(e) => setQuantity(e.target.value === "" ? "" : Number(e.target.value))} required disabled={saving} />
        </Field>
        {datesOk && (
          <div className={`res-avail ${avail && free === 0 ? "is-none" : avail && qty > free ? "is-short" : ""}`} aria-live="polite">
            {availError ? (
              availError
            ) : !avail ? (
              "Verificando disponibilidade…"
            ) : (
              <>
                <b>
                  {free} un livre{free === 1 ? "" : "s"}
                </b>{" "}
                de {avail.quantity} em {brDate(startDate)}
                {endDate !== startDate ? ` a ${brDate(endDate)}` : ""}.
                {avail.conflicts.length > 0 && (
                  <>
                    {" "}
                    Já reservado: {avail.conflicts.slice(0, 3).map((r) => `${r.eventTitle || "evento"} (${brDate(r.startDate)}${r.endDate !== r.startDate ? ` a ${brDate(r.endDate)}` : ""}, ${r.quantity} un)`).join("; ")}.
                  </>
                )}
              </>
            )}
          </div>
        )}
        <p className="muted res-note">
          {mode === "new" ? "O evento será criado no Calendário. " : ""}A reserva vale só para as datas do evento: o material continua disponível em qualquer outra data. O saldo do estoque não é descontado.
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
