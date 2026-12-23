import { useEffect, useState } from "react";
import { ChevronDown, History } from "lucide-react";
import { api, type AuditEntry } from "../api";
import { formatDateTime } from "../lib";

/**
 * "Quem alterou e quando" dentro do detalhe de um item (material ou veículo). Mostra a última alteração em destaque e,
 * ao expandir, a lista completa (cadastro, edições com antes → depois, fotos, vistorias). Recarrega quando `refreshKey`
 * muda (o modal muda essa chave a cada gravação).
 */
export function ItemHistory({ entity, id, refreshKey }: { entity: "material" | "veiculo"; id: number; refreshKey: string }) {
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .itemHistory(entity, id)
      .then((r) => alive && (setItems(r), setError(false)))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [entity, id, refreshKey]);

  if (error) return null; // o histórico é um complemento: se falhar, não atrapalha o resto do detalhe
  const last = items?.[0];
  const created = items?.find((e) => e.action === "criou");

  return (
    <section className="item-history" aria-label="Histórico de alterações">
      <button type="button" className="item-history-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <History size={16} aria-hidden />
        <span className="item-history-sum">
          {!items ? (
            "Carregando histórico…"
          ) : last ? (
            <>
              Última alteração por <b>{last.userName}</b> em {formatDateTime(last.createdAt)}
              <small>
                {last.action}
                {created && created.id !== last.id ? ` · cadastrado por ${created.userName} em ${formatDateTime(created.createdAt)}` : ""}
              </small>
            </>
          ) : (
            <>
              Sem alterações registradas
              <small>As alterações feitas a partir desta atualização aparecem aqui.</small>
            </>
          )}
        </span>
        {!!items?.length && <ChevronDown size={16} className={`item-history-chev ${open ? "is-open" : ""}`} aria-hidden />}
      </button>
      {open && !!items?.length && (
        <ul className="item-history-list">
          {items.map((e) => (
            <li key={e.id}>
              <div className="item-history-line">
                <span>
                  <b>{e.userName}</b> {e.action}
                </span>
                <time>{formatDateTime(e.createdAt)}</time>
              </div>
              {e.changes.map((c, i) => (
                <div key={i} className="history-change">
                  <b>{c.field}:</b> {c.from} → {c.to}
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
