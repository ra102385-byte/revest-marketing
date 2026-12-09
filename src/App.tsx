import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { CalendarDays, Car, CupSoda, Frame, Gift, Megaphone, Signpost, Wrench } from "lucide-react";
import { LoginPage } from "./pages/LoginPage";

// Cada página vira um arquivo separado, baixado só quando é aberta: o carregamento inicial fica menor
// (principalmente na página de retirada por QR Code, aberta no celular, que não precisa do calendário).
const loadFleet = () => import("./pages/FleetPage");
const loadVehicle = () => import("./pages/VehiclePage");
const loadMaterials = () => import("./pages/MaterialsPage");
const loadMaterial = () => import("./pages/MaterialPage");
const loadCalendar = () => import("./pages/CalendarPage");
const loadWithdraw = () => import("./pages/WithdrawPage");
const FleetPage = lazy(() => loadFleet().then((m) => ({ default: m.FleetPage })));
const VehiclePage = lazy(() => loadVehicle().then((m) => ({ default: m.VehiclePage })));
const MaterialsPage = lazy(() => loadMaterials().then((m) => ({ default: m.MaterialsPage })));
const MaterialPage = lazy(() => loadMaterial().then((m) => ({ default: m.MaterialPage })));
const CalendarPage = lazy(() => loadCalendar().then((m) => ({ default: m.CalendarPage })));
const WithdrawPage = lazy(() => loadWithdraw().then((m) => ({ default: m.WithdrawPage })));
const PageFallback = () => <div className="detail-skeleton skeleton" />;
import { QrPrintSheet, QrWidget } from "./components/QrCode";
import { HistoryModal } from "./components/CalendarModals";
import { UsersModal } from "./components/UsersModal";
import { ToastProvider } from "./components/toast";
import { AuthContext } from "./auth";
import { api, type AppUser } from "./api";
import { collator, navigate, SECTIONS, sectionBySlug, type SectionKey } from "./lib";

function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return path;
}

const SECTION_ICONS: Record<SectionKey, ReactNode> = {
  brindes: <Gift size={17} />,
  comunicacao_visual: <Signpost size={17} />,
  consumiveis: <CupSoda size={17} />,
  estruturas: <Frame size={17} />,
  ferramentas: <Wrench size={17} />,
  materiais: <Megaphone size={17} />,
};

/** Abas em ordem alfabética. O calendário vem separado, depois delas (e é a página inicial, "/"). */
const TABS: { to: string; label: string; icon: ReactNode }[] = [
  { to: "/plotagens", label: "Plotagens", icon: <Car size={17} /> },
  ...SECTIONS.map((s) => ({ to: `/${s.slug}`, label: s.label, icon: SECTION_ICONS[s.key] })),
].sort((a, b) => collator.compare(a.label, b.label));

export function App() {
  const path = usePath();
  // A página de retirada (QR Code) é pública: não passa pelo login.
  if (path === "/retirada") {
    return (
      <ToastProvider>
        <Suspense fallback={<PageFallback />}>
          <WithdrawPage />
        </Suspense>
      </ToastProvider>
    );
  }
  return <Protected path={path} />;
}

function Protected({ path }: { path: string }) {
  const [state, setState] = useState<{ user: AppUser | null; needsSetup: boolean } | null>(null);
  const [bootError, setBootError] = useState("");

  const boot = useCallback(() => {
    setBootError("");
    api.authStatus().then(setState).catch((e) => setBootError(e.message || "Erro ao conectar com o servidor."));
  }, []);

  useEffect(() => {
    boot();
    const expired = () => setState((s) => (s ? { ...s, user: null } : s));
    window.addEventListener("auth:expired", expired);
    return () => window.removeEventListener("auth:expired", expired);
  }, []);

  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    setState({ user: null, needsSetup: false });
    navigate("/");
  }, []);

  if (bootError) {
    return (
      <div className="login">
        <div className="login-card">
          <h1>Não foi possível iniciar</h1>
          <p className="form-error">{bootError}</p>
          <p className="muted">
            Rode o projeto com <code>npm run dev</code> (Netlify Dev, que cria o banco e aplica as migrações). Veja também o erro no terminal onde o servidor está rodando.
          </p>
          <button className="btn btn-primary login-btn" onClick={boot}>
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }
  if (!state) return <div className="boot" aria-busy />;
  if (!state.user) {
    return (
      <ToastProvider>
        <LoginPage needsSetup={state.needsSetup} onLogin={(user) => setState({ user, needsSetup: false })} />
      </ToastProvider>
    );
  }
  return (
    <AuthContext.Provider value={{ user: state.user, logout }}>
      <ToastProvider>
        <Shell path={path} user={state.user} logout={logout} />
      </ToastProvider>
    </AuthContext.Provider>
  );
}

