import { useEffect, useState } from "react";

const IOS_INSTALL_DISMISSED_KEY = "frota:pwa-ios-dismissed";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || Boolean(nav.standalone);
}

function isIosSafariBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  // Evita exibir a dica em webviews embutidas (WhatsApp, Instagram, Facebook, etc.) e outros navegadores no iOS.
  const isEmbeddedWebview = /FBAN|FBAV|Instagram|WhatsApp|Line|TikTok|BytedanceWebview|musical_ly|LinkedInApp|Snapchat|Twitter|GSA/i.test(ua);
  const isSafari = /Safari/.test(ua) && /Version\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isSafari && !isEmbeddedWebview;
}

/** Gerencia o ciclo de instalação PWA (Chrome/Android e dica no Safari iOS). */
export function usePwaInstall() {
  const [standalone, setStandalone] = useState(isStandaloneMode);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosTipDismissed, setIosTipDismissed] = useState(() => {
    try { return localStorage.getItem(IOS_INSTALL_DISMISSED_KEY) === "1"; } catch { return false; }
  });

  useEffect(() => {
    const mq = window.matchMedia("(display-mode: standalone)");
    const syncStandalone = () => setStandalone(isStandaloneMode());
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstallPrompt(null);
      setStandalone(true);
    };

    mq.addEventListener?.("change", syncStandalone);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      mq.removeEventListener?.("change", syncStandalone);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === "accepted") {
        setInstallPrompt(null);
      }
    } catch {
      /* prompt cancelado ou indisponível */
    }
  };

  const dismissIosTip = () => {
    setIosTipDismissed(true);
    try { localStorage.setItem(IOS_INSTALL_DISMISSED_KEY, "1"); } catch { /* armazenamento bloqueado */ }
  };

  const showInstallBtn = !standalone && Boolean(installPrompt);
  const showIosTip = !standalone && !installPrompt && !iosTipDismissed && isIosSafariBrowser();

  return { showInstallBtn, showIosTip, handleInstallClick, dismissIosTip };
}
