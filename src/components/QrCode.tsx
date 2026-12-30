import { useMemo, useState } from "react";
import { Check, Copy, Printer } from "lucide-react";
import { qrSvgPath } from "../qr";
import { useToast } from "./toast";
import { Modal } from "./ui";

export const withdrawUrl = () => `${window.location.origin}/retirada`;

export function QrSvg({ text, className }: { text: string; className?: string }) {
  const { path, size } = useMemo(() => qrSvgPath(text), [text]);
  return (
    <svg className={className} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR Code de retirada">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

export function printQrSheet() {
  document.body.classList.add("printing-qr");
  const done = () => {
    document.body.classList.remove("printing-qr");
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
}

/** Folha que só aparece ao imprimir o QR Code (fica oculta na tela). Cabe em exatamente 1 página A4. */
export function QrPrintSheet() {
  const url = withdrawUrl();
  return (
    <div className="qr-print-sheet" aria-hidden>
      <h1>Retirada Rápida</h1>
      <p className="qr-print-sub">Brindes e Consumíveis — dê baixa pelo celular.</p>
      <QrSvg text={url} className="qr-print-code" />
      <ol className="qr-print-steps">
        <li>1. Aponte a câmera do celular para o QR</li>
        <li>2. Escolha o brinde ou consumível e informe seu nome</li>
        <li>3. Confirme a quantidade retirada</li>
      </ol>
      <div className="qr-print-foot">GRUPO REVEST — MARKETING</div>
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
          <button type="button" className="btn btn-primary" onClick={printQrSheet}>
            <Printer size={17} /> Imprimir
          </button>
        </div>
      </div>
    </Modal>
  );
}
