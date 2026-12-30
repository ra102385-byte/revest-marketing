import { useState } from "react";
import { CalendarDays, Car, Check, Copy, Download, ExternalLink, Printer, QrCode, Smartphone } from "lucide-react";
import { usePwaInstallPrompt } from "../pwaInstall";
import { fleetQrSheet, fleetUrl, printQrSheet, QrSvg, withdrawQrSheet, withdrawUrl } from "./QrCode";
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
  const fleetLink = fleetUrl();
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
      title="Links e QR Codes"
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
              <p>Baixa de Brindes e Consumíveis pelo celular, sem login.</p>
            </div>
          </div>

          <div className="links-qr-wrap">
            <QrSvg text={withdrawLink} className="links-qr-code" />
          </div>

          <code className="links-url" title={withdrawLink}>{withdrawLink}</code>

          <div className="links-actions">
            <button type="button" className="btn btn-primary" onClick={() => copy("withdraw", withdrawLink)}>
              {copiedKey === "withdraw" ? <Check size={15} /> : <Copy size={15} />}
              {copiedKey === "withdraw" ? "Copiado" : "Copiar link"}
            </button>
            <a className="btn btn-primary" href={withdrawLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={15} /> Abrir
            </a>
            <button type="button" className="btn btn-primary" onClick={() => printQrSheet(withdrawQrSheet())}>
              <Printer size={15} /> Imprimir QR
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
              <p>Retirada e devolução de veículos sem login.</p>
            </div>
          </div>

          <div className="links-qr-wrap">
            <QrSvg text={fleetLink} className="links-qr-code" />
          </div>

          <code className="links-url" title={fleetLink}>{fleetLink}</code>

          <p className="links-note">
            Selecione a unidade e toque no veículo para retirar ou devolver.
          </p>

          <div className="links-actions">
            <button type="button" className="btn btn-primary" onClick={() => copy("fleet", fleetLink)}>
              {copiedKey === "fleet" ? <Check size={15} /> : <Copy size={15} />}
              {copiedKey === "fleet" ? "Copiado" : "Copiar link"}
            </button>
            <a className="btn btn-primary" href={fleetLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={15} /> Abrir
            </a>
            <button type="button" className="btn btn-primary" onClick={() => printQrSheet(fleetQrSheet())}>
              <Printer size={15} /> Imprimir QR
            </button>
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

          <code className="links-url" title={calendarLink}>{calendarLink}</code>

          <ul className="links-install-list">
            <li>
              <Smartphone size={14} className="links-note-icon" aria-hidden />
              <span>
                <strong>Android (Chrome):</strong> Menu <code>⋮</code> → <em>Instalar app</em> (ou <em>Adicionar à tela inicial</em>).
              </span>
            </li>
            <li>
              <Smartphone size={14} className="links-note-icon" aria-hidden />
              <span>
                <strong>iPhone (Safari):</strong> <em>Compartilhar</em> → <em>Adicionar à Tela de Início</em>.
              </span>
            </li>
          </ul>

          <div className="links-actions">
            <button type="button" className="btn btn-primary" onClick={() => copy("calendar", calendarLink)}>
              {copiedKey === "calendar" ? <Check size={15} /> : <Copy size={15} />}
              {copiedKey === "calendar" ? "Copiado" : "Copiar link"}
            </button>
            <a className="btn btn-primary" href={calendarLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={15} /> Abrir
            </a>
            {canInstall && (
              <button type="button" className="btn btn-primary" onClick={handleInstallCalendar}>
                <Download size={15} /> Instalar app
              </button>
            )}
            {isStandalone && (
              <span className="links-installed-pill">App instalado</span>
            )}
          </div>
        </section>

        {/* 4. App de Retirada de Veículos */}
        <section className="links-card">
          <div className="links-card-head">
            <span className="links-card-icon" aria-hidden>
              <Smartphone size={18} />
            </span>
            <div>
              <h3>App de Retirada de Veículos</h3>
              <p>App PWA de retirada e devolução de veículos, com suporte offline.</p>
            </div>
          </div>

          <code className="links-url" title={fleetLink}>{fleetLink}</code>

          <ul className="links-install-list">
            <li>
              <Smartphone size={14} className="links-note-icon" aria-hidden />
              <span>
                <strong>Android (Chrome):</strong> Menu <code>⋮</code> → <em>Instalar app</em> (ou <em>Adicionar à tela inicial</em>).
              </span>
            </li>
            <li>
              <Smartphone size={14} className="links-note-icon" aria-hidden />
              <span>
                <strong>iPhone (Safari):</strong> <em>Compartilhar</em> → <em>Adicionar à Tela de Início</em>.
              </span>
            </li>
          </ul>

          <div className="links-actions">
            <button type="button" className="btn btn-primary" onClick={() => copy("fleetApp", fleetLink)}>
              {copiedKey === "fleetApp" ? <Check size={15} /> : <Copy size={15} />}
              {copiedKey === "fleetApp" ? "Copiado" : "Copiar link"}
            </button>
            <a className="btn btn-primary" href={fleetLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={15} /> Abrir
            </a>
          </div>
        </section>
      </div>
    </Modal>
  );
}
