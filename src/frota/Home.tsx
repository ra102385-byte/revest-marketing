import { useEffect, useState } from "react";
import { ArrowUpRight, Camera, Car, CheckCircle2, Clock, Gauge, MapPin, Navigation, User } from "lucide-react";
import type { Action, Vehicle } from "./types";
import { elapsedSince, fmt, km, shortDay } from "./format";
import { Plate } from "./ui";
import RecentTripsModal from "./RecentTripsModal";

type StatusFilter = "all" | "available" | "in_use";

function vehicleCoverUrl(vehicle: Vehicle): string | null {
  const cp = vehicle.coverPhoto;
  if (!cp) return null;
  const base = cp.kind === "base" ? `/api/vehicle-photos/${cp.id}` : `/api/photos/${cp.id}`;
  return `/.netlify/images?${new URLSearchParams({ url: base, w: "800", h: "450", fit: "cover" })}`;
}

function VehicleCoverPhoto({ vehicle }: { vehicle: Vehicle }) {
  const [failed, setFailed] = useState(false);
  const src = vehicleCoverUrl(vehicle);
  const count = vehicle.photoCount ?? 0;

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const extra = count - 1;
  return (
    <div className="rf-card-cover">
      {src && !failed ? (
        <img src={src} alt="" width={800} height={450} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <div className="rf-card-cover-empty">
          <Car size={28} strokeWidth={1.5} aria-hidden="true" />
          <span>Sem fotos</span>
        </div>
      )}
      {extra > 0 && (
        <span className="rf-card-cover-badge">
          <Camera size={13} aria-hidden="true" /> +{extra} foto{extra === 1 ? "" : "s"}
        </span>
      )}
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Carregando frota">
      <div className="rf-kpi-grid" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`rf-kpi-card ${i === 0 ? "rf-kpi-card--all" : ""}`.trim()}>
            <div className="rf-kpi-top">
              <span className="rf-skeleton h-3 w-16 rounded" />
              <span className="rf-skeleton h-4 w-4 rounded" />
            </div>
            <div className="rf-skeleton rf-skeleton-kpi" />
            <div className="rf-skeleton rf-skeleton-hint" />
          </div>
        ))}
      </div>

      <div className="rf-vehicle-grid" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rf-card rf-card-vehicle">
            <div className="rf-card-cover rf-skeleton" />
            <div className="rf-card-vehicle-body">
              <div className="rf-card-vehicle-top">
                <div className="rf-skeleton rf-skeleton-title" />
                <span className="rf-skeleton rf-skeleton-badge shrink-0" />
              </div>
              <span className="rf-skeleton rf-skeleton-plate" />
              <div className="rf-skeleton rf-skeleton-line" />
              <div className="rf-card-vehicle-foot">
                <div className="rf-skeleton rf-skeleton-btn" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Home({
  vehicles,
  open,
  hasError = false,
  onOpenHistory,
}: {
  vehicles: Vehicle[];
  open: (a: Action) => void;
  hasError?: boolean;
  onOpenHistory: (vehicleId: number) => void;
}) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [recentVehicle, setRecentVehicle] = useState<Vehicle>();
  const activeVehicles = vehicles.filter((v) => !v.hiddenInFleet);
  const total = activeVehicles.length;
  const free = activeVehicles.filter((v) => v.status === "available").length;
  const busy = total - free;
  const freePct = total ? Math.round((free / total) * 100) : 0;
  const busyPct = total ? Math.round((busy / total) * 100) : 0;

  const toggle = (target: StatusFilter) => {
    if (target === "all") setFilter("all");
    else setFilter((cur) => (cur === target ? "all" : target));
  };

  const kpis = [
    { key: "all" as const, label: "Carros", value: total, hint: "Frota da unidade", Icon: Car, iconClass: "rf-kpi-icon", cardClass: "rf-kpi-card--all" },
    { key: "available" as const, label: "Disponíveis", value: free, hint: `${freePct}% livre`, Icon: CheckCircle2, iconClass: "rf-kpi-icon rf-kpi-icon--free", cardClass: "" },
    { key: "in_use" as const, label: "Em visita", value: busy, hint: `${busyPct}% em rota`, Icon: Navigation, iconClass: "rf-kpi-icon rf-kpi-icon--busy", cardClass: "" },
  ];

  const visible = filter === "all" ? activeVehicles : activeVehicles.filter((v) => v.status === filter);

  return (
    <>
      <section aria-label="Resumo e filtros da frota" className="rf-kpi-grid">
        {kpis.map(({ key, label, value, hint, Icon, iconClass, cardClass }) => {
          const isFilterCard = key !== "all";
          return (
            <button
              key={key}
              type="button"
              className={`rf-kpi-card ${cardClass}`.trim()}
              aria-pressed={isFilterCard ? filter === key : undefined}
              onClick={() => toggle(key)}
            >
              <div className="rf-kpi-top">
                <span className="rf-kpi-label">{label}</span>
                <Icon size={16} className={iconClass} aria-hidden="true" />
              </div>
              <div className="rf-kpi-value">{value}</div>
              <div className="rf-kpi-hint">{hint}</div>
            </button>
          );
        })}
      </section>

      {!activeVehicles.length ? (
        !hasError ? <p className="rf-card rf-muted">Nenhum veículo nesta unidade. O Admin pode cadastrar na aba Admin.</p> : null
      ) : !visible.length ? (
        <div className="rf-card flex items-center justify-between gap-3">
          <span className="rf-muted text-sm">Nenhum veículo com esse filtro.</span>
          <button type="button" className="btn ghost text-sm" onClick={() => setFilter("all")}>Mostrar todos</button>
        </div>
      ) : null}

      <section aria-label="Veículos da unidade" className="rf-vehicle-grid">
        {visible.map((v) => {
          const trip = v.activeTrip;
          const elapsed = trip ? elapsedSince(trip.startedAt) : null;
          return (
            <article key={v.id} className={`rf-card rf-card-vehicle ${elapsed?.overdue ? "rf-card-vehicle--overdue" : ""}`.trim()}>
              <VehicleCoverPhoto vehicle={v} />
              <div className="rf-card-vehicle-body">
                <div className="rf-card-vehicle-top">
                  <h3 className="rf-vehicle-model">{v.model}</h3>
                  <span className={`rf-badge shrink-0 ${trip ? "rf-badge--busy" : "rf-badge--free"}`}>
                    <span className="rf-badge-dot" aria-hidden="true" />
                    <span>{trip ? "Em visita" : "Disponível"}</span>
                  </span>
                </div>

                <div className="rf-vehicle-plate-row">
                  <Plate value={v.plate} size="sm" />
                </div>

                {!trip ? (
                  <div className="rf-meta-stack">
                    <div className="rf-meta-row">
                      <Gauge size={15} className="rf-subtle shrink-0" aria-hidden="true" />
                      <span>Último KM:</span>
                      <strong className="rf-tabular rf-text-strong">{km(v.currentKm)} km</strong>
                    </div>
                    {v.lastTrip && (
                      <div className="rf-meta-row text-xs rf-subtle">
                        <Clock size={13} className="shrink-0" aria-hidden="true" />
                        <span className="rf-truncate">
                          Última: {v.lastTrip.driverName}{v.lastTrip.endedAt ? ` · ${shortDay(v.lastTrip.endedAt)}` : ""}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rf-trip-box">
                    <div className="rf-meta-row">
                      <User size={14} className="rf-text-accent shrink-0" aria-hidden="true" />
                      <span className="rf-text-strong font-medium">{trip.driverName}</span>
                    </div>
                    <div className="rf-meta-row">
                      <MapPin size={14} className="rf-subtle shrink-0" aria-hidden="true" />
                      <span>{trip.destination}</span>
                    </div>
                    <div className="rf-meta-row text-xs">
                      <Clock size={13} className={elapsed?.overdue ? "rf-elapsed-overdue shrink-0" : "rf-subtle shrink-0"} aria-hidden="true" />
                      <span className="rf-tabular">
                        Saída: {fmt(trip.startedAt)}{" "}
                        <span className={elapsed?.overdue ? "rf-elapsed-overdue" : "rf-subtle"}>({elapsed?.text})</span>
                      </span>
                    </div>
                  </div>
                )}

                <div className="rf-card-vehicle-foot">
                  {!trip ? (
                    <div className="rf-card-foot-actions">
                      <button type="button" className="btn primary rf-btn-checkout" onClick={() => open({ type: "checkout", vehicle: v })}>
                        <span>Retirar</span>
                        <ArrowUpRight size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn ghost rf-btn-recent"
                        aria-label={`Ver últimas viagens de ${v.plate}`}
                        onClick={() => setRecentVehicle(v)}
                      >
                        <Clock size={15} aria-hidden="true" />
                        <span>Últimas</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" className="btn primary" onClick={() => open({ type: "checkin", trip })}>Devolver</button>
                      <button type="button" className="btn ghost" onClick={() => open({ type: "edit", trip })}>Editar</button>
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </section>
      {recentVehicle && (
        <RecentTripsModal
          vehicle={recentVehicle}
          onClose={() => setRecentVehicle(undefined)}
          onOpenHistory={onOpenHistory}
        />
      )}
    </>
  );
}
