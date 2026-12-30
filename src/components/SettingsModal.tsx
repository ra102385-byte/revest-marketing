import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, ClipboardCheck, Kanban, Settings, User, Users, X } from "lucide-react";
import { api, type ActivityType } from "../api";
import { useAuth } from "../auth";
import { usePreferences } from "../preferences";
import { useConfirm } from "./confirm";
import { DEFAULT_TRELLO_CONFIG, type TrelloSyncConfig } from "../trello";
import { useBodyScrollLock } from "./scrollLock";
import { InspectionsTab } from "./settings/InspectionsTab";
import { NotificationsTab } from "./settings/NotificationsTab";
import { PreferencesTab } from "./settings/PreferencesTab";
import type { TabHandle } from "./settings/types";
import { UsersTab } from "./settings/UsersTab";
import { TrelloSettingsTab } from "./TrelloSettingsTab";

type TabKey = "prefs" | "users" | "notif" | "inspections" | "trello";

export const TRELLO_STORAGE_KEY = "revest:trello-sync-config:v1";
export const TRELLO_ITEMS_STORAGE_KEY = "revest:trello-sync-items:v1";
export const TRELLO_CONFIG_EVENT = "revest:trello-config-changed";
export const TRELLO_SYNC_EVENT = "revest:trello-sync-updated";

export interface TrelloSyncedList {
  id: string;
  name: string;
  closed: boolean;
}

export interface TrelloSyncedItem {
  externalSource: "trello";
  externalId: string;
  externalUrl: string;
  title: string;
  notes: string;
  due: string | null;
  dueComplete: boolean;
  listId: string;
  listName: string;
  responsibles: string[];
  ignoredByDefault: boolean;
}

export interface TrelloSyncCachePayload {
  boardId: string;
  syncedAt: string;
  totalEligible: number;
  lists: TrelloSyncedList[];
  items: TrelloSyncedItem[];
}

function loadTrelloConfig(): TrelloSyncConfig {
  try {
    const raw = localStorage.getItem(TRELLO_STORAGE_KEY);
    if (!raw) return DEFAULT_TRELLO_CONFIG;
    return { ...DEFAULT_TRELLO_CONFIG, ...(JSON.parse(raw) as Partial<TrelloSyncConfig>) };
  } catch {
    return DEFAULT_TRELLO_CONFIG;
  }
}

function saveTrelloConfig(cfg: TrelloSyncConfig) {
  try {
    localStorage.setItem(TRELLO_STORAGE_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent(TRELLO_CONFIG_EVENT, { detail: cfg }));
  } catch {
    /* ignora */
  }
}

function saveTrelloCache(payload: TrelloSyncCachePayload) {
  try {
    localStorage.setItem(TRELLO_ITEMS_STORAGE_KEY, JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent(TRELLO_SYNC_EVENT, { detail: payload }));
  } catch {
    /* ignora se exceder cota do localStorage */
  }
}

