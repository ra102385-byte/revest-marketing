import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorText, isAbortError, q } from "./api";
import type { Driver, Vehicle } from "./types";

export const POLL_MS = 90_000;
const SNAPSHOT_PREFIX = "frota:snapshot:";
const UNITS_SNAPSHOT_KEY = "frota:snapshot-units";
const BUSINESS_WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

/** Retorna true apenas durante o expediente da loja (segunda a sexta, 08h–18h BRT). */
function isBusinessHoursBr(): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      weekday: "short",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const wd = parts.find((p) => p.type === "weekday")?.value ?? "";
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? -1) % 24;
    return BUSINESS_WEEKDAYS.has(wd) && hour >= 8 && hour <= 18;
  } catch {
    return true;
  }
}

/** Monitora o status de conectividade do navegador (online/offline). */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  return online;
}

/**
 * Carrega e repete a cada POLL_MS enquanto a aba estiver visível e o navegador online.
 * Cancela requisições antigas via AbortSignal ao recarregar ou desmontar.
 */
export function usePoll<T>(
  load: (signal: AbortSignal) => Promise<T>,
  initial: T,
  enabled = true,
  poll = true,
) {
  const [state, setState] = useState({ data: initial, loading: true, error: "", load });
  const seq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const online = useOnlineStatus();

  const reload = useCallback(async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const id = ++seq.current;

    try {
      const data = await load(ac.signal);
      if (id === seq.current && !ac.signal.aborted) {
        setState({ data, loading: false, error: "", load });
      }
    } catch (e) {
      if (ac.signal.aborted && isAbortError(e)) return;
      if (id === seq.current) {
        setState((s) => ({
          data: s.load === load ? s.data : initial,
          loading: false,
          error: errorText(e),
          load,
        }));
      }
    }
  }, [load, initial]);

  useEffect(() => {
    if (!enabled) {
      abortRef.current?.abort();
      return;
    }
    if (!online) {
      abortRef.current?.abort();
      setState((s) => ({ ...s, loading: false }));
      return;
    }

    reload();
    const wake = () => {
      if (document.visibilityState === "visible" && navigator.onLine) reload();
    };
    const timer = poll
      ? setInterval(() => {
          if (isBusinessHoursBr()) wake();
        }, POLL_MS)
      : null;
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      seq.current++;
      abortRef.current?.abort();
      if (timer !== null) clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [reload, enabled, poll, online]);

  // Ao trocar de unidade/filtro, nunca mostra os dados da consulta anterior.
  const stale = state.load !== load;
  return {
    data: stale ? initial : state.data,
    loading: stale ? enabled && online : state.loading,
    error: stale ? "" : state.error,
    online,
    reload,
  };
}

type UnitSnapshot = { vehicles: Vehicle[]; drivers: Driver[]; updatedAt: number };
const emptyVehicles: Vehicle[] = [];

function saveUnitsSnapshot(units: string[]) {
  try {
    localStorage.setItem(UNITS_SNAPSHOT_KEY, JSON.stringify(units));
  } catch {
    /* armazenamento bloqueado ou cheio */
  }
}

function readUnitsSnapshot(): string[] {
  try {
    const raw = localStorage.getItem(UNITS_SNAPSHOT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === "string") : [];
  } catch {
    return [];
  }
}

function saveUnitSnapshot(unit: string, vehicles: Vehicle[], drivers: Driver[]) {
  try {
    const payload: UnitSnapshot = { vehicles, drivers, updatedAt: Date.now() };
    localStorage.setItem(`${SNAPSHOT_PREFIX}${unit}`, JSON.stringify(payload));
  } catch {
    /* armazenamento bloqueado ou cheio */
  }
}

