import { useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { AlertTriangle, CalendarClock, MapPin, Undo2 } from "lucide-react";
import { api, type BoardData, type BoardItem, type Reservation } from "../api";
import { brDate, todayYmd } from "../calendar-lib";
import { categoryLabel, collator } from "../lib";
import { ItemThumb } from "./ItemPicker";
import { ReservationModal } from "./ReservationModal";
import { useToast } from "./toast";
import { Modal } from "./ui";
import { useConfirm } from "./confirm";

type Col = "disponivel" | "reservados" | "em_evento" | "desmontar";
type Drag = { kind: "item" | "reservation"; id: number };

const CAT_COLORS = ["#2563eb", "#f59e0b", "#16a34a", "#8b5cf6", "#ef4444", "#ec4899", "#64748b"];

/**
 * Controle de Materiais (Materiais de MKT) dentro do Calendário. O status vem das reservas:
 * Disponível = material com saldo · Reservados = reserva futura (startDate > hoje) · Em evento = reserva vigente hoje · Desmontar / Retornar = reserva vencida.
 * Reservar (botão ou arrastar para "Reservados"/"Em evento") escolhe/cria o evento; retornar (botão ou arrastar para "Disponível") devolve ao estoque.
 */
export function MaterialsBoard({ stores, onClose, onChanged }: { stores: string[]; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const ask = useConfirm();
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState("");
  const [cat, setCat] = useState("");
  const [loc, setLoc] = useState("");
  const [reserving, setReserving] = useState<BoardItem | null>(null);
  const [over, setOver] = useState<Col | null>(null);

  const load = useCallback(() => {
    api
      .materialsBoard()
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const itemById = useMemo(() => new Map((data?.items ?? []).map((i) => [i.id, i])), [data]);

  // Tipos de material (categorias do cadastro) e locais, com o que existe de fato.
  const categories = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of data?.items ?? []) map.set(i.category, (map.get(i.category) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => collator.compare(categoryLabel(a[0]), categoryLabel(b[0])));
  }, [data]);
  const locations = useMemo(() => {
    const extra = [...new Set((data?.items ?? []).map((i) => i.location).filter((l) => l && !stores.includes(l)))].sort(collator.compare);
    return [...stores, ...extra];
  }, [data, stores]);

  const passes = (i: BoardItem | undefined) => !!i && (!cat || i.category === cat) && (!loc || i.location === loc);

  const today = todayYmd();
  const available = (data?.items ?? []).filter((i) => i.quantity > 0 && passes(i));
  const active = (data?.reservations ?? []).filter((r) => passes(itemById.get(r.materialId)));
  const reserved = active.filter((r) => r.startDate > today);
  const inEvent = active.filter((r) => r.startDate <= today && r.endDate >= today);
  const toReturn = active.filter((r) => r.endDate < today);

  async function confirmReturn(r: Reservation) {
    const item = itemById.get(r.materialId);
    if (!(await ask(`Confirmar o retorno de ${r.quantity} un de “${item?.name ?? "material"}” (${r.eventTitle || "evento"})? O item volta a ficar livre.`))) return;
    try {
      await api.returnReservation(r.id);
      toast("Retorno confirmado.");
      load();
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  function drop(col: Col, e: DragEvent) {
    e.preventDefault();
    setOver(null);
    let d: Drag | null = null;
    try {
      d = JSON.parse(e.dataTransfer.getData("text/plain"));
    } catch {
      return;
    }
    if (!d) return;
    if (d.kind === "reservation" && col === "disponivel") {
      const r = data?.reservations.find((x) => x.id === d!.id);
      if (r) confirmReturn(r);
    } else if (d.kind === "item" && (col === "reservados" || col === "em_evento")) {
      const item = itemById.get(d.id);
      if (item) setReserving(item);
    }
  }

  const column = (col: Col, title: string, dot: string, count: number, hint: string, children: ReactNode) => (
    <section
      className={`board-col ${over === col ? "is-over" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(col);
      }}
      onDragLeave={() => setOver((o) => (o === col ? null : o))}
      onDrop={(e) => drop(col, e)}
    >
      <header className="board-col-head">
        <span className="board-dot" style={{ background: dot }} />
        <h3>{title}</h3>
        <span className="board-count">{count}</span>
      </header>
      <div className="board-cards">{count === 0 ? <p className="muted board-empty">{hint}</p> : children}</div>
    </section>
  );

  const resCard = (r: Reservation) => {
    const item = itemById.get(r.materialId);
    if (!item) return null;
    return (
      <article key={r.id} className={`board-card ${r.needsReturn ? "is-late" : ""}`} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", JSON.stringify({ kind: "reservation", id: r.id } satisfies Drag))}>
        <ItemThumb item={item} size={44} />
        <div className="board-card-main">
          <strong>{item.name}</strong>
          <span className="board-card-event">{r.eventTitle || "Evento removido"}</span>
          <span className="muted board-card-meta">
            {brDate(r.startDate)}
            {r.endDate !== r.startDate ? ` a ${brDate(r.endDate)}` : ""} · {r.quantity} un
          </span>
          {r.needsReturn && (
            <span className="board-late">
              <AlertTriangle size={13} /> Evento terminou — desmontar e retornar
            </span>
          )}
        </div>
        <button className={`btn btn-sm ${r.needsReturn ? "btn-primary" : "btn-ghost"}`} onClick={() => confirmReturn(r)} title="Confirmar o retorno do material">
          <Undo2 size={14} /> Retornar
        </button>
      </article>
    );
  };

  return (
    <>
    {/* Esc/clique fora fecha só o modal de cima: enquanto a reserva está aberta, o quadro não fecha. */}
    <Modal title="Controle de Materiais" subtitle="Materiais de MKT — disponíveis, reservados, em evento e a retornar" onClose={() => !reserving && onClose()} wide="xl">
      {error && <p className="form-error">{error}</p>}
      {!data && !error && <div className="detail-skeleton skeleton" />}
      {data && (
        <div className="board">
          <aside className="board-side">
            <h4>Tipos de material</h4>
            <button className={`board-type ${cat === "" ? "is-active" : ""}`} onClick={() => setCat("")}>
              <span className="board-dot" style={{ background: "#0f172a" }} /> Todos <em>{data.items.length}</em>
            </button>
            {categories.map(([key, n], i) => (
              <button key={key} className={`board-type ${cat === key ? "is-active" : ""}`} onClick={() => setCat(cat === key ? "" : key)}>
                <span className="board-dot" style={{ background: CAT_COLORS[i % CAT_COLORS.length] }} /> {categoryLabel(key)} <em>{n}</em>
              </button>
            ))}
          </aside>

          <div className="board-main">
            <div className="board-top">
              <div className="board-locs">
                <span className="cal-filter-label">
                  <MapPin size={13} /> Locais:
                </span>
                {locations.map((l) => (
                  <button key={l} className={`chip ${loc === l ? "is-active" : ""}`} onClick={() => setLoc(loc === l ? "" : l)}>
                    {l}
                  </button>
                ))}
              </div>
              <p className="muted board-tip">Arraste um card para mover: soltar um material em “Reservados” ou “Em evento” reserva para um evento; soltar uma reserva de “Reservados” ou “Em evento” em “Disponível” registra o retorno.</p>
            </div>

            <div className="board-cols">
              {column(
                "disponivel",
                "Disponível",
                "#16a34a",
                available.length,
                "Nenhum material disponível com esses filtros.",
                available.map((i) => (
                  <article key={i.id} className="board-card" draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", JSON.stringify({ kind: "item", id: i.id } satisfies Drag))}>
                    <ItemThumb item={i} size={44} />
                    <div className="board-card-main">
                      <strong>{i.name}</strong>
                      <span className="muted board-card-meta">
                        <MapPin size={12} /> {i.location || "Local não informado"}
                      </span>
                    </div>
                    <span className="board-qty">{i.quantity} un</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => setReserving(i)} title="Reservar para um evento">
                      <CalendarClock size={14} /> Reservar
                    </button>
                  </article>
                )),
              )}
              {column("reservados", "Reservados", "#2563eb", reserved.length, "Nenhuma reserva futura no momento.", reserved.map(resCard))}
              {column("em_evento", "Em evento", "#f59e0b", inEvent.length, "Nada em evento no momento.", inEvent.map(resCard))}
              {column("desmontar", "Desmontar / Retornar", "#ef4444", toReturn.length, "Nada para desmontar ou retornar.", toReturn.map(resCard))}
            </div>
          </div>
        </div>
      )}

    </Modal>
      {reserving && (
        <ReservationModal
          materialId={reserving.id}
          name={reserving.name}
          balance={reserving.quantity}
          onClose={() => setReserving(null)}
          onSaved={() => {
            setReserving(null);
            toast("Material reservado para o evento.");
            load();
            onChanged();
          }}
        />
      )}
    </>
  );
}
