import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { conditionLabel, type Condition } from "../lib";

export function Plate({ plate, size = "md" }: { plate: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`plate plate-${size}`} aria-label={`Placa ${plate}`}>
      <span className="plate-strip">BRASIL</span>
      <span className="plate-text">{plate}</span>
    </span>
  );
}

export function ConditionBadge({ condition }: { condition: Condition | null | undefined }) {
  if (!condition) return <span className="badge badge-none">Sem vistoria</span>;
  return (
    <span className={`badge badge-${condition}`}>
      <span className="badge-dot" />
      {conditionLabel(condition)}
    </span>
  );
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}
