import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { useBodyScrollLock } from "./scrollLock";

function ScrollLock() {
  useBodyScrollLock();
  return null;
}

type Pending = { message: string; confirmLabel: string; danger: boolean; resolve: (ok: boolean) => void };
type Ask = (message: string, opts?: { confirmLabel?: string; danger?: boolean }) => Promise<boolean>;

const ConfirmCtx = createContext<Ask>(() => Promise.resolve(false));

/** Texto entre aspas (“…” ou "…") vira destaque: o nome do item fica fácil de achar. */
function Message({ text }: { text: string }) {
  const parts = text.split(/(“[^”]+”|"[^"]+")/g);
  return (
    <>
      {parts.map((p, i) => (/^[“"]/.test(p) ? <strong key={i}>{p}</strong> : <span key={i}>{p}</span>))}
    </>
  );
}

/**
 * Diálogo de confirmação do próprio sistema (no lugar do confirm() do navegador).
 * `const ask = useConfirm(); if (!(await ask("Excluir “Tenda 3x3”?"))) return;`
 * Mensagens que começam com Excluir/Remover/Apagar usam o estilo de ação destrutiva; o foco inicial é sempre "Cancelar".
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  const ask = useCallback<Ask>((message, opts) => {
    opener.current = document.activeElement as HTMLElement | null;
    const verb = message.match(/^(Excluir|Remover|Apagar|Confirmar)/)?.[1] ?? "Confirmar";
    return new Promise<boolean>((resolve) =>
      setPending({ message, confirmLabel: opts?.confirmLabel ?? verb, danger: opts?.danger ?? verb !== "Confirmar", resolve }),
    );
  }, []);

  const close = useCallback(
    (ok: boolean) => {
      pending?.resolve(ok);
      setPending(null);
      // Devolve o foco para quem abriu o diálogo (teclado/leitor de tela).
      window.setTimeout(() => opener.current?.focus?.(), 0);
    },
    [pending],
  );

  useEffect(() => {
    if (!pending) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      }
      if (e.key === "Tab") {
        // Mantém o foco dentro do diálogo.
        const btns = Array.from(document.querySelectorAll<HTMLElement>(".confirm-card button"));
        if (!btns.length) return;
        const first = btns[0];
        const last = btns[btns.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [pending, close]);

  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {pending && (
        <div className="confirm-overlay" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
          <ScrollLock />
          <div className="confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-msg">
            <span className={`confirm-icon ${pending.danger ? "is-danger" : ""}`} aria-hidden>
              {pending.danger ? <AlertTriangle size={22} /> : <HelpCircle size={22} />}
            </span>
            <p id="confirm-msg" className="confirm-msg">
              <Message text={pending.message} />
            </p>
            <div className="confirm-actions">
              <button ref={cancelRef} type="button" className="btn btn-ghost" onClick={() => close(false)}>
                Cancelar
              </button>
              <button type="button" className={`btn ${pending.danger ? "btn-danger" : "btn-dark"}`} onClick={() => close(true)}>
                {pending.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmCtx.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmCtx);
