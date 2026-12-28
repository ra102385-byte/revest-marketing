import { useCallback, useEffect, useState } from "react";
import { Building2, ChevronDown, Clock3, LayoutGrid, Settings } from "lucide-react";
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
const tabIcons = {
  Painel: LayoutGrid,
  Histórico: Clock3,
  Admin: Settings,
} as const;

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
  const isEmptyUnit = unit === "";

  return (
    <div className="rf-shell">
      <header className="rf-header">
        <div className="rf-container rf-header-inner">
          <div className="rf-brand">
            <div className="rf-brand-mark" aria-hidden="true">
              <img src="/logos/revest-mark.png" alt="" />
            </div>
            <div className="rf-brand-text">
              <span className="rf-brand-kicker">Revest Acabamentos</span>
              <h1 className="rf-brand-title">Controle de Frota</h1>
            </div>
          </div>

          <nav className="rf-nav-desktop" aria-label="Navegação principal">
            {tabs.map((t) => {
              const Icon = tabIcons[t];
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  aria-current={tab === t ? "page" : undefined}
                  className="rf-nav-pill"
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{t}</span>
                </button>
              );
            })}
          </nav>

          <div className="rf-unit-wrap">
            <div className={`rf-unit-box ${isEmptyUnit ? "rf-unit-box--empty" : ""}`}>
              <Building2 size={15} className="rf-unit-icon" aria-hidden="true" />
              <select
                aria-label="Loja / Unidade"
                className="rf-unit-select"
                value={unit ?? ""}
                onChange={(e) => select(e.target.value)}
              >
                {!options.length && <option value="">Nenhuma unidade cadastrada</option>}
                {options.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
              </select>
              <ChevronDown size={14} className="rf-unit-chevron" aria-hidden="true" />
            </div>
          </div>
        </div>
      </header>

      <main className="rf-container rf-main">
        {fleet.error && (
          <div role="alert" className="rf-alert-error mb-4 flex items-center justify-between gap-3">
            <span>{fleet.error}</span>
            <button type="button" className="btn ghost !min-h-[2.25rem]" onClick={fleet.reload}>Tentar de novo</button>
          </div>
        )}
        {tab === "Admin" ? <Admin fleet={fleet} unit={unit ?? ""} user={user} onAuth={checkUser} onSaved={saved} />
          : fleet.loading ? <p className="rf-card rf-muted">Carregando frota…</p>
          : tab === "Painel" ? <Home vehicles={fleet.vehicles} open={setAction} />
          : <History key={unit} fleet={fleet} unit={unit ?? ""} open={setAction} isAdmin={isAdmin} version={version} onSaved={saved} />}
      </main>

      <nav className="rf-nav-mobile" aria-label="Navegação principal">
        {tabs.map((t) => {
          const Icon = tabIcons[t];
          return (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-current={tab === t ? "page" : undefined}
              className="rf-nav-mobile-btn"
            >
              <Icon size={18} aria-hidden="true" />
              <span>{t}</span>
            </button>
          );
        })}
      </nav>

      {action && <TripModal action={action} fleet={fleet} onClose={() => setAction(undefined)} onSaved={saved} />}
    </div>
  );
}
