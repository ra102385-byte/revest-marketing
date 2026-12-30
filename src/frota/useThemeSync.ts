import { useEffect } from "react";
import { api } from "./api";
import type { User } from "./types";

const LAST_USER_KEY = "revest:last-user";
const VALID_THEMES = new Set(["gradient", "cream", "white", "dark"]);
type Theme = "gradient" | "cream" | "white" | "dark";

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0b0b0d" : "#141414");
}

function readUserTheme(userId: number): Theme | null {
  try {
    const raw = localStorage.getItem(`revest:prefs:${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { theme?: string };
    return parsed?.theme && VALID_THEMES.has(parsed.theme) ? (parsed.theme as Theme) : null;
  } catch {
    return null;
  }
}

/**
 * Sincroniza o tema do módulo de frota.
 * Visitantes usam o degradê amarelo padrão; usuários autenticados aplicam a preferência salva.
 */
export function useThemeSync(user: User | null) {
  useEffect(() => {
    if (!user) {
      applyTheme("gradient");
      return;
    }

    const cached = readUserTheme(user.id);
    applyTheme(cached ?? "gradient");

    const ac = new AbortController();
    api<{ theme?: string }>("/api/preferences", "GET", undefined, ac.signal)
      .then((prefs) => {
        if (ac.signal.aborted) return;
        const theme = prefs?.theme && VALID_THEMES.has(prefs.theme) ? (prefs.theme as Theme) : "gradient";
        applyTheme(theme);
        try {
          const prev = JSON.parse(localStorage.getItem(`revest:prefs:${user.id}`) || "{}");
          localStorage.setItem(`revest:prefs:${user.id}`, JSON.stringify({ ...prev, ...prefs, theme }));
          localStorage.setItem(LAST_USER_KEY, String(user.id));
        } catch {
          /* armazenamento bloqueado */
        }
      })
      .catch(() => {
        if (!ac.signal.aborted && !cached) applyTheme("gradient");
      });

    return () => {
      ac.abort();
    };
  }, [user]);
}
