import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownUp, ChevronDown, ImageOff, MapPin, Megaphone, Plus, Search } from "lucide-react";
import { api, type MaterialSummary } from "../api";
import { ConditionBadge, EmptyState } from "../components/ui";
import { MaterialForm } from "../components/MaterialForm";
import { useToast } from "../components/toast";
import { ALL_CATEGORIES, categoryLabel, collator, daysSince, MATERIAL_CONDITIONS, materialPhotoUrl, navigate, OVERDUE_DAYS, relativeDays, type MaterialCategory, type SectionConfig } from "../lib";

type Filter = "todos" | MaterialCategory;
type SortKey = "category" | "name" | "condition" | "quantity" | "recent" | "inspection";
/** Filtro por estado da vistoria (só nas abas com vistoria). */
type StatusFilter = "todos" | "otimo" | "bom" | "regular" | "danificado" | "sem_vistoria" | "atrasada";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "category", label: "Tipo" },
  { value: "name", label: "Nome" },
  { value: "condition", label: "Estado de conservação" },
  { value: "quantity", label: "Quantidade" },
  { value: "recent", label: "Atualizados recentemente" },
];
const INSPECTION_SORT: { value: SortKey; label: string }[] = [{ value: "inspection", label: "Vistoria mais antiga" }];

const isOverdue = (m: MaterialSummary) => !!m.latestInspection && daysSince(m.latestInspection.inspectedAt) > OVERDUE_DAYS;
/** Estado atual do item: nas abas com vistoria vem da vistoria mais recente. */
const currentCondition = (m: MaterialSummary, cfg: SectionConfig) => (cfg.inspections ? m.latestInspection?.condition ?? null : m.condition);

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

