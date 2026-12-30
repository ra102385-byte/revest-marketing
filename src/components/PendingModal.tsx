import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarClock, Car, CheckCircle2, ClipboardCheck, Package, PackageMinus, Undo2 } from "lucide-react";
import { api, type PendingData } from "../api";
import { brDate } from "../calendar-lib";
import { materialPhotoUrl, navigate, photoUrl, sectionByKey, vehiclePhotoUrl } from "../lib";
import { useConfirm } from "./confirm";
import { useToast } from "./toast";
import { ErrorState, Modal } from "./ui";

/** Quantidade de pendências que exigem ação (usada no selo do botão). */
export const pendingCount = (p: PendingData | null) =>
  p ? p.returns.length + p.lowStock.length + p.materialInspections.length + p.vehicleInspections.length : 0;

const LIMIT = 8;

type WithCover = { coverPhotoId?: number | null; coverPhotoKind?: "base" | "inspection" };

function Thumb({ src, icon }: { src: string | null; icon: ReactNode }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  return (
    <span className="pending-thumb" aria-hidden>
      {src && !failed ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : icon}
    </span>
  );
}

/**
 * Painel de pendências: tudo o que está esperando ação, num lugar só — retornos de material atrasados (com o botão
 * de confirmar direto aqui), baixo estoque, vistorias atrasadas ou nunca feitas e as saídas dos próximos dias.
 */
