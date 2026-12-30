import { useEffect, useState } from "react";
import { ArrowUpRight, User } from "lucide-react";
import { api, errorText, isAbortError } from "./api";
import type { HistoryTrip, Vehicle } from "./types";
import { Modal, Plate, TripDistanceBadge, TripMetaRows } from "./ui";

type Props = {
  vehicle: Vehicle;
  onClose: () => void;
  onOpenHistory: (vehicleId: number) => void;
};

/** Modal leve somente de leitura com as últimas 5 viagens de um veículo. */
export default function RecentTripsModal({ vehicle, onClose, onOpenHistory }: Props) {
  const [trips, setTrips] = useState<HistoryTrip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError("");
    api<HistoryTrip[]>(`/api/fleet/trips?vehicleId=${vehicle.id}&limit=5`, "GET", undefined, ac.signal)
      .then((rows) => {
        if (!ac.signal.aborted) {
          setTrips(rows);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!ac.signal.aborted && !isAbortError(err)) {
          setError(errorText(err));
          setLoading(false);
        }
      });
    return () => ac.abort();
  }, [vehicle.id]);

  return (
    <Modal title="Últimas viagens" onClose={onClose}>
      <div className="rf-recent-vehicle mb-3">
        <span className="rf-recent-vehicle-model">{vehicle.model}</span>
        <Plate value={vehicle.plate} size="sm" />
      </div>

      {loading ? (
        <p className="rf-muted text-sm">Carregando viagens…</p>
      ) : error ? (
        <p role="alert" className="rf-alert-error text-sm">{error}</p>
      ) : !trips.length ? (
        <p className="rf-muted text-sm">Nenhuma viagem registrada para este veículo.</p>
      ) : (
        <ul className="rf-recent-list">
          {trips.map((t) => (
            <li key={t.id} className="rf-recent-item">
              <div className="rf-recent-item-top">
                <span className="rf-trip-meta-inline">
                  <User size={14} className="rf-trip-meta-icon" aria-hidden="true" />
                  <span className="font-semibold rf-text-strong rf-wrap-text">{t.driverName}</span>
                </span>
                <TripDistanceBadge status={t.status} kmDriven={t.kmDriven} openLabel="Em visita" compact />
              </div>
              <div className="rf-recent-item-body">
                <TripMetaRows
                  destination={t.destination}
                  startKm={t.startKm}
                  endKm={t.endKm}
                  startedAt={t.startedAt}
                  endedAt={t.endedAt}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 border-t border-dashed border-[var(--rf-border)] pt-3">
        <button
          type="button"
          className="btn ghost w-full text-sm"
          onClick={() => {
            onClose();
            onOpenHistory(vehicle.id);
          }}
        >
          <span>Ver histórico completo</span>
          <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </div>
    </Modal>
  );
}
