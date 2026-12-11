import type { Activity } from "./api";

export const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayYmd = () => ymd(new Date());
export const fromYmd = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const brDate = (iso: string) => iso.split("-").reverse().join("/");

export const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** 6 semanas (42 dias) começando no domingo, como no calendário atual. */
export function monthGrid(year: number, month: number): string[] {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, i) => ymd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
}

/** Opções de repetição, na ordem em que aparecem no formulário. */
export const RECURRENCE_OPTIONS: { value: Activity["recurrence"]; label: string }[] = [
  { value: "none", label: "Não repete" },
  { value: "daily", label: "Todo dia" },
  { value: "weekdays", label: "Dias úteis (seg–sex)" },
  { value: "weekly", label: "Toda semana" },
  { value: "biweekly", label: "A cada 2 semanas" },
  { value: "monthly", label: "Todo mês" },
  { value: "yearly", label: "Todo ano" },
];

/** Dias corridos desde 01/01/1970 (em UTC, sem problema de horário de verão). */
const dayNumber = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};

/** Soma `n` dias a uma data AAAA-MM-DD. */
export function shiftDay(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** Quantos dias de `a` até `b` (AAAA-MM-DD). */
export const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);

/**
 * A atividade acontece neste dia? Anuais repetem por dia/mês; as demais repetições contam a partir da
 * primeira data até "repetir até" (se houver). Todo mês em dia que não existe (ex.: 31) cai no último dia do mês.
 */
export function occursOn(a: Activity, day: string) {
  if (a.recurrence === "yearly") return a.date.slice(5) === day.slice(5);
  if (!a.recurrence || a.recurrence === "none") return a.date <= day && day <= (a.endDate ?? a.date);
  if (day < a.date || (a.repeatUntil && day > a.repeatUntil)) return false;
  const diff = dayNumber(day) - dayNumber(a.date);
  switch (a.recurrence) {
    case "daily":
      return true;
    case "weekdays": {
      const dow = (dayNumber(day) + 4) % 7; // 01/01/1970 foi quinta-feira; 0 = domingo
      return dow >= 1 && dow <= 5;
    }
    case "weekly":
      return diff % 7 === 0;
    case "biweekly":
      return diff % 14 === 0;
    case "monthly": {
      const [y, m, d] = day.split("-").map(Number);
      const anchorDay = Number(a.date.slice(8));
      return d === Math.min(anchorDay, new Date(y, m, 0).getDate());
    }
    default:
      return false;
  }
}

export const isDone = (a: Activity, day: string) => a.doneDates.includes(day);

export const PALETTE = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#06b6d4", "#f97316", "#84cc16", "#64748b"];
