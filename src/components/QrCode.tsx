import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Printer } from "lucide-react";
import { qrSvgPath } from "../qr";
import { useToast } from "./toast";
import { Modal } from "./ui";

export const withdrawUrl = () => `${window.location.origin}/retirada`;
export const fleetUrl = () => `${window.location.origin}/frota.html`;

export interface QrSheetConfig {
  header?: string;
  title: string;
  subtitle: string;
  steps: string[];
  url: string;
  footer?: string;
  footerUrl?: string;
}

export const withdrawQrSheet = (): QrSheetConfig => ({
  title: "Retirada Rápida",
  subtitle: "Brindes e Consumíveis — dê baixa pelo celular.",
  url: withdrawUrl(),
  steps: [
    "1. Aponte a câmera do celular para o QR",
    "2. Escolha o brinde ou consumível e informe seu nome",
    "3. Confirme a quantidade retirada",
  ],
  footer: "GRUPO REVEST — MARKETING",
});

export const fleetQrSheet = (): QrSheetConfig => {
  const url = fleetUrl();
  return {
    header: "Grupo Revest",
    title: "Retirada de Veículo",
    subtitle: "Controle de Frota — saída e devolução pelo celular.",
    url,
    steps: [
      "1. Aponte a câmera do celular para o QR",
      "2. Selecione a unidade e toque no veículo",
      "3. Confirme a retirada ou devolução",
    ],
    footerUrl: url,
  };
};

let setActivePrintSheet: ((cfg: QrSheetConfig) => void) | null = null;

export function QrSvg({ text, className }: { text: string; className?: string }) {
  const { path, size } = useMemo(() => qrSvgPath(text), [text]);
  return (
    <svg className={className} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR Code">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

export function printQrSheet(config?: QrSheetConfig) {
  if (setActivePrintSheet) {
    setActivePrintSheet(config ?? withdrawQrSheet());
  }
  const startPrint = () => {
    document.body.classList.add("printing-qr");
    const done = () => {
      document.body.classList.remove("printing-qr");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  };
  // Aguarda o React renderizar o conteúdo atualizado antes de abrir a caixa de impressão.
  requestAnimationFrame(() => requestAnimationFrame(startPrint));
}

/** Folha que só aparece ao imprimir o QR Code (fica oculta na tela). Cabe em exatamente 1 página A4. */
export function QrPrintSheet() {
  const [config, setConfig] = useState<QrSheetConfig>(() => withdrawQrSheet());

  useEffect(() => {
    setActivePrintSheet = setConfig;
    return () => {
      setActivePrintSheet = null;
    };
  }, []);

  return (
    <div className="qr-print-sheet" aria-hidden>
      {config.header && <div className="qr-print-head">{config.header}</div>}
      <h1>{config.title}</h1>
      <p className="qr-print-sub">{config.subtitle}</p>
      <QrSvg text={config.url} className="qr-print-code" />
      <ol className="qr-print-steps">
        {config.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {config.footer && <div className="qr-print-foot">{config.footer}</div>}
      {config.footerUrl && <div className="qr-print-url">{config.footerUrl}</div>}
    </div>
  );
}

/** Modal de QR de baixa acionado pelo menu do usuário. */
export function QrWithdrawModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const url = withdrawUrl();

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast("Não foi possível copiar o link. Copie manualmente.", "error");
    }
  }

  return (
    <Modal title="QR Code de retirada" subtitle="Cole na parede: quem escanear registra entrada ou saída de Brindes e Consumíveis, sem precisar de login" onClose={onClose}>
      <div className="qr-modal">
        <QrSvg text={url} className="qr-big" />
        <code className="qr-url">{url}</code>
        <div className="form-actions qr-actions">
          <button type="button" className="btn btn-ghost" onClick={copy}>
            {copied ? <Check size={17} /> : <Copy size={17} />} {copied ? "Copiado" : "Copiar link"}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => printQrSheet(withdrawQrSheet())}>
            <Printer size={17} /> Imprimir
          </button>
        </div>
      </div>
    </Modal>
  );
}
