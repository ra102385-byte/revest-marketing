import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, AlertTriangle, Bell, Calendar as CalendarIcon, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, LayoutGrid, List, Package, Pencil, Plus, Printer, SlidersHorizontal, Users, X } from "lucide-react";
import { api, type Activity, type ActivityType, type PendingData } from "../api";
import { brDate, daysBetween, fromYmd, isDone, monthGrid, MONTHS, occursOn, shiftDay, todayYmd, WEEKDAYS } from "../calendar-lib";
import { ActivityForm, DayModal, ImportModal, setDoneSpan, spanDays, TypeModal, TypesManager } from "../components/CalendarModals";
import { CalendarSearchBar } from "../components/CalendarSearchBar";
import { MaterialsBoard } from "../components/MaterialsBoard";
import { PendingModal, pendingCount } from "../components/PendingModal";
import { ReserveForActivityModal } from "../components/ReserveForActivityModal";
import { useToast } from "../components/toast";
import { ErrorState, Modal } from "../components/ui";
import { collator } from "../lib";
import { usePreferences } from "../preferences";
import { useConfirm } from "../components/confirm";
import {
  buildTrelloCalendarActivities,
  TRELLO_CONFIG_EVENT,
  TRELLO_SYNC_EVENT,
} from "../trelloCalendar";

const MAX_PER_CELL = 3;
const TRELLO_TYPE_ID = -999;
const TRELLO_COLOR_KEY = "revest:trello-color:v1";
const TRELLO_HIDDEN_KEY = "revest:trello-hidden:v1";

/** Normaliza texto para busca sem acento e case-insensitive. */
const plainText = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** ID negativo estável para não colidir com atividades reais do banco. */
function trelloNumericId(externalId: string): number {
  let hash = 0;
  for (let i = 0; i < externalId.length; i++) {
    hash = (hash * 31 + externalId.charCodeAt(i)) | 0;
  }
  return -Math.abs(hash || 1);
}

/** Último dia (prazo) da atividade: a data final, se houver, ou a própria data. */
const lastDay = (a: Activity) => (a.endDate && a.endDate > a.date ? a.endDate : a.date);
/**
 * Atrasada = atividade única (sem repetição) cujo prazo já passou e que ainda não foi marcada como concluída.
 * Atividades repetidas (aniversários anuais, rotinas diárias…) ficam de fora: cada ocorrência vencida inundaria a lista.
 */
const isLate = (a: Activity, today: string) => a.recurrence === "none" && lastDay(a) < today && !spanDays(a.date, a.endDate).every((d) => isDone(a, d));

/** Chave/evento usados pela busca global para abrir uma atividade no calendário (mesmo texto em SearchModal). */
const OPEN_ACTIVITY = "calendar:open-activity";
const shortStore = (s: string) => s.replace(/^Revest /, "");

