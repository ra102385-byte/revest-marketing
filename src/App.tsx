import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Building2, CalendarDays, Car, ChevronDown, CupSoda, Download, Frame, Gift, Check, CircleHelp, History, Layers, Link2, LogOut, Megaphone, Search, Settings, Signpost, Upload, Wrench } from "lucide-react";
import { LoginPage } from "./pages/LoginPage";

// Cada página vira um arquivo separado, baixado só quando é aberta: o carregamento inicial fica menor
// (principalmente na página de retirada por QR Code, aberta no celular, que não precisa do calendário).
const loadFleet = () => import("./pages/FleetPage");
const loadMaterials = () => import("./pages/MaterialsPage");
const loadCalendar = () => import("./pages/CalendarPage");
const loadWithdraw = () => import("./pages/WithdrawPage");
const loadSuppliersPage = () => import("./pages/SuppliersPage");
const SuppliersPage = lazy(() => loadSuppliersPage().then((m) => ({ default: m.SuppliersPage })));
const FleetPage = lazy(() => loadFleet().then((m) => ({ default: m.FleetPage })));
const MaterialsPage = lazy(() => loadMaterials().then((m) => ({ default: m.MaterialsPage })));
const CalendarPage = lazy(() => loadCalendar().then((m) => ({ default: m.CalendarPage })));
const WithdrawPage = lazy(() => loadWithdraw().then((m) => ({ default: m.WithdrawPage })));
const PageFallback = () => <div className="detail-skeleton skeleton" />;
import { QrPrintSheet } from "./components/QrCode";
import { LinksModal } from "./components/LinksModal";
import { initPwaInstallListener } from "./pwaInstall";
import { HistoryModal } from "./components/CalendarModals";
import { SearchModal } from "./components/SearchModal";
import { SettingsModal } from "./components/SettingsModal";
import { UniversalExportModal } from "./components/UniversalExportModal";
import { UniversalImportModal } from "./components/UniversalImportModal";
import { Modal } from "./components/ui";
import { faqs, quickGuides } from "./data/helpContent";
import { PreferencesProvider, resetToLoggedOutLook, usePreferences } from "./preferences";
import { ToastProvider } from "./components/toast";
import { ConfirmProvider } from "./components/confirm";
import { AuthContext } from "./auth";
import { api, clearClientCache, type AppUser } from "./api";
import { collator, DEFAULT_INSPECTION_DAYS, navigate, SECTIONS, sectionBySlug, type InspectionDaysBySection, type SectionKey } from "./lib";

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

/** Abas em ordem alfabética (inclui Plotagens). O calendário vem separado, antes delas e de um divisor (e é a página inicial, "/"). */
const TABS: { to: string; label: string; icon: ReactNode }[] = [
  { to: "/plotagens", label: "Plotagens", icon: <Car size={17} /> },
  ...SECTIONS.map((s) => ({ to: `/${s.slug}`, label: s.label, icon: SECTION_ICONS[s.key] })),
].sort((a, b) => collator.compare(a.label, b.label));

/** Comportamento comum dos menus suspensos: foca um item ao abrir, setas navegam, fecha com Esc ou clique fora. */
function useDropdown() {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    (list.current?.querySelector<HTMLButtonElement>("[aria-checked=true]") ?? list.current?.querySelector<HTMLButtonElement>("[role^=menuitem]"))?.focus();
    const down = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const move = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };
  return { open, setOpen, wrap, btn, list, move };
}

