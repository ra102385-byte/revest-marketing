export const fmt = (iso: string | null) => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
export const toLocal = (iso?: string | null) => {
  const d = iso ? new Date(iso) : new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export const toIso = (local: string) => new Date(local).toISOString()
export const km = (n: number) => n.toLocaleString('pt-BR')

/** Formata o período de uma viagem; quando saída e volta são no mesmo dia, exibe a data uma única vez. */
export function fmtTripPeriod(startedAt: string, endedAt: string | null): string {
  const s = new Date(startedAt);
  if (Number.isNaN(s.getTime())) return "";
  const day = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  const time = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  if (!endedAt) return `Saída ${day(s)} · ${time(s)}`;

  const e = new Date(endedAt);
  if (Number.isNaN(e.getTime())) return `Saída ${day(s)} · ${time(s)}`;

  const sameDay =
    s.getFullYear() === e.getFullYear() &&
    s.getMonth() === e.getMonth() &&
    s.getDate() === e.getDate();

  return sameDay
    ? `${day(s)} · ${time(s)} → ${time(e)}`
    : `${day(s)} ${time(s)} → ${day(e)} ${time(e)}`;
}

/** Formata a faixa de quilometragem percorrida (ou KM inicial se a viagem estiver aberta). */
export function fmtTripKm(startKm: number, endKm: number | null): string {
  return endKm !== null ? `${km(startKm)} → ${km(endKm)} km` : `Inicial ${km(startKm)} km`;
}

/** Formata uma data ISO de forma curta para o card ("hoje", "ontem" ou "DD/MM"). */
export function shortDay(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(d)) / 86_400_000);
  if (diffDays === 0) return "hoje";
  if (diffDays === 1) return "ontem";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

const HOUR_MS = 3_600_000;

/** Retorna o tempo decorrido desde `iso` (ex.: "há 45 min", "há 2h 10min") e se passou de 12h. */
export function elapsedSince(iso: string): { text: string; overdue: boolean } {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime());
  const totalMin = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  const days = Math.floor(hours / 24);
  let text: string;
  if (days >= 1) {
    const remHours = hours % 24;
    text = remHours > 0 ? `há ${days}d ${remHours}h` : `há ${days}d`;
  } else if (hours >= 1) {
    text = mins > 0 ? `há ${hours}h ${mins}min` : `há ${hours}h`;
  } else {
    text = totalMin <= 1 ? "agora mesmo" : `há ${totalMin} min`;
  }
  return { text, overdue: diffMs > 12 * HOUR_MS };
}
