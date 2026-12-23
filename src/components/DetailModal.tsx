import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Pencil, Trash2, X } from "lucide-react";
import { useBodyScrollLock } from "./scrollLock";

/**
 * Rota do modal de detalhe. A lista continua montada por trás: abrir/fechar só troca o `id` local e a URL
 * (`history.pushState`, sem evento popstate → o App não re-renderiza nem remonta a página).
 *  - `itemBase`: prefixo da URL do item (ex.: "/veiculos" → "/veiculos/5").
 *  - `listPath`: URL da listagem, para onde voltamos ao fechar (ex.: "/plotagens").
 *  - `initialId`: id vindo de um link direto (/veiculos/5), aberto já no primeiro render.
 * O botão voltar do navegador fecha o modal (e avançar o reabre).
 */
export function useDetailRoute(itemBase: string, listPath: string, initialId?: number | null) {
  const [id, setId] = useState<number | null>(initialId ?? null);

  useEffect(() => {
    const re = new RegExp(`^${itemBase.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}/(\\d+)`);
    const onPop = () => {
      const m = window.location.pathname.match(re);
      setId(m ? Number(m[1]) : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [itemBase]);

  const open = useCallback(
    (next: number) => {
      setId(next);
      window.history.pushState({ detailModal: true }, "", `${itemBase}/${next}`);
    },
    [itemBase],
  );

  const close = useCallback(() => {
    setId(null);
    // Se abrimos o modal nesta sessão, voltar uma entrada do histórico; senão (link direto) só trocar a URL.
    if (window.history.state?.detailModal) window.history.back();
    else window.history.replaceState({}, "", listPath);
  }, [listPath]);

  return { id, open, close };
}

/**
 * Casca visual dos modais de detalhe: overlay escuro, card centralizado e rolável, cabeçalho com título,
 * tags e ações (editar / excluir / fechar). Esc, clique fora e X fecham — exceto enquanto houver um modal
 * filho aberto (`locked`), que fecha primeiro. O conteúdo filho (formulários, galerias…) deve ser renderizado
 * ao lado desta casca, não dentro dela.
 */
export function DetailModal({
  title,
  tags,
  onEdit,
  onDelete,
  onClose,
  locked,
  children,
}: {
  title: ReactNode;
  tags?: ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
  onClose: () => void;
  locked?: boolean;
  children: ReactNode;
}) {
  useBodyScrollLock();
  const cardRef = useRef<HTMLDivElement>(null);

  // Um único listener (capture), registrado ao montar: roda antes dos listeners dos modais filhos, que
  // se registram depois, então um Esc que fecha o filho não fecha o detalhe junto.
  const latest = useRef({ onClose, locked });
  latest.current = { onClose, locked };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !latest.current.locked) latest.current.onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => cardRef.current?.focus({ preventScroll: true }), []);

  return (
    <div className="dm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !locked && onClose()}>
      <div className="dm-card" ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Detalhes"}>
        <header className="dm-head">
          <div className="dm-head-top">
            <h2 className="dm-title">{title}</h2>
            <div className="dm-head-actions">
              {onEdit && (
                <button className="icon-btn" onClick={onEdit} aria-label="Editar" title="Editar">
                  <Pencil size={17} />
                </button>
              )}
              {onDelete && (
                <button className="icon-btn dm-danger" onClick={onDelete} aria-label="Excluir" title="Excluir">
                  <Trash2 size={17} />
                </button>
              )}
              <button className="icon-btn" onClick={onClose} aria-label="Fechar" title="Fechar">
                <X size={20} />
              </button>
            </div>
          </div>
          {tags && <div className="dm-tags">{tags}</div>}
        </header>
        <div className="dm-body">{children}</div>
      </div>
    </div>
  );
}

/** Esqueleto do corpo enquanto o detalhe do item carrega. */
export function DetailLoading() {
  return <div className="detail-skeleton skeleton" style={{ height: 280 }} />;
}

/** Mensagem de erro dentro do modal (item não encontrado, falha de rede…). */
export function DetailError({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div className="dm-error">
      <p className="form-error">{text}</p>
      <button className="btn btn-dark" onClick={onClose}>
        Fechar
      </button>
    </div>
  );
}

