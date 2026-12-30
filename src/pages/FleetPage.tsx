import { usePreferences } from "../preferences";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownUp, Car, ChevronDown, Plus, Search } from "lucide-react";
import { api, type VehicleSummary } from "../api";
import { useAuth } from "../auth";
import { ConditionBadge, CoverPhoto, EmptyState, ErrorState, Plate, Stat } from "../components/ui";
import { VehicleForm } from "../components/VehicleForm";
import { VehicleDetailModal } from "../components/VehicleDetailModal";
import { useCachedList } from "../components/useCachedList";
import { useDetailRoute } from "../components/DetailModal";
import { useToast } from "../components/toast";
import { CONDITIONS, daysSince, photoUrl, relativeDays, sectionInspectionDays, vehiclePhotoUrl, type Condition } from "../lib";

type Filter = "todos" | Condition | "sem_vistoria" | "atrasada";
type SortKey = "plate" | "model" | "unit";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "plate", label: "Placa" },
  { value: "model", label: "Modelo" },
  { value: "unit", label: "Unidade / setor" },
];

const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

function compareVehicles(a: VehicleSummary, b: VehicleSummary, key: SortKey) {
  const av = (a[key] ?? "").trim();
  const bv = (b[key] ?? "").trim();
  // Vehicles without a value for the chosen field go to the end.
  if (!av !== !bv) return av ? -1 : 1;
  return collator.compare(av, bv) || collator.compare(a.plate, b.plate);
}

