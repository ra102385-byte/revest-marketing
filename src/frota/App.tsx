import { useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, ChevronDown, Clock3, Download, Info, LayoutGrid, Settings, Share, WifiOff, X } from "lucide-react";
import { api, unitLabel } from "./api";
import { fmt } from "./format";
import { useFleet } from "./useFleet";
import { usePwaInstall } from "./usePwaInstall";
import { useThemeSync } from "./useThemeSync";
import type { Action, User } from "./types";
import Home, { HomeSkeleton } from "./Home";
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
  const [historyVehicleFilter, setHistoryVehicleFilter] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [version, setVersion] = useState(0); // muda após gravar, para o histórico recarregar na hora
  const [toast, setToast] = useState("");
  const isAdmin = user?.role === "admin";
  const fleet = useFleet(unit, tab === "Painel" || (tab === "Admin" && isAdmin), isAdmin);

  const checkUser = useCallback(() => api<{ user: User | null }>("/api/auth/status").then((r) => setUser(r.user)).catch(() => {
    setUser(null);
  }), []);
  useEffect(() => {
    const ac = new AbortController();
    api<{ user: User | null }>("/api/auth/status", "GET", undefined, ac.signal)
      .then((r) => { if (!ac.signal.aborted) setUser(r.user); })
      .catch(() => { if (!ac.signal.aborted) setUser(null); });
    return () => ac.abort();
  }, []);

  useThemeSync(user);
  const { showInstallBtn, showIosTip, handleInstallClick, dismissIosTip } = usePwaInstall();

  const select = (u: string) => {
    setUnit(u); setAction(undefined); setHistoryVehicleFilter("");
    try { localStorage.setItem(KEY, u); } catch { /* armazenamento bloqueado */ }
  };

  // Primeira visita, unidade salva que deixou de existir, ou lista de unidades vazia.
  useEffect(() => {
    if (fleet.loading || fleet.error) return;
    setUnits(fleet.units);
    if (fleet.units.length && (unit === null || !fleet.units.includes(unit))) {
      select(fleet.units[0]);
    } else if (!fleet.units.length && unit === null) {
      select("");
    }
  }, [fleet.units, fleet.loading, fleet.error, unit]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const saved = (message?: string) => {
    setVersion((v) => v + 1);
    fleet.reload();
    if (message) setToast(message);
  };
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
            {!fleet.online && (
              <span className="rf-offline-pill" role="status" aria-live="polite" title="Sem conexão com a internet">
                <WifiOff size={13} aria-hidden="true" />
                <span>Sem conexão</span>
              </span>
            )}
            {showInstallBtn && (
              <button
                type="button"
                className="rf-install-btn"
                onClick={handleInstallClick}
                title="Instalar Controle de Frota como aplicativo"
              >
                <Download size={14} aria-hidden="true" />
                <span>Instalar app</span>
              </button>
            )}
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
        {showIosTip && (
          <div className="rf-install-tip" role="note">
            <div className="rf-install-tip-body">
              <Share size={15} className="rf-text-accent shrink-0" aria-hidden="true" />
              <span>
                Para instalar no iPhone: toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>.
              </span>
            </div>
            <button
              type="button"
              className="rf-install-tip-close"
              onClick={dismissIosTip}
              aria-label="Fechar dica de instalação"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}
        {fleet.error && (
          <div role="alert" className="rf-alert-error mb-4 flex items-center justify-between gap-3">
            <span>{fleet.error}</span>
            <button type="button" className="btn ghost" onClick={fleet.reload}>Tentar de novo</button>
          </div>
        )}
        {fleet.fromCache && (
          <div className="rf-unit-notice mb-4" role="status">
            <Info size={15} className="rf-text-accent shrink-0" aria-hidden="true" />
            <span>
              Exibindo última leitura salva{fleet.cachedAt ? ` (${fmt(new Date(fleet.cachedAt).toISOString())})` : ""}. Os dados podem estar desatualizados.
            </span>
          </div>
        )}
        {isEmptyUnit && tab === "Painel" && !fleet.loading && (
          <div className="rf-unit-notice">
            <Info size={15} className="rf-text-accent shrink-0" aria-hidden="true" />
            <span>Exibindo veículos cadastrados sem unidade/loja vinculada.</span>
          </div>
        )}
        {tab === "Admin" ? <Admin fleet={fleet} unit={unit ?? ""} user={user} onAuth={checkUser} onSaved={saved} />
          : fleet.loading ? (tab === "Painel" ? <HomeSkeleton /> : <p className="rf-card rf-muted">Carregando histórico…</p>)
          : tab === "Painel" ? (
            <Home
              vehicles={fleet.vehicles}
              open={setAction}
              hasError={Boolean(fleet.error)}
              onOpenHistory={(vehicleId) => {
                setHistoryVehicleFilter(String(vehicleId));
                setTab("Histórico");
              }}
            />
          )
          : <History key={unit} fleet={fleet} unit={unit ?? ""} open={setAction} isAdmin={isAdmin} canEditClosed={Boolean(user)} version={version} enabled={tab === "Histórico"} vehicleFilter={historyVehicleFilter} onVehicleFilterApplied={() => setHistoryVehicleFilter("")} onSaved={saved} />}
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

      {action && (
        <TripModal
          action={action}
          fleet={fleet}
          canEditClosed={Boolean(user)}
          onClose={() => setAction(undefined)}
          onSaved={saved}
        />
      )}
      {toast && (
        <div role="status" aria-live="polite" className="rf-toast">
          <CheckCircle2 size={16} className="rf-kpi-icon--free shrink-0" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