export function MaterialsPage({ section }: { section: SectionConfig }) {
  const [items, setItems] = useState<MaterialSummary[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("todos");
  const [status, setStatus] = useState<StatusFilter>("todos");
  const [sort, setSort] = useState<SortKey>(section.categories.length ? "category" : "name");
  const [creating, setCreating] = useState(false);
  const toast = useToast();
  const hasCategories = section.categories.length > 0;
  const base = `/${section.slug}`;

  useEffect(() => {
    setItems(null);
    api.listMaterials(section.key).then(setItems).catch((e) => setError(e.message));
  }, [section.key]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { todos: items?.length ?? 0 };
    for (const m of items ?? []) c[m.category] = (c[m.category] ?? 0) + 1;
    return c;
  }, [items]);

  const stats = useMemo(() => {
    const list = items ?? [];
    return {
      units: list.reduce((s, m) => s + m.quantity, 0),
      photos: list.reduce((s, m) => s + m.photoCount, 0),
      attention: list.filter((m) => {
        const c = currentCondition(m, section);
        return c === "regular" || c === "danificado";
      }).length,
      empty: list.filter((m) => m.quantity === 0).length,
      pending: list.filter((m) => !m.latestInspection || isOverdue(m)).length,
    };
  }, [items, section]);

  const statusCounts = useMemo(() => {
    const c: Record<string, number> = { todos: items?.length ?? 0, sem_vistoria: 0, atrasada: 0 };
    for (const m of items ?? []) {
      const k = m.latestInspection?.condition ?? "sem_vistoria";
      c[k] = (c[k] ?? 0) + 1;
      if (isOverdue(m)) c.atrasada++;
    }
    return c;
  }, [items]);

  const matchesQuery = (m: MaterialSummary, q: string) =>
    !q || [m.name, m.location, m.notes, hasCategories ? categoryLabel(m.category) : ""].some((s) => s.toLowerCase().includes(q));

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? [])
      .filter((m) => {
        if (filter !== "todos" && m.category !== filter) return false;
        if (section.inspections && status !== "todos") {
          if (status === "sem_vistoria") return !m.latestInspection && matchesQuery(m, q);
          if (status === "atrasada") return isOverdue(m) && matchesQuery(m, q);
          if (m.latestInspection?.condition !== status) return false;
        }
        return matchesQuery(m, q);
      })
      .sort((a, b) => compareItems(a, b, hasCategories ? sort : "name", section));
  }, [items, query, filter, status, sort, hasCategories, section]);

  const filters: { value: Filter; label: string }[] = [
    { value: "todos", label: "Todos" },
    ...ALL_CATEGORIES.filter((c) => section.categories.includes(c.value)).sort((a, b) => section.categories.indexOf(a.value) - section.categories.indexOf(b.value)),
  ];

  const statusFilters: { value: StatusFilter; label: string }[] = [
    { value: "todos", label: "Todos os estados" },
    ...MATERIAL_CONDITIONS.map((c) => ({ value: c.value as StatusFilter, label: c.label })),
    { value: "sem_vistoria", label: "Sem vistoria" },
    { value: "atrasada", label: `Vistoria +${OVERDUE_DAYS} dias` },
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
          <div className="stat">
            <span className="stat-num">{counts.todos}</span>
            <span className="stat-label">Itens cadastrados</span>
          </div>
          <div className="stat">
            <span className="stat-num">{stats.units}</span>
            <span className="stat-label">Unidades no total</span>
          </div>
          {section.condition ? (
            <div className={`stat ${stats.attention ? "stat-alert" : ""}`}>
              <span className="stat-num">{stats.attention}</span>
              <span className="stat-label">Precisam de atenção</span>
            </div>
          ) : (
            <div className={`stat ${stats.empty ? "stat-alert" : ""}`}>
              <span className="stat-num">{stats.empty}</span>
              <span className="stat-label">Sem estoque</span>
            </div>
          )}
          {section.inspections ? (
            <div className={`stat ${stats.pending ? "stat-alert" : ""}`}>
              <span className="stat-num">{stats.pending}</span>
              <span className="stat-label">Sem vistoria ou atrasadas</span>
            </div>
          ) : (
            <div className="stat">
              <span className="stat-num">{stats.photos}</span>
              <span className="stat-label">Fotos registradas</span>
            </div>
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
            <Plus size={18} /> Novo {section.singular}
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
            <button key={f.value} className={`chip ${filter === f.value ? "is-active" : ""}`} onClick={() => setFilter(f.value)}>
              {f.label}
              <span className="chip-count">{counts[f.value] ?? 0}</span>
            </button>
          ))}
        </nav>
      )}

      {section.inspections && (
        <nav className="chips" aria-label="Filtrar por estado">
          {statusFilters.map((f) => (
            <button key={f.value} className={`chip ${status === f.value ? "is-active" : ""}`} onClick={() => setStatus(f.value)}>
              {f.label}
              <span className="chip-count">{statusCounts[f.value] ?? 0}</span>
            </button>
          ))}
        </nav>
      )}

      {error && <p className="form-error">{error}</p>}

      {!items && !error && (
        <div className="grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card skeleton" />
          ))}
        </div>
      )}

      {items && items.length === 0 && (
        <EmptyState
          icon={<Megaphone size={34} />}
          title="Nada cadastrado ainda"
          text={`Cadastre o primeiro ${section.singular} e adicione as fotos.`}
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

      <div className="grid">
        {visible.map((m) => (
          <a
            key={m.id}
            href={`${base}/${m.id}`}
            className="card vehicle-card"
            onClick={(e) => {
              e.preventDefault();
              navigate(`${base}/${m.id}`);
            }}
          >
            <div className={`mosaic mosaic-${Math.min(m.coverPhotoIds.length, 4)}`}>
              {m.coverPhotoIds.length === 0 ? (
                <div className="mosaic-empty">
                  <ImageOff size={26} strokeWidth={1.5} />
                  <span>Sem fotos</span>
                </div>
              ) : (
                m.coverPhotoIds.map((id, idx) => <img key={id} src={materialPhotoUrl(id, idx === 0 ? 640 : 320, idx === 0 ? 420 : 210)} alt="" loading="lazy" />)
              )}
              {m.photoCount > 4 && <span className="mosaic-more">+{m.photoCount - 4}</span>}
            </div>
            <div className="vehicle-card-body">
              <div className="vehicle-card-top">
                {hasCategories ? <span className="category-tag">{categoryLabel(m.category)}</span> : <span />}
                {section.condition ? <ConditionBadge condition={currentCondition(m, section)} /> : m.quantity === 0 ? <span className="badge badge-danificado"><span className="badge-dot" />Sem estoque</span> : null}
              </div>
              <h3>{m.name}</h3>
              <p className="muted">
                {m.location ? (
                  <span className="inline-icon">
                    <MapPin size={14} /> {m.location}
                  </span>
                ) : (
                  "Local não informado"
                )}
              </p>
              <div className="vehicle-card-foot">
                {section.inspections ? (
                  <>
                    {m.latestInspection ? (
                      <span className={isOverdue(m) ? "overdue" : ""}>
                        {isOverdue(m) && <AlertTriangle size={14} />}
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
            navigate(`${base}/${m.id}`);
          }}
        />
      )}
    </>
  );
}
