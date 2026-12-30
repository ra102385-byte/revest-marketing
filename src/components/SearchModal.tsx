import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { CalendarDays, Car, ExternalLink, Kanban, Package, Search, X } from "lucide-react";
import { api, type Activity, type SearchResults } from "../api";
import { brDate } from "../calendar-lib";
import { materialPhotoUrl, navigate, photoUrl, sectionByKey, vehiclePhotoUrl } from "../lib";
import {
  getEligibleTrelloItems,
  TRELLO_CONFIG_EVENT,
  TRELLO_SYNC_EVENT,
  type TrelloSyncedItem,
} from "../trelloCalendar";

const OPEN_ACTIVITY = "calendar:open-activity";
const SEARCH_DEBOUNCE_MS = 250;

type SearchMaterialRow = SearchResults["materials"][number];
type SearchVehicleRow = SearchResults["vehicles"][number];

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function vehicleThumbUrl(v: SearchVehicleRow): string | null {
  if (!v.coverPhoto) return null;
  return v.coverPhoto.kind === "base"
    ? vehiclePhotoUrl(v.coverPhoto.id, 96, 96)
    : photoUrl(v.coverPhoto.id, 96, 96);
}

function Thumb({
  src,
  alt,
  fallback,
}: {
  src: string | null;
  alt: string;
  fallback: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        style={{
          width: 44,
          height: 28,
          borderRadius: 6,
          objectFit: "cover",
          flexShrink: 0,
          border: "1px solid var(--line)",
          background: "var(--paper-2)",
        }}
      />
    );
  }

  return (
    <span
      aria-hidden
      style={{
        width: 44,
        height: 28,
        borderRadius: 6,
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
        border: "1px solid var(--line)",
        background: "var(--paper-2)",
        opacity: 0.72,
      }}
    >
      {fallback}
    </span>
  );
}

