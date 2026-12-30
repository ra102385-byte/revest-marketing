import { useCallback, useEffect, useState } from "react";
import { api, errorText, q } from "./api";
import { usePoll, type Fleet } from "./useFleet";
import type { Action, HistoryTrip } from "./types";
import { Modal, Plate, TripDistanceBadge, TripMetaRows } from "./ui";

const none: HistoryTrip[] = [];
const INITIAL_FILTERS = { vehicle: "", driver: "", status: "", destination: "", from: "", to: "" };
const PAGE_SIZE = 50;

type Props = {
  fleet: Fleet;
  unit: string;
  open: (a: Action) => void;
  isAdmin: boolean;
  canEditClosed: boolean;
  version: number;
  enabled?: boolean;
  vehicleFilter?: string;
  onVehicleFilterApplied?: () => void;
  onSaved: (message?: string) => void;
};

export default function History({ fleet, unit, open, isAdmin, canEditClosed, version, enabled = true, vehicleFilter, onVehicleFilterApplied, onSaved }: Props) {
  const [f, setF] = useState(INITIAL_FILTERS);
  const [removing, setRemoving] = useState<HistoryTrip>();
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    if (vehicleFilter) {
      setF({ ...INITIAL_FILTERS, vehicle: vehicleFilter });
      setLimit(PAGE_SIZE);
      onVehicleFilterApplied?.();
    }
  }, [vehicleFilter, onVehicleFilterApplied]);

  const invalidRange = Boolean(f.from && f.to && f.from > f.to);
  const destinationSearch = f.destination.trim();
  const hasFilters = Boolean(f.vehicle || f.driver || f.status || destinationSearch || f.from || f.to);

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    setF((p) => ({ ...p, [k]: value }));
    setLimit(PAGE_SIZE);
  };

  const clearFilters = () => {
    setF(INITIAL_FILTERS);
    setLimit(PAGE_SIZE);
  };

  const load = useCallback((signal: AbortSignal) => {
    const params: Record<string, string> = { unit };
    if (f.vehicle) params.vehicleId = f.vehicle;
    if (f.status) params.status = f.status;
    if (destinationSearch) params.q = destinationSearch;
    if (f.from) params.from = f.from;
    if (f.to) params.to = f.to;
    if (!hasFilters) params.limit = String(limit);
    return api<HistoryTrip[]>(`/api/fleet/trips?${q(params)}`, "GET", undefined, signal);
  }, [unit, f.vehicle, f.status, destinationSearch, f.from, f.to, hasFilters, limit]);

  // Polling automático desativado no histórico para economizar requisições; recarrega por foco/versão.
  const trips = usePoll(load, none, enabled && !invalidRange, false);

  useEffect(() => {
    if (version && enabled && !invalidRange) trips.reload();
  }, [version, enabled, invalidRange]);

  const drivers = [...new Set(trips.data.map((t) => t.driverName))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  // Inclui também veículos ocultos que possuam viagens no histórico para permitir o filtro por placa.
  const vehicleOptions = Array.from(
    new Map([
      ...fleet.vehicles.map((v) => [v.id, v.plate] as const),
      ...trips.data.map((t) => [t.vehicleId, t.plate] as const),
    ]).entries(),
  )
    .map(([id, plate]) => ({ id, plate }))
    .sort((a, b) => a.plate.localeCompare(b.plate, "pt-BR"));
  const list = trips.data.filter((t) => !f.driver || t.driverName === f.driver);

  async function remove() {
    try {
      await api(`/api/fleet/trips/${removing!.id}`, "DELETE");
      setRemoving(undefined); onSaved("Viagem excluída.");
    } catch (e) { setError(errorText(e)); }
  }

  return (
    <>
      <div className="rf-card rf-history-filters mb-4">
        <select aria-label="Veículo" className="input" value={f.vehicle} onChange={set("vehicle")}>
          <option value="">Todos os veículos</option>
          {vehicleOptions.map((v) => <option key={v.id} value={v.id}>{v.plate}</option>)}
        </select>
        <select aria-label="Motorista" className="input" value={f.driver} onChange={set("driver")}>
          <option value="">Todos os motoristas</option>
          {drivers.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select aria-label="Status" className="input" value={f.status} onChange={set("status")}>
          <option value="">Todos os status</option>
          <option value="open">Abertas</option>
          <option value="closed">Encerradas</option>
        </select>
        <input
          type="search"
          aria-label="Buscar por destino"
          placeholder="Buscar destino…"
          className="input"
          value={f.destination}
          onChange={set("destination")}
        />
        <label className="rf-history-date-field rf-muted text-xs font-semibold uppercase tracking-wider">
          De
          <input type="date" className="input mt-1.5" value={f.from} onChange={set("from")} />
        </label>
        <label className="rf-history-date-field rf-muted text-xs font-semibold uppercase tracking-wider">
          Até
          <input type="date" className="input mt-1.5" value={f.to} onChange={set("to")} />
        </label>
        {hasFilters && (
          <div className="rf-history-filters-actions flex justify-end">
            <button type="button" className="btn ghost text-sm" onClick={clearFilters}>Limpar filtros</button>
          </div>
        )}
      </div>

      {invalidRange && (
        <p role="alert" className="rf-alert-error mb-3">A data inicial não pode ser maior que a data final.</p>
      )}
      {!invalidRange && trips.error && <p role="alert" className="rf-alert-error mb-3">{trips.error}</p>}
      {!invalidRange && (
        trips.loading ? <p className="rf-card rf-muted">Carregando…</p> : !list.length && <p className="rf-card rf-muted">Nenhuma viagem encontrada com esses filtros.</p>
      )}

      {!invalidRange && list.slice(0, limit).map((t) => {
        const canEdit = t.status === "open" || canEditClosed;
        return (
          <article key={t.id} className="rf-card rf-history-card mb-2.5">
            <header className="rf-history-head">
              <div className="rf-history-vehicle">
                <span className="rf-history-model">{t.model}</span>
                <Plate value={t.plate} size="sm" />
              </div>
              <TripDistanceBadge status={t.status} kmDriven={t.kmDriven} />
            </header>
            <div className="rf-history-body">
              <TripMetaRows
                driverName={t.driverName}
                destination={t.destination}
                startKm={t.startKm}
                endKm={t.endKm}
                startedAt={t.startedAt}
                endedAt={t.endedAt}
              />
            </div>
            {(canEdit || isAdmin) && (
              <footer className="rf-history-foot">
                {canEdit && <button type="button" className="btn ghost text-sm" onClick={() => open({ type: "edit", trip: t })}>Editar</button>}
                {isAdmin && <button type="button" className="btn danger text-sm" onClick={() => { setError(""); setRemoving(t); }}>Excluir</button>}
              </footer>
            )}
          </article>
        );
      })}
      {!invalidRange && (hasFilters ? list.length > limit : trips.data.length === limit && limit < 500) && (
        <button type="button" className="btn ghost w-full" onClick={() => setLimit(Math.min(limit + PAGE_SIZE, 500))}>Mostrar mais</button>
      )}
      {!invalidRange && trips.data.length === 500 && (
        <p className="rf-subtle mt-2 text-sm">Mostrando as 500 viagens mais recentes. Filtre por data para ver as anteriores.</p>
      )}
      {removing && (
        <Modal title="Excluir viagem?" onClose={() => setRemoving(undefined)}>
          <p className="rf-muted mb-3 text-sm">A viagem para {removing.destination} será apagada de forma definitiva. O KM atual do veículo não muda; ajuste na aba Admin se precisar.</p>
          {error && <p className="rf-alert-error mb-3 text-sm">{error}</p>}
          <button type="button" className="btn danger w-full" onClick={remove}>Excluir viagem</button>
        </Modal>
      )}
    </>
  );
}
