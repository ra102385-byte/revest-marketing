import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText, q } from "./api";
import type { Driver, Vehicle } from "./types";

export const POLL_MS = 8000;

/** Carrega e repete a cada POLL_MS enquanto a aba está visível. Respostas antigas são descartadas. */
export function usePoll<T>(load: () => Promise<T>, initial: T) {
  const [state, setState] = useState({ data: initial, loading: true, error: "", load });
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const id = ++seq.current;
    try {
      const data = await load();
      if (id === seq.current) setState({ data, loading: false, error: "", load });
    } catch (e) {
      if (id === seq.current) setState((s) => ({ data: s.load === load ? s.data : initial, loading: false, error: errorText(e), load }));
    }
  }, [load]);

  useEffect(() => {
    reload();
    const wake = () => { if (document.visibilityState === "visible") reload(); };
    const timer = setInterval(wake, POLL_MS);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      seq.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [reload]);

  // Ao trocar de unidade, nunca mostra os dados da anterior.
  const stale = state.load !== load;
  return { data: stale ? initial : state.data, loading: stale || state.loading, error: stale ? "" : state.error, reload };
}

type Data = { units: string[]; vehicles: Vehicle[]; drivers: Driver[] };
const empty: Data = { units: [], vehicles: [], drivers: [] };

export function useFleet(unit: string | null) {
  const load = useCallback(async (): Promise<Data> => {
    const units = await api<string[]>("/api/fleet/units");
    if (unit === null) return { ...empty, units };
    const [vehicles, drivers] = await Promise.all([
      api<Vehicle[]>(`/api/fleet/vehicles?${q({ unit })}`),
      api<Driver[]>(`/api/fleet/drivers?${q({ unit })}`),
    ]);
    return { units, vehicles, drivers };
  }, [unit]);
  const { data, loading, error, reload } = usePoll(load, empty);
  return { ...data, loading, error, reload };
}
export type Fleet = ReturnType<typeof useFleet>;