export function PendingModal({
  initialData,
  onClose,
  onChanged,
}: {
  initialData?: PendingData | null;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const toast = useToast();
  const ask = useConfirm();
  const [data, setData] = useState<PendingData | null>(initialData ?? null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const matSrc = (item?: WithCover) => (item?.coverPhotoId ? materialPhotoUrl(item.coverPhotoId, 96, 96) : null);
  const vehSrc = (item?: WithCover) => {
    if (!item?.coverPhotoId) return null;
    return item.coverPhotoKind === "inspection" ? photoUrl(item.coverPhotoId, 96, 96) : vehiclePhotoUrl(item.coverPhotoId, 96, 96);
  };
  const matIcon = <Package size={20} aria-hidden />;

  const load = useCallback(() => {
    setError("");
    api.pending().then(setData).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!initialData) load();
  }, [initialData, load]);

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  async function confirmReturn(r: PendingData["returns"][number]) {
    if (!(await ask(`Confirmar o retorno de ${r.quantity} un de “${r.materialName}” (${r.eventTitle || "evento"})? O item volta a ficar livre.`))) return;
    setBusy(r.reservationId);
    try {
      await api.returnReservation(r.reservationId);
      toast("Retorno confirmado.");
      load();
      onChanged?.();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  const total = pendingCount(data);
  const more = (key: string, n: number) =>
    n > LIMIT && !expanded[key] ? (
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded((e) => ({ ...e, [key]: true }))}>
        Ver mais {n - LIMIT}
      </button>
    ) : null;
  const cut = <T,>(key: string, list: T[]) => (expanded[key] ? list : list.slice(0, LIMIT));
  const days = (d: number | null) => (d === null ? "nunca vistoriado" : `última vistoria há ${d} dia${d === 1 ? "" : "s"}`);

  return (
    <Modal title="Pendências" subtitle="O que está esperando ação, num lugar só" onClose={onClose} wide>
      <div className="pending">
        {error && <ErrorState message={error} onRetry={load} title="Não foi possível carregar as pendências" />}
        {!data && !error && <p className="muted">Carregando…</p>}
        {data && total === 0 && data.upcoming.length === 0 && (
          <p className="pending-ok">
            <CheckCircle2 size={20} aria-hidden /> Tudo em dia. Nenhuma pendência no momento.
          </p>
        )}

        {data && data.returns.length > 0 && (
          <section className="pending-sec">
            <h3>
              <Undo2 size={16} aria-hidden /> Retornos de material atrasados <span className="pending-n">{data.returns.length}</span>
            </h3>
            <ul>
              {cut("returns", data.returns).map((r) => (
                <li key={r.reservationId} className="pending-row">
                  <Thumb src={matSrc(r)} icon={matIcon} />
                  <div className="pending-text">
                    <b>
                      {r.quantity}× {r.materialName}
                    </b>
                    <small>
                      {r.eventTitle || "Evento"} · devia voltar em {brDate(r.endDate)} ({r.daysLate} dia{r.daysLate === 1 ? "" : "s"} de atraso)
                    </small>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy === r.reservationId} onClick={() => confirmReturn(r)}>
                    Confirmar retorno
                  </button>
                </li>
              ))}
            </ul>
            {more("returns", data.returns.length)}
          </section>
        )}

        {data && data.lowStock.length > 0 && (
          <section className="pending-sec">
            <h3>
              <AlertTriangle size={16} aria-hidden /> Estoque baixo e esgotados <span className="pending-n">{data.lowStock.length}</span>
            </h3>
            <ul>
              {cut("low", data.lowStock).map((m) => {
                const isOut = m.quantity === 0;
                return (
                  <li key={m.id} className="pending-row">
                    <Thumb src={matSrc(m)} icon={matIcon} />
                    <div className="pending-text">
                      <b className="pending-title-row">
                        <span>{m.name}</span>
                        <span className={`pending-tag ${isOut ? "is-empty" : "is-low"}`}>
                          {isOut ? "Esgotado (0)" : "Baixo estoque"}
                        </span>
                      </b>
                      <small>
                        {sectionByKey(m.section).label} ·{" "}
                        {isOut ? "sem unidades disponíveis" : `${m.quantity} un${m.limit !== null ? ` (limite ${m.limit})` : ""}`}
                      </small>
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(`/${sectionByKey(m.section).slug}/${m.id}`)}>
                      Abrir
                    </button>
                  </li>
                );
              })}
            </ul>
            {more("low", data.lowStock.length)}
          </section>
        )}

        {data && data.materialInspections.length + data.vehicleInspections.length > 0 && (
          <section className="pending-sec">
            <h3>
              <ClipboardCheck size={16} aria-hidden /> Vistorias atrasadas ou nunca feitas{" "}
              <span className="pending-n">{data.materialInspections.length + data.vehicleInspections.length}</span>
            </h3>
            <ul>
              {cut("vinsp", data.vehicleInspections).map((v) => (
                <li key={`v${v.id}`} className="pending-row">
                  <Thumb src={vehSrc(v)} icon={<Car size={20} aria-hidden />} />
                  <div className="pending-text">
                    <b>
                      {v.plate} — {v.model}
                    </b>
                    <small>Plotagens · Vistoria +{v.overdueDays ?? 30}d · {days(v.days)}</small>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(`/veiculos/${v.id}`)}>
                    Abrir
                  </button>
                </li>
              ))}
              {cut("minsp", data.materialInspections).map((m) => (
                <li key={`m${m.id}`} className="pending-row">
                  <Thumb src={matSrc(m)} icon={matIcon} />
                  <div className="pending-text">
                    <b>{m.name}</b>
                    <small>
                      {sectionByKey(m.section).label} · Vistoria +{m.overdueDays ?? 30}d · {days(m.days)}
                    </small>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(`/${sectionByKey(m.section).slug}/${m.id}`)}>
                    Abrir
                  </button>
                </li>
              ))}
            </ul>
            {more("vinsp", data.vehicleInspections.length)}
            {more("minsp", data.materialInspections.length)}
          </section>
        )}

        {data && data.upcoming.length > 0 && (
          <section className="pending-sec">
            <h3>
              <PackageMinus size={16} aria-hidden /> Saídas de material nos próximos 7 dias <span className="pending-n is-info">{data.upcoming.length}</span>
            </h3>
            <ul>
              {data.upcoming.map((r) => (
                <li key={r.reservationId} className="pending-row">
                  <Thumb src={matSrc(r)} icon={matIcon} />
                  <div className="pending-text">
                    <b>
                      {r.quantity}× {r.materialName}
                    </b>
                    <small>
                      <CalendarClock size={12} aria-hidden /> {r.eventTitle || "Evento"} · {brDate(r.startDate)}
                      {r.endDate !== r.startDate ? ` a ${brDate(r.endDate)}` : ""}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
