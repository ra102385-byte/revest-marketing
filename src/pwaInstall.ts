import { useCallback, useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let initialized = false;

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || Boolean(nav.standalone);
}

function notify() {
  listeners.forEach((fn) => fn());
}

/** Registra os ouvintes globais uma única vez para não perder o evento beforeinstallprompt antes do modal abrir. */
export function initPwaInstallListener() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    notify();
  });
}

/** Hook para acompanhar a disponibilidade da instalação PWA no navegador atual. */
export function usePwaInstallPrompt() {
  const [hasPrompt, setHasPrompt] = useState(() => Boolean(deferredPrompt));
  const [isStandalone, setIsStandalone] = useState(isStandaloneMode);

  useEffect(() => {
    initPwaInstallListener();
    const sync = () => {
      setHasPrompt(Boolean(deferredPrompt));
      setIsStandalone(isStandaloneMode());
    };
    listeners.add(sync);

    const mq = window.matchMedia("(display-mode: standalone)");
    mq.addEventListener?.("change", sync);

    return () => {
      listeners.delete(sync);
      mq.removeEventListener?.("change", sync);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        deferredPrompt = null;
        notify();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  return {
    canInstall: !isStandalone && hasPrompt,
    isStandalone,
    promptInstall,
  };
}