function readUnitSnapshot(unit: string): UnitSnapshot | null {
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_PREFIX}${unit}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UnitSnapshot>;
    if (!Array.isArray(parsed.vehicles) || !Array.isArray(parsed.drivers)) return null;
    return {
      vehicles: parsed.vehicles,
      drivers: parsed.drivers,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function useFleet(unit: string | null, enabled = true, includeHidden = false) {
  const [unitsState, setUnitsState] = useState<string[]>([]);
  const [driversState, setDriversState] = useState<{ unit: string | null; list: Driver[] }>({ unit: null, list: [] });
  const driversAbortRef = useRef<AbortController | null>(null);
  const unitsAbortRef = useRef<AbortController | null>(null);

  const loadUnits = useCallback(async () => {
    unitsAbortRef.current?.abort();
    const ac = new AbortController();
    unitsAbortRef.current = ac;
    try {
      const list = await api<string[]>("/api/fleet/units", "GET", undefined, ac.signal);
      if (!ac.signal.aborted) {
        setUnitsState(list);
        saveUnitsSnapshot(list);
      }
    } catch {
      /* contingência via snapshot em localStorage */
    }
  }, []);

  const loadDrivers = useCallback(async (targetUnit: string) => {
    driversAbortRef.current?.abort();
    const ac = new AbortController();
    driversAbortRef.current = ac;
    try {
      const list = await api<Driver[]>(`/api/fleet/drivers?${q({ unit: targetUnit })}`, "GET", undefined, ac.signal);
      if (!ac.signal.aborted) {
        setDriversState({ unit: targetUnit, list });
      }
    } catch {
      /* contingência via snapshot em localStorage */
    }
  }, []);

  // Busca unidades apenas ao montar/habilitar (fora do polling recorrente).
  useEffect(() => {
    if (!enabled) return;
    loadUnits();
    return () => unitsAbortRef.current?.abort();
  }, [enabled, loadUnits]);

  // Busca motoristas apenas ao montar ou trocar de unidade (fora do polling recorrente).
  useEffect(() => {
    if (!enabled || unit === null) {
      setDriversState({ unit: null, list: [] });
      return;
    }
    loadDrivers(unit);
    return () => driversAbortRef.current?.abort();
  }, [enabled, unit, loadDrivers]);

  const loadVehicles = useCallback(async (signal: AbortSignal): Promise<Vehicle[]> => {
    if (unit === null) return emptyVehicles;
    const vehicleParams: Record<string, string> = { unit };
    if (includeHidden) vehicleParams.includeHidden = "1";
    return api<Vehicle[]>(`/api/fleet/vehicles?${q(vehicleParams)}`, "GET", undefined, signal);
  }, [unit, includeHidden]);

  const { data: liveVehicles, loading, error, online, reload: reloadVehicles } = usePoll(loadVehicles, emptyVehicles, enabled);
  const liveDrivers = driversState.unit === unit ? driversState.list : [];

  useEffect(() => {
    if (unit !== null && online && !error && !loading) {
      saveUnitSnapshot(unit, liveVehicles, liveDrivers);
    }
  }, [unit, online, error, loading, liveVehicles, liveDrivers]);

  const reload = useCallback(async () => {
    await Promise.all([
      reloadVehicles(),
      loadUnits(),
      unit !== null ? loadDrivers(unit) : Promise.resolve(),
    ]);
  }, [reloadVehicles, loadUnits, loadDrivers, unit]);

  // Leitura de contingência em localStorage quando offline ou quando a carga inicial falhar.
  const fallback = useMemo(() => {
    const hasLiveData = liveVehicles.length > 0 || liveDrivers.length > 0 || unitsState.length > 0;
    if (online && !error && hasLiveData) return null;
    if (unit === null) {
      const cachedUnits = readUnitsSnapshot();
      return cachedUnits.length ? { units: cachedUnits, vehicles: [], drivers: [], updatedAt: null as number | null } : null;
    }
    const snap = readUnitSnapshot(unit);
    if (!snap) return null;
    // Garante que veículos ocultos nunca reapareçam sem sinal para usuários comuns.
    const vehicles = includeHidden ? snap.vehicles : snap.vehicles.filter((v) => !v.hiddenInFleet);
    return {
      units: readUnitsSnapshot(),
      vehicles,
      drivers: snap.drivers,
      updatedAt: snap.updatedAt,
    };
  }, [liveVehicles.length, liveDrivers.length, unitsState.length, online, error, unit, includeHidden]);

  const useFallback = Boolean(fallback) && (!online || (Boolean(error) && liveVehicles.length === 0));
  const units = useFallback && fallback!.units.length ? fallback!.units : unitsState;
  const vehicles = useFallback ? fallback!.vehicles : liveVehicles;
  const drivers = useFallback ? fallback!.drivers : liveDrivers;

  return {
    units,
    vehicles,
    drivers,
    loading,
    error,
    online,
    fromCache: useFallback,
    cachedAt: useFallback ? fallback?.updatedAt ?? null : null,
    reload,
  };
}
export type Fleet = ReturnType<typeof useFleet>;
