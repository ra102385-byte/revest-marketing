import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api, type MaterialAvailability } from "../api";
import { fromYmd, monthGrid, MONTHS, todayYmd } from "../calendar-lib";

const DOW = ["D", "S", "T", "Q", "Q", "S", "S"];

/**
 * Mini calendário de disponibilidade de UM material: cada dia mostra se está livre, parcialmente reservado (com
 * quantas unidades sobram) ou totalmente ocupado. Só as datas reservadas ficam ocupadas. Com `onPick`, clicar num dia
 * escolhe o início e o fim do período (primeiro clique = início, segundo = fim).
 */
export function AvailabilityCalendar({
  materialId,
  total,
  start,
  end,
  onPick,
}: {
  materialId: number;
  /** Saldo físico do item. */
  total: number;
  start?: string;
  end?: string;
  onPick?: (day: string) => void;
}) {
  const seed = fromYmd(start || todayYmd());
  const [cursor, setCursor] = useState({ y: seed.getFullYear(), m: seed.getMonth() });
  const grid = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor]);
  const [data, setData] = useState<MaterialAvailability | null>(null);
  const [error, setError] = useState(false);
  const today = todayYmd();

  useEffect(() => {
    let alive = true;
    setError(false);
    api
      .materialAvailability(materialId, grid[0], grid[41])
      .then((a) => alive && setData(a))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [materialId, grid]);

  // Unidades reservadas por dia (soma das reservas que cobrem o dia).
  const load = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of data?.conflicts ?? []) {
      for (const d of grid) if (d >= r.startDate && d <= r.endDate) m.set(d, (m.get(d) ?? 0) + r.quantity);
    }
    return m;
  }, [data, grid]);

  const cap = data?.quantity ?? total;
  const go = (delta: number) => setCursor((c) => ({ y: c.y + Math.floor((c.m + delta) / 12), m: (c.m + delta + 12) % 12 }));

  if (error) return null; // complemento visual: se falhar, o formulário segue funcionando com a checagem de datas

  return (
    <div className="avail-cal" aria-label="Disponibilidade do material por dia">
      <div className="avail-cal-head">
        <button type="button" className="icon-btn icon-btn-sm" onClick={() => go(-1)} aria-label="Mês anterior">
          <ChevronLeft size={16} />
        </button>
        <b>
          {MONTHS[cursor.m]} {cursor.y}
        </b>
        <button type="button" className="icon-btn icon-btn-sm" onClick={() => go(1)} aria-label="Próximo mês">
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="avail-cal-grid" role="grid">
        {DOW.map((d, i) => (
          <span key={i} className="avail-cal-dow" aria-hidden>
            {d}
          </span>
        ))}
        {grid.map((d) => {
          const used = load.get(d) ?? 0;
          const free = Math.max(0, cap - used);
          const full = data ? free === 0 : false;
          const inMonth = Number(d.slice(5, 7)) - 1 === cursor.m;
          const past = d < today;
          const inRange = !!start && !!end && d >= start && d <= end;
          const edge = d === start || d === end;
          const cls = ["avail-day", !inMonth && "is-out", past && "is-past", full ? "is-full" : used > 0 ? "is-part" : "", inRange && "is-range", edge && "is-edge"].filter(Boolean).join(" ");
          const label = `${Number(d.slice(8))}/${Number(d.slice(5, 7))}: ${full ? "totalmente reservado" : used > 0 ? `${free} un livres` : "livre"}`;
          return (
            <button key={d} type="button" className={cls} disabled={!onPick || past || full} onClick={() => onPick?.(d)} aria-label={label} title={label}>
              {Number(d.slice(8))}
              {used > 0 && !full && <i className="avail-dot" aria-hidden />}
            </button>
          );
        })}
      </div>
      <div className="avail-legend">
        <span><i className="avail-key is-free" /> livre</span>
        <span><i className="avail-key is-part" /> parcial</span>
        <span><i className="avail-key is-full" /> ocupado</span>
      </div>
    </div>
  );
}
