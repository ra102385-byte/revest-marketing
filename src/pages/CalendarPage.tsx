import { useCallback, useEffect, useMemo, useState } from "react";
import { Calendar as CalendarIcon, Check, ChevronLeft, ChevronRight, Eye, EyeOff, LayoutGrid, List, Package, Palette, Pencil, Plus, Printer, Search, Upload, Users } from "lucide-react";
import { api, type Activity, type ActivityType } from "../api";
import { brDate, fromYmd, isDone, monthGrid, MONTHS, occursOn, todayYmd, WEEKDAYS } from "../calendar-lib";
import { ActivityForm, DayModal, ImportModal, TypeModal, TypesManager } from "../components/CalendarModals";
import { MaterialsBoard } from "../components/MaterialsBoard";
import { useToast } from "../components/toast";
import { collator } from "../lib";

const HIDDEN_KEY = "calendar-hidden-types";
const MAX_PER_CELL = 3;

function readHidden(): number[] {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
  } catch {
    return [];
  }
}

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

  const [hidden, setHidden] = useState<number[]>(readHidden);
  const [storeFilter, setStoreFilter] = useState<string[]>([]);
  const [personFilter, setPersonFilter] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");

  const [form, setForm] = useState<{ activity?: Activity; template?: Activity; date: string; occurrence: string } | null>(null);
  const [typeModal, setTypeModal] = useState<{ type?: ActivityType } | null>(null);
  const [managing, setManaging] = useState(false);
  const [dayModal, setDayModal] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [board, setBoard] = useState(false);
  const toast = useToast();

  const grid = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor]);
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);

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
    loadTypes();
    api.calendarStores().then(setStores).catch(() => {});
    api.listUsers().then((u) => setPeopleNames(u.map((x) => x.name))).catch(() => {});
  }, [loadTypes]);
  useEffect(() => {
    setLoading(true);
    loadActivities();
  }, [loadActivities]);

  const setHiddenSaved = (next: number[]) => {
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    } catch {
      /* ignora */
    }
  };
  const toggleType = (id: number) => setHiddenSaved(hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id]);
  const allHidden = types.length > 0 && types.every((t) => hidden.includes(t.id));

  const people = useMemo(() => {
    const set = new Set(peopleNames);
    activities.forEach((a) => a.responsibles.forEach((r) => set.add(r)));
    return [...set].sort(collator.compare);
  }, [peopleNames, activities]);

  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activities.filter((a) => {
      if (hidden.includes(a.typeId)) return false;
      // sem loja marcada = vale para o grupo todo, então sempre aparece
      if (storeFilter.length && a.stores.length && !a.stores.some((s) => storeFilter.includes(s))) return false;
      if (personFilter.length && !a.responsibles.some((r) => personFilter.includes(r))) return false;
      if (q && ![a.title, a.notes, typeById.get(a.typeId)?.name ?? ""].some((s) => s.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [activities, hidden, storeFilter, personFilter, query, typeById]);

  const forDay = useCallback(
    (day: string) =>
      visible
        .filter((a) => occursOn(a, day))
        .sort((a, b) => a.typeId - b.typeId || collator.compare(a.title, b.title)),
    [visible],
  );

  /** Marca/desmarca a atividade como concluída naquele dia (atualiza na hora; se falhar, volta ao que estava). */
  const toggleDone = (a: Activity, day: string) => {
    const value = !isDone(a, day);
    const apply = (list: Activity[], v: boolean) => list.map((x) => (x.id === a.id ? { ...x, doneDates: v ? [...new Set([...x.doneDates, day])] : x.doneDates.filter((d) => d !== day) } : x));
    setActivities((l) => apply(l, value));
    api.setActivityDone(a.id, day, value).catch((e) => {
      setActivities((l) => apply(l, !value));
      toast(e.message, "error");
    });
  };

  const step = (d: number) => setCursor(({ y, m }) => {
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
  };

  const pill = (a: Activity, day: string) => {
    const t = typeById.get(a.typeId);
    return (
      <button
        key={`${a.id}-${day}`}
        className={`cal-pill ${isDone(a, day) ? "is-done" : ""}`}
        style={{ ["--tc" as string]: t?.color ?? "#64748b" }}
        title={`${a.title}${t ? ` · ${t.name}` : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          setForm({ activity: a, date: a.date, occurrence: day });
        }}
      >
        {a.title}
      </button>
    );
  };

  const listDays = grid.filter((d) => d.startsWith(`${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}`));

  return (
    <div className="cal">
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
          <div className="search search-sm">
            <Search size={16} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar atividades…" />
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setManaging(true)}>
            <Palette size={15} /> Tipos de atividade
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setImporting(true)}>
            <Upload size={15} /> Importar lista
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setBoard(true)}>
            <Package size={15} /> Controle de Materiais
          </button>
        </div>
      </header>

      <div className="cal-filters">
        <div className="cal-filter-row">
          <span className="cal-filter-label">Lojas:</span>
          {stores.map((s) => (
            <button key={s} className={`chip chip-sm ${storeFilter.includes(s) ? "is-active" : ""}`} onClick={() => toggle(storeFilter, setStoreFilter, s)}>
              {s}
            </button>
          ))}
          <button className={`cal-all ${storeFilter.length === 0 ? "is-on" : ""}`} onClick={() => setStoreFilter([])}>
            Todas
          </button>
        </div>
        <div className="cal-filter-row">
          <span className="cal-filter-label">Responsáveis:</span>
          {people.map((p) => (
            <button key={p} className={`chip chip-sm ${personFilter.includes(p) ? "is-active" : ""}`} onClick={() => toggle(personFilter, setPersonFilter, p)}>
              <Users size={12} /> {p}
            </button>
          ))}
          {personFilter.length > 0 && (
            <button className="cal-all" onClick={() => setPersonFilter([])}>
              Limpar
            </button>
          )}
        </div>
      </div>

      <div className="cal-layout">
        <aside className="cal-side">
          <div className="cal-side-head">
            <span>Atividades</span>
            <button className="link-btn" onClick={() => setHiddenSaved(allHidden ? [] : types.map((t) => t.id))}>
              {allHidden ? <Eye size={13} /> : <EyeOff size={13} />} {allHidden ? "Mostrar todos" : "Ocultar todos"}
            </button>
          </div>
          {types.map((t) => {
            const off = hidden.includes(t.id);
            return (
              <div key={t.id} className={`cal-type ${off ? "is-off" : ""}`} style={{ ["--tc" as string]: t.color }}>
                <button className="cal-type-main" onClick={() => toggleType(t.id)} title={off ? "Mostrar no calendário" : "Ocultar do calendário"}>
                  <span className="cal-dot" />
                  <span className="cal-type-name">{t.name}</span>
                  {off ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button className="icon-btn icon-btn-sm cal-type-edit" onClick={() => setTypeModal({ type: t })} aria-label={`Editar ${t.name}`}>
                  <Pencil size={13} />
                </button>
              </div>
            );
          })}
          <button className="cal-newtype" onClick={() => setTypeModal({})}>
            <Plus size={15} /> Novo tipo
          </button>
        </aside>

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

          {error && <p className="form-error">{error}</p>}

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
                    className={`cal-cell ${inMonth ? "" : "is-out"} ${day === today ? "is-today" : ""}`}
                    onClick={() => setDayModal(day)}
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
                        return (
                          <div key={a.id} className="cal-list-row">
                            <button type="button" className={`day-check day-check-sm ${isDone(a, day) ? "is-on" : ""}`} onClick={() => toggleDone(a, day)} aria-pressed={isDone(a, day)} aria-label={isDone(a, day) ? "Marcar como não concluída" : "Marcar como concluída"} title={isDone(a, day) ? "Concluída — clique para desmarcar" : "Marcar como concluída"}>
                              {isDone(a, day) && <Check size={13} strokeWidth={3} />}
                            </button>
                            <button className={`cal-list-item ${isDone(a, day) ? "is-done" : ""}`} style={{ ["--tc" as string]: t?.color ?? "#64748b" }} onClick={() => setForm({ activity: a, date: a.date, occurrence: day })}>
                              <span className="cal-dot" />
                              <span className="cal-list-title">{a.title}</span>
                              <span className="cal-list-meta">{[t?.name, a.stores.join(", "), a.responsibles.join(", ")].filter(Boolean).join(" · ")}</span>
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
            if (!confirm(`Excluir o tipo “${t.name}”?`)) return;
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
            setForm({ activity: a, date: a.date, occurrence: dayModal });
          }}
          onNew={() => {
            setDayModal(null);
            setForm({ date: dayModal, occurrence: dayModal });
          }}
          onToggleDone={(a) => toggleDone(a, dayModal)}
          onDuplicate={(a) => {
            setDayModal(null);
            setForm({ template: a, date: dayModal, occurrence: dayModal });
          }}
          onDelete={async (a) => {
            if (!confirm(`Excluir “${a.title}”${a.recurrence !== "none" ? " (todas as repetições)" : ""}?`)) return;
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
          }}
        />
      )}
      {board && <MaterialsBoard stores={stores} onClose={() => setBoard(false)} onChanged={loadActivities} />}
      <div className="cal-print-title">
        {MONTHS[cursor.m]} {cursor.y} — Calendário Grupo Revest ({brDate(grid[0])} a {brDate(grid[41])})
      </div>
    </div>
  );
}
