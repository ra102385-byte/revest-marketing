import { useState } from "react";
import { CalendarDays, Car, Check, Copy, Download, ExternalLink, Printer, QrCode, Smartphone } from "lucide-react";
import { usePwaInstallPrompt } from "../pwaInstall";
import { printQrSheet, QrSvg, withdrawUrl } from "./QrCode";
import { useToast } from "./toast";
import { Modal } from "./ui";

type CopyKey = "withdraw" | "fleet" | "calendar" | "fleetApp";

/** Modal central de Links & QR Codes acionado pelo menu do usuário. */
export function LinksModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [copiedKey, setCopiedKey] = useState<CopyKey | null>(null);
  const { canInstall, isStandalone, promptInstall } = usePwaInstallPrompt();

  const origin = window.location.origin;
  const withdrawLink = withdrawUrl();
  const fleetLink = `${origin}/frota.html`;
  const calendarLink = `${origin}/calendario`;

  async function copy(key: CopyKey, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      toast("Não foi possível copiar o link. Copie manualmente.", "error");
    }
  }

  async function handleInstallCalendar() {
    const ok = await promptInstall();
    if (!ok) {
      toast("Use o menu do navegador para adicionar o app à Tela de Início.");
    }
  }

  return (
    <Modal
      title="Links & QR Codes"
      subtitle="Acesso rápido, compartilhamento por QR Code e instalação como aplicativo"
      onClose={onClose}
      wide
    >
      <div className="links-grid">
        {/* 1. QR de baixa de materiais */}
        <section className="links-card">
          <div className="links-card-head">
            <span className="links-card-icon" aria-hidden>
              <QrCode size={18} />
            </span>
            <div>
              <h3>QR de baixa</h3>
              <p>Retirada rápida de Brindes e Consumíveis pelo celular, sem login.</p>
            </div>
          </div>

          <div className="links-qr-wrap">
            <QrSvg text={withdrawLink} className="links-qr-code" />
          </div>

          <code className="links-url">{withdrawLink}</code>

          <div className="links-actions">
            <button type="button" className="btn btn-ghost" onClick={() => copy("withdraw", withdrawLink)}>
              {copiedKey === "withdraw" ? <Check size={16} /> : <Copy size={16} />}
              {copiedKey === "withdraw" ? "Copiado" : "Copiar link"}
            </button>
            <a className="btn btn-ghost" href={withdrawLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} /> Abrir retirada
            </a>
            <button type="button" className="btn btn-primary" onClick={printQrSheet}>
              <Printer size={16} /> Imprimir QR
            </button>
          </div>
        </section>

        {/* 2. QR de retirada de veículo */}
        <section className="links-card">
          <div className="links-card-head">
            <span className="links-card-icon" aria-hidden>
              <Car size={18} />
            </span>
            <div>
              <h3>QR de retirada de veículo</h3>
              <p>Acesso direto ao módulo Controle de Frota para retirada e devolução.</p>
            </div>
          </div>

          <div className="links-qr-wrap">
            <QrSvg text={fleetLink} className="links-qr-code" />
          </div>

          <code className="links-url">{fleetLink}</code>

          <p className="links-note">
            Ao abrir, selecione a unidade e toque no veículo para retirar ou devolver (não exige login; apenas a aba Admin pede autenticação).
          </p>

          <div className="links-actions">
            <button type="button" className="btn btn-ghost" onClick={() => copy("fleet", fleetLink)}>
              {copiedKey === "fleet" ? <Check size={16} /> : <Copy size={16} />}
              {copiedKey === "fleet" ? "Copiado" : "Copiar link"}
            </button>
            <a className="btn btn-primary" href={fleetLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} /> Abrir para retirada
            </a>
          </div>
        </section>

        {/* 3. App do Calendário */}
        <section className="links-card">
          <div className="links-card-head">
            <span className="links-card-icon" aria-hidden>
              <CalendarDays size={18} />
            </span>
            <div>
              <h3>App do Calendário</h3>
              <p>Atalho para o calendário e painel principal de marketing.</p>
            </div>
          </div>

          <code className="links-url">{calendarLink}</code>

          <div className="links-note">
            <Smartphone size={14} className="links-note-icon" aria-hidden />
            <span>
              <strong>Android (Chrome):</strong> menu ⋮ → <em>Adicionar à tela inicial</em> ou <em>Instalar app</em>.{" "}
              <strong>iPhone (Safari):</strong> <em>Compartilhar</em> → <em>Adicionar à Tela de Início</em>.
            </span>
          </div>

          <div className="links-actions">
            <button type="button" className="btn btn-ghost" onClick={() => copy("calendar", calendarLink)}>
              {copiedKey === "calendar" ? <Check size={16} /> : <Copy size={16} />}
              {copiedKey === "calendar" ? "Copiado" : "Copiar link"}
            </button>
            <a className="btn btn-ghost" href={calendarLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} /> Abrir
            </a>
            {canInstall && (
              <button type="button" className="btn btn-primary" onClick={handleInstallCalendar}>
                <Download size={16} /> Instalar app
              </button>
            )}
            {isStandalone && (
              <span className="links-installed-pill">App instalado</span>
            )}
          </div>
        </section>

        {/* 4. App do Controle de Frota */}
        <section className="links-card">
          <div className="links-card-head">
            <span className="links-card-icon" aria-hidden>
              <Smartphone size={18} />
            </span>
            <div>
              <h3>App do Controle de Frota</h3>
              <p>Aplicativo dedicado da frota com suporte offline e instalação no celular.</p>
            </div>
          </div>

          <code className="links-url">{fleetLink}</code>

          <div className="links-note">
            <Smartphone size={14} className="links-note-icon" aria-hidden />
            <span>
              Ao abrir <code>/frota.html</code> no celular: toque em <strong>Instalar app</strong> no topo (Android/Chrome) ou em{" "}
              <strong>Compartilhar → Adicionar à Tela de Início</strong> (iPhone/Safari).
            </span>
          </div>

          <div className="links-actions">
            <button type="button" className="btn btn-ghost" onClick={() => copy("fleetApp", fleetLink)}>
              {copiedKey === "fleetApp" ? <Check size={16} /> : <Copy size={16} />}
              {copiedKey === "fleetApp" ? "Copiado" : "Copiar link"}
            </button>
            <a className="btn btn-primary" href={fleetLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} /> Abrir Controle de Frota
            </a>
          </div>
        </section>
      </div>
    </Modal>
  );
}
