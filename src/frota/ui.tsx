import type { ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="rf-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="rf-modal-panel">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <button type="button" className="btn ghost !min-h-[2.25rem] !px-2.5 text-sm" onClick={onClose} aria-label="Fechar modal">
            <X size={16} aria-hidden="true" />
            <span>Fechar</span>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="mb-3 block">
    <span className="rf-muted mb-1.5 block text-xs font-semibold uppercase tracking-wider">{label}</span>
    {children}
  </label>
);

export const Plate = ({ value }: { value: string }) => (
  <span className="rf-plate" aria-label={`Placa ${value}`}>
    <span className="rf-plate-band">
      <span>BR</span>
      <span>MERCOSUL</span>
    </span>
    <span className="rf-plate-code">{value}</span>
  </span>
);