/**
 * Configurações: Preferências (todos), Usuários, Notificações e Trello (só admin; editor nem vê essas abas).
 * Todas as cores vêm das variáveis do tema ativo (classes st-* em styles.css), então o modal acompanha
 * gradient / cream / white / dark sem nenhuma cor clara fixa.
 */
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { isAdmin } = useAuth();
  const { previewTheme } = usePreferences();
  const ask = useConfirm();
  const [tab, setTab] = useState<TabKey>("prefs");
  const [visited, setVisited] = useState<Set<TabKey>>(new Set(["prefs"]));
  const [busy, setBusy] = useState(false);
  const [types, setTypes] = useState<ActivityType[]>([]);
  const [trelloConfig, setTrelloConfig] = useState<TrelloSyncConfig>(() => loadTrelloConfig());
  const [trelloSavedAt, setTrelloSavedAt] = useState<string | null>(null);
  const [trelloDirty, setTrelloDirty] = useState(false);
  const prefsRef = useRef<TabHandle>(null);
  const notifRef = useRef<TabHandle>(null);
  const inspectionsRef = useRef<TabHandle>(null);
  useBodyScrollLock();

  const hasUnsaved = useCallback(
    () => !!prefsRef.current?.isDirty?.() || !!notifRef.current?.isDirty?.() || !!inspectionsRef.current?.isDirty?.() || trelloDirty,
    [trelloDirty],
  );

  // Fechar/cancelar sem salvar: confirma se houver alterações não salvas e volta a prévia do tema ao valor salvo.
  const close = useCallback(async () => {
    if (hasUnsaved()) {
      const discard = await ask("Há alterações não salvas nas configurações. Deseja descartá-las?", {
        confirmLabel: "Descartar",
        danger: true,
      });
      if (!discard) return;
    }
    previewTheme(null);
    onClose();
  }, [ask, hasUnsaved, onClose, previewTheme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".confirm-overlay") && !document.querySelector(".modal-backdrop")) {
        e.preventDefault();
        e.stopPropagation();
        void close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  useEffect(() => {
    if (!isAdmin) return;
    api.listTypes().then(setTypes).catch(() => { });
  }, [isAdmin]);

  const go = (k: TabKey) => {
    setTab(k);
    setVisited((v) => new Set(v).add(k));
  };

  const tabs: { key: TabKey; label: string; icon: React.ReactNode; admin?: boolean }[] = [
    { key: "prefs", label: "Preferências", icon: <User size={16} /> },
    { key: "users", label: "Usuários", icon: <Users size={16} />, admin: true },
    { key: "notif", label: "Notificações", icon: <Bell size={16} />, admin: true },
    { key: "inspections", label: "Vistorias", icon: <ClipboardCheck size={16} />, admin: true },
    { key: "trello", label: "Trello", icon: <Kanban size={16} />, admin: true },
  ];
  const shown = tabs.filter((t) => !t.admin || isAdmin);

  const handleTrelloChange = useCallback((next: TrelloSyncConfig) => {
    setTrelloConfig(next);
    setTrelloSavedAt(null);
    setTrelloDirty(true);
  }, []);

  const syncTrelloNow = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/trello/sync", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ignoredLists: trelloConfig.ignoredListNames,
          onlyWithDue: trelloConfig.onlyWithDue,
          force: true,
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event("auth:expired"));
      const data = (await res.json()) as {
        error?: string;
        boardId?: string;
        syncedAt?: string;
        totalEligible?: number;
        lists?: TrelloSyncedList[];
        items?: TrelloSyncedItem[];
      };
      if (!res.ok) {
        throw new Error(data.error || "Falha ao sincronizar com o Trello.");
      }

      const syncedAt = data.syncedAt ?? new Date().toISOString();
      const next: TrelloSyncConfig = {
        ...trelloConfig,
        lastSyncedAt: syncedAt,
      };
      setTrelloConfig(next);
      saveTrelloConfig(next);

      if (Array.isArray(data.items)) {
        saveTrelloCache({
          boardId: data.boardId ?? "",
          syncedAt,
          totalEligible: data.totalEligible ?? data.items.length,
          lists: Array.isArray(data.lists) ? data.lists : [],
          items: data.items,
        });
      }

      setTrelloSavedAt(new Date().toLocaleTimeString("pt-BR"));
      setTrelloDirty(false);
      return data.totalEligible ?? 0;
    } finally {
      setBusy(false);
    }
  }, [trelloConfig]);

  async function saveCurrent() {
    if (tab === "trello") {
      saveTrelloConfig(trelloConfig);
      setTrelloSavedAt(new Date().toLocaleTimeString("pt-BR"));
      setTrelloDirty(false);
      return;
    }
    const ok = await (
      tab === "prefs"
        ? prefsRef.current?.save()
        : tab === "inspections"
          ? inspectionsRef.current?.save()
          : notifRef.current?.save()
    );
    if (ok && tab === "prefs") onClose(); // preferências aplicadas: fecha; notificações, vistorias e trello ficam abertos para conferir
  }

  return (
    <div className="st-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="st-modal" role="dialog" aria-modal="true" aria-label="Configurações">
        <header className="st-head">
          <h2>
            <Settings size={20} aria-hidden /> Configurações
          </h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Fechar">
            <X size={20} />
          </button>
        </header>

        <nav className="st-tabs" role="tablist" aria-label="Seções das configurações">
          {shown.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`st-tab ${tab === t.key ? "is-on" : ""}`} onClick={() => go(t.key)}>
              {t.icon}
              {t.label}
              {t.admin && <span className="st-badge">Admin</span>}
            </button>
          ))}
        </nav>

        <div className="st-body">
          <div hidden={tab !== "prefs"}>
            <PreferencesTab ref={prefsRef} onBusy={setBusy} />
            {!isAdmin && <p className="st-note st-editor-note">Gestão de usuários e configurações globais/notificações são exclusivas de administradores.</p>}
          </div>
          {isAdmin && visited.has("users") && (
            <div hidden={tab !== "users"}>
              <UsersTab />
            </div>
          )}
          {isAdmin && visited.has("notif") && (
            <div hidden={tab !== "notif"}>
              <NotificationsTab ref={notifRef} onBusy={setBusy} />
            </div>
          )}
          {isAdmin && visited.has("inspections") && (
            <div hidden={tab !== "inspections"}>
              <InspectionsTab ref={inspectionsRef} onBusy={setBusy} />
            </div>
          )}
          {isAdmin && visited.has("trello") && (
            <div hidden={tab !== "trello"}>
              <TrelloSettingsTab value={trelloConfig} types={types} onChange={handleTrelloChange} onSyncNow={syncTrelloNow} />
            </div>
          )}
        </div>

        <footer className="st-foot">
          {/* "Restaurar padrões" existe na aba Preferências (pessoais) e "Restaurar padrão" na aba Vistorias (30d / 90d). */}
          {tab === "prefs" ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => prefsRef.current?.restore?.()}>
              Restaurar padrões
            </button>
          ) : tab === "inspections" ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => inspectionsRef.current?.restore?.()}>
              Restaurar padrão
            </button>
          ) : tab === "trello" && trelloSavedAt ? (
            <span className="st-note" role="status" aria-live="polite">
              Salvo às {trelloSavedAt}
            </span>
          ) : (
            <span />
          )}
          <span className="st-foot-right">
            <button type="button" className="btn btn-ghost btn-sm" onClick={close}>
              {tab === "users" ? "Fechar" : "Cancelar"}
            </button>
            {tab !== "users" && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={saveCurrent}>
                Salvar alterações
              </button>
            )}
          </span>
        </footer>
      </div>
    </div>
  );
}