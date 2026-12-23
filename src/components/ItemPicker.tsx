import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Package, Search } from "lucide-react";
import type { PublicItem } from "../api";
import { collator, materialPhotoUrl, sectionByKey } from "../lib";

/** Miniatura do item (foto de capa) ou ícone quando ainda não tem foto. */
export function ItemThumb({ item, size = 40 }: { item: Pick<PublicItem, "coverPhotoId" | "name">; size?: number }) {
  return (
    <span className="picker-thumb" style={{ width: size, height: size }}>
      {item.coverPhotoId ? <img src={materialPhotoUrl(item.coverPhotoId, size * 2, size * 2)} alt="" loading="lazy" /> : <Package size={Math.round(size * 0.45)} strokeWidth={1.6} />}
    </span>
  );
}

/**
 * Seletor de item agrupado por tipo (Brindes, Consumíveis, Materiais de MKT), com foto ao lado do nome.
 * Usado na retirada por QR Code e no vínculo de materiais a eventos do calendário.
 * A lista abre no próprio fluxo da página (não flutua), então não é cortada dentro de modais.
 */
export function ItemPicker({
  items,
  value,
  onChange,
  disabled,
  disableEmpty,
  excludeIds,
  placeholder = "Escolha o item",
}: {
  items: PublicItem[] | null;
  value: number | "";
  onChange: (id: number | "") => void;
  disabled?: boolean;
  /** Impede escolher itens sem saldo (para saídas). */
  disableEmpty?: boolean;
  /** Itens já usados em outra linha. */
  excludeIds?: number[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement | null>(null);
  const selected = items?.find((i) => i.id === value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, PublicItem[]>();
    for (const it of (items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q))) {
      map.set(it.section, [...(map.get(it.section) ?? []), it]);
    }
    return [...map.entries()].sort((a, b) => collator.compare(sectionByKey(a[0]).label, sectionByKey(b[0]).label));
  }, [items, query]);

  return (
    <div className="picker" ref={root}>
      <button type="button" className={`input input-lg picker-trigger ${open ? "is-open" : ""}`} onClick={() => setOpen((o) => !o)} disabled={disabled || !items} aria-haspopup="listbox" aria-expanded={open}>
        {selected ? (
          <>
            <ItemThumb item={selected} size={32} />
            <span className="picker-name">{selected.name}</span>
            <span className="picker-qty">{selected.available ?? selected.quantity} un</span>
          </>
        ) : (
          <span className="picker-placeholder">{items ? placeholder : "Carregando…"}</span>
        )}
        <ChevronDown size={18} className="picker-caret" />
      </button>

      {open && (
        <div className="picker-panel">
          <div className="search search-sm">
            <Search size={17} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar item…" autoFocus />
          </div>
          <div className="picker-list" role="listbox">
            {grouped.length === 0 && <p className="muted picker-empty">Nenhum item encontrado.</p>}
            {grouped.map(([key, list]) => (
              <div key={key} className="picker-group">
                <div className="picker-group-label">{sectionByKey(key).label}</div>
                {list.map((i) => {
                  const blocked = (disableEmpty && (i.available ?? i.quantity) < 1) || !!excludeIds?.includes(i.id);
                  return (
                    <button
                      type="button"
                      role="option"
                      aria-selected={i.id === value}
                      key={i.id}
                      className={`picker-row ${i.id === value ? "is-selected" : ""}`}
                      disabled={blocked}
                      onClick={() => {
                        onChange(i.id);
                        setOpen(false);
                        setQuery("");
                      }}
                    >
                      <ItemThumb item={i} />
                      <span className="picker-row-name">{i.name}</span>
                      <span className="picker-row-qty">
                        <b>{i.available ?? i.quantity}</b>
                        <small>{disableEmpty && (i.available ?? i.quantity) < 1 ? "sem saldo" : "un disp."}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
