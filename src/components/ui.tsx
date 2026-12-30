import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, ImageOff, Minus, Plus, RefreshCw, TriangleAlert, X } from "lucide-react";
import { conditionLabel, type Condition } from "../lib";
import { useBodyScrollLock } from "./scrollLock";
import { MercosulPlate, type PlateSize } from "./MercosulPlate";

export function Plate({ plate, size = "md" }: { plate: string; size?: PlateSize }) {
  return <MercosulPlate plate={plate} size={size} />;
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
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      dialog.focus({ preventScroll: true });
    }

    const isTopModal = () => {
      if (document.querySelector(".confirm-overlay")) return false;
      const backdrops = document.querySelectorAll(".modal-backdrop");
      return backdrops.length > 0 && backdrops[backdrops.length - 1] === backdropRef.current;
    };

    const onKey = (e: KeyboardEvent) => {
      if (!isTopModal()) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab" && dialog) {
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (!focusables.length) {
          e.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (opener?.isConnected) opener.focus?.();
    };
  }, []);
  useBodyScrollLock();

  return (
    <div ref={backdropRef} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`modal ${wide === "xl" ? "modal-xl" : wide ? "modal-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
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
  detail,
  alert,
  active,
  onClick,
}: {
  num: number;
  label: string;
  detail?: string;
  alert?: boolean;
  active?: boolean;
  onClick?: () => void;
}) {
  const cls = `stat ${alert ? "stat-alert" : ""} ${onClick ? "stat-btn" : ""} ${active ? "is-active" : ""}`;
  const body = (
    <>
      <span className="stat-num">{num}</span>
      <span className="stat-label">{label}</span>
      {detail && <span className="stat-detail">{detail}</span>}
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
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  const extra = count - 1;
  return (
    <div className="card-cover">
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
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

/**
 * Quantidade com botões − / + e digitação direta. Aceita só números (teclado numérico no celular),
 * respeita o mínimo e o máximo (ex.: saldo disponível) e corrige o valor ao sair do campo.
 */
export function QtyStepper({
  value,
  onChange,
  min = 1,
  max,
  disabled,
  label = "Quantidade",
}: {
  value: number | "";
  onChange: (v: number | "") => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  label?: string;
}) {
  const cap = max !== undefined ? Math.max(max, min) : 1_000_000;
  const clamp = (n: number) => Math.min(Math.max(n, min), cap);
  const current = value === "" ? min : value;
  return (
    <div className="qty-stepper">
      <button type="button" className="qty-btn" onClick={() => onChange(clamp(current - 1))} disabled={disabled || current <= min} aria-label="Diminuir quantidade">
        <Minus size={20} />
      </button>
      <input
        className="qty-input"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        enterKeyHint="done"
        value={value}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 7);
          onChange(digits === "" ? "" : Math.min(Number(digits), cap));
        }}
        onFocus={(e) => e.target.select()}
        onBlur={() => onChange(clamp(value === "" ? min : value))}
        aria-label={label}
        disabled={disabled}
      />
      <button type="button" className="qty-btn" onClick={() => onChange(clamp(current + 1))} disabled={disabled || current >= cap} aria-label="Aumentar quantidade">
        <Plus size={20} />
      </button>
    </div>
  );
}

/** Erro de carregamento com ação: diz o que houve e oferece "Tentar de novo". */
export function ErrorState({ message, onRetry, title = "Não foi possível carregar" }: { message: string; onRetry?: () => void; title?: string }) {
  return (
    <div className="error-state" role="alert">
      <TriangleAlert size={20} aria-hidden />
      <div className="error-state-text">
        <b>{title}</b>
        <span>{message}</span>
      </div>
      {onRetry && (
        <button type="button" className="btn btn-dark btn-sm" onClick={onRetry}>
          <RefreshCw size={14} /> Tentar de novo
        </button>
      )}
    </div>
  );
}
