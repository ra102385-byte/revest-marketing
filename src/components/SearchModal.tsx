import { useEffect, useMemo, useRef, useState } from "react";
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
          border: "1px solid var(--border, #27272a)",
          background: "rgba(255,255,255,0.04)",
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
        border: "1px solid var(--border, #27272a)",
        background: "rgba(255,255,255,0.04)",
        opacity: 0.72,
      }}
    >
      {fallback}
    </span>
  );
}

export function SearchModal({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [activities, setActivities] = useState<Activity[]>([]);
  const [materials, setMaterials] = useState<SearchMaterialRow[]>([]);
  const [vehicles, setVehicles] = useState<SearchVehicleRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [trelloTick, setTrelloTick] = useState(0);
  const [anchor, setAnchor] = useState<{ top: number; right: number }>({ top: 56, right: 16 });
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const updateAnchor = () => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>("header button, header .search-trigger, [aria-label*='Buscar' i]"),
      );
      const trigger = candidates.find((el) => {
        const txt = (el.textContent || el.getAttribute("aria-label") || "").toLowerCase();
        return txt.includes("buscar no sistema") && el.getBoundingClientRect().width > 0;
      });
      if (trigger) {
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
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onClickOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [onClose]);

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

    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        .search(trimmed)
        .then((res) => {
          if (reqIdRef.current !== myReq) return;
          setMaterials(Array.isArray(res.materials) ? res.materials : []);
          setVehicles(Array.isArray(res.vehicles) ? res.vehicles : []);
          setActivities(Array.isArray(res.activities) ? res.activities : []);
        })
        .catch(() => {
          if (reqIdRef.current !== myReq) return;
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

  const rowStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    width: "100%",
    padding: "6px 8px",
    borderRadius: 8,
    border: "none",
    background: "transparent",
    color: "inherit",
    textAlign: "left",
    cursor: "pointer",
    transition: "background 120ms ease",
  };

  const sectionLabelStyle: React.CSSProperties = {
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    opacity: 0.6,
    padding: "2px 8px 4px",
    display: "flex",
    alignItems: "center",
    gap: 5,
  };

  return (
    <div
      ref={boxRef}
      role="listbox"
      aria-label="Resultados da busca"
      style={{
        position: "fixed",
        top: anchor.top,
        right: anchor.right,
        zIndex: 1200,
        width: "min(420px, calc(100vw - 24px))",
        maxHeight: "min(460px, calc(100vh - 84px))",
        display: "flex",
        flexDirection: "column",
        background: "var(--surface, #18181b)",
        color: "var(--text, #f4f4f5)",
        border: "1px solid var(--border, #3f3f46)",
        borderRadius: 12,
        boxShadow: "0 18px 42px rgba(0,0,0,0.48)",
        overflow: "hidden",
      }}
    >
      <style>{`.search-dd-input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }`}</style>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 10px",
          borderBottom: "1px solid var(--border, #27272a)",
          background: "rgba(255,255,255,0.02)",
        }}
      >
        <Search size={15} aria-hidden style={{ opacity: 0.65, flexShrink: 0 }} />
        <input
          ref={inputRef}
          type="search"
          className="search-dd-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar no sistema..."
          aria-label="Buscar no sistema"
          style={{
            flex: 1,
            background: "transparent",
            border: "none",
            outline: "none",
            color: "inherit",
            fontSize: 13.5,
          }}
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

      <div style={{ padding: 6, overflowY: "auto", display: "grid", gap: 8 }}>
        {words.length === 0 ? (
          <div style={{ padding: "10px 8px", fontSize: 12.5, opacity: 0.7 }}>
            Digite para buscar em Brindes, Comunicação visual, Consumíveis, Estruturas, Ferramentas, Materiais de MKT, Plotagens, Calendário e Trello.
          </div>
        ) : loading ? (
          <div style={{ padding: "10px 8px", fontSize: 12.5, opacity: 0.7 }}>Carregando…</div>
        ) : totalFound === 0 ? (
          <div role="status" style={{ padding: "10px 8px", fontSize: 12.5, opacity: 0.7 }}>
            Nada encontrado para “{query}”.
          </div>
        ) : (
          <>
            {materialGroups.map((group) => (
              <div key={group.slug}>
                <div style={sectionLabelStyle}>
                  <Package size={12} aria-hidden /> {group.label} ({group.items.length})
                </div>
                <div style={{ display: "grid", gap: 2 }}>
                  {group.items.map((m) => {
                    const thumbSrc = m.coverPhotoId ? materialPhotoUrl(m.coverPhotoId, 96, 96) : null;
                    return (
                      <button
                        key={`${group.slug}-${m.id}`}
                        type="button"
                        style={rowStyle}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        onClick={() => {
                          navigate(`/${group.slug}/${m.id}`);
                          onClose();
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                          <Thumb src={thumbSrc} alt={m.name} fallback={<Package size={15} />} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {m.name}
                            </div>
                            <div style={{ fontSize: 11.5, opacity: 0.65, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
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
                <div style={sectionLabelStyle}>
                  <Car size={12} aria-hidden /> Plotagens ({vehicleResults.length})
                </div>
                <div style={{ display: "grid", gap: 2 }}>
                  {vehicleResults.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      style={rowStyle}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      onClick={() => {
                        navigate(`/veiculos/${v.id}`);
                        onClose();
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <Thumb src={vehicleThumbUrl(v)} alt={v.model} fallback={<Car size={15} />} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {v.model}
                          </div>
                          <div style={{ fontSize: 11.5, opacity: 0.65, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {[v.plate, v.unit].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {localResults.length > 0 && (
              <div>
                <div style={sectionLabelStyle}>
                  <CalendarDays size={12} aria-hidden /> Calendário ({localResults.length})
                </div>
                <div style={{ display: "grid", gap: 2 }}>
                  {localResults.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      style={rowStyle}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      onClick={() => openLocalActivity(a)}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <Thumb src={null} alt={a.title} fallback={<CalendarDays size={15} />} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {a.title}
                          </div>
                          <div style={{ fontSize: 11.5, opacity: 0.65, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {[brDate(a.date), a.stores.join(", "), a.responsibles.join(", ")].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {trelloResults.length > 0 && (
              <div>
                <div style={sectionLabelStyle}>
                  <Kanban size={12} aria-hidden /> Trello ({trelloResults.length})
                </div>
                <div style={{ display: "grid", gap: 2 }}>
                  {trelloResults.map((item) => (
                    <button
                      key={item.externalId}
                      type="button"
                      style={rowStyle}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.06)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      onClick={() => openTrelloCard(item)}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <Thumb src={null} alt={item.title} fallback={<Kanban size={15} />} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {item.title}
                          </div>
                          <div style={{ fontSize: 11.5, opacity: 0.65, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {[item.listName, item.responsibles.join(", "), item.due ? brDate(item.due.slice(0, 10)) : "Sem prazo"]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </div>
                      </div>
                      {item.externalUrl && <ExternalLink size={13} aria-hidden style={{ opacity: 0.6, flexShrink: 0 }} />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
