import { useMemo, useRef } from "react";
import { AlertTriangle, Filter, Search, Users, X } from "lucide-react";
import type { Activity, ActivityType } from "../api";
import { brDate } from "../calendar-lib";

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const shortStore = (s: string) => s.replace(/^Revest /, "");

type Props = {
  query: string;
  onQueryChange: (value: string) => void;
  activities: Activity[];
  typeById: Map<number, ActivityType>;
  isTrelloActivity?: (id: number) => boolean;
  isActivityOverdue?: (activity: Activity) => boolean;
  filterGridByQuery: boolean;
  onToggleFilterGrid: () => void;
  onOpenActivity: (activity: Activity) => void;
  renderResultsInline?: boolean;
};

export function CalendarSearchBar({
  query,
  onQueryChange,
  activities,
  typeById,
  isTrelloActivity,
  isActivityOverdue,
  filterGridByQuery,
  onToggleFilterGrid,
  onOpenActivity,
  renderResultsInline = true,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  const terms = useMemo(() => plain(query).split(/\s+/).filter(Boolean), [query]);

  const matches = useMemo(() => {
    if (!renderResultsInline || !terms.length) return [];
    return activities
      .filter((a) => {
        const typeName = typeById.get(a.typeId)?.name ?? "";
        const haystack = plain(
          [
            a.title,
            a.notes ?? "",
            typeName,
            a.date,
            a.endDate ?? "",
            a.stores.join(" "),
            a.responsibles.join(" "),
          ].join(" "),
        );
        return terms.every((t) => haystack.includes(t));
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "pt-BR"))
      .slice(0, 20);
  }, [renderResultsInline, activities, terms, typeById]);

  const resultsPanel =
    renderResultsInline && terms.length > 0 ? (
      <section className="cal-search-panel" aria-label="Resultados da busca no calendário">
        <div className="cal-search-panel-head">
          <span>
            {matches.length} {matches.length === 1 ? "ATIVIDADE ENCONTRADA" : "ATIVIDADES ENCONTRADAS"} PARA “
            {query.trim().toUpperCase()}”
          </span>
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              onQueryChange("");
              if (filterGridByQuery) onToggleFilterGrid();
            }}
          >
            Limpar busca
          </button>
        </div>

        {matches.length === 0 ? (
          <div className="cal-search-empty">Nenhuma atividade encontrada para “{query}”.</div>
        ) : (
          <div className="cal-search-list">
            {matches.map((a) => {
              const t = typeById.get(a.typeId);
              const isTrello = isTrelloActivity?.(a.id) ?? false;
              const late = isActivityOverdue?.(a) ?? false;
              const color = t?.color ?? "#64748b";
              const typeLabel = t?.name ?? (isTrello ? "Trello" : null);
              const dateLabel =
                a.endDate && a.endDate !== a.date
                  ? `${brDate(a.date)} – ${brDate(a.endDate)}`
                  : brDate(a.date);

              return (
                <button
                  key={`${a.id}-${a.date}`}
                  type="button"
                  className="cal-search-card"
                  onClick={() => onOpenActivity(a)}
                >
                  <div className="cal-search-card-top">
                    <span className="cal-search-dot" style={{ background: color }} aria-hidden />
                    <span className="cal-search-card-title">{a.title}</span>
                    {typeLabel && <span className="cal-search-tag">{typeLabel}</span>}
                    <span className="cal-search-date">{dateLabel}</span>
                    {late && (
                      <span className="cal-search-late">
                        <AlertTriangle size={12} aria-hidden /> Atrasada
                      </span>
                    )}
                  </div>

                  {(a.stores.length > 0 || a.responsibles.length > 0) && (
                    <div className="cal-search-card-meta">
                      {a.stores.map((s) => (
                        <span key={s} className="cal-search-chip">
                          {shortStore(s)}
                        </span>
                      ))}
                      {a.responsibles.map((r) => (
                        <span key={r} className="cal-search-chip is-person">
                          <Users size={11} aria-hidden /> {r}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>
    ) : null;

  return (
    <>
      <div className="cal-search-wrap">
        <style>{`
          .cal-search-wrap {
            display: flex;
            align-items: center;
            gap: 6px;
            min-width: 220px;
            flex: 1 1 250px;
            max-width: 360px;
            padding: 5px 10px;
            border-radius: 10px;
            border: 1px solid var(--line, var(--border, currentColor));
            background: var(--panel, var(--surface, transparent));
            color: var(--ink, var(--text, inherit));
          }
          .cal-search-input {
            flex: 1;
            min-width: 0;
            border: none;
            outline: none;
            background: transparent;
            color: inherit;
            font-size: 13.5px;
          }
          .cal-search-input::placeholder {
            color: var(--muted, currentColor);
            opacity: 0.7;
          }
          .cal-search-input::-webkit-search-cancel-button {
            -webkit-appearance: none;
            appearance: none;
          }
          .cal-search-panel {
            margin: 10px 0 14px;
            padding: 14px 16px;
            border-radius: 14px;
            border: 1px solid var(--line, var(--border, currentColor));
            background: var(--panel, var(--surface, transparent));
            color: var(--ink, var(--text, inherit));
          }
          .cal-search-panel-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 10px;
            font-size: 11.5px;
            font-weight: 700;
            letter-spacing: 0.04em;
            color: var(--muted, currentColor);
          }
          .cal-search-list {
            display: grid;
            gap: 8px;
          }
          .cal-search-card {
            width: 100%;
            padding: 11px 14px;
            border-radius: 10px;
            border: 1px solid var(--line, var(--border, currentColor));
            background: transparent;
            color: inherit;
            text-align: left;
            cursor: pointer;
            display: grid;
            gap: 6px;
          }
          .cal-search-card:hover,
          .cal-search-card:focus-visible {
            background: color-mix(in srgb, currentColor 5%, transparent);
            outline: none;
          }
          .cal-search-card-top {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px;
          }
          .cal-search-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            flex-shrink: 0;
          }
          .cal-search-card-title {
            font-size: 13.5px;
            font-weight: 700;
            letter-spacing: 0.01em;
          }
          .cal-search-tag,
          .cal-search-date {
            font-size: 11.5px;
            padding: 2px 7px;
            border-radius: 6px;
            background: color-mix(in srgb, currentColor 8%, transparent);
            color: var(--muted, currentColor);
          }
          .cal-search-late {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 11.5px;
            font-weight: 600;
            padding: 2px 8px;
            border-radius: 999px;
            background: color-mix(in srgb, #ef4444 14%, transparent);
            color: #dc2626;
          }
          .cal-search-card-meta {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            padding-left: 16px;
          }
          .cal-search-chip {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 11.5px;
            padding: 2px 8px;
            border-radius: 6px;
            border: 1px solid var(--line, var(--border, currentColor));
            color: var(--muted, currentColor);
          }
          .cal-search-empty {
            padding: 8px 2px;
            font-size: 13px;
            color: var(--muted, currentColor);
          }
        `}</style>
        <Search size={15} aria-hidden style={{ opacity: 0.65, flexShrink: 0 }} />
        <input
          ref={inputRef}
          type="search"
          className="cal-search-input"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Buscar atividades..."
          aria-label="Buscar atividades no calendário"
        />
        {terms.length > 0 && (
          <button
            type="button"
            className={`icon-btn icon-btn-sm ${filterGridByQuery ? "is-active" : ""}`}
            onClick={onToggleFilterGrid}
            aria-pressed={filterGridByQuery}
            title={filterGridByQuery ? "Mostrando só resultados na grade" : "Filtrar grade pela busca"}
            aria-label={filterGridByQuery ? "Mostrando só resultados na grade" : "Filtrar grade pela busca"}
          >
            <Filter size={13} />
          </button>
        )}
        {query && (
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            onClick={() => {
              onQueryChange("");
              if (filterGridByQuery) onToggleFilterGrid();
              inputRef.current?.focus();
            }}
            aria-label="Limpar busca do calendário"
          >
            <X size={14} />
          </button>
        )}
      </div>
      {resultsPanel}
    </>
  );
}
