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