/** `initialId`: link direto (/veiculos/5) — a lista carrega normalmente e o modal já abre por cima. */
export function FleetPage({ initialId }: { initialId?: number }) {
  const { prefs } = usePreferences();
  const [vehicles, setVehicles, error, retry] = useCachedList<VehicleSummary>("vehicles", api.listVehicles);

  useEffect(() => {
    const refresh = () => retry();
    window.addEventListener("inventory:refresh", refresh);
    return () => window.removeEventListener("inventory:refresh", refresh);
  }, [retry]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("todos");
  const [sort, setSort] = useState<SortKey>("plate");
  // Filtro ligado ao clicar em um contador do topo (clicar de novo desliga).
  const [statFilter, setStatFilter] = useState<"attention" | "pending" | null>(null);
  const [creating, setCreating] = useState(false);
  const toast = useToast();
  const { inspectionDays } = useAuth();
  const overdueDays = sectionInspectionDays("plotagens", inspectionDays);
  const detail = useDetailRoute("/veiculos", "/plotagens", initialId);

  const isOverdue = (v: VehicleSummary) => !!v.latestInspection && daysSince(v.latestInspection.inspectedAt) > overdueDays;

  const counts = useMemo(() => {
    const c: Record<string, number> = { todos: vehicles?.length ?? 0, sem_vistoria: 0, atrasada: 0 };
    for (const v of vehicles ?? []) {
      const k = v.latestInspection?.condition ?? "sem_vistoria";
      c[k] = (c[k] ?? 0) + 1;
      if (isOverdue(v)) c.atrasada++;
    }
    return c;
  }, [vehicles]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (vehicles ?? []).filter((v) => {
      if (q && ![v.plate, v.model, v.unit, v.driver].some((s) => s.toLowerCase().includes(q))) return false;
      if (statFilter === "attention") return v.latestInspection?.condition === "regular" || v.latestInspection?.condition === "danificado";
      if (statFilter === "pending") return !v.latestInspection || isOverdue(v);
      if (filter === "todos") return true;
      if (filter === "sem_vistoria") return !v.latestInspection;
      if (filter === "atrasada") return isOverdue(v);
      return v.latestInspection?.condition === filter;
    }).sort((a, b) => compareVehicles(a, b, sort));
  }, [vehicles, query, filter, statFilter, sort, overdueDays]);

  const attention = (counts.danificado ?? 0) + (counts.regular ?? 0);
  const pending = counts.sem_vistoria + counts.atrasada;
  const toggleStat = (f: "attention" | "pending") => {
    setStatFilter((cur) => (cur === f ? null : f));
    setFilter("todos");
  };
  const filters: { value: Filter; label: string }[] = [
    { value: "todos", label: "Todos" },
    ...CONDITIONS.map((c) => ({ value: c.value as Filter, label: c.label })),
    { value: "sem_vistoria", label: "Sem vistoria" },
    { value: "atrasada", label: `Vistoria +${overdueDays} dias` },
  ];

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Controle de plotagem</span>
          <h1>
            Cada veículo, cada adesivo, <em>sempre em dia.</em>
          </h1>
          <p>Registre vistorias com várias fotos e acompanhe o estado da plotagem de toda a frota em um só lugar.</p>
        </div>
        <div className="stats">
          <Stat num={counts.todos} label="Veículos na frota" />
          <Stat num={(counts.otimo ?? 0) + (counts.bom ?? 0)} label="Plotagem em bom estado" />
          <Stat num={attention} label="Precisam de atenção" alert={attention > 0} active={statFilter === "attention"} onClick={() => toggleStat("attention")} />
          <Stat num={pending} label="Sem vistoria ou atrasadas" alert={pending > 0} active={statFilter === "pending"} onClick={() => toggleStat("pending")} />
        </div>
      </section>

      <section className="toolbar">
        <div className="search">
          <Search size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por placa, modelo, unidade ou motorista" />
        </div>
        <div className="toolbar-actions">
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={18} /> Novo veículo
          </button>
          <label className="sort-select">
            <ArrowDownUp size={16} aria-hidden />
            <span className="sort-select-label">Ordenar por</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordenar veículos por">
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <ChevronDown size={16} className="sort-select-caret" aria-hidden />
          </label>
        </div>
      </section>

      <nav className="chips" aria-label="Filtrar por estado">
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

      {error && <ErrorState message={error} onRetry={retry} title="Não foi possível carregar as plotagens" />}

      {!vehicles && !error && (
        <div className={`grid grid-${prefs.itemSize}`}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card skeleton" />
          ))}
        </div>
      )}

      {vehicles && vehicles.length === 0 && (
        <EmptyState
          icon={<Car size={34} />}
          title="Nenhum veículo cadastrado"
          text="Cadastre o primeiro veículo da frota para começar a registrar as vistorias da plotagem."
          action={
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              <Plus size={18} /> Cadastrar veículo
            </button>
          }
        />
      )}

      {vehicles && vehicles.length > 0 && visible.length === 0 && (
        <EmptyState icon={<Search size={32} />} title="Nada encontrado" text="Nenhum veículo corresponde à busca ou ao filtro selecionado." />
      )}

      <div className={`grid grid-${prefs.itemSize}`}>
        {visible.map((v) => (
          <a
            key={v.id}
            href={`/veiculos/${v.id}`}
            className="card vehicle-card"
            onClick={(e) => {
              // Ctrl/Cmd/botão do meio continuam abrindo em nova aba; clique normal abre o modal.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              detail.open(v.id);
            }}
          >
            <CoverPhoto
              src={v.coverPhoto ? (v.coverPhoto.kind === "base" ? vehiclePhotoUrl(v.coverPhoto.id, 800, 450) : photoUrl(v.coverPhoto.id, 800, 450)) : null}
              count={v.photoCount}
            />
            <div className="vehicle-card-body">
              <div className="vehicle-card-top">
                <Plate plate={v.plate} size="sm" />
                <ConditionBadge condition={v.latestInspection?.condition} />
              </div>
              <h3>{v.model}</h3>
              <p className="muted">{[v.unit, v.driver].filter(Boolean).join(" · ") || "—"}</p>
              <div className="vehicle-card-foot">
                {v.latestInspection ? (
                  <span className={isOverdue(v) ? "overdue" : ""}>
                    {isOverdue(v) && <AlertTriangle size={14} />}
                    Última vistoria {relativeDays(v.latestInspection.inspectedAt)}
                  </span>
                ) : (
                  <span className="overdue">
                    <AlertTriangle size={14} /> Nenhuma vistoria registrada
                  </span>
                )}
                <span className="muted">{v.inspectionCount} vistoria{v.inspectionCount === 1 ? "" : "s"}</span>
              </div>
            </div>
          </a>
        ))}
      </div>

      {creating && (
        <VehicleForm
          onClose={() => setCreating(false)}
          onSaved={(v) => {
            toast(`Veículo ${v.plate} cadastrado.`);
            setCreating(false);
            setVehicles((cur) => (cur ? [...cur, { ...v, inspectionCount: 0, latestInspection: null, coverPhoto: null, photoCount: 0 }] : cur));
            detail.open(v.id);
          }}
        />
      )}

      {detail.id !== null && (
        <VehicleDetailModal
          id={detail.id}
          summary={vehicles?.find((v) => v.id === detail.id) ?? null}
          onClose={detail.close}
          onUpdated={(u) => setVehicles((cur) => (cur ? cur.map((v) => (v.id === u.id ? u : v)) : cur))}
          onDeleted={(id) => {
            setVehicles((cur) => (cur ? cur.filter((v) => v.id !== id) : cur));
            detail.close();
          }}
        />
      )}
    </>
  );
}
