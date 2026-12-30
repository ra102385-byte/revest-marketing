import { usePreferences } from "../preferences";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownUp, CalendarClock, ChevronDown, MapPin, Megaphone, Plus, Search } from "lucide-react";
import { api, type MaterialSummary } from "../api";
import { useAuth } from "../auth";
import { ConditionBadge, CoverPhoto, EmptyState, ErrorState, Stat } from "../components/ui";
import { MaterialForm } from "../components/MaterialForm";
import { MaterialDetailModal } from "../components/MaterialDetailModal";
import { useCachedList } from "../components/useCachedList";
import { useDetailRoute } from "../components/DetailModal";
import { useToast } from "../components/toast";
import { ALL_CATEGORIES, categoryLabel, collator, daysSince, isLowStockItem, MATERIAL_CONDITIONS, materialPhotoUrl, relativeDays, sectionInspectionDays, type MaterialCategory, type SectionConfig } from "../lib";

type Filter = "todos" | MaterialCategory;
type SortKey = "category" | "name" | "condition" | "quantity" | "recent" | "inspection";
/** Filtro por estado da vistoria (só nas abas com vistoria). */
/** Filtro ligado ao clicar em um contador do topo (clicar de novo desliga). */
type StatFilter = "attention" | "empty" | "pending" | "needReturn" | "inEvents" | "lowStock" | "noPhoto";
type StatusFilter = "todos" | "otimo" | "bom" | "regular" | "danificado" | "sem_vistoria" | "atrasada";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "category", label: "Tipo" },
  { value: "name", label: "Nome" },
  { value: "condition", label: "Estado de conservação" },
  { value: "quantity", label: "Quantidade" },
  { value: "recent", label: "Atualizados recentemente" },
];
const INSPECTION_SORT: { value: SortKey; label: string }[] = [{ value: "inspection", label: "Vistoria mais antiga" }];

/** Baixo estoque: só conta o item que tem o alerta ligado no cadastro e cujo saldo chegou ao limite dele. */
const isLowStock = (m: MaterialSummary, cfg: SectionConfig) => !!cfg.lowStock && isLowStockItem(m);
const isOverdue = (m: MaterialSummary, overdueDays: number) => !!m.latestInspection && daysSince(m.latestInspection.inspectedAt) > overdueDays;
/** Estado atual do item: nas abas com vistoria vem da vistoria mais recente. */
const currentCondition = (m: MaterialSummary, cfg: SectionConfig) => (cfg.inspections ? m.latestInspection?.condition ?? null : m.condition);
const isAttention = (m: MaterialSummary, cfg: SectionConfig) => {
  const c = currentCondition(m, cfg);
  return c === "regular" || c === "danificado";
};

const conditionOrder = (c: string) => MATERIAL_CONDITIONS.findIndex((x) => x.value === c);

/** Desempate sempre por nome, para a ordem ficar estável. */
function compareItems(a: MaterialSummary, b: MaterialSummary, key: SortKey, cfg: SectionConfig) {
  const order = (c: string) => cfg.categories.indexOf(c as MaterialCategory);
  let diff = 0;
  if (key === "category") diff = order(a.category) - order(b.category);
  else if (key === "condition") diff = conditionOrder(b.condition) - conditionOrder(a.condition); // piores primeiro
  else if (key === "quantity") diff = b.quantity - a.quantity;
  else if (key === "recent") diff = new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  else if (key === "inspection") {
    // Sem vistoria primeiro, depois a mais antiga.
    const at = (m: MaterialSummary) => (m.latestInspection ? new Date(m.latestInspection.inspectedAt).getTime() : -Infinity);
    diff = at(a) === at(b) ? 0 : at(a) < at(b) ? -1 : 1;
  }
  return diff || collator.compare(a.name, b.name);
}

