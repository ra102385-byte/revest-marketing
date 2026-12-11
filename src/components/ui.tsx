import { useEffect, type ReactNode } from "react";
import { Camera, ImageOff, X } from "lucide-react";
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
  wide?: boolean | "xl";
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
      <div className={`modal ${wide === "xl" ? "modal-xl" : wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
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

/**
 * Contador do topo da página. Com `onClick`, vira um botão que liga/desliga o filtro dos itens contados
 * (`active` = filtro ligado). `alert` pinta de preto quando algo não está como o esperado.
 */
export function Stat({
  num,
  label,
  alert,
  active,
  onClick,
}: {
  num: number;
  label: string;
  alert?: boolean;
  active?: boolean;
  onClick?: () => void;
}) {
  const cls = `stat ${alert ? "stat-alert" : ""} ${onClick ? "stat-btn" : ""} ${active ? "is-active" : ""}`;
  const body = (
    <>
      <span className="stat-num">{num}</span>
      <span className="stat-label">{label}</span>
      {active && <span className="stat-hint">Filtrando · clique para limpar</span>}
    </>
  );
  // Só é clicável quando há itens para mostrar (ou quando o filtro já está ligado, para poder desligar).
  if (onClick && (num > 0 || active)) {
    return (
      <button type="button" className={cls} onClick={onClick} aria-pressed={!!active} title={active ? "Clique para voltar a mostrar tudo" : "Clique para filtrar só esses itens"}>
        {body}
      </button>
    );
  }
  return <div className={cls.replace("stat-btn", "")}>{body}</div>;
}

/**
 * Capa do card de listagem: UMA foto (a primeira do item), em proporção fixa 16:9 e cortada com object-fit.
 * O badge "+N fotos" fica no canto inferior direito, dentro da própria capa; o texto do card fica em outro bloco, abaixo.
 */
export function CoverPhoto({ src, count }: { src: string | null; count: number }) {
  const extra = count - 1;
  return (
    <div className="card-cover">
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" />
      ) : (
        <div className="card-cover-empty">
          <ImageOff size={26} strokeWidth={1.5} />
          <span>Sem fotos</span>
        </div>
      )}
      {extra > 0 && (
        <span className="card-cover-badge">
          <Camera size={13} /> +{extra} foto{extra === 1 ? "" : "s"}
        </span>
      )}
    </div>
  );
}