export function SearchModal({ onClose, anchorRef }: { onClose: () => void; anchorRef?: RefObject<HTMLElement | null> }) {
  const [query, setQuery] = useState("");
  const [activities, setActivities] = useState<Activity[]>([]);
  const [materials, setMaterials] = useState<SearchMaterialRow[]>([]);
  const [vehicles, setVehicles] = useState<SearchVehicleRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [trelloTick, setTrelloTick] = useState(0);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [anchor, setAnchor] = useState<{ top: number; right: number }>({ top: 56, right: 16 });
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const updateAnchor = () => {
      const trigger = anchorRef?.current;
      if (trigger && trigger.getBoundingClientRect().width > 0) {
        const rect = trigger.getBoundingClientRect();
        setAnchor({
          top: Math.round(rect.bottom + 8),
          right: Math.max(12, Math.round(window.innerWidth - rect.right)),
        });
      }
    };
    updateAnchor();
    window.addEventListener("resize", updateAnchor);
    return () => window.removeEventListener("resize", updateAnchor);
  }, [anchorRef]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node) && !anchorRef?.current?.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [onClose, anchorRef]);

  useEffect(() => {
    const onTrelloUpdate = () => setTrelloTick((n) => n + 1);
    window.addEventListener(TRELLO_CONFIG_EVENT, onTrelloUpdate);
    window.addEventListener(TRELLO_SYNC_EVENT, onTrelloUpdate);
    return () => {
      window.removeEventListener(TRELLO_CONFIG_EVENT, onTrelloUpdate);
      window.removeEventListener(TRELLO_SYNC_EVENT, onTrelloUpdate);
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    const myReq = ++reqIdRef.current;

    if (trimmed.length < 2) {
      setActivities([]);
      setMaterials([]);
      setVehicles([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        .search(trimmed, controller.signal)
        .then((res) => {
          if (reqIdRef.current !== myReq) return;
          setMaterials(Array.isArray(res.materials) ? res.materials : []);
          setVehicles(Array.isArray(res.vehicles) ? res.vehicles : []);
          setActivities(Array.isArray(res.activities) ? res.activities : []);
        })
        .catch((err) => {
          if (err?.name === "AbortError" || reqIdRef.current !== myReq) return;
          setMaterials([]);
          setVehicles([]);
          setActivities([]);
        })
        .finally(() => {
          if (reqIdRef.current === myReq) setLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const trelloItems = useMemo<TrelloSyncedItem[]>(
    () => getEligibleTrelloItems(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trelloTick],
  );

  const words = useMemo(() => plain(query).split(/\s+/).filter(Boolean), [query]);

  const matches = (text: string) => {
    if (!words.length) return false;
    const norm = plain(text);
    return words.every((w) => norm.includes(w));
  };

  const materialGroups = useMemo(() => {
    if (!words.length) return [] as Array<{ slug: string; label: string; items: SearchMaterialRow[] }>;
    const map = new Map<string, { slug: string; label: string; items: SearchMaterialRow[] }>();
    for (const m of materials) {
      const sec = sectionByKey(m.section);
      const existing = map.get(sec.slug);
      if (existing) {
        if (existing.items.length < 8) existing.items.push(m);
      } else {
        map.set(sec.slug, { slug: sec.slug, label: sec.label, items: [m] });
      }
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  }, [materials, words.length]);

  const vehicleResults = useMemo(() => (words.length ? vehicles.slice(0, 8) : []), [vehicles, words.length]);

  const localResults = useMemo(() => (words.length ? activities.slice(0, 8) : []), [activities, words.length]);

  const trelloResults = useMemo(
    () =>
      words.length
        ? trelloItems
            .filter((item) => matches(`${item.title} ${item.notes ?? ""} ${item.listName} ${item.responsibles.join(" ")}`))
            .slice(0, 8)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trelloItems, words],
  );

  const openLocalActivity = (a: Activity) => {
    try {
      sessionStorage.setItem(OPEN_ACTIVITY, JSON.stringify(a));
    } catch {
      /* ignora */
    }
    if (window.location.pathname !== "/calendario") {
      navigate("/calendario");
    }
    window.dispatchEvent(new CustomEvent(OPEN_ACTIVITY, { detail: a }));
    onClose();
  };

  const openTrelloCard = (item: TrelloSyncedItem) => {
    if (item.externalUrl) {
      window.open(item.externalUrl, "_blank", "noopener,noreferrer");
      onClose();
      return;
    }
    if (item.due) {
      const synthetic = {
        id: -1,
        title: `[Trello] ${item.title}`,
        date: item.due.slice(0, 10),
        endDate: null,
        recurrence: "none",
        typeId: -999,
        stores: [],
        responsibles: item.responsibles,
        notes: item.notes,
        doneDates: item.dueComplete ? [item.due.slice(0, 10)] : [],
      } as unknown as Activity;
      openLocalActivity(synthetic);
    }
  };

  const totalFound =
    materialGroups.reduce((acc, g) => acc + g.items.length, 0) +
    vehicleResults.length +
    localResults.length +
    trelloResults.length;

  useEffect(() => {
    setActiveIdx(-1);
  }, [query, totalFound]);

  const handleBoxKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
    const rows = Array.from(boxRef.current?.querySelectorAll<HTMLButtonElement>("[data-search-row]") ?? []);
    if (!rows.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = (activeIdx + 1) % rows.length;
      setActiveIdx(next);
      rows[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = (activeIdx - 1 + rows.length) % rows.length;
      setActiveIdx(next);
      rows[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && activeIdx >= 0 && rows[activeIdx]) {
      e.preventDefault();
      rows[activeIdx].click();
    }
  };

  let rowCounter = 0;

  return (
    <div
      ref={boxRef}
      role="listbox"
      aria-label="Resultados da busca"
      onKeyDown={handleBoxKeyDown}
      className="search-dd"
      style={{ top: anchor.top, right: anchor.right }}
    >
      <div className="search-dd-head">
        <Search size={15} aria-hidden style={{ opacity: 0.65, flexShrink: 0 }} />
        <input
          ref={inputRef}
          type="search"
          className="search-dd-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar no sistema..."
          aria-label="Buscar no sistema"
        />
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          onClick={() => {
            if (query) {
              setQuery("");
              inputRef.current?.focus();
            } else {
              onClose();
            }
          }}
          aria-label={query ? "Limpar pesquisa" : "Fechar busca"}
        >
          <X size={15} />
        </button>
      </div>

      <div className="search-dd-body">
        {words.length === 0 ? (
          <div className="search-dd-hint">
            Digite para buscar em Brindes, Comunicação visual, Consumíveis, Estruturas, Ferramentas, Materiais de MKT, Plotagens, Calendário e Trello.
          </div>
        ) : loading ? (
          <div className="search-dd-hint">Carregando…</div>
        ) : totalFound === 0 ? (
          <div role="status" className="search-dd-hint">
            Nada encontrado para “{query}”.
          </div>
        ) : (
          <>
            {materialGroups.map((group) => (
              <div key={group.slug}>
                <div className="search-dd-section">
                  <Package size={12} aria-hidden /> {group.label} ({group.items.length})
                </div>
                <div className="search-dd-group">
                  {group.items.map((m) => {
                    const idx = rowCounter++;
                    const thumbSrc = m.coverPhotoId ? materialPhotoUrl(m.coverPhotoId, 96, 96) : null;
                    return (
                      <button
                        key={`${group.slug}-${m.id}`}
                        type="button"
                        role="option"
                        aria-selected={idx === activeIdx}
                        data-search-row
                        className={`search-dd-row ${idx === activeIdx ? "is-active" : ""}`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => {
                          navigate(`/${group.slug}/${m.id}`);
                          onClose();
                        }}
                      >
                        <div className="search-dd-row-main">
                          <Thumb src={thumbSrc} alt={m.name} fallback={<Package size={15} />} />
                          <div className="search-dd-row-text">
                            <div className="search-dd-row-title">{m.name}</div>
                            <div className="search-dd-row-sub">
                              {[group.label, `Qtd: ${m.quantity}`, m.location].filter(Boolean).join(" · ")}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {vehicleResults.length > 0 && (
              <div>
                <div className="search-dd-section">
                  <Car size={12} aria-hidden /> Plotagens ({vehicleResults.length})
                </div>
                <div className="search-dd-group">
                  {vehicleResults.map((v) => {
                    const idx = rowCounter++;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="option"
                        aria-selected={idx === activeIdx}
                        data-search-row
                        className={`search-dd-row ${idx === activeIdx ? "is-active" : ""}`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => {
                          navigate(`/veiculos/${v.id}`);
                          onClose();
                        }}
                      >
                        <div className="search-dd-row-main">
                          <Thumb src={vehicleThumbUrl(v)} alt={v.model} fallback={<Car size={15} />} />
                          <div className="search-dd-row-text">
                            <div className="search-dd-row-title">{v.model}</div>
                            <div className="search-dd-row-sub">
                              {[v.plate, v.unit].filter(Boolean).join(" · ")}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {localResults.length > 0 && (
              <div>
                <div className="search-dd-section">
                  <CalendarDays size={12} aria-hidden /> Calendário ({localResults.length})
                </div>
                <div className="search-dd-group">
                  {localResults.map((a) => {
                    const idx = rowCounter++;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        role="option"
                        aria-selected={idx === activeIdx}
                        data-search-row
                        className={`search-dd-row ${idx === activeIdx ? "is-active" : ""}`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => openLocalActivity(a)}
                      >
                        <div className="search-dd-row-main">
                          <Thumb src={null} alt={a.title} fallback={<CalendarDays size={15} />} />
                          <div className="search-dd-row-text">
                            <div className="search-dd-row-title">{a.title}</div>
                            <div className="search-dd-row-sub">
                              {[brDate(a.date), a.stores.join(", "), a.responsibles.join(", ")].filter(Boolean).join(" · ")}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {trelloResults.length > 0 && (
              <div>
                <div className="search-dd-section">
                  <Kanban size={12} aria-hidden /> Trello ({trelloResults.length})
                </div>
                <div className="search-dd-group">
                  {trelloResults.map((item) => {
                    const idx = rowCounter++;
                    return (
                      <button
                        key={item.externalId}
                        type="button"
                        role="option"
                        aria-selected={idx === activeIdx}
                        data-search-row
                        className={`search-dd-row ${idx === activeIdx ? "is-active" : ""}`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => openTrelloCard(item)}
                      >
                        <div className="search-dd-row-main">
                          <Thumb src={null} alt={item.title} fallback={<Kanban size={15} />} />
                          <div className="search-dd-row-text">
                            <div className="search-dd-row-title">{item.title}</div>
                            <div className="search-dd-row-sub">
                              {[item.listName, item.responsibles.join(", "), item.due ? brDate(item.due.slice(0, 10)) : "Sem prazo"]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </div>
                        </div>
                        {item.externalUrl && <ExternalLink size={13} aria-hidden style={{ opacity: 0.6, flexShrink: 0 }} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
