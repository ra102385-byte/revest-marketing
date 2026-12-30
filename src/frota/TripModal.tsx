import { useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { api, errorText } from "./api";
import { toLocal, toIso, km } from "./format";
import type { Fleet } from "./useFleet";
import type { Action } from "./types";
import { Modal, Field } from "./ui";

const LAST_DRIVER_KEY = "rf-last-driver";

function readLastDriver(): string {
  try {
    return localStorage.getItem(LAST_DRIVER_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveLastDriver(name: string): void {
  if (!name) return;
  try {
    localStorage.setItem(LAST_DRIVER_KEY, name);
  } catch {
    /* armazenamento bloqueado */
  }
}

const titles = { checkout: "Retirar veículo", checkin: "Devolver veículo", edit: "Editar lançamento" };
const buttons = { checkout: "Confirmar Retirada", checkin: "Confirmar Devolução", edit: "Salvar alterações" };
const savedMessages = { checkout: "Retirada registrada.", checkin: "Devolução confirmada.", edit: "Lançamento atualizado." };
const startKmOf = (n?: number) => (n ? String(n) : "");

export default function TripModal({
  action,
  fleet,
  canEditClosed = false,
  onClose,
  onSaved,
}: {
  action: Action;
  fleet: Fleet;
  canEditClosed?: boolean;
  onClose: () => void;
  onSaved: (message?: string) => void;
}) {
  const trip = action.type === "checkout" ? undefined : action.trip;
  const chosen = action.type === "checkout" ? action.vehicle : undefined;
  const [initial] = useState(() => ({
    vehicle: String(chosen?.id ?? ""),
    driver: action.type === "checkout" ? readLastDriver() : (trip?.driverName ?? ""),
    destination: trip?.destination ?? "",
    startKm: String(trip?.startKm ?? startKmOf(chosen?.currentKm)), start: toLocal(trip?.startedAt),
    endKm: String(trip?.endKm ?? ""), end: toLocal(action.type === "edit" ? trip?.endedAt : null),
  }));
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const warnRef = useRef<HTMLDivElement>(null);
  const warnCheckRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    if (k === "startKm" || k === "endKm") setConfirmed(false);
    setF((p) => ({ ...p, [k]: e.target.value }));
  };

  const vehicle = fleet.vehicles.find((v) => v.id === (trip?.vehicleId ?? Number(f.vehicle)));
  const showStart = action.type !== "checkin";
  const showEnd = action.type === "checkin" || (action.type === "edit" && trip?.status === "closed");
  const startKmNum = f.startKm === "" ? null : Number(f.startKm);
  const driven = f.endKm === "" || f.startKm === "" ? null : Number(f.endKm) - Number(f.startKm);
  const invalid = showEnd && driven !== null && driven < 0;
  const taken = action.type === "checkout" && vehicle?.status === "in_use";
  const blockedClosedEdit = action.type === "edit" && trip?.status === "closed" && !canEditClosed;

  const warnings: string[] = [];
  if (action.type === "checkout" && vehicle && startKmNum !== null && !Number.isNaN(startKmNum) && startKmNum < vehicle.currentKm) {
    warnings.push(`KM inicial (${km(startKmNum)}) está menor que o KM atual do veículo (${km(vehicle.currentKm)}).`);
  }
  if (showEnd && !invalid && driven === 0) {
    warnings.push("KM rodado igual a 0 km.");
  }
  if (showEnd && driven !== null && driven > 500) {
    warnings.push(`KM rodado muito alto (${km(driven)} km nesta viagem).`);
  }
  const needsConfirm = warnings.length > 0 && !confirmed;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (blockedClosedEdit) return setError("Faça login na aba Admin para editar uma viagem já encerrada.");
    if (showStart && !f.driver.trim()) return setError("Informe o motorista ou responsável.");
    if (showStart && !f.destination.trim()) return setError("Informe o destino ou cliente.");
    if (showStart) {
      const startKmVal = Number(f.startKm);
      if (f.startKm === "" || !Number.isInteger(startKmVal) || startKmVal < 0) {
        return setError("Informe um KM inicial inteiro válido.");
      }
    }
    if (showEnd) {
      const endKmVal = Number(f.endKm);
      if (f.endKm === "" || !Number.isInteger(endKmVal) || endKmVal < 0) {
        return setError("Informe um KM final inteiro válido.");
      }
    }
    if (showEnd && f.end < (showStart ? f.start : toLocal(trip?.startedAt))) return setError("A devolução não pode ser anterior à retirada.");
    if (needsConfirm) {
      setError("Confirme o alerta de quilometragem antes de continuar.");
      warnRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      warnCheckRef.current?.focus();
      return;
    }
    setBusy(true); setError("");
    try {
      const driverName = f.driver.trim();
      if (action.type === "checkout") {
        await api("/api/fleet/checkout", "POST", {
          vehicleId: Number(f.vehicle), driverName, destination: f.destination.trim(), startKm: Number(f.startKm), startedAt: toIso(f.start),
        });
        saveLastDriver(driverName);
      } else if (action.type === "checkin") {
        await api("/api/fleet/checkin", "POST", { tripId: trip!.id, endKm: Number(f.endKm), endedAt: toIso(f.end) });
      } else {
        // Envia só o que mudou, para não desfazer a alteração de outra pessoa.
        const patch: Record<string, string | number> = {};
        if (driverName !== initial.driver) patch.driverName = driverName;
        if (f.destination.trim() !== initial.destination) patch.destination = f.destination.trim();
        if (f.startKm !== initial.startKm) patch.startKm = Number(f.startKm);
        if (f.start !== initial.start) patch.startedAt = toIso(f.start);
        if (showEnd && f.endKm !== initial.endKm) patch.endKm = Number(f.endKm);
        if (showEnd && f.end !== initial.end) patch.endedAt = toIso(f.end);
        await api(`/api/fleet/trips/${trip!.id}`, "PATCH", patch);
      }
      onSaved(savedMessages[action.type]); onClose();
    } catch (err) { setError(errorText(err)); setBusy(false); fleet.reload(); }
  }

  return (
    <Modal title={titles[action.type]} onClose={onClose}>
      <form onSubmit={submit}>
        {trip && <div className="rf-trip-box rf-muted mb-3 text-sm">
          <b className="rf-tabular rf-text-strong">{vehicle?.plate} · {vehicle?.model}</b>
          <span>{trip.driverName} — {trip.destination}</span>
          <span className="rf-tabular text-xs">KM inicial: {km(trip.startKm)}</span>
        </div>}
        {action.type === "checkout" && <Field label="Veículo">
          <select required className="input" value={f.vehicle} onChange={(e) => {
            const v = fleet.vehicles.find((x) => x.id === Number(e.target.value));
            setConfirmed(false);
            setF((p) => ({ ...p, vehicle: e.target.value, startKm: startKmOf(v?.currentKm) }));
          }}>
            <option value="">Selecione</option>
            {fleet.vehicles.filter((v) => (!v.hiddenInFleet && v.status === "available") || String(v.id) === f.vehicle).map((v) => <option key={v.id} value={v.id}>{v.plate} - {v.model}</option>)}
          </select>
        </Field>}
        {showStart && <>
          <Field label="Motorista / responsável">
            <div className="rf-input-wrap">
              <input
                required
                maxLength={120}
                className={`input ${f.driver ? "rf-input-with-clear" : ""}`.trim()}
                value={f.driver}
                onChange={set("driver")}
              />
              {f.driver && (
                <button
                  type="button"
                  className="rf-input-clear"
                  aria-label="Limpar motorista"
                  title="Limpar motorista"
                  onClick={() => setF((p) => ({ ...p, driver: "" }))}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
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
        {warnings.length > 0 && (
          <div ref={warnRef} role="status" className="rf-alert-warn mb-3 text-sm">
            {warnings.map((w) => <p key={w} className="font-medium">{w}</p>)}
            <label className="rf-check-label">
              <input ref={warnCheckRef} type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>Confirmo que a quilometragem está correta</span>
            </label>
          </div>
        )}
        {taken && (
          <p role="alert" className="rf-alert-error mb-3 text-sm">
            {vehicle?.activeTrip
              ? `Este veículo já está em visita com ${vehicle.activeTrip.driverName} (${vehicle.activeTrip.destination}). Escolha outro.`
              : "Este veículo acabou de ser retirado. Escolha outro."}
          </p>
        )}
        {blockedClosedEdit && <p role="alert" className="rf-alert-error mb-3 text-sm">Faça login na aba Admin para editar uma viagem já encerrada.</p>}
        {error && <p role="alert" className="rf-alert-error mb-3 text-sm">{error}</p>}
        <button type="submit" className="btn primary w-full" disabled={busy || invalid || taken || blockedClosedEdit}>{busy ? "Salvando…" : buttons[action.type]}</button>
      </form>
    </Modal>
  );
}
