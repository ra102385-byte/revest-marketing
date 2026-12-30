import { useEffect, type ReactNode } from "react";
import { Clock, Gauge, MapPin, User, X } from "lucide-react";
import { MercosulPlate, type PlateSize } from "../components/MercosulPlate";
import { useBodyScrollLock } from "../components/scrollLock";
import { fmtTripKm, fmtTripPeriod, km } from "./format";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useBodyScrollLock();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="rf-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rf-modal-panel">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <button type="button" className="btn ghost !px-2.5 text-sm" onClick={onClose} aria-label="Fechar modal">
            <X size={16} aria-hidden="true" />
            <span>Fechar</span>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="mb-3 block">
    <span className="rf-muted mb-1.5 block text-xs font-semibold uppercase tracking-wider">{label}</span>
    {children}
  </label>
);

export const Plate = ({ value, size = "sm" }: { value: string; size?: PlateSize }) => (
  <MercosulPlate plate={value} size={size} />
);

/** Badge discreto com a distância rodada ou estado aberto da viagem. */
export function TripDistanceBadge({
  status,
  kmDriven,
  openLabel = "Aberta",
  compact = false,
}: {
  status: "open" | "closed";
  kmDriven: number | null;
  openLabel?: string;
  compact?: boolean;
}) {
  const tone = status === "open" ? "rf-badge--busy" : "rf-badge--free";
  const sizeClass = compact ? "rf-badge--compact" : "";
  return (
    <span className={`rf-badge rf-tabular shrink-0 ${tone} ${sizeClass}`.trim()}>
      {status === "open" ? openLabel : `${km(kmDriven ?? 0)} km`}
    </span>
  );
}

/** Lista padronizada de metadados da viagem com ícones Lucide. */
export function TripMetaRows({
  driverName,
  destination,
  startKm,
  endKm,
  startedAt,
  endedAt,
}: {
  driverName?: string;
  destination: string;
  startKm: number;
  endKm: number | null;
  startedAt: string;
  endedAt: string | null;
}) {
  return (
    <div className="rf-trip-meta-list">
      {driverName && (
        <div className="rf-trip-meta-row">
          <User size={14} className="rf-trip-meta-icon" aria-hidden="true" />
          <span className="font-semibold rf-text-strong rf-wrap-text">{driverName}</span>
        </div>
      )}
      <div className="rf-trip-meta-row">
        <MapPin size={14} className="rf-trip-meta-icon" aria-hidden="true" />
        <span className="rf-wrap-text">{destination}</span>
      </div>
      <div className="rf-trip-meta-row rf-tabular">
        <Gauge size={14} className="rf-trip-meta-icon" aria-hidden="true" />
        <span>{fmtTripKm(startKm, endKm)}</span>
      </div>
      <div className="rf-trip-meta-row rf-tabular">
        <Clock size={14} className="rf-trip-meta-icon" aria-hidden="true" />
        <span>{fmtTripPeriod(startedAt, endedAt)}</span>
      </div>
    </div>
  );
}