/** Compacta: botão único "Materiais: <Categoria>" com a lista flutuando sobre a página. */
function MaterialsMenu({ activeTo }: { activeTo?: string }) {
  const { open, setOpen, wrap, btn, list, move } = useDropdown();
  const active = TABS.find((t) => t.to === activeTo);
  return (
    <div className="mat-menu" ref={wrap}>
      <button ref={btn} type="button" className={`tab tab-group ${active ? "is-active" : ""}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Layers size={17} aria-hidden />
        <span className="mat-menu-label">{active ? `Materiais: ${active.label}` : "Materiais"}</span>
        <ChevronDown size={15} className={`tab-chevron ${open ? "is-open" : ""}`} aria-hidden />
      </button>
      {open && (
        <div className="mat-menu-list" role="menu" aria-label="Materiais" ref={list} onKeyDown={move}>
          {TABS.map((t) => (
            <button
              key={t.to}
              type="button"
              role="menuitemradio"
              aria-checked={t.to === activeTo}
              className="user-menu-item mat-menu-item"
              onClick={() => {
                setOpen(false);
                navigate(t.to);
              }}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.to === activeTo && <Check size={16} className="mat-menu-check" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Menu único do usuário (nome ▾): Histórico, Links, Importar lista, Exportar dados, Configurações, Ajuda e Sair. */
function UserMenu({
  user,
  onHistory,
  onLinks,
  onImport,
  onExport,
  onSettings,
  onHelp,
  onLogout,
}: {
  user: AppUser;
  onHistory: () => void;
  onLinks: () => void;
  onImport: () => void;
  onExport: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onLogout: () => void;
}) {
  const { open, setOpen, wrap, btn, list, move } = useDropdown();
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const initial = (user.name.trim()[0] ?? "?").toUpperCase();

  return (
    <div className="user-menu" ref={wrap}>
      <button ref={btn} type="button" className="user-menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Menu de ${user.name}`} onClick={() => setOpen((o) => !o)}>
        <span className="user-avatar" aria-hidden>
          {initial}
        </span>
        <span className="user-menu-name">{user.name}</span>
        <ChevronDown size={15} className={`user-menu-chev ${open ? "is-open" : ""}`} aria-hidden />
      </button>
      {open && (
        <div className="user-menu-list" role="menu" aria-label="Conta" ref={list} onKeyDown={move}>
          <div className="user-menu-head">
            <span>
              Olá, <strong>{user.name}</strong>
            </span>
            <small>{user.role === "admin" ? "Administrador" : "Editor"}</small>
          </div>
          <button type="button" role="menuitem" className="user-menu-item" onClick={run(onHistory)}>
            <History size={16} aria-hidden /> Histórico
          </button>
          <button type="button" role="menuitem" className="user-menu-item" onClick={run(onLinks)}>
            <Link2 size={16} aria-hidden /> Links
          </button>
          <button type="button" role="menuitem" className="user-menu-item" onClick={run(onImport)}>
            <Upload size={16} aria-hidden /> Importar lista
          </button>
          <button type="button" role="menuitem" className="user-menu-item" onClick={run(onExport)}>
            <Download size={16} aria-hidden /> Exportar dados
          </button>
          <button type="button" role="menuitem" className="user-menu-item" onClick={run(onSettings)}>
            <Settings size={16} aria-hidden /> Configurações
          </button>
          <button type="button" role="menuitem" className="user-menu-item" onClick={run(onHelp)}>
            <CircleHelp size={16} aria-hidden /> Ajuda
          </button>
          <button type="button" role="menuitem" className="user-menu-item is-danger" onClick={run(onLogout)}>
            <LogOut size={16} aria-hidden /> Sair
          </button>
        </div>
      )}
    </div>
  );
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Central de ajuda: busca em tempo real, guias rápidos e perguntas frequentes. */
function HelpModal({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const words = plain(query).split(/\s+/).filter(Boolean);
  const match = (text: string) => words.every((w) => plain(text).includes(w));
  const guides = quickGuides.filter((g) => match(`${g.title} ${g.steps.join(" ")}`));
  const questions = faqs.filter((f) => match(`${f.question} ${f.answer}`));
  return (
    <Modal title="Ajuda" subtitle="Guias rápidos e perguntas frequentes" onClose={onClose} wide>
      <div className="st-pane">
        <input type="search" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Pesquisar na central de ajuda..." aria-label="Pesquisar na central de ajuda" />
        {guides.length > 0 && (
          <div className="help-grid">
            {guides.map((g) => (
              <section key={g.title} className="st-card">
                <h3 className="st-h">{g.title}</h3>
                <ol className="help-steps">
                  {g.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
        {questions.length > 0 && (
          <section className="st-block">
            <h3 className="st-h">Perguntas frequentes</h3>
            {questions.map((f) => (
              <details key={f.question} className="help-faq">
                <summary>{f.question}</summary>
                <p>{f.answer}</p>
              </details>
            ))}
          </section>
        )}
        {guides.length + questions.length === 0 && <p className="st-muted" role="status">Nada encontrado para “{query}”. Tente outra palavra.</p>}
      </div>
    </Modal>
  );
}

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
  const [state, setState] = useState<{ user: AppUser | null; needsSetup: boolean; inspectionDaysBySection?: InspectionDaysBySection } | null>(null);
  const [inspectionDays, setInspectionDays] = useState<InspectionDaysBySection>(DEFAULT_INSPECTION_DAYS);
  const [bootError, setBootError] = useState("");

  const boot = useCallback(() => {
    setBootError("");
    api
      .authStatus()
      .then((s) => {
        setState(s);
        if (s.inspectionDaysBySection) setInspectionDays(s.inspectionDaysBySection);
      })
      .catch((e) => setBootError(e.message || "Erro ao conectar com o servidor."));
  }, []);

  useEffect(() => {
    boot();
    const expired = () => {
      clearClientCache();
      resetToLoggedOutLook();
      setState((s) => (s ? { ...s, user: null } : s));
    };
    window.addEventListener("auth:expired", expired);
    return () => window.removeEventListener("auth:expired", expired);
  }, []);

  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    clearClientCache();
    resetToLoggedOutLook(); // a próxima conta não herda o tema desta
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
    resetToLoggedOutLook();
    return (
      <ToastProvider>
        <LoginPage needsSetup={state.needsSetup} onLogin={(user) => setState((s) => ({ user, needsSetup: false, inspectionDaysBySection: s?.inspectionDaysBySection }))} />
      </ToastProvider>
    );
  }
  return (
    <AuthContext.Provider value={{ user: state.user, isAdmin: state.user.role === "admin", logout, inspectionDays, setInspectionDays }}>
      {/* key = id do usuário: trocar de conta remonta tudo e aplica só as preferências da conta atual */}
      <PreferencesProvider key={state.user.id} userId={state.user.id}>
        <ToastProvider>
          <ConfirmProvider>
            <Shell path={path} user={state.user} logout={logout} />
          </ConfirmProvider>
        </ToastProvider>
      </PreferencesProvider>
    </AuthContext.Provider>
  );
}

function Shell({ path, user, logout }: { path: string; user: AppUser; logout: () => void }) {
  const [history, setHistory] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [help, setHelp] = useState(false);
  const { prefs } = usePreferences();
  const [searching, setSearching] = useState(false);
  const searchBtnRef = useRef<HTMLButtonElement>(null);

  // Atalho "/" abre a busca (a menos que a pessoa esteja digitando em algum campo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      setSearching(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const vehicleMatch = path.match(/^\/veiculos\/(\d+)/);
  const itemMatch = path.match(/^\/([a-z-]+)\/(\d+)/);
  const listSlug = path.match(/^\/([a-z-]+)\/?$/)?.[1];
  const itemSection = itemMatch ? sectionBySlug(itemMatch[1]) : undefined;
  const listSection = listSlug ? sectionBySlug(listSlug) : undefined;
  const inCalendar = path === "/calendario" || path === "/";
  const inFleet = !!vehicleMatch || path === "/plotagens";
  const inSuppliers = path === "/fornecedores";
  const activeSection = itemSection ?? listSection;

  // Registra o listener global de instalação PWA para capturar beforeinstallprompt antes do modal abrir.
  useEffect(() => {
    initPwaInstallListener();
  }, []);

  // Com a tela já carregada, baixa as demais páginas em segundo plano para a troca de aba ser instantânea.
  useEffect(() => {
    const warm = () => [loadCalendar, loadMaterials, loadFleet, loadSuppliersPage].forEach((f) => f().catch(() => {}));
    const idle = (window as any).requestIdleCallback as undefined | ((cb: () => void, o?: { timeout: number }) => number);
    const id = idle ? idle(warm, { timeout: 4000 }) : window.setTimeout(warm, 2000);
    return () => (idle ? (window as any).cancelIdleCallback?.(id) : window.clearTimeout(id));
  }, []);

  // A página inicial depois do login é o calendário.
  useEffect(() => {
    if (path === "/") navigate("/calendario", true);
  }, [path]);

  const page = useMemo(() => {
    // Links diretos (/veiculos/5, /comunicacao-visual/14) renderizam a própria listagem com o modal do item já
    // aberto. O tipo e a key do elemento são os mesmos da rota da lista, então abrir/fechar o modal nunca remonta a lista.
    if (vehicleMatch) return <FleetPage initialId={Number(vehicleMatch[1])} />;
    if (itemMatch && itemSection) return <MaterialsPage key={itemSection.key} section={itemSection} initialId={Number(itemMatch[2])} />;
    if (listSection) return <MaterialsPage key={listSection.key} section={listSection} />;
    if (inFleet) return <FleetPage />;
    if (inSuppliers) return <SuppliersPage />;
    return <CalendarPage />;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const activeTo = inFleet ? "/plotagens" : activeSection ? `/${activeSection.slug}` : undefined;
  const compact = prefs.tabsLayout === "compact";

  const openImport = () => setImportOpen(true);
  const openExport = () => setExportOpen(true);

  const tab = (to: string, active: boolean, icon: ReactNode, label: string, extra = "") => (
    <a
      key={to}
      href={to}
      title={label}
      className={`tab ${extra} ${active ? "is-active" : ""}`}
      aria-current={active ? "page" : undefined}
      onClick={(e) => {
        e.preventDefault();
        navigate(to);
      }}
    >
      {icon}
      <span className="tab-label">{label}</span>
    </a>
  );

  return (
    <div className={`shell ${compact ? "is-compact" : "is-extended"}`}>
      <a href="#conteudo" className="skip-link">
        Ir para o conteúdo
      </a>
      <header className={`topbar ${compact ? "is-compact" : "is-extended"}`}>
        <a
          href="/"
          className="group-logos"
          aria-label="Grupo Revest — ir para a página inicial"
          onClick={(e) => {
            e.preventDefault();
            navigate("/");
          }}
        >
          <img src="/logos/revest.png" alt="Revest" className="group-logo group-logo-square" />
          <img src="/logos/red-light.png" alt="Revest Red" className="group-logo group-logo-red" />
          <img src="/logos/atelier-light.png" alt="Atelier Portinari" className="group-logo group-logo-atelier" />
        </a>
        <nav className="tabs" aria-label="Seções">
          {tab("/calendario", inCalendar, <CalendarDays size={17} />, "Calendário", "tab-calendar")}
          <span className="tabs-divider" aria-hidden />
          {compact ? <MaterialsMenu activeTo={activeTo} /> : TABS.map((t) => tab(t.to, t.to === activeTo, t.icon, t.label))}
          <span className="tabs-divider" aria-hidden />
          {tab("/fornecedores", inSuppliers, <Building2 size={17} />, "Fornecedores", "tab-suppliers")}
        </nav>
        <div className="topbar-right">
          <button ref={searchBtnRef} type="button" className="global-search" onClick={() => setSearching(true)} aria-label="Buscar no sistema (atalho: barra /)">
            <Search size={16} aria-hidden />
            <span className="global-search-text">Buscar no sistema…</span>
            <kbd aria-hidden>/</kbd>
          </button>
          <UserMenu
            user={user}
            onHistory={() => setHistory(true)}
            onLinks={() => setLinksOpen(true)}
            onImport={openImport}
            onExport={openExport}
            onSettings={() => setSettings(true)}
            onHelp={() => setHelp(true)}
            onLogout={logout}
          />
        </div>
      </header>
      <main className="main" id="conteudo" tabIndex={-1}>
        <Suspense fallback={<PageFallback />}>{page}</Suspense>
      </main>
      <QrPrintSheet />
      {help && <HelpModal onClose={() => setHelp(false)} />}
      {history && <HistoryModal onClose={() => setHistory(false)} />}
      {linksOpen && <LinksModal onClose={() => setLinksOpen(false)} />}
      {importOpen && <UniversalImportModal onClose={() => setImportOpen(false)} />}
      {exportOpen && <UniversalExportModal onClose={() => setExportOpen(false)} />}
      {searching && <SearchModal anchorRef={searchBtnRef} onClose={() => setSearching(false)} />}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
    </div>
  );
}
