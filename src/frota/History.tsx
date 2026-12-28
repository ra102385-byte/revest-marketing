import { useCallback, useEffect, useState } from "react";
import { api, errorText, q } from "./api";
import { fmt, km } from "./format";
import { usePoll, type Fleet } from "./useFleet";
import type { Action, HistoryTrip } from "./types";
import { Modal } from "./ui";

const none: HistoryTrip[] = [];
type Props = { fleet: Fleet; unit: string; open: (a: Action) => void; isAdmin: boolean; version: number; onSaved: () => void };

export default function History({ fleet, unit, open, isAdmin, version, onSaved }: Props) {
  const [f, setF] = useState({ vehicle: "", driver: "", status: "", from: "", to: "" });
  const [removing, setRemoving] = useState<HistoryTrip>();
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(50);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const load = useCallback(() => api<HistoryTrip[]>(`/api/fleet/trips?${q({ unit, from: f.from, to: f.to })}`), [unit, f.from, f.to]);
  const trips = usePoll(load, none);
  useEffect(() => { if (version) trips.reload(); }, [version]);

  const drivers = [...new Set(trips.data.map((t) => t.driverName))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const list = trips.data.filter((t) => (!f.vehicle || t.vehicleId === Number(f.vehicle)) && (!f.driver || t.driverName === f.driver) && (!f.status || t.status === f.status));

  async function remove() {
    try {
      await api(`/api/fleet/trips/${removing!.id}`, "DELETE");
      setRemoving(undefined); onSaved();
    } catch (e) { setError(errorText(e)); }
  }

  return (
    <>
      <div className="card mb-3 grid grid-cols-2 gap-2">
        <select aria-label="Veículo" className="input" value={f.vehicle} onChange={set("vehicle")}><option value="">Todos os veículos</option>{fleet.vehicles.map((v) => <option key={v.id} value={v.id}>{v.plate}</option>)}</select>
        <select aria-label="Motorista" className="input" value={f.driver} onChange={set("driver")}><option value="">Todos os motoristas</option>{drivers.map((d) => <option key={d} value={d}>{d}</option>)}</select>
        <select aria-label="Status" className="input col-span-2" value={f.status} onChange={set("status")}><option value="">Todos os status</option><option value="open">Abertas</option><option value="closed">Encerradas</option></select>
        <label className="text-sm">De<input type="date" className="input" value={f.from} onChange={set("from")} /></label>
        <label className="text-sm">Até<input type="date" className="input" value={f.to} onChange={set("to")} /></label>
      </div>
      {trips.error && <p role="alert" className="card mb-3 text-red-700">{trips.error}</p>}
      {trips.loading ? <p>Carregando…</p> : !list.length && <p className="card">Nenhuma viagem encontrada com esses filtros.</p>}
      {list.slice(0, limit).map((t) => (
        <article key={t.id} className="card mb-2">
          <div className="flex justify-between gap-2 font-bold"><span>{t.plate} {t.model}</span><span>{t.status === "open" ? "Aberta" : `${km(t.kmDriven ?? 0)} km`}</span></div>
          <p>{t.driverName}, para {t.destination}</p>
          <p className="text-sm text-slate-600">Saída {fmt(t.startedAt)}, KM {km(t.startKm)}</p>
          {t.endKm !== null && <p className="text-sm text-slate-600">Volta {fmt(t.endedAt)}, KM {km(t.endKm)}</p>}
          <div className="mt-2 flex gap-2">
            <button className="btn ghost" onClick={() => open({ type: "edit", trip: t })}>Editar</button>
            {isAdmin && <button className="btn danger" onClick={() => { setError(""); setRemoving(t); }}>Excluir</button>}
          </div>
        </article>
      ))}
      {list.length > limit && <button className="btn ghost w-full" onClick={() => setLimit(limit + 50)}>Mostrar mais</button>}
      {trips.data.length === 500 && <p className="mt-2 text-sm">Mostrando as 500 viagens mais recentes. Filtre por data para ver as anteriores.</p>}
      {removing && <Modal title="Excluir viagem?" onClose={() => setRemoving(undefined)}>
        <p className="mb-3">A viagem para {removing.destination} será apagada de forma definitiva. O KM atual do veículo não muda; ajuste na aba Admin se precisar.</p>
        {error && <p className="mb-3 text-red-700">{error}</p>}
        <button className="btn danger w-full" onClick={remove}>Excluir viagem</button>
      </Modal>}
    </>
  );
}
