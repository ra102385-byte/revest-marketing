import { useState, type FormEvent } from "react";
import { api, errorText, q, unitLabel } from "./api";
import type { Fleet } from "./useFleet";
import type { Driver, User, Vehicle } from "./types";
import { Field, Modal } from "./ui";

type Props = { fleet: Fleet; unit: string; user: User | null; onAuth: () => Promise<void>; onSaved: () => void };
type VForm = { id?: number; plate: string; model: string; unit: string; km: string; oldKm: number };
type DForm = { id?: number; name: string; unit: string };

export default function Admin({ fleet, unit, user, onAuth, onSaved }: Props) {
  const [login, setLogin] = useState({ username: "", password: "" });
  const [error, setError] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const [vehicle, setVehicle] = useState<VForm>();
  const [driver, setDriver] = useState<DForm>();
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await fn(); setVehicle(undefined); setDriver(undefined); onSaved(); }
    catch (e) { setError(errorText(e)); await onAuth(); }
    setBusy(false);
  }

  async function signIn(e: FormEvent) {
    e.preventDefault();
    try { await api("/api/auth/login", "POST", login); setError(""); setLogin({ username: "", password: "" }); await onAuth(); }
    catch (err) { setError(errorText(err)); }
  }

  const saveVehicle = (e: FormEvent) => {
    e.preventDefault();
    const v = vehicle!;
    run(async () => {
      // Cadastro do veículo: mesmas rotas do app de plotagens (mesma tabela e histórico).
      const body = { plate: v.plate, model: v.model, unit: v.unit };
      const saved = await api<{ id: number }>(v.id ? `/api/vehicles/${v.id}` : "/api/vehicles", v.id ? "PATCH" : "POST", body);
      setVehicle((cur) => cur && { ...cur, id: saved.id }); // se o KM falhar, salvar de novo não duplica
      if (v.km !== "" && Number(v.km) !== v.oldKm) await api(`/api/fleet/vehicles/${saved.id}/km`, "PUT", { currentKm: Number(v.km) });
    });
  };
  const saveDriver = (e: FormEvent) => {
    e.preventDefault();
    const d = driver!;
    run(() => api(d.id ? `/api/fleet/drivers/${d.id}` : "/api/fleet/drivers", d.id ? "PATCH" : "POST", { name: d.name, unit: d.unit }));
  };

  const out = <button type="button" className="btn ghost w-full" onClick={() => api("/api/auth/logout", "POST").then(onAuth)}>Sair</button>;

  if (!user) return (
    <form onSubmit={signIn} className="rf-card mx-auto max-w-md">
      <h2 className="mb-3 text-lg font-bold">Entrar como Admin</h2>
      <Field label="Usuário"><input required autoComplete="username" className="input" value={login.username} onChange={(e) => setLogin({ ...login, username: e.target.value })} /></Field>
      <Field label="Senha"><input required type="password" autoComplete="current-password" className="input" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} /></Field>
      {error && <p className="rf-alert-error mb-3 text-sm">{error}</p>}
      <button type="submit" className="btn primary w-full">Entrar</button>
    </form>
  );
  if (user.role !== "admin") return <div className="rf-card mx-auto max-w-md"><p className="rf-muted mb-3">{user.name} não tem perfil de Admin.</p>{out}</div>;

  const edit = (v: Vehicle) => { setError(""); setVehicle({ id: v.id, plate: v.plate, model: v.model, unit: v.unit, km: String(v.currentKm), oldKm: v.currentKm }); };

  return (
    <>
      <section className="rf-card mb-3">
        <h2 className="mb-3 text-base font-bold">Exportar histórico de {unitLabel(unit)}</h2>
        <div className="mb-3 grid grid-cols-2 gap-2.5">
          <label className="rf-muted text-xs font-semibold uppercase tracking-wider">De<input type="date" className="input mt-1" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
          <label className="rf-muted text-xs font-semibold uppercase tracking-wider">Até<input type="date" className="input mt-1" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        </div>
        <button type="button" className="btn primary w-full" onClick={() => window.location.assign(`/api/fleet/export?${q({ unit, ...range })}`)}>Exportar CSV (Excel)</button>
      </section>

      {error && !vehicle && !driver && <p role="alert" className="rf-alert-error mb-3">{error}</p>}

      <section className="rf-card mb-3">
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-base font-bold">Veículos</h2>
          <button type="button" className="btn primary !min-h-[2.375rem] text-sm" onClick={() => { setError(""); setVehicle({ plate: "", model: "", unit, km: "0", oldKm: 0 }); }}>Adicionar</button></div>
        {fleet.vehicles.map((v) => (
          <div key={v.id} className="rf-divider flex items-center gap-2 py-2.5">
            <span className="rf-tabular flex-1 text-sm"><strong className="font-semibold">{v.plate}</strong> · {v.model}</span>
            <button type="button" className="btn ghost !min-h-[2.25rem] text-sm" onClick={() => edit(v)}>Editar</button>
          </div>
        ))}
        <p className="rf-divider rf-subtle pt-2.5 text-xs">Para criar uma unidade, informe o novo nome no cadastro de um veículo. Excluir veículos continua no app de plotagens.</p>
      </section>

      <section className="rf-card mb-3">
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-base font-bold">Motoristas</h2>
          <button type="button" className="btn primary !min-h-[2.375rem] text-sm" onClick={() => { setError(""); setDriver({ name: "", unit }); }}>Adicionar</button></div>
        {fleet.drivers.map((d: Driver) => (
          <div key={d.id} className="rf-divider flex flex-wrap items-center gap-2 py-2.5">
            <span className={`flex-1 text-sm ${d.active ? "" : "rf-subtle line-through"}`}>{d.name}</span>
            <button type="button" className="btn ghost !min-h-[2.25rem] text-sm" onClick={() => { setError(""); setDriver(d); }}>Editar</button>
            <button type="button" className="btn ghost !min-h-[2.25rem] text-sm" disabled={busy} onClick={() => run(() => api(`/api/fleet/drivers/${d.id}`, "PATCH", { active: !d.active }))}>{d.active ? "Desativar" : "Ativar"}</button>
            <button type="button" className="btn danger !min-h-[2.25rem] text-sm" disabled={busy} onClick={() => { setError(""); setDriver({ ...d, id: -d.id }); }}>Excluir</button>
          </div>
        ))}
      </section>
      {out}

      {vehicle && <Modal title={vehicle.id ? "Editar veículo" : "Adicionar veículo"} onClose={() => setVehicle(undefined)}>
        <form onSubmit={saveVehicle}>
          <Field label="Placa"><input required maxLength={12} className="input rf-tabular uppercase" value={vehicle.plate} onChange={(e) => setVehicle({ ...vehicle, plate: e.target.value.toUpperCase() })} /></Field>
          <Field label="Modelo"><input required maxLength={120} className="input" value={vehicle.model} onChange={(e) => setVehicle({ ...vehicle, model: e.target.value })} /></Field>
          <Field label="Unidade / loja">
            <input maxLength={120} list="frota-unidades" className="input" value={vehicle.unit} onChange={(e) => setVehicle({ ...vehicle, unit: e.target.value })} />
            <datalist id="frota-unidades">{fleet.units.filter(Boolean).map((u) => <option key={u} value={u} />)}</datalist>
          </Field>
          <Field label="KM atual"><input type="number" min="0" step="1" inputMode="numeric" className="input rf-tabular" value={vehicle.km} onChange={(e) => setVehicle({ ...vehicle, km: e.target.value })} /></Field>
          {error && <p className="rf-alert-error mb-3 text-sm">{error}</p>}
          <button type="submit" className="btn primary w-full" disabled={busy}>Salvar</button>
        </form>
      </Modal>}

      {driver && (driver.id ?? 0) < 0 && <Modal title="Excluir motorista?" onClose={() => setDriver(undefined)}>
        <p className="rf-muted mb-3 text-sm">{driver.name} sai da lista de sugestões. As viagens já registradas não mudam.</p>
        {error && <p className="rf-alert-error mb-3 text-sm">{error}</p>}
        <button type="button" className="btn danger w-full" disabled={busy} onClick={() => run(() => api(`/api/fleet/drivers/${-driver.id!}`, "DELETE"))}>Excluir motorista</button>
      </Modal>}

      {driver && (driver.id ?? 0) >= 0 && <Modal title={driver.id ? "Editar motorista" : "Adicionar motorista"} onClose={() => setDriver(undefined)}>
        <form onSubmit={saveDriver}>
          <Field label="Nome"><input required maxLength={120} className="input" value={driver.name} onChange={(e) => setDriver({ ...driver, name: e.target.value })} /></Field>
          <Field label="Unidade / loja">
            <select className="input" value={driver.unit} onChange={(e) => setDriver({ ...driver, unit: e.target.value })}>
              {fleet.units.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
            </select>
          </Field>
          {error && <p className="rf-alert-error mb-3 text-sm">{error}</p>}
          <button type="submit" className="btn primary w-full" disabled={busy}>Salvar</button>
        </form>
      </Modal>}
    </>
  );
}