function Shell({ path, user, logout }: { path: string; user: AppUser; logout: () => void }) {
  const [history, setHistory] = useState(false);
  const [users, setUsers] = useState(false);

  const vehicleMatch = path.match(/^\/veiculos\/(\d+)/);
  const itemMatch = path.match(/^\/([a-z-]+)\/(\d+)/);
  const listSlug = path.match(/^\/([a-z-]+)\/?$/)?.[1];
  const itemSection = itemMatch ? sectionBySlug(itemMatch[1]) : undefined;
  const listSection = listSlug ? sectionBySlug(listSlug) : undefined;
  const inCalendar = path === "/calendario" || path === "/";
  const inFleet = !!vehicleMatch || path === "/plotagens";
  const activeSection = itemSection ?? listSection;

  // Com a tela já carregada, baixa as demais páginas em segundo plano para a troca de aba ser instantânea.
  useEffect(() => {
    const warm = () => [loadCalendar, loadMaterials, loadMaterial, loadFleet, loadVehicle].forEach((f) => f().catch(() => {}));
    const idle = (window as any).requestIdleCallback as undefined | ((cb: () => void, o?: { timeout: number }) => number);
    const id = idle ? idle(warm, { timeout: 4000 }) : window.setTimeout(warm, 2000);
    return () => (idle ? (window as any).cancelIdleCallback?.(id) : window.clearTimeout(id));
  }, []);

  // A página inicial depois do login é o calendário.
  useEffect(() => {
    if (path === "/") navigate("/calendario", true);
  }, [path]);

  const page = useMemo(() => {
    if (vehicleMatch) return <VehiclePage key={vehicleMatch[1]} id={Number(vehicleMatch[1])} />;
    if (itemMatch && itemSection) return <MaterialPage key={`${itemSection.key}-${itemMatch[2]}`} id={Number(itemMatch[2])} section={itemSection} />;
    if (listSection) return <MaterialsPage key={listSection.key} section={listSection} />;
    if (inFleet) return <FleetPage />;
    return <CalendarPage />;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const tab = (to: string, active: boolean, icon: ReactNode, label: string, extra = "") => (
    <a
      key={to}
      href={to}
      className={`tab ${extra} ${active ? "is-active" : ""}`}
      aria-current={active ? "page" : undefined}
      onClick={(e) => {
        e.preventDefault();
        navigate(to);
      }}
    >
      {icon}
      {label}
    </a>
  );

  return (
    <div className="shell">
      <div className="userbar">
        <span>Olá, {user.name}</span>
        <button onClick={() => setHistory(true)}>Histórico</button>
        <button onClick={() => setUsers(true)}>Usuários</button>
        <button onClick={logout}>Sair</button>
      </div>
      <header className="topbar">
        <nav className="tabs" aria-label="Seções">
          {TABS.map((t) => tab(t.to, t.to === "/plotagens" ? inFleet : activeSection?.slug === t.to.slice(1), t.icon, t.label))}
          <span className="tabs-divider" aria-hidden />
          {tab("/calendario", inCalendar, <CalendarDays size={17} />, "Calendário", "tab-calendar")}
        </nav>
        <div className="topbar-right">
          <QrWidget />
          <div className="group-logos" aria-label="Lojas do grupo">
            <img src="/logos/revest.png" alt="Revest" className="group-logo group-logo-square" />
            <img src="/logos/red.jpg" alt="Revest Red" className="group-logo" />
            <img src="/logos/atelier.jpg" alt="Atelier Portinari" className="group-logo" />
          </div>
        </div>
      </header>
      <main className="main">
        <Suspense fallback={<PageFallback />}>{page}</Suspense>
      </main>
      <QrPrintSheet />
      {history && <HistoryModal onClose={() => setHistory(false)} />}
      {users && <UsersModal onClose={() => setUsers(false)} />}
    </div>
  );
}
