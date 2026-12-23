import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Car, ExternalLink, Kanban, Package, Search, X } from "lucide-react";
import { api, type Activity, type MaterialSummary, type VehicleSummary } from "../api";
import { brDate, todayYmd } from "../calendar-lib";
import { materialPhotoUrl, navigate, photoUrl, SECTIONS, vehiclePhotoUrl } from "../lib";
import {
  getEligibleTrelloItems,
  TRELLO_CONFIG_EVENT,
  TRELLO_SYNC_EVENT,
  type TrelloSyncedItem,
} from "../trelloCalendar";

const OPEN_ACTIVITY = "calendar:open-activity";

type SectionMaterialRow = MaterialSummary & {
  sectionSlug: string;
  sectionLabel: string;
};

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function vehicleThumbUrl(v: VehicleSummary): string | null {
  if (!v.coverPhoto) return null;
  return v.coverPhoto.kind === "base"
    ? vehiclePhotoUrl(v.coverPhoto.id, 160, 120)
    : photoUrl(v.coverPhoto.id, 160, 120);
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
  const [materials, setMaterials] = useState<SectionMaterialRow[]>([]);
  const [vehicles, setVehicles] = useState<VehicleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [trelloTick, setTrelloTick] = useState(0);
  const [anchor, setAnchor] = useState<{ top: number; right: number }>({ top: 56, right: 16 });
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
    let active = true;
    const today = todayYmd();
    const year = Number(today.slice(0, 4));
    const from = `${year - 1}-01-01`;
    const to = `${year + 1}-12-31`;

    const loadAllSections = async (): Promise<SectionMaterialRow[]> => {
      const results = await Promise.allSettled(
        SECTIONS.map(async (sec) => {
          const list = await api.listMaterials(sec.key);
          const rows = Array.isArray(list) ? list : [];
          return rows.map((m) => ({
            ...m,
            sectionSlug: sec.slug,
            sectionLabel: sec.label,
          }));
        }),
      );
      const merged: SectionMaterialRow[] = [];
      for (const r of results) {
        if (r.status === "fulfilled") merged.push(...r.value);
      }
      return merged;
    };

    Promise.allSettled([
      api.listActivities(from, to),
      loadAllSections(),
      api.listVehicles(),
    ])
      .then(([actRes, matRes, vehRes]) => {
        if (!active) return;
        setActivities(actRes.status === "fulfilled" && Array.isArray(actRes.value) ? actRes.value : []);
        setMaterials(matRes.status === "fulfilled" ? matRes.value : []);
        setVehicles(vehRes.status === "fulfilled" && Array.isArray(vehRes.value) ? vehRes.value : []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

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
    if (!words.length) return [] as Array<{ slug: string; label: string; items: SectionMaterialRow[] }>;
    const filtered = materials.filter((m) =>
      matches(`${m.name} ${m.location ?? ""} ${m.notes ?? ""} ${m.category} ${m.sectionLabel}`),
    );
    const map = new Map<string, { slug: string; label: string; items: SectionMaterialRow[] }>();
    for (const m of filtered) {
      const existing = map.get(m.sectionSlug);
      if (existing) {
        if (existing.items.length < 8) existing.items.push(m);
      } else {
        map.set(m.sectionSlug, { slug: m.sectionSlug, label: m.sectionLabel, items: [m] });
      }
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materials, words]);

  const vehicleResults = useMemo(
    () =>
      words.length
        ? vehicles
            .filter((v) => matches(`${v.model} ${v.plate} ${v.unit} ${v.driver} ${v.notes}`))
            .slice(0, 8)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vehicles, words],
  );

  const localResults = useMemo(
    () =>
      words.length
        ? activities
            .filter((a) => matches(`${a.title} ${a.notes ?? ""} ${a.stores.join(" ")} ${a.responsibles.join(" ")}`))
            .slice(0, 8)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activities, words],
  );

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
                    const photoId = m.coverPhotoIds?.[0];
                    const thumbSrc = photoId ? materialPhotoUrl(photoId, 160, 120) : null;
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
