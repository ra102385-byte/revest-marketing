import { useState, type FormEvent } from "react";
import { api, errorText } from "./api";
import { toLocal, toIso, km } from "./format";
import type { Fleet } from "./useFleet";
import type { Action } from "./types";
import { Modal, Field } from "./ui";

const titles = { checkout: "Retirar veículo", checkin: "Devolver veículo", edit: "Editar lançamento" };
const buttons = { checkout: "Confirmar Retirada", checkin: "Confirmar Devolução", edit: "Salvar alterações" };
const startKmOf = (n?: number) => (n ? String(n) : "");

export default function TripModal({ action, fleet, onClose, onSaved }: { action: Action; fleet: Fleet; onClose: () => void; onSaved: () => void }) {
  const trip = action.type === "checkout" ? undefined : action.trip;
  const chosen = action.type === "checkout" ? action.vehicle : undefined;
  const [initial] = useState(() => ({
    vehicle: String(chosen?.id ?? ""), driver: trip?.driverName ?? "", destination: trip?.destination ?? "",
    startKm: String(trip?.startKm ?? startKmOf(chosen?.currentKm)), start: toLocal(trip?.startedAt),
    endKm: String(trip?.endKm ?? ""), end: toLocal(action.type === "edit" ? trip?.endedAt : null),
  }));
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  const vehicle = fleet.vehicles.find((v) => v.id === (trip?.vehicleId ?? Number(f.vehicle)));
  const showStart = action.type !== "checkin";
  const showEnd = action.type === "checkin" || (action.type === "edit" && trip?.status === "closed");
  const driven = f.endKm === "" || f.startKm === "" ? null : Number(f.endKm) - Number(f.startKm);
  const invalid = showEnd && driven !== null && driven < 0;
  const taken = action.type === "checkout" && vehicle?.status === "in_use";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (showStart && !f.destination.trim()) return setError("Informe o destino ou cliente.");
    if (showEnd && f.end < (showStart ? f.start : toLocal(trip?.startedAt))) return setError("A devolução não pode ser anterior à retirada.");
    setBusy(true); setError("");
    try {
      if (action.type === "checkout") {
        await api("/api/fleet/checkout", "POST", {
          vehicleId: Number(f.vehicle), driverName: f.driver, destination: f.destination, startKm: Number(f.startKm), startedAt: toIso(f.start),
        });
      } else if (action.type === "checkin") {
        await api("/api/fleet/checkin", "POST", { tripId: trip!.id, endKm: Number(f.endKm), endedAt: toIso(f.end) });
      } else {
        // Envia só o que mudou, para não desfazer a alteração de outra pessoa.
        const patch: Record<string, string | number> = {};
        if (f.driver !== initial.driver) patch.driverName = f.driver;
        if (f.destination !== initial.destination) patch.destination = f.destination;
        if (f.startKm !== initial.startKm) patch.startKm = Number(f.startKm);
        if (f.start !== initial.start) patch.startedAt = toIso(f.start);
        if (showEnd && f.endKm !== initial.endKm) patch.endKm = Number(f.endKm);
        if (showEnd && f.end !== initial.end) patch.endedAt = toIso(f.end);
        await api(`/api/fleet/trips/${trip!.id}`, "PATCH", patch);
      }
      onSaved(); onClose();
    } catch (err) { setError(errorText(err)); setBusy(false); fleet.reload(); }
  }

  return (
    <Modal title={titles[action.type]} onClose={onClose}>
      <form onSubmit={submit}>
        {trip && <p className="rf-trip-box rf-muted mb-3 text-sm">
          <b className="rf-tabular text-[#F4F4F5]">{vehicle?.plate} · {vehicle?.model}</b>
          <span>{trip.driverName} — {trip.destination}</span>
          <span className="rf-tabular text-xs">KM inicial: {km(trip.startKm)}</span>
        </p>}
        {action.type === "checkout" && <Field label="Veículo">
          <select required className="input" value={f.vehicle} onChange={(e) => {
            const v = fleet.vehicles.find((x) => x.id === Number(e.target.value));
            setF((p) => ({ ...p, vehicle: e.target.value, startKm: startKmOf(v?.currentKm) }));
          }}>
            <option value="">Selecione</option>
            {fleet.vehicles.filter((v) => v.status === "available" || String(v.id) === f.vehicle).map((v) => <option key={v.id} value={v.id}>{v.plate} - {v.model}</option>)}
          </select>
        </Field>}
        {showStart && <>
          <Field label="Motorista / responsável">
            <input required maxLength={120} list="frota-motoristas" className="input" value={f.driver} onChange={set("driver")} />
            <datalist id="frota-motoristas">{fleet.drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.name} />)}</datalist>
          </Field>
          <Field label="Destino / cliente da visita"><input required maxLength={200} className="input" value={f.destination} onChange={set("destination")} /></Field>
          <Field label="KM inicial"><input required type="number" inputMode="numeric" min="0" step="1" className="input rf-tabular" value={f.startKm} onChange={set("startKm")} /></Field>
          <Field label="Horário de saída"><input required type="datetime-local" className="input rf-tabular" value={f.start} onChange={set("start")} /></Field>
        </>}
        {showEnd && <>
          <Field label="KM final">
            <input required type="number" inputMode="numeric" min={f.startKm} step="1" className="input rf-tabular" value={f.endKm} onChange={set("endKm")} aria-invalid={invalid} />
          </Field>
          {invalid && <p className="rf-alert-error mb-3 text-sm">O KM final deve ser igual ou maior que {km(Number(f.startKm))}.</p>}
          <Field label="Horário de devolução"><input required type="datetime-local" className="input rf-tabular" value={f.end} onChange={set("end")} /></Field>
          <div className="rf-km-highlight mb-3">
            <span className="rf-muted block text-xs font-semibold uppercase tracking-wider">KM rodado</span>
            <div className="rf-km-highlight-value mt-1">{driven === null || invalid ? "--" : km(driven)}</div>
          </div>
        </>}
        {taken && <p role="alert" className="rf-alert-error mb-3 text-sm">Este veículo acabou de ser retirado. Escolha outro.</p>}
        {error && <p role="alert" className="rf-alert-error mb-3 text-sm">{error}</p>}
        <button type="submit" className="btn primary w-full" disabled={busy || invalid || taken}>{busy ? "Salvando…" : buttons[action.type]}</button>
      </form>
    </Modal>
  );
}
