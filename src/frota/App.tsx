import { useCallback, useEffect, useState } from "react";
import { api, unitLabel } from "./api";
import { useFleet } from "./useFleet";
import type { Action, User } from "./types";
import Home from "./Home";
import History from "./History";
import Admin from "./Admin";
import TripModal from "./TripModal";

const KEY = "frota:unidade";
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const tabs = ["Painel", "Histórico", "Admin"] as const;

export default function App() {
  const [unit, setUnit] = useState<string | null>(read);
  const [units, setUnits] = useState<string[]>([]);
  const [tab, setTab] = useState<(typeof tabs)[number]>("Painel");
  const [action, setAction] = useState<Action>();
  const [user, setUser] = useState<User | null>(null);
  const [version, setVersion] = useState(0); // muda após gravar, para o histórico recarregar na hora
  const fleet = useFleet(unit);
  const isAdmin = user?.role === "admin";

  const checkUser = useCallback(() => api<{ user: User | null }>("/api/auth/status").then((r) => setUser(r.user)).catch(() => {}), []);
  useEffect(() => { checkUser(); }, [checkUser]);

  const select = (u: string) => {
    setUnit(u); setAction(undefined);
    try { localStorage.setItem(KEY, u); } catch { /* armazenamento bloqueado */ }
  };
  // Primeira visita, ou unidade salva que deixou de existir
  useEffect(() => {
    if (fleet.loading || fleet.error) return;
    setUnits(fleet.units);
    if (fleet.units.length && (unit === null || !fleet.units.includes(unit))) select(fleet.units[0]);
  }, [fleet.units, fleet.loading, fleet.error, unit]);

  const saved = () => { setVersion((v) => v + 1); fleet.reload(); };
  const options = fleet.units.length ? fleet.units : units;

  return (
    <div className="mx-auto max-w-3xl pb-24">
      <header className="sticky top-0 z-10 bg-[#0B4F8A] p-3 text-white">
        <h1 className="mb-2 text-xl font-bold">Controle de Frota</h1>
        <select aria-label="Loja / Unidade" className="input text-[#17212B]" value={unit ?? ""} onChange={(e) => select(e.target.value)}>
          {!options.length && <option value="">Nenhuma unidade cadastrada</option>}
          {options.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
        </select>
      </header>
      <main className="p-3">
        {fleet.error && <div role="alert" className="card mb-3 text-red-700">{fleet.error} <button className="btn ghost" onClick={fleet.reload}>Tentar de novo</button></div>}
        {tab === "Admin" ? <Admin fleet={fleet} unit={unit ?? ""} user={user} onAuth={checkUser} onSaved={saved} />
          : fleet.loading ? <p>Carregando…</p>
          : tab === "Painel" ? <Home vehicles={fleet.vehicles} open={setAction} />
          : <History key={unit} fleet={fleet} unit={unit ?? ""} open={setAction} isAdmin={isAdmin} version={version} onSaved={saved} />}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-3 border-t bg-white pb-[env(safe-area-inset-bottom)]">
        {tabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined}
            className={`min-h-[56px] border-t-4 font-bold ${tab === t ? "border-[#0B4F8A] text-[#0B4F8A]" : "border-transparent text-slate-500"}`}>{t}</button>
        ))}
      </nav>
      {action && <TripModal action={action} fleet={fleet} onClose={() => setAction(undefined)} onSaved={saved} />}
    </div>
  );
}