/** `initialId`: link direto (/comunicacao-visual/14) — a lista carrega normalmente e o modal já abre por cima. */
export function MaterialsPage({ section, initialId }: { section: SectionConfig; initialId?: number }) {
  const { prefs } = usePreferences();
  const [items, setItems, error, retry] = useCachedList<MaterialSummary>(`materials:${section.key}`, () => api.listMaterials(section.key));

  useEffect(() => {
    const refresh = () => retry();
    window.addEventListener("inventory:refresh", refresh);
    return () => window.removeEventListener("inventory:refresh", refresh);
  }, [retry]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("todos");
  const [status, setStatus] = useState<StatusFilter>("todos");
  const [statFilter, setStatFilter] = useState<StatFilter | null>(null);
  const [sort, setSort] = useState<SortKey>(section.categories.length ? "category" : "name");
  const [creating, setCreating] = useState(false);
  const toast = useToast();
  const hasCategories = section.categories.length > 0;
  const { inspectionDays } = useAuth();
  const overdueDays = sectionInspectionDays(section, inspectionDays);
  // Em abas com reservas e vistorias (Materiais de MKT), consolida vistorias em "Precisam de atenção" para manter 4 cards.
  const consolidatesInspections = !!section.reservations && !!section.inspections;
  const base = `/${section.slug}`;
  const detail = useDetailRoute(base, base, initialId);

  const counts = useMemo(() => {
    const c: Record<string, number> = { todos: items?.length ?? 0 };
    for (const m of items ?? []) c[m.category] = (c[m.category] ?? 0) + 1;
    return c;
  }, [items]);

  const stats = useMemo(() => {
    const list = items ?? [];
    const attention = list.filter((m) => isAttention(m, section)).length;
    const noInspection = list.filter((m) => !m.latestInspection).length;
    const overdue = list.filter((m) => isOverdue(m, overdueDays)).length;
    return {
      units: list.reduce((s, m) => s + m.quantity, 0),
      attention,
      noInspection,
      overdue,
      attentionConsolidated: list.filter((m) => isAttention(m, section) || !m.latestInspection || isOverdue(m, overdueDays)).length,
      empty: list.filter((m) => m.quantity === 0).length,
      lowStock: list.filter((m) => isLowStock(m, section)).length,
      noPhoto: list.filter((m) => m.photoCount === 0).length,
      pending: list.filter((m) => !m.latestInspection || isOverdue(m, overdueDays)).length,
      // Materiais de MKT com reserva vencida (data final do evento passou) e retorno não confirmado.
      needReturn: list.filter((m) => m.needsReturn).length,
      // Materiais de MKT com reserva vigente hoje (startDate <= hoje && endDate >= hoje).
      inEvents: list.filter((m) => m.inEventQty > 0).length,
    };
  }, [items, section, overdueDays]);

  const attentionDetail = useMemo(() => {
    if (!consolidatesInspections) return undefined;
    const parts: string[] = [];
    if (stats.attention > 0) parts.push(`${stats.attention} conservação`);
    if (stats.noInspection > 0) parts.push(`${stats.noInspection} sem vistoria`);
    if (stats.overdue > 0) parts.push(`${stats.overdue} +${overdueDays}d`);
    return parts.length ? parts.join(" · ") : undefined;
  }, [consolidatesInspections, stats.attention, stats.noInspection, stats.overdue, overdueDays]);

  const statusCounts = useMemo(() => {
    const c: Record<string, number> = { todos: items?.length ?? 0, sem_vistoria: 0, atrasada: 0 };
    for (const m of items ?? []) {
      const k = m.latestInspection?.condition ?? "sem_vistoria";
      c[k] = (c[k] ?? 0) + 1;
      if (isOverdue(m, overdueDays)) c.atrasada++;
    }
    return c;
  }, [items, overdueDays]);

  const matchesStat = (m: MaterialSummary, f: StatFilter) => {
    if (f === "attention") {
      return consolidatesInspections ? isAttention(m, section) || !m.latestInspection || isOverdue(m, overdueDays) : isAttention(m, section);
    }
    if (f === "empty") return m.quantity === 0;
    if (f === "lowStock") return isLowStock(m, section);
    if (f === "noPhoto") return m.photoCount === 0;
    if (f === "pending") return !m.latestInspection || isOverdue(m, overdueDays);
    if (f === "needReturn") return m.needsReturn;
    return m.inEventQty > 0;
  };
  /** Clicar no contador filtra só os itens contados; clicar de novo volta ao normal. */
  const toggleStat = (f: StatFilter) => {
    setStatFilter((cur) => (cur === f ? null : f));
    setFilter("todos");
    setStatus("todos");
  };

  const matchesQuery = (m: MaterialSummary, q: string) =>
    !q || [m.name, m.location, m.notes, hasCategories ? categoryLabel(m.category) : ""].some((s) => s.toLowerCase().includes(q));

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? [])
      .filter((m) => {
        if (filter !== "todos" && m.category !== filter) return false;
        if (statFilter && !matchesStat(m, statFilter)) return false;
        if (section.inspections && status !== "todos") {
          if (status === "sem_vistoria") return !m.latestInspection && matchesQuery(m, q);
          if (status === "atrasada") return isOverdue(m, overdueDays) && matchesQuery(m, q);
          if (m.latestInspection?.condition !== status) return false;
        }
        return matchesQuery(m, q);
      })
      .sort((a, b) => compareItems(a, b, hasCategories ? sort : "name", section));
  }, [items, query, filter, status, statFilter, sort, hasCategories, section, overdueDays]);

  const filters: { value: Filter; label: string }[] = [
    { value: "todos", label: "Todos" },
    ...ALL_CATEGORIES.filter((c) => section.categories.includes(c.value)).sort((a, b) => section.categories.indexOf(a.value) - section.categories.indexOf(b.value)),
  ];

  const statusFilters: { value: StatusFilter; label: string }[] = [
    { value: "todos", label: "Todos os estados" },
    ...MATERIAL_CONDITIONS.map((c) => ({ value: c.value as StatusFilter, label: c.label })),
    { value: "sem_vistoria", label: "Sem vistoria" },
    { value: "atrasada", label: `Vistoria +${overdueDays} dias` },
  ];
  const sortOptions = section.inspections ? [...SORT_OPTIONS, ...INSPECTION_SORT] : SORT_OPTIONS;

  const unitsLabel = (n: number) => `${n} unidade${n === 1 ? "" : "s"}`;

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">{section.eyebrow}</span>
          <h1>
            {section.headline[0]} <em>{section.headline[1]}</em>
          </h1>
          <p>{section.intro}</p>
        </div>
        <div className="stats">
          <Stat num={counts.todos} label="Itens cadastrados" />
          {section.reservations ? (
            <Stat num={stats.inEvents} label="Em eventos" active={statFilter === "inEvents"} onClick={() => toggleStat("inEvents")} />
          ) : (
            <Stat num={stats.units} label="Unidades no total" />
          )}
          {section.condition ? (
            <Stat
              num={consolidatesInspections ? stats.attentionConsolidated : stats.attention}
              label="Precisam de atenção"
              detail={attentionDetail}
              alert={(consolidatesInspections ? stats.attentionConsolidated : stats.attention) > 0}
              active={statFilter === "attention"}
              onClick={() => toggleStat("attention")}
            />
          ) : (
            <Stat num={stats.empty} label="Sem estoque" alert={stats.empty > 0} active={statFilter === "empty"} onClick={() => toggleStat("empty")} />
          )}
          {section.reservations ? (
            <Stat num={stats.needReturn} label="Precisam retornar" alert={stats.needReturn > 0} active={statFilter === "needReturn"} onClick={() => toggleStat("needReturn")} />
          ) : section.inspections ? (
            <Stat
              num={stats.pending}
              label={`Sem vistoria ou +${overdueDays}d`}
              alert={stats.pending > 0}
              active={statFilter === "pending"}
              onClick={() => toggleStat("pending")}
            />
          ) : section.lowStock ? (
            <Stat num={stats.lowStock} label="Baixo estoque" alert={stats.lowStock > 0} active={statFilter === "lowStock"} onClick={() => toggleStat("lowStock")} />
          ) : (
            <Stat num={stats.noPhoto} label="Sem foto" alert={stats.noPhoto > 0} active={statFilter === "noPhoto"} onClick={() => toggleStat("noPhoto")} />
          )}
        </div>
      </section>

      <section className="toolbar">
        <div className="search">
          <Search size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={hasCategories ? "Buscar por nome, tipo ou local" : "Buscar por nome ou local"} />
        </div>
        <div className="toolbar-actions">
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={18} /> {section.feminine ? "Nova" : "Novo"} {section.singular}
          </button>
          {hasCategories && (
            <label className="sort-select">
              <ArrowDownUp size={16} aria-hidden />
              <span className="sort-select-label">Ordenar por</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordenar por">
                {sortOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="sort-select-caret" aria-hidden />
            </label>
          )}
        </div>
      </section>

      {hasCategories && (
        <nav className="chips" aria-label="Filtrar por tipo">
          {filters.map((f) => (
            <button key={f.value} className={`chip ${filter === f.value ? "is-active" : ""}`} onClick={() => {
                setFilter(f.value);
                setStatFilter(null);
              }}>
              {f.label}
              <span className="chip-count">{counts[f.value] ?? 0}</span>
            </button>
          ))}
        </nav>
      )}

      {section.inspections && (
        <nav className="chips" aria-label="Filtrar por estado">
          {statusFilters.map((f) => (
            <button key={f.value} className={`chip ${status === f.value ? "is-active" : ""}`} onClick={() => {
                setStatus(f.value);
                setStatFilter(null);
              }}>
              {f.label}
              <span className="chip-count">{statusCounts[f.value] ?? 0}</span>
            </button>
          ))}
        </nav>
      )}

      {error && <ErrorState message={error} onRetry={retry} title={`Não foi possível carregar ${section.label.toLowerCase()}`} />}

      {!items && !error && (
        <div className={`grid grid-${prefs.itemSize}`}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card skeleton" />
          ))}
        </div>
      )}

      {items && items.length === 0 && (
        <EmptyState
          icon={<Megaphone size={34} />}
          title="Nada cadastrado ainda"
          text={`Cadastre ${section.feminine ? "a primeira" : "o primeiro"} ${section.singular} e adicione as fotos.`}
          action={
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              <Plus size={18} /> Cadastrar {section.singular}
            </button>
          }
        />
      )}

      {items && items.length > 0 && visible.length === 0 && (
        <EmptyState icon={<Search size={32} />} title="Nada encontrado" text="Nenhum item corresponde à busca ou ao tipo selecionado." />
      )}

      <div className={`grid grid-${prefs.itemSize}`}>
        {visible.map((m) => (
          <a
            key={m.id}
            href={`${base}/${m.id}`}
            className="card vehicle-card"
            onClick={(e) => {
              // Ctrl/Cmd/botão do meio continuam abrindo em nova aba; clique normal abre o modal.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              detail.open(m.id);
            }}
          >
            <CoverPhoto src={m.coverPhotoIds[0] ? materialPhotoUrl(m.coverPhotoIds[0], 800, 450) : null} count={m.photoCount} />
            <div className="vehicle-card-body">
              <div className="vehicle-card-top">
                {hasCategories ? <span className="category-tag">{categoryLabel(m.category)}</span> : <span />}
                {section.condition ? <ConditionBadge condition={currentCondition(m, section)} /> : m.quantity === 0 ? <span className="badge badge-danificado"><span className="badge-dot" />Sem estoque</span> : isLowStock(m, section) ? <span className="badge badge-lowstock"><AlertTriangle size={13} />Baixo estoque</span> : null}
              </div>
              <h3>{m.name}</h3>
              {section.reservations && m.reservedQty > 0 && (
                <span className={`badge ${m.needsReturn ? "badge-return" : "badge-reserved"} card-reserve`}>
                  {m.needsReturn ? <AlertTriangle size={14} /> : <CalendarClock size={14} />}
                  {m.needsReturn ? "Precisa retornar" : "Reservado"} · {m.reservedQty} un
                </span>
              )}
              <p className="muted">
                {m.location ? (
                  <span className="inline-icon">
                    <MapPin size={14} /> {m.location}
                  </span>
                ) : (
                  "Local não informado"
                )}
              </p>
              {section.inspections && section.movements && (
                <p className="muted">
                  <b>{unitsLabel(m.quantity)} em estoque</b> · {m.photoCount} foto{m.photoCount === 1 ? "" : "s"}
                </p>
              )}
              <div className="vehicle-card-foot">
                {section.inspections ? (
                  <>
                    {m.latestInspection ? (
                      <span className={isOverdue(m, overdueDays) ? "overdue" : ""}>
                        {isOverdue(m, overdueDays) && <AlertTriangle size={14} />}
                        Última vistoria {relativeDays(m.latestInspection.inspectedAt)}
                      </span>
                    ) : (
                      <span className="overdue">
                        <AlertTriangle size={14} /> Nenhuma vistoria registrada
                      </span>
                    )}
                    <span className="muted">
                      {m.inspectionCount} vistoria{m.inspectionCount === 1 ? "" : "s"}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{section.movements ? <b>{unitsLabel(m.quantity)} em estoque</b> : unitsLabel(m.quantity)}</span>
                    <span className="muted">
                      {m.photoCount} foto{m.photoCount === 1 ? "" : "s"}
                    </span>
                  </>
                )}
              </div>
            </div>
          </a>
        ))}
      </div>

      {creating && (
        <MaterialForm
          section={section}
          onClose={() => setCreating(false)}
          onSaved={(m, failed) => {
            failed ? toast(`${failed} foto(s) não puderam ser enviadas.`, "error") : toast(`"${m.name}" cadastrado.`);
            setCreating(false);
            // O modal confirma as contagens reais (fotos enviadas etc.) ao carregar o detalhe.
            setItems((cur) =>
              cur
                ? [...cur, { ...m, photoCount: 0, coverPhotoIds: [], reservedQty: 0, inEventQty: 0, needsReturn: false, inspectionCount: 0, latestInspection: null }]
                : cur,
            );
            detail.open(m.id);
          }}
        />
      )}

      {detail.id !== null && (
        <MaterialDetailModal
          id={detail.id}
          section={section}
          summary={items?.find((m) => m.id === detail.id) ?? null}
          onClose={detail.close}
          onUpdated={(u) => setItems((cur) => (cur ? cur.map((m) => (m.id === u.id ? u : m)) : cur))}
          onDeleted={(id) => {
            setItems((cur) => (cur ? cur.filter((m) => m.id !== id) : cur));
            detail.close();
          }}
        />
      )}
    </>
  );
}