export function CalendarPage() {
  const today = todayYmd();
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const [types, setTypes] = useState<ActivityType[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [stores, setStores] = useState<string[]>([]);
  const [peopleNames, setPeopleNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Busca local do calendário + toggle para filtrar a grade.
  const [searchQuery, setSearchQuery] = useState("");
  const [filterGridByQuery, setFilterGridByQuery] = useState(false);

  // Cor da categoria virtual do Trello (salva no localStorage).
  const [trelloColor, setTrelloColor] = useState(() => {
    try {
      return localStorage.getItem(TRELLO_COLOR_KEY) || "#0079bf";
    } catch {
      return "#0079bf";
    }
  });

  const updateTrelloColor = (hex: string) => {
    setTrelloColor(hex);
    try {
      localStorage.setItem(TRELLO_COLOR_KEY, hex);
    } catch {
      /* ignora */
    }
  };

  // Ocultar/mostrar categoria virtual do Trello (ID negativo não vai para prefs.calendarHiddenTypes do backend).
  const [trelloHidden, setTrelloHidden] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(TRELLO_HIDDEN_KEY);
      const parsed = raw ? (JSON.parse(raw) as number[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const saveTrelloHidden = (next: number[]) => {
    setTrelloHidden(next);
    try {
      localStorage.setItem(TRELLO_HIDDEN_KEY, JSON.stringify(next));
    } catch {
      /* ignora */
    }
  };

  // Atualiza os cartões do Trello quando o SettingsModal salva config ou sincroniza.
  const [trelloTick, setTrelloTick] = useState(0);
  useEffect(() => {
    const onTrelloUpdate = () => setTrelloTick((n) => n + 1);
    window.addEventListener(TRELLO_CONFIG_EVENT, onTrelloUpdate);
    window.addEventListener(TRELLO_SYNC_EVENT, onTrelloUpdate);
    return () => {
      window.removeEventListener(TRELLO_CONFIG_EVENT, onTrelloUpdate);
      window.removeEventListener(TRELLO_SYNC_EVENT, onTrelloUpdate);
    };
  }, []);

  // Tipos escondidos (olho fechado): por usuário, guardados em user_preferences (e espelhados no localStorage escopado).
  const { prefs, save: savePrefs } = usePreferences();
  const hidden = prefs.calendarHiddenTypes;
  // Compacto: gaveta "Categorias" + "Filtrar". Estendido (padrão): sidebar "Atividades" + filtros visíveis.
  const compact = prefs.tabsLayout === "compact";
  const calSize = prefs.calendarWidth;
  const [storeFilter, setStoreFilter] = useState<string[]>([]);
  const [personFilter, setPersonFilter] = useState<string[]>([]);
  const [view, setView] = useState<"grid" | "list">("grid");

  const [form, setForm] = useState<{ activity?: Activity; template?: Activity; date: string; occurrence: string } | null>(null);
  const [typeModal, setTypeModal] = useState<{ type?: ActivityType } | null>(null);
  const [managing, setManaging] = useState(false);
  const [dayModal, setDayModal] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [board, setBoard] = useState(false);
  const toast = useToast();
  const ask = useConfirm();
  const [pending, setPending] = useState<PendingData | null>(null);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [reserving, setReserving] = useState<Activity | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const loadPending = useCallback(() => api.pending().then(setPending).catch(() => {}), []);
  // Atrasadas: olha o último ano até ontem, independente do mês exibido na grade.
  const [overdue, setOverdue] = useState<Activity[]>([]);
  const [overdueOpen, setOverdueOpen] = useState(false);
  const loadOverdue = useCallback(() => {
    const y = todayYmd();
    return api
      .listActivities(shiftDay(y, -365), shiftDay(y, -1))
      .then((list) => setOverdue(list.filter((a) => isLate(a, y)).sort((a, b) => lastDay(a).localeCompare(lastDay(b)) || collator.compare(a.title, b.title))))
      .catch(() => {});
  }, []);
  useEffect(() => {
    loadOverdue();
  }, [loadOverdue]);
  useEffect(() => {
    loadPending();
    window.addEventListener("inventory:refresh", loadPending);
    return () => window.removeEventListener("inventory:refresh", loadPending);
  }, [loadPending]);
  const pendingTotal = pendingCount(pending);

  // Busca global → abre a atividade escolhida (já montada: pelo evento; ainda não montada: pelo sessionStorage).
  useEffect(() => {
    const open = (a: Activity) => {
      const [y, m] = a.date.split("-").map(Number);
      setCursor({ y, m: m - 1 });
      setForm({ activity: a, date: a.date, occurrence: a.date });
    };
    const take = () => {
      try {
        const raw = sessionStorage.getItem(OPEN_ACTIVITY);
        if (!raw) return;
        sessionStorage.removeItem(OPEN_ACTIVITY);
        open(JSON.parse(raw) as Activity);
      } catch {
        /* ignora */
      }
    };
    take();
    const on = (e: Event) => {
      try {
        sessionStorage.removeItem(OPEN_ACTIVITY);
      } catch {
        /* ignora */
      }
      open((e as CustomEvent<Activity>).detail);
    };
    window.addEventListener(OPEN_ACTIVITY, on);
    return () => window.removeEventListener(OPEN_ACTIVITY, on);
  }, []);

  // "Importar lista" no menu do usuário (App.tsx) abre o modal daqui.
  useEffect(() => {
    const open = () => {
      try {
        if (!sessionStorage.getItem("calendar:open-import")) return;
        sessionStorage.removeItem("calendar:open-import");
      } catch {
        /* sem sessionStorage: abre pelo evento */
      }
      setImporting(true);
    };
    open();
    window.addEventListener("calendar:open-import", open);
    return () => window.removeEventListener("calendar:open-import", open);
  }, []);

  // Popover de filtros e aba "Categorias": fecham com Esc ou clique fora.
  useEffect(() => {
    if (!filterOpen && !catOpen) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (filterOpen && !filterRef.current?.contains(t)) setFilterOpen(false);
      if (catOpen && !drawerRef.current?.contains(t)) setCatOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFilterOpen(false);
        setCatOpen(false);
      }
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [filterOpen, catOpen]);

  const grid = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor]);

  const loadTypes = useCallback(() => api.listTypes().then(setTypes).catch((e) => setError(e.message)), []);
  const loadActivities = useCallback(
    () =>
      api
        .listActivities(grid[0], grid[grid.length - 1])
        .then((a) => {
          setActivities(a);
          setError("");
        })
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false)),
    [grid],
  );

  useEffect(() => {
    const refresh = () => {
      loadTypes();
      loadActivities();
      loadOverdue();
    };
    window.addEventListener("calendar:refresh", refresh);
    return () => window.removeEventListener("calendar:refresh", refresh);
  }, [loadTypes, loadActivities, loadOverdue]);

  useEffect(() => {
    loadTypes();
    api.calendarStores().then(setStores).catch(() => {});
    api.listUsers().then((u) => setPeopleNames(u.map((x) => x.name))).catch(() => {});
  }, [loadTypes]);
  useEffect(() => {
    setLoading(true);
    loadActivities();
  }, [loadActivities]);

  // Converte os cartões do Trello em objetos compatíveis com Activity e guarda o link externo num Map.
  const { trelloActivities, trelloUrlById } = useMemo(() => {
    const raw = buildTrelloCalendarActivities();
    const urls = new Map<number, string>();
    const mapped: Activity[] = raw.map((item) => {
      const id = trelloNumericId(item.id);
      if (item.url) urls.set(id, item.url);
      const parsedTypeId = typeof item.typeId === "number" ? item.typeId : Number(item.typeId);
      const typeId = Number.isFinite(parsedTypeId) && parsedTypeId > 0 ? parsedTypeId : TRELLO_TYPE_ID;
      return {
        id,
        title: `[Trello] ${item.title}`,
        date: item.date,
        endDate: null,
        recurrence: "none",
        typeId,
        stores: [],
        responsibles: item.responsibles,
        notes: item.notes,
        doneDates: item.done ? [item.date] : [],
      } as unknown as Activity;
    });
    return { trelloActivities: mapped, trelloUrlById: urls };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trelloTick]);

  // Categoria virtual "Trello" com cor customizável (aparece quando há cartões sincronizados).
  const trelloType = useMemo<ActivityType>(
    () => ({
      id: TRELLO_TYPE_ID,
      name: "Trello",
      color: trelloColor,
      activityCount: trelloActivities.length,
      createdAt: "",
    }),
    [trelloColor, trelloActivities.length],
  );

  const displayTypes = useMemo(
    () => (trelloActivities.length > 0 ? [...types, trelloType] : types),
    [types, trelloActivities.length, trelloType],
  );

  const typeById = useMemo(() => new Map(displayTypes.map((t) => [t.id, t])), [displayTypes]);
  const allActivities = useMemo(() => [...activities, ...trelloActivities], [activities, trelloActivities]);

  const openActivity = useCallback(
    (a: Activity, day: string) => {
      const url = trelloUrlById.get(a.id);
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
        return;
      }
      setForm({ activity: a, date: a.date, occurrence: day });
    },
    [trelloUrlById],
  );

  const isTypeHidden = useCallback(
    (id: number) => (id === TRELLO_TYPE_ID ? trelloHidden.includes(TRELLO_TYPE_ID) : hidden.includes(id)),
    [trelloHidden, hidden],
  );

  const setHiddenSaved = (next: number[]) => {
    savePrefs({ calendarHiddenTypes: next }).catch((e) => toast((e as Error).message, "error"));
  };

  const toggleType = (id: number) => {
    if (id === TRELLO_TYPE_ID) {
      saveTrelloHidden(trelloHidden.includes(TRELLO_TYPE_ID) ? [] : [TRELLO_TYPE_ID]);
      return;
    }
    setHiddenSaved(hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id]);
  };

  const allHidden = displayTypes.length > 0 && displayTypes.every((t) => isTypeHidden(t.id));

  const toggleAllTypes = () => {
    const hideAll = !allHidden;
    saveTrelloHidden(hideAll ? [TRELLO_TYPE_ID] : []);
    setHiddenSaved(hideAll ? types.map((t) => t.id) : []);
  };

  const people = useMemo(() => {
    const set = new Set(peopleNames);
    allActivities.forEach((a) => a.responsibles.forEach((r) => set.add(r)));
    return [...set].sort(collator.compare);
  }, [peopleNames, allActivities]);

  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const searchTerms = useMemo(() => plainText(searchQuery).split(/\s+/).filter(Boolean), [searchQuery]);

  const searchMatches = useMemo(() => {
    if (!searchTerms.length) return [];
    return allActivities
      .filter((a) => {
        const typeName = typeById.get(a.typeId)?.name ?? "";
        const hay = plainText([a.title, a.notes ?? "", typeName, a.date, a.endDate ?? "", a.stores.join(" "), a.responsibles.join(" ")].join(" "));
        return searchTerms.every((t) => hay.includes(t));
      })
      .sort((a, b) => a.date.localeCompare(b.date) || collator.compare(a.title, b.title))
      .slice(0, 20);
  }, [allActivities, searchTerms, typeById]);

  const visible = useMemo(() => {
    const terms = filterGridByQuery ? searchTerms : [];
    return allActivities.filter((a) => {
      if (isTypeHidden(a.typeId)) return false;
      if (storeFilter.length && a.stores.length && !a.stores.some((s) => storeFilter.includes(s))) return false;
      if (personFilter.length && !a.responsibles.some((r) => personFilter.includes(r))) return false;
      if (terms.length) {
        const typeName = typeById.get(a.typeId)?.name ?? "";
        const hay = plainText([a.title, a.notes ?? "", typeName, a.stores.join(" "), a.responsibles.join(" ")].join(" "));
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [allActivities, isTypeHidden, storeFilter, personFilter, filterGridByQuery, searchTerms, typeById]);

  const filterCount = storeFilter.length + personFilter.length;
  const groupedFilters = useMemo(() => {
    const groups: Array<{
      kind: "store" | "person";
      heading: string;
      items: Array<{ value: string; label: string }>;
    }> = [];
    if (storeFilter.length) {
      groups.push({
        kind: "store",
        heading: storeFilter.length === 1 ? "Loja" : "Lojas",
        items: storeFilter.map((value) => ({ value, label: shortStore(value) })),
      });
    }
    if (personFilter.length) {
      groups.push({
        kind: "person",
        heading: personFilter.length === 1 ? "Responsável" : "Responsáveis",
        items: personFilter.map((value) => ({ value, label: value })),
      });
    }
    return groups;
  }, [storeFilter, personFilter]);

  const removeFilter = (kind: "store" | "person", value: string) => {
    if (kind === "store") setStoreFilter((prev) => prev.filter((x) => x !== value));
    else setPersonFilter((prev) => prev.filter((x) => x !== value));
  };

  const clearAllFilters = () => {
    setStoreFilter([]);
    setPersonFilter([]);
  };

  const forDay = useCallback(
    (day: string) =>
      visible
        .filter((a) => occursOn(a, day))
        .sort((a, b) => a.typeId - b.typeId || collator.compare(a.title, b.title)),
    [visible],
  );

  const toggleDone = (a: Activity, day: string) => {
    if (trelloUrlById.has(a.id)) {
      toast("Conclua este cartão diretamente no Trello.");
      return;
    }
    const value = !isDone(a, day);
    const days = a.recurrence === "none" ? spanDays(a.date, a.endDate) : [day];
    setActivities((l) => l.map((x) => (x.id === a.id ? { ...x, doneDates: value ? [...new Set([...x.doneDates, ...days])] : x.doneDates.filter((d) => !days.includes(d)) } : x)));
    setDoneSpan(a.id, days, value)
      .then(() => loadOverdue())
      .catch((e) => {
        toast(e.message, "error");
        loadActivities();
        loadOverdue();
      });
  };

  const completeOverdue = (a: Activity) => {
    const all = spanDays(a.date, a.endDate);
    const days = all.filter((d) => !a.doneDates.includes(d));
    setOverdue((l) => l.filter((x) => x.id !== a.id));
    setActivities((l) => l.map((x) => (x.id === a.id ? { ...x, doneDates: [...new Set([...x.doneDates, ...all])] } : x)));
    setDoneSpan(a.id, days.length ? days : all, true)
      .then(() => {
        loadActivities();
        loadOverdue();
      })
      .catch((e) => {
        toast(e.message, "error");
        loadOverdue();
        loadActivities();
      });
  };

  const step = (d: number) =>
    setCursor(({ y, m }) => {
      const n = new Date(y, m + d, 1);
      return { y: n.getFullYear(), m: n.getMonth() };
    });

  function printCalendar() {
    document.body.classList.add("printing-cal");
    const done = () => {
      document.body.classList.remove("printing-cal");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  }

  const onChanged = (msg?: string) => {
    if (msg) toast(msg);
    loadActivities();
    loadOverdue();
  };

  const pill = (a: Activity, day: string) => {
    const t = typeById.get(a.typeId);
    const isTrello = trelloUrlById.has(a.id);
    return (
      <button
        key={`${a.id}-${day}`}
        className={`cal-pill ${isDone(a, day) ? "is-done" : ""}`}
        style={{ ["--tc" as string]: t?.color ?? (isTrello ? trelloColor : "#64748b") }}
        title={`${a.title}${t ? ` · ${t.name}` : isTrello ? " · Trello (abrir)" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          openActivity(a, day);
        }}
      >
        {a.title}
      </button>
    );
  };

  const storeChips = stores.map((st) => (
    <button key={st} type="button" className={`chip chip-sm ${storeFilter.includes(st) ? "is-active" : ""}`} aria-pressed={storeFilter.includes(st)} onClick={() => toggle(storeFilter, setStoreFilter, st)}>
      {st}
    </button>
  ));
  const personChips = people.map((p) => (
    <button key={p} type="button" className={`chip chip-sm ${personFilter.includes(p) ? "is-active" : ""}`} aria-pressed={personFilter.includes(p)} onClick={() => toggle(personFilter, setPersonFilter, p)}>
      <Users size={12} aria-hidden /> {p}
    </button>
  ));
  const typeList = (
    <>
      <div className="cal-side-head">
        <span>Atividades</span>
        <button className="link-btn" onClick={toggleAllTypes}>
          {allHidden ? <Eye size={13} /> : <EyeOff size={13} />} {allHidden ? "Mostrar todos" : "Ocultar todos"}
        </button>
      </div>
      {displayTypes.map((t) => {
        const off = isTypeHidden(t.id);
        return (
          <div key={t.id} className={`cal-type ${off ? "is-off" : ""}`} style={{ ["--tc" as string]: t.color }}>
            <button className="cal-type-main" onClick={() => toggleType(t.id)} title={off ? "Mostrar no calendário" : "Ocultar do calendário"}>
              <span className="cal-dot" />
              <span className="cal-type-name">{t.name}</span>
              {off ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
            {t.id === TRELLO_TYPE_ID ? (
              <label
                className="icon-btn icon-btn-sm cal-type-edit"
                title="Trocar cor do Trello"
                aria-label="Trocar cor do Trello"
                style={{ cursor: "pointer" }}
              >
                <Pencil size={13} />
                <input
                  type="color"
                  value={trelloColor}
                  onChange={(e) => updateTrelloColor(e.target.value)}
                  style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }}
                />
              </label>
            ) : (
              <button className="icon-btn icon-btn-sm cal-type-edit" onClick={() => setTypeModal({ type: t })} aria-label={`Editar ${t.name}`}>
                <Pencil size={13} />
              </button>
            )}
          </div>
        );
      })}
      <button className="cal-newtype" onClick={() => setTypeModal({})}>
        <Plus size={15} /> Novo tipo
      </button>
    </>
  );

  const listDays = grid.filter((d) => d.startsWith(`${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}`));

  return (
    <div className={`cal cal-size-${calSize}`}>
      <header className="cal-head">
        <div className="cal-title">
          <span className="cal-icon">
            <CalendarIcon size={22} />
          </span>
          <div>
            <h1>Calendário Grupo Revest</h1>
            <p className="muted">Planejamento de atividades de marketing</p>
          </div>
        </div>
        <div className="cal-head-actions">
          <button className="btn btn-ghost btn-sm late-btn" onClick={() => setOverdueOpen(true)} aria-label={`Atrasadas${overdue.length ? `: ${overdue.length}` : ""}`}>
            <AlarmClock size={15} /> Atrasadas
            {overdue.length > 0 && <span className="late-badge">{overdue.length > 99 ? "99+" : overdue.length}</span>}
          </button>
          <button className="btn btn-ghost btn-sm pending-btn" onClick={() => setPendingOpen(true)} aria-label={`Pendências${pendingTotal ? `: ${pendingTotal}` : ""}`}>
            <Bell size={15} /> Pendências
            {pendingTotal > 0 && <span className="pending-badge">{pendingTotal > 99 ? "99+" : pendingTotal}</span>}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setBoard(true)}>
            <Package size={15} /> Controle de Materiais
          </button>
        </div>
      </header>

      {compact ? (
        <>
          <div className="cal-filterbar">
            <div className="cal-filter-wrap" ref={filterRef}>
              <button type="button" className={`btn btn-ghost btn-sm cal-filter-btn ${filterCount > 0 ? "is-on" : ""}`} aria-haspopup="dialog" aria-expanded={filterOpen} onClick={() => setFilterOpen((o) => !o)}>
                <SlidersHorizontal size={15} aria-hidden /> Filtrar ({filterCount}) <ChevronDown size={15} className={`cal-filter-chev ${filterOpen ? "is-open" : ""}`} aria-hidden />
              </button>
              {filterOpen && (
                <div className="cal-pop" role="dialog" aria-label="Filtros do calendário">
                  <div className="cal-pop-sec">
                    <span className="cal-pop-label">Lojas</span>
                    <div className="chips chips-tight">
                      {stores.length === 0 && <span className="muted">Nenhuma loja cadastrada.</span>}
                      {storeChips}
                    </div>
                  </div>
                  <div className="cal-pop-sec">
                    <span className="cal-pop-label">Responsáveis</span>
                    <div className="chips chips-tight">
                      {people.length === 0 && <span className="muted">Nenhum responsável ainda.</span>}
                      {personChips}
                    </div>
                  </div>
                  <div className="cal-pop-foot">
                    <button type="button" className="link-btn" disabled={filterCount === 0} onClick={clearAllFilters}>
                      Limpar tudo
                    </button>
                    <button type="button" className="btn btn-dark btn-sm" onClick={() => setFilterOpen(false)}>
                      Fechar
                    </button>
                  </div>
                </div>
              )}
            </div>
            {groupedFilters.length > 0 ? (
              <div className="cal-active-filters" role="group" aria-label="Filtros ativos">
                {groupedFilters.map((g) => (
                  <div key={g.kind} className="cal-active-group">
                    <span className="cal-active-group-label">{g.heading}:</span>
                    {g.items.map((item) => (
                      <span key={`${g.kind}-${item.value}`} className="cal-active-chip">
                        <span>{item.label}</span>
                        <button
                          type="button"
                          className="cal-active-chip-x"
                          onClick={() => removeFilter(g.kind, item.value)}
                          aria-label={`Remover ${g.heading.toLowerCase()} ${item.label}`}
                          title={`Remover ${item.label}`}
                        >
                          <X size={12} aria-hidden />
                        </button>
                      </span>
                    ))}
                  </div>
                ))}
                {filterCount > 1 && (
                  <button type="button" className="cal-active-clear" onClick={clearAllFilters}>
                    Limpar tudo
                  </button>
                )}
              </div>
            ) : (
              <span className="cal-filter-summary">Sem filtros: mostrando tudo</span>
            )}
          </div>

          <div className={`cal-drawer ${catOpen ? "is-open" : ""}`} ref={drawerRef}>
            <button type="button" className="cal-drawer-tab" aria-expanded={catOpen} aria-controls="cal-drawer-panel" aria-label="Categorias: legenda e tipos de atividade" onClick={() => setCatOpen((o) => !o)}>
              <ChevronRight size={16} className="cal-drawer-chev" aria-hidden />
              <span className="cal-drawer-label">Categorias</span>
              <span className="cal-drawer-dots" aria-hidden>
                {displayTypes.slice(0, 14).map((t) => (
                  <i key={t.id} className={isTypeHidden(t.id) ? "is-off" : ""} style={{ ["--tc" as string]: t.color }} />
                ))}
              </span>
            </button>
            {catOpen && (
              <div id="cal-drawer-panel" className="cal-drawer-panel" role="region" aria-label="Tipos de atividade">
                {typeList}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="cal-filters">
          <div className="cal-filter-row">
            <span className="cal-filter-label">Lojas</span>
            <button type="button" className={`cal-all ${storeFilter.length ? "" : "is-on"}`} aria-pressed={!storeFilter.length} onClick={() => setStoreFilter([])}>
              Todas
            </button>
            {storeChips}
          </div>
          <div className="cal-filter-row">
            <span className="cal-filter-label">Responsáveis</span>
            <button type="button" className={`cal-all ${personFilter.length ? "" : "is-on"}`} aria-pressed={!personFilter.length} onClick={() => setPersonFilter([])}>
              Todos
            </button>
            {personChips}
          </div>
        </div>
      )}

      <div className={`cal-layout ${compact ? "is-solo" : ""}`}>
        {!compact && (
          <aside className="cal-side" aria-label="Tipos de atividade">
            {typeList}
          </aside>
        )}
        <section className="cal-main">
          <div className="cal-bar">
            <button className="btn btn-ghost btn-icon" onClick={() => step(-1)} aria-label="Mês anterior">
              <ChevronLeft size={18} />
            </button>
            <h2>
              {MONTHS[cursor.m]} {cursor.y}
            </h2>
            <button className="btn btn-ghost btn-icon" onClick={() => step(1)} aria-label="Próximo mês">
              <ChevronRight size={18} />
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setCursor({ y: new Date().getFullYear(), m: new Date().getMonth() })}>
              Hoje
            </button>
            <CalendarSearchBar
              query={searchQuery}
              onQueryChange={setSearchQuery}
              activities={allActivities}
              typeById={typeById}
              isTrelloActivity={(id) => trelloUrlById.has(id)}
              isActivityOverdue={(a) => isLate(a, today)}
              filterGridByQuery={filterGridByQuery}
              onToggleFilterGrid={() => setFilterGridByQuery((v) => !v)}
              renderResultsInline={false}
              onOpenActivity={(a) => {
                const [y, m] = a.date.split("-").map(Number);
                if (y && m) setCursor({ y, m: m - 1 });
                openActivity(a, a.date);
              }}
            />
            <div className="cal-bar-right">
              <div className="seg">
                <button className={view === "grid" ? "is-active" : ""} onClick={() => setView("grid")} aria-label="Visão em grade">
                  <LayoutGrid size={16} />
                </button>
                <button className={view === "list" ? "is-active" : ""} onClick={() => setView("list")} aria-label="Visão em lista">
                  <List size={16} />
                </button>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={printCalendar} aria-label="Imprimir">
                <Printer size={17} />
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => setForm({ date: today, occurrence: today })}>
                <Plus size={16} /> Nova atividade
              </button>
            </div>
          </div>

          {searchTerms.length > 0 && (
            <section className="cal-search-panel" aria-label="Resultados da busca no calendário">
              <div className="cal-search-panel-head">
                <span>
                  {searchMatches.length} {searchMatches.length === 1 ? "ATIVIDADE ENCONTRADA" : "ATIVIDADES ENCONTRADAS"} PARA “{searchQuery.trim().toUpperCase()}”
                </span>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setSearchQuery("");
                    setFilterGridByQuery(false);
                  }}
                >
                  Limpar busca
                </button>
              </div>

              {searchMatches.length === 0 ? (
                <div className="cal-search-empty">Nenhuma atividade encontrada para “{searchQuery}”.</div>
              ) : (
                <div className="cal-search-list">
                  {searchMatches.map((a) => {
                    const t = typeById.get(a.typeId);
                    const isTrello = trelloUrlById.has(a.id);
                    const late = isLate(a, today);
                    const dateLabel = a.endDate && a.endDate !== a.date ? `${brDate(a.date)} – ${brDate(a.endDate)}` : brDate(a.date);
                    return (
                      <button
                        key={`${a.id}-${a.date}`}
                        type="button"
                        className="cal-search-card"
                        onClick={() => {
                          const [y, m] = a.date.split("-").map(Number);
                          if (y && m) setCursor({ y, m: m - 1 });
                          openActivity(a, a.date);
                        }}
                      >
                        <div className="cal-search-card-top">
                          <span className="cal-search-dot" style={{ background: t?.color ?? (isTrello ? trelloColor : "#64748b") }} aria-hidden />
                          <span className="cal-search-card-title">{a.title}</span>
                          {(t?.name || isTrello) && <span className="cal-search-tag">{t?.name ?? "Trello"}</span>}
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
                              <span key={r} className="cal-search-chip">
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
          )}

          {error && <ErrorState message={error} onRetry={() => { setError(""); setLoading(true); loadTypes(); loadActivities(); }} title="Não foi possível carregar o calendário" />}

          {view === "grid" ? (
            <div className={`cal-grid ${loading ? "is-loading" : ""}`}>
              {WEEKDAYS.map((w) => (
                <div key={w} className="cal-weekday">
                  {w}
                </div>
              ))}
              {grid.map((day) => {
                const list = forDay(day);
                const inMonth = fromYmd(day).getMonth() === cursor.m;
                const shown = list.slice(0, list.length > MAX_PER_CELL ? MAX_PER_CELL : list.length);
                return (
                  <div
                    key={day}
                    role="button"
                    tabIndex={0}
                    aria-label={`${brDate(day)} — ${list.length} atividade${list.length === 1 ? "" : "s"}`}
                    className={`cal-cell ${inMonth ? "" : "is-out"} ${day === today ? "is-today" : ""}`}
                    onClick={() => setDayModal(day)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        setDayModal(day);
                      }
                    }}
                  >
                    <span className="cal-daynum">{Number(day.slice(8))}</span>
                    {shown.map((a) => pill(a, day))}
                    {list.length > MAX_PER_CELL && (
                      <button
                        className="cal-more"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDayModal(day);
                        }}
                      >
                        +{list.length - MAX_PER_CELL} mais
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="cal-list">
              {listDays.map((day) => ({ day, list: forDay(day) })).filter((x) => x.list.length).length === 0 && <p className="muted cal-list-empty">Nenhuma atividade neste mês.</p>}
              {listDays
                .map((day) => ({ day, list: forDay(day) }))
                .filter((x) => x.list.length)
                .map(({ day, list }) => (
                  <div key={day} className={`cal-list-day ${day === today ? "is-today" : ""}`}>
                    <div className="cal-list-date">
                      <b>{Number(day.slice(8))}</b>
                      <span>{WEEKDAYS[fromYmd(day).getDay()]}</span>
                    </div>
                    <div className="cal-list-items">
                      {list.map((a) => {
                        const t = typeById.get(a.typeId);
                        const isTrello = trelloUrlById.has(a.id);
                        return (
                          <div key={a.id} className="cal-list-row">
                            <button type="button" className={`day-check day-check-sm ${isDone(a, day) ? "is-on" : ""}`} onClick={() => toggleDone(a, day)} aria-pressed={isDone(a, day)} aria-label={isDone(a, day) ? "Marcar como não concluída" : "Marcar como concluída"} title={isDone(a, day) ? "Concluída — clique para desmarcar" : "Marcar como concluída"}>
                              {isDone(a, day) && <Check size={13} strokeWidth={3} />}
                            </button>
                            <button className={`cal-list-item ${isDone(a, day) ? "is-done" : ""}`} style={{ ["--tc" as string]: t?.color ?? (isTrello ? trelloColor : "#64748b") }} onClick={() => openActivity(a, day)}>
                              <span className="cal-dot" />
                              <span className="cal-list-title">{a.title}</span>
                              <span className="cal-list-meta">{[t?.name ?? (isTrello ? "Trello" : undefined), a.stores.join(", "), a.responsibles.join(", ")].filter(Boolean).join(" · ")}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>
      </div>

      {form && (
        <ActivityForm
          activity={form.activity}
          template={form.template}
          initialDate={form.date}
          occurrence={form.occurrence}
          types={types}
          stores={stores}
          people={people}
          onClose={() => setForm(null)}
          onReserve={(a) => setReserving(a)}
          onSaved={(msg) => {
            setForm(null);
            onChanged(msg);
          }}
        />
      )}
      {typeModal && (
        <TypeModal
          type={typeModal.type}
          onClose={() => setTypeModal(null)}
          onSaved={(msg) => {
            setTypeModal(null);
            toast(msg);
            loadTypes();
          }}
        />
      )}
      {managing && (
        <TypesManager
          types={types}
          onClose={() => setManaging(false)}
          onDelete={async (t) => {
            if (t.activityCount) return toast(`“${t.name}” tem ${t.activityCount} atividade(s). Mude ou exclua essas atividades antes de apagar o tipo.`, "error");
            if (!(await ask(`Excluir o tipo “${t.name}”?`))) return;
            try {
              await api.deleteType(t.id);
              toast("Tipo excluído.");
              loadTypes();
            } catch (e) {
              toast((e as Error).message, "error");
            }
          }}
          onEdit={(t) => {
            setManaging(false);
            setTypeModal({ type: t });
          }}
          onCreate={() => {
            setManaging(false);
            setTypeModal({});
          }}
        />
      )}
      {dayModal && (
        <DayModal
          day={dayModal}
          items={forDay(dayModal)}
          typeById={typeById}
          onClose={() => setDayModal(null)}
          onOpen={(a) => {
            setDayModal(null);
            openActivity(a, dayModal);
          }}
          onNew={() => {
            setDayModal(null);
            setForm({ date: dayModal, occurrence: dayModal });
          }}
          onReserve={(a) => {
            setDayModal(null);
            setReserving(a);
          }}
          onToggleDone={(a) => toggleDone(a, dayModal)}
          onDuplicate={(a) => {
            setDayModal(null);
            setForm({ template: a, date: dayModal, occurrence: dayModal });
          }}
          onDelete={async (a) => {
            if (trelloUrlById.has(a.id)) {
              toast("Exclua ou arquive este cartão diretamente no Trello.");
              return;
            }
            if (!(await ask(`Excluir “${a.title}”${a.recurrence !== "none" ? " (todas as repetições)" : ""}?`))) return;
            try {
              await api.deleteActivity(a.id);
              onChanged("Atividade excluída.");
            } catch (e) {
              toast((e as Error).message, "error");
            }
          }}
        />
      )}
      {importing && (
        <ImportModal
          types={types}
          stores={stores}
          people={people}
          onClose={() => setImporting(false)}
          onDone={() => {
            loadTypes();
            loadActivities();
            loadOverdue();
          }}
        />
      )}
      {board && <MaterialsBoard stores={stores} onClose={() => setBoard(false)} onChanged={() => { loadActivities(); loadPending(); }} />}
      {reserving && (
        <ReserveForActivityModal
          activity={reserving}
          onClose={() => setReserving(null)}
          onSaved={() => {
            setReserving(null);
            loadActivities();
            loadPending();
          }}
        />
      )}
      {overdueOpen && (
        <OverdueModal
          items={overdue}
          typeById={typeById}
          today={today}
          onClose={() => setOverdueOpen(false)}
          onOpen={(a) => {
            setOverdueOpen(false);
            openActivity(a, a.date);
          }}
          onDone={completeOverdue}
        />
      )}
      {pendingOpen && (
        <PendingModal
          initialData={pending}
          onClose={() => setPendingOpen(false)}
          onChanged={loadPending}
        />
      )}
      <div className="cal-print-title">
        {MONTHS[cursor.m]} {cursor.y} — Calendário Grupo Revest ({brDate(grid[0])} a {brDate(grid[41])})
      </div>
    </div>
  );
}

/** Lista das atividades atrasadas: filtra por tipo e responsável, conclui na hora ou abre para editar (e reservar material). */
function OverdueModal({ items, typeById, today, onClose, onOpen, onDone }: { items: Activity[]; typeById: Map<number, ActivityType>; today: string; onClose: () => void; onOpen: (a: Activity) => void; onDone: (a: Activity) => void }) {
  const [typeFilter, setTypeFilter] = useState<number[]>([]);
  const [personFilter, setPersonFilter] = useState<string[]>([]);
  const typeIds = useMemo(() => [...new Set(items.map((a) => a.typeId))], [items]);
  const people = useMemo(() => [...new Set(items.flatMap((a) => a.responsibles))].sort(collator.compare), [items]);
  const flip = <T,>(list: T[], set: (v: T[]) => void, v: T) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const shown = items.filter((a) => (!typeFilter.length || typeFilter.includes(a.typeId)) && (!personFilter.length || a.responsibles.some((r) => personFilter.includes(r))));
  const filtering = typeFilter.length > 0 || personFilter.length > 0;

  return (
    <Modal title="Atividades atrasadas" subtitle="O prazo já passou e ainda não foram marcadas como concluídas" onClose={onClose} wide>
      {items.length === 0 ? (
        <p className="pending-ok">
          <CheckCircle2 size={20} aria-hidden /> Nenhuma atividade atrasada.
        </p>
      ) : (
        <>
          {(typeIds.length > 1 || people.length > 0) && (
            <div className="late-filters" aria-label="Filtros">
              {typeIds.length > 1 &&
                typeIds.map((id) => (
                  <button key={id} type="button" className={`chip chip-sm ${typeFilter.includes(id) ? "is-active" : ""}`} aria-pressed={typeFilter.includes(id)} onClick={() => flip(typeFilter, setTypeFilter, id)}>
                    {typeById.get(id)?.name ?? "Sem tipo"}
                  </button>
                ))}
              {people.map((p) => (
                <button key={p} type="button" className={`chip chip-sm ${personFilter.includes(p) ? "is-active" : ""}`} aria-pressed={personFilter.includes(p)} onClick={() => flip(personFilter, setPersonFilter, p)}>
                  <Users size={12} /> {p}
                </button>
              ))}
              {filtering && (
                <button
                  type="button"
                  className="cal-all"
                  onClick={() => {
                    setTypeFilter([]);
                    setPersonFilter([]);
                  }}
                >
                  Limpar
                </button>
              )}
            </div>
          )}
          {shown.length === 0 && <p className="muted late-empty">Nenhuma atividade atrasada com esses filtros.</p>}
          <ul className="late-list">
            {shown.map((a) => {
              const t = typeById.get(a.typeId);
              const end = lastDay(a);
              const n = daysBetween(end, today);
              return (
                <li key={a.id} className="late-row" style={{ ["--tc" as string]: t?.color ?? "#64748b" }}>
                  <button type="button" className="late-main" onClick={() => onOpen(a)} title="Abrir para editar">
                    <span className="late-title">{a.title}</span>
                    <span className="late-meta">
                      {t && (
                        <span className="late-type">
                          <span className="cal-dot" aria-hidden /> {t.name}
                        </span>
                      )}
                      <span className="late-when">
                        {brDate(a.date)}
                        {end !== a.date ? ` a ${brDate(end)}` : ""} · {n} dia{n === 1 ? "" : "s"} de atraso
                      </span>
                      {a.stores.length > 0 && <span>{a.stores.map((s) => s.replace(/^Revest /, "")).join(", ")}</span>}
                      {a.responsibles.length > 0 && <span>{a.responsibles.join(", ")}</span>}
                    </span>
                  </button>
                  <span className="late-actions">
                    <button type="button" className="btn btn-dark btn-sm" onClick={() => onDone(a)}>
                      <Check size={14} /> Concluir
                    </button>
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => onOpen(a)} aria-label={`Editar “${a.title}”`} title="Editar">
                      <Pencil size={16} />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Fechar
        </button>
      </div>
    </Modal>
  );
}
