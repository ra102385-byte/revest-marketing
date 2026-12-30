import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type Preferences, type Theme } from "./api";

/**
 * Preferências pessoais (estritamente do usuário logado). O servidor é a fonte da verdade (tabela user_preferences);
 * o navegador guarda um espelho em localStorage com a chave escopada pelo id do usuário, só para aplicar o tema antes
 * da primeira renderização (index.html tem o mesmo script) e abrir o app sem consulta extra a cada tela.
 */
export const DEFAULT_PREFS: Preferences = { theme: "gradient", tabsLayout: "extended", itemSize: "large", calendarWidth: "full", autoFillName: true, calendarHiddenTypes: [] };

const LAST_USER_KEY = "revest:last-user";
const prefsKey = (userId: number) => `revest:prefs:${userId}`;

function readCache(userId: number): Preferences | null {
  try {
    const raw = localStorage.getItem(prefsKey(userId));
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
}
function writeCache(userId: number, prefs: Preferences) {
  try {
    localStorage.setItem(prefsKey(userId), JSON.stringify(prefs));
    localStorage.setItem(LAST_USER_KEY, String(userId));
  } catch {
    /* sem armazenamento: segue só com o servidor */
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}
/** Sem usuário logado (login, logout, sessão expirada): visual padrão, sem vazar o tema da conta anterior. */
export function resetToLoggedOutLook() {
  applyTheme("gradient");
  try {
    localStorage.removeItem(LAST_USER_KEY);
  } catch {
    /* ignora */
  }
}

type Ctx = {
  prefs: Preferences;
  /** Tema mostrado agora (pode ser uma prévia do modal ainda não salva). */
  previewTheme: (t: Theme | null) => void;
  /** Grava no servidor e no espelho local. */
  save: (patch: Partial<Preferences>) => Promise<void>;
  reset: () => Promise<void>;
};
const PrefsContext = createContext<Ctx | null>(null);

export function PreferencesProvider({ userId, children }: { userId: number; children: ReactNode }) {
  // Começa pelo espelho local deste usuário (instantâneo) e confirma com o servidor uma vez.
  const [prefs, setPrefs] = useState<Preferences>(() => readCache(userId) ?? DEFAULT_PREFS);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const previewing = useRef(false);

  useEffect(() => {
    // Chaves antigas, compartilhadas entre contas, que as preferências por usuário substituem.
    try {
      localStorage.removeItem("calendar-hidden-types");
      localStorage.removeItem("inspector");
    } catch {
      /* ignora */
    }
    setPrefs(readCache(userId) ?? DEFAULT_PREFS);
    let alive = true;
    api
      .getPreferences()
      .then((p) => {
        if (!alive) return;
        setPrefs(p);
        writeCache(userId, p);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId]);

  useEffect(() => {
    if (!previewing.current) applyTheme(prefs.theme);
  }, [prefs.theme]);

  const previewTheme = useCallback((t: Theme | null) => {
    previewing.current = t !== null;
    applyTheme(t ?? prefsRef.current.theme);
  }, []);

  const save = useCallback(
    async (patch: Partial<Preferences>) => {
      const before = prefsRef.current;
      const next = { ...before, ...patch };
      setPrefs(next); // otimista
      writeCache(userId, next);
      previewing.current = false;
      try {
        const saved = await api.savePreferences(patch);
        setPrefs(saved);
        writeCache(userId, saved);
      } catch (err) {
        setPrefs(before);
        writeCache(userId, before);
        applyTheme(before.theme);
        throw err;
      }
    },
    [userId],
  );

  const reset = useCallback(async () => {
    previewing.current = false;
    const saved = await api.resetPreferences();
    setPrefs(saved);
    writeCache(userId, saved);
    applyTheme(saved.theme);
  }, [userId]);

  const value = useMemo(() => ({ prefs, previewTheme, save, reset }), [prefs, previewTheme, save, reset]);
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error("usePreferences fora do PreferencesProvider");
  return ctx;
}

/** Nome para pré-preencher "Responsável / Vistoriador": o do usuário logado, se a preferência estiver ligada. */
export function useAutoName(userName: string) {
  const { prefs } = usePreferences();
  return prefs.autoFillName ? userName : "";
}
