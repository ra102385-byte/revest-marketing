import { useEffect, useState } from "react";
import { ArrowUpRight, Camera, Car, CheckCircle2, Clock, Gauge, MapPin, Navigation, User } from "lucide-react";
import type { Action, Vehicle } from "./types";
import { fmt, km } from "./format";
import { Plate } from "./ui";

export type VehicleCover = { src: string | null; count: number };

function VehicleCoverPhoto({ cover }: { cover?: VehicleCover }) {
  const [failed, setFailed] = useState(false);
  const src = cover?.src ?? null;
  const count = cover?.count ?? 0;

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const extra = count - 1;
  return (
    <div className="rf-card-cover">
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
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

export default function Home({
  vehicles,
  covers = {},
  open,
}: {
  vehicles: Vehicle[];
  covers?: Record<number, VehicleCover>;
  open: (a: Action) => void;
}) {
  const total = vehicles.length;
  const free = vehicles.filter((v) => v.status === "available").length;
  const busy = total - free;
  const freePct = total ? Math.round((free / total) * 100) : 0;
  const busyPct = total ? Math.round((busy / total) * 100) : 0;

  const kpis = [
    { label: "Carros", value: total, hint: "Frota da unidade", Icon: Car, iconClass: "rf-kpi-icon" },
    { label: "Disponíveis", value: free, hint: `${freePct}% livre`, Icon: CheckCircle2, iconClass: "rf-kpi-icon rf-kpi-icon--free" },
    { label: "Em visita", value: busy, hint: `${busyPct}% em rota`, Icon: Navigation, iconClass: "rf-kpi-icon rf-kpi-icon--busy" },
  ] as const;

  return (
    <>
      <section aria-label="Resumo da frota" className="rf-kpi-grid">
        {kpis.map(({ label, value, hint, Icon, iconClass }) => (
          <div key={label} className="rf-kpi-card">
            <div className="rf-kpi-top">
              <span className="rf-kpi-label">{label}</span>
              <Icon size={16} className={iconClass} aria-hidden="true" />
            </div>
            <div className="rf-kpi-value">{value}</div>
            <div className="rf-kpi-hint">{hint}</div>
          </div>
        ))}
      </section>

      {!vehicles.length && (
        <p className="rf-card rf-muted">Nenhum veículo nesta unidade. O Admin pode cadastrar na aba Admin.</p>
      )}

      <section aria-label="Veículos da unidade" className="rf-vehicle-grid">
        {vehicles.map((v) => {
          const trip = v.activeTrip;
          return (
            <article key={v.id} className="rf-card rf-card-vehicle">
              <VehicleCoverPhoto cover={covers[v.id]} />
              <div className="rf-card-vehicle-body">
                <div className="rf-card-vehicle-top">
                  <Plate value={v.plate} size="sm" />
                  <span className={`rf-badge ${trip ? "rf-badge--busy" : "rf-badge--free"}`}>
                    <span className="rf-badge-dot" aria-hidden="true" />
                    <span>{trip ? "Em visita" : "Disponível"}</span>
                  </span>
                </div>

                <h3 className="rf-vehicle-model">{v.model}</h3>

                {!trip ? (
                  <div className="rf-meta-row">
                    <Gauge size={15} className="rf-subtle shrink-0" aria-hidden="true" />
                    <span>Último KM:</span>
                    <strong className="rf-tabular rf-text-strong">{km(v.currentKm)} km</strong>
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
                      <Clock size={13} className="rf-subtle shrink-0" aria-hidden="true" />
                      <span className="rf-tabular">Saída: {fmt(trip.startedAt)}</span>
                    </div>
                  </div>
                )}

                <div className="rf-card-vehicle-foot">
                  {!trip ? (
                    <button type="button" className="btn primary w-full" onClick={() => open({ type: "checkout", vehicle: v })}>
                      <span>Retirar</span>
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </button>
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
    </>
  );
}
