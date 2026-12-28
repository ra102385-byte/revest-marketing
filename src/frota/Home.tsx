import type { Action, Vehicle } from "./types";
import { fmt, km } from "./format";
import { Plate } from "./ui";

export default function Home({ vehicles, open }: { vehicles: Vehicle[]; open: (a: Action) => void }) {
  const free = vehicles.filter((v) => v.status === "available").length;
  return (
    <>
      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        {([["Carros", vehicles.length], ["Disponíveis", free], ["Em visita", vehicles.length - free]] as const).map(([label, n]) => (
          <div key={label} className="card !p-2"><div className="font-plate text-3xl">{n}</div><div className="text-sm">{label}</div></div>
        ))}
      </div>
      {!vehicles.length && <p className="card">Nenhum veículo nesta unidade. O Admin pode cadastrar na aba Admin.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {vehicles.map((v) => {
          const trip = v.activeTrip;
          return (
            <article key={v.id} className={`card border-l-8 ${trip ? "border-l-amber-400" : "border-l-emerald-600"}`}>
              <div className="flex items-start justify-between gap-2">
                <Plate value={v.plate} />
                <span className={`rounded-full px-3 py-1 text-sm font-bold ${trip ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}>{trip ? "Em visita" : "Disponível"}</span>
              </div>
              <h3 className="mt-2 text-lg font-bold">{v.model}</h3>
              {!trip && <>
                <p className="mb-3">Último KM: {km(v.currentKm)}</p>
                <button className="btn primary w-full" onClick={() => open({ type: "checkout", vehicle: v })}>Retirar</button>
              </>}
              {trip && <>
                <p>{trip.driverName}</p>
                <p className="font-medium">{trip.destination}</p>
                <p className="mb-3 text-sm text-slate-600">Saída: {fmt(trip.startedAt)}</p>
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn primary" onClick={() => open({ type: "checkin", trip })}>Devolver</button>
                  <button className="btn ghost" onClick={() => open({ type: "edit", trip })}>Editar</button>
                </div>
              </>}
            </article>
          );
        })}
      </div>
    </>
  );
}
