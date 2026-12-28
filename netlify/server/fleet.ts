import type { Context, Hono } from "hono";
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { auditLog, fleetDrivers, fleetTrips, fleetVehicleState, vehicles } from "../../db/schema.ts";
import { requireAdmin, str, type Env } from "./auth.ts";

/**
 * Controle de Frota. Cada gravação que mexe em viagem + veículo é UM único comando SQL (CTE): é atômica
 * sem depender de transação interativa, que o driver HTTP do Netlify DB não oferece.
 */

const MAX_KM = 9_999_999;
const TZ = "America/Sao_Paulo";

const toId = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2_147_483_647 ? n : null;
};
const toKm = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_KM ? v : null);
/** ISO -> ISO truncado no minuto (a tela só edita até o minuto). */
const toWhen = (v: unknown) => {
  const d = typeof v === "string" ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  d.setUTCSeconds(0, 0);
  return d.toISOString();
};
const rowsOf = (r: any): any[] => (Array.isArray(r) ? r : r?.rows ?? []);
const pgCode = (e: any): string => e?.code ?? e?.cause?.code ?? "";
const bodyOf = async (c: Context<Env>): Promise<Record<string, any>> => ((await c.req.json().catch(() => null)) ?? {}) as Record<string, any>;
const bad = (c: Context<Env>, error: string, status: 400 | 404 | 409 = 400) => c.json({ error }, status);

const fmt = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }) : "");

/** Grava no mesmo histórico dos veículos ("item-history"). Falha aqui não derruba a ação. */
async function audit(c: Context<Env>, action: string, vehicleId: number, changes: { field: string; from: string; to: string }[]) {
  try {
    const user = c.get("user");
    const [v] = await db.select({ plate: vehicles.plate, model: vehicles.model }).from(vehicles).where(eq(vehicles.id, vehicleId));
    await db.insert(auditLog).values({
      userId: user?.id ?? null,
      userName: user?.name ?? "Frota (sem login)",
      action,
      entity: "veiculo",
      entityId: vehicleId,
      entityName: v ? `${v.plate} — ${v.model}` : "",
      changes,
    });
  } catch (e) {
    console.error("audit(frota)", e);
  }
}

/** Filtros comuns do histórico e da exportação. Datas AAAA-MM-DD no horário de Brasília. */
function tripFilters(c: Context<Env>) {
  const where: SQL[] = [];
  const unit = c.req.query("unit");
  if (unit !== undefined) where.push(eq(fleetTrips.unit, unit));
  const day = (name: string) => {
    const v = c.req.query(name) ?? "";
    const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00-03:00`) : null;
    return d && !Number.isNaN(d.getTime()) ? d : null;
  };
  const from = day("from");
  const to = day("to");
  if (from) where.push(gte(fleetTrips.startedAt, from));
  if (to) where.push(lt(fleetTrips.startedAt, new Date(to.getTime() + 86_400_000)));
  return where.length ? and(...where) : undefined;
}

export function fleetRoutes(app: Hono<Env>) {
  /* ---------- Leitura (pública) ---------- */

  app.get("/fleet/units", async (c) => {
    const rows = await db.selectDistinct({ unit: vehicles.unit }).from(vehicles);
    return c.json(rows.map((r) => r.unit).sort((a, b) => a.localeCompare(b, "pt-BR")));
  });

  // Só o necessário para o painel: nada de observações ou fotos do cadastro.
  app.get("/fleet/vehicles", async (c) => {
    const unit = c.req.query("unit");
    const list = await db
      .select({ id: vehicles.id, plate: vehicles.plate, model: vehicles.model, unit: vehicles.unit, currentKm: fleetVehicleState.currentKm })
      .from(vehicles)
      .leftJoin(fleetVehicleState, eq(fleetVehicleState.vehicleId, vehicles.id))
      .where(unit === undefined ? undefined : eq(vehicles.unit, unit))
      .orderBy(vehicles.model, vehicles.plate);
    const open = list.length
      ? await db.select().from(fleetTrips).where(and(eq(fleetTrips.status, "open"), inArray(fleetTrips.vehicleId, list.map((v) => v.id))))
      : [];
    const byVehicle = new Map(open.map((t) => [t.vehicleId, t]));
    return c.json(
      list.map((v) => ({ ...v, currentKm: v.currentKm ?? 0, status: byVehicle.has(v.id) ? "in_use" : "available", activeTrip: byVehicle.get(v.id) ?? null })),
    );
  });

  app.get("/fleet/drivers", async (c) => {
    const unit = c.req.query("unit");
    return c.json(
      await db
        .select({ id: fleetDrivers.id, unit: fleetDrivers.unit, name: fleetDrivers.name, active: fleetDrivers.active })
        .from(fleetDrivers)
        .where(unit === undefined ? undefined : eq(fleetDrivers.unit, unit))
        .orderBy(asc(fleetDrivers.name)),
    );
  });

  app.get("/fleet/trips", async (c) => {
    const rows = await db
      .select({ trip: fleetTrips, plate: vehicles.plate, model: vehicles.model })
      .from(fleetTrips)
      .innerJoin(vehicles, eq(vehicles.id, fleetTrips.vehicleId))
      .where(tripFilters(c))
      .orderBy(desc(fleetTrips.startedAt), desc(fleetTrips.id))
      .limit(500);
    return c.json(rows.map((r) => ({ ...r.trip, plate: r.plate, model: r.model })));
  });

  /* ---------- Operação diária (pública) ---------- */

  app.post("/fleet/checkout", async (c) => {
    const b = await bodyOf(c);
    const vehicleId = toId(b.vehicleId);
    const driver = str(b.driverName, 120);
    const destination = str(b.destination, 200);
    const startKm = toKm(b.startKm);
    const startedAt = toWhen(b.startedAt);
    if (!vehicleId) return bad(c, "Escolha o veículo.");
    if (!driver) return bad(c, "Informe o motorista ou responsável.");
    if (!destination) return bad(c, "Informe o destino ou cliente da visita.");
    if (startKm === null) return bad(c, "Informe o KM inicial (número inteiro).");
    if (!startedAt) return bad(c, "Informe o horário de saída.");
    try {
      const [row] = rowsOf(
        await db.execute(sql`
          WITH t AS (
            INSERT INTO fleet_trips (vehicle_id, unit, driver_name, destination, started_at, start_km)
            SELECT v.id, v.unit, ${driver}::text, ${destination}::text, ${startedAt}::timestamp, ${startKm}::int
            FROM vehicles v WHERE v.id = ${vehicleId}::int
            RETURNING id, vehicle_id, start_km
          ), s AS (
            INSERT INTO fleet_vehicle_state (vehicle_id, current_km, status, active_trip_id, updated_at)
            SELECT vehicle_id, start_km, 'in_use', id, now() FROM t
            ON CONFLICT (vehicle_id) DO UPDATE SET status = 'in_use', active_trip_id = excluded.active_trip_id, updated_at = now()
          )
          SELECT id FROM t`),
      );
      if (!row) return bad(c, "Veículo não encontrado.", 404);
      return c.json({ id: Number(row.id) }, 201);
    } catch (e) {
      if (pgCode(e) === "23505") return bad(c, "Este veículo já foi retirado por outra pessoa.", 409);
      throw e;
    }
  });

  app.post("/fleet/checkin", async (c) => {
    const b = await bodyOf(c);
    const tripId = toId(b.tripId);
    const endKm = toKm(b.endKm);
    const endedAt = toWhen(b.endedAt);
    if (!tripId) return bad(c, "Viagem não encontrada.", 404);
    if (endKm === null) return bad(c, "Informe o KM final (número inteiro).");
    if (!endedAt) return bad(c, "Informe o horário de devolução.");
    const [trip] = await db.select().from(fleetTrips).where(eq(fleetTrips.id, tripId));
    if (!trip) return bad(c, "Viagem não encontrada.", 404);
    if (trip.status !== "open") return bad(c, "Este veículo já foi devolvido.", 409);
    if (endKm < trip.startKm) return bad(c, `O KM final deve ser igual ou maior que ${trip.startKm}.`);
    if (new Date(endedAt) < trip.startedAt) return bad(c, "A devolução não pode ser anterior à retirada.");
    const [row] = rowsOf(
      await db.execute(sql`
        WITH t AS (
          UPDATE fleet_trips SET end_km = ${endKm}::int, ended_at = ${endedAt}::timestamp,
            km_driven = ${endKm}::int - start_km, status = 'closed', updated_at = now()
          WHERE id = ${tripId}::int AND status = 'open' AND start_km <= ${endKm}::int AND started_at <= ${endedAt}::timestamp
          RETURNING id, vehicle_id, end_km, km_driven
        ), s AS (
          UPDATE fleet_vehicle_state st SET status = 'available', active_trip_id = NULL, current_km = t.end_km, updated_at = now()
          FROM t WHERE st.vehicle_id = t.vehicle_id
        )
        SELECT id, km_driven FROM t`),
    );
    if (!row) return bad(c, "A viagem mudou enquanto você preenchia. Confira e tente de novo.", 409);
    return c.json({ id: tripId, kmDriven: Number(row.km_driven) });
  });

  app.patch("/fleet/trips/:id", async (c) => {
    const id = toId(c.req.param("id"));
    if (!id) return bad(c, "Viagem não encontrada.", 404);
    const [before] = await db.select().from(fleetTrips).where(eq(fleetTrips.id, id));
    if (!before) return bad(c, "Viagem não encontrada.", 404);
    const b = await bodyOf(c);

    // Só os campos enviados mudam (os demais ficam como estiverem no banco).
    const driver = b.driverName === undefined ? null : str(b.driverName, 120);
    const destination = b.destination === undefined ? null : str(b.destination, 200);
    const startKm = b.startKm === undefined ? null : toKm(b.startKm);
    const endKm = b.endKm === undefined ? null : toKm(b.endKm);
    const startedAt = b.startedAt === undefined ? null : toWhen(b.startedAt);
    const endedAt = b.endedAt === undefined ? null : toWhen(b.endedAt);
    if (driver === "") return bad(c, "Informe o motorista ou responsável.");
    if (destination === "") return bad(c, "Informe o destino ou cliente da visita.");
    if ((b.startKm !== undefined && startKm === null) || (b.endKm !== undefined && endKm === null)) return bad(c, "KM inválido (use um número inteiro).");
    if ((b.startedAt !== undefined && !startedAt) || (b.endedAt !== undefined && !endedAt)) return bad(c, "Horário inválido.");
    if (before.status === "open" && (endKm !== null || endedAt !== null)) return bad(c, "Use a devolução para informar KM e horário finais.");

    const nextStartKm = startKm ?? before.startKm;
    const nextEndKm = endKm ?? before.endKm;
    const nextStart = startedAt ? new Date(startedAt) : before.startedAt;
    const nextEnd = endedAt ? new Date(endedAt) : before.endedAt;
    if (nextEndKm !== null && nextEndKm < nextStartKm) return bad(c, "O KM final não pode ser menor que o inicial.");
    if (nextEnd && nextEnd < nextStart) return bad(c, "A devolução não pode ser anterior à retirada.");

    const kmChanged = nextStartKm !== before.startKm || nextEndKm !== before.endKm;
    try {
      const [row] = rowsOf(
        await db.execute(sql`
          WITH t AS (
            UPDATE fleet_trips SET
              driver_name = coalesce(${driver}::text, driver_name),
              destination = coalesce(${destination}::text, destination),
              start_km = coalesce(${startKm}::int, start_km),
              end_km = coalesce(${endKm}::int, end_km),
              km_driven = coalesce(${endKm}::int, end_km) - coalesce(${startKm}::int, start_km),
              started_at = coalesce(${startedAt}::timestamp, started_at),
              ended_at = coalesce(${endedAt}::timestamp, ended_at),
              updated_at = now()
            WHERE id = ${id}::int AND status = ${before.status}::text
            RETURNING id, vehicle_id, start_km, end_km, started_at
          ), s AS (
            UPDATE fleet_vehicle_state st SET current_km = coalesce(t.end_km, t.start_km), updated_at = now()
            FROM t
            WHERE ${kmChanged}::boolean AND st.vehicle_id = t.vehicle_id AND NOT EXISTS (
              SELECT 1 FROM fleet_trips o
              WHERE o.vehicle_id = t.vehicle_id AND o.id <> t.id AND (o.started_at, o.id) > (t.started_at, t.id))
          )
          SELECT id FROM t`),
      );
      if (!row) return bad(c, "A viagem foi devolvida ou excluída por outra pessoa. Reabra e tente de novo.", 409);
    } catch (e) {
      if (pgCode(e) === "23514") return bad(c, "KM ou horário incompatível com a viagem. Reabra e confira.");
      throw e;
    }

    const changes = (
      [
        ["Motorista", before.driverName, driver ?? before.driverName],
        ["Destino", before.destination, destination ?? before.destination],
        ["KM inicial", String(before.startKm), String(nextStartKm)],
        ["KM final", String(before.endKm ?? ""), String(nextEndKm ?? "")],
        ["Saída", fmt(before.startedAt), fmt(nextStart)],
        ["Devolução", fmt(before.endedAt), fmt(nextEnd)],
      ] as const
    )
      .filter(([, from, to]) => from !== to)
      .map(([field, from, to]) => ({ field, from, to }));
    if (changes.length) await audit(c, "editou viagem", before.vehicleId, changes);
    return c.json({ id });
  });

  /* ---------- Somente Admin ---------- */

  app.delete("/fleet/trips/:id", requireAdmin, async (c) => {
    const id = toId(c.req.param("id"));
    if (!id) return bad(c, "Viagem não encontrada.", 404);
    const [before] = await db.select().from(fleetTrips).where(eq(fleetTrips.id, id));
    if (!before) return bad(c, "Viagem não encontrada.", 404);
    await db.execute(sql`
      WITH t AS (DELETE FROM fleet_trips WHERE id = ${id}::int RETURNING id)
      UPDATE fleet_vehicle_state st SET status = 'available', active_trip_id = NULL, updated_at = now()
      FROM t WHERE st.active_trip_id = t.id`);
    await audit(c, "excluiu viagem", before.vehicleId, [
      { field: "Viagem", from: `${before.driverName}, para ${before.destination} (${fmt(before.startedAt)})`, to: "(excluída)" },
    ]);
    return c.json({ ok: true });
  });

  app.put("/fleet/vehicles/:id/km", requireAdmin, async (c) => {
    const id = toId(c.req.param("id"));
    const currentKm = toKm((await bodyOf(c)).currentKm);
    if (!id) return bad(c, "Veículo não encontrado.", 404);
    if (currentKm === null) return bad(c, "Informe o KM (número inteiro).");
    const [v] = await db.select({ id: vehicles.id }).from(vehicles).where(eq(vehicles.id, id));
    if (!v) return bad(c, "Veículo não encontrado.", 404);
    const [old] = await db.select({ km: fleetVehicleState.currentKm }).from(fleetVehicleState).where(eq(fleetVehicleState.vehicleId, id));
    await db
      .insert(fleetVehicleState)
      .values({ vehicleId: id, currentKm })
      .onConflictDoUpdate({ target: fleetVehicleState.vehicleId, set: { currentKm, updatedAt: new Date() } });
    if ((old?.km ?? 0) !== currentKm) await audit(c, "ajustou KM", id, [{ field: "KM atual", from: String(old?.km ?? 0), to: String(currentKm) }]);
    return c.json({ ok: true });
  });

  app.post("/fleet/drivers", requireAdmin, async (c) => {
    const b = await bodyOf(c);
    const name = str(b.name, 120);
    if (!name) return bad(c, "Informe o nome do motorista.");
    const [created] = await db.insert(fleetDrivers).values({ name, unit: str(b.unit, 120) }).returning();
    return c.json(created, 201);
  });

  app.patch("/fleet/drivers/:id", requireAdmin, async (c) => {
    const id = toId(c.req.param("id"));
    const b = await bodyOf(c);
    const set: Partial<typeof fleetDrivers.$inferInsert> = {};
    if (b.name !== undefined) set.name = str(b.name, 120);
    if (b.unit !== undefined) set.unit = str(b.unit, 120);
    if (typeof b.active === "boolean") set.active = b.active;
    if (!id) return bad(c, "Motorista não encontrado.", 404);
    if (set.name === "" || !Object.keys(set).length) return bad(c, "Nada válido para alterar.");
    const [updated] = await db.update(fleetDrivers).set(set).where(eq(fleetDrivers.id, id)).returning();
    return updated ? c.json(updated) : bad(c, "Motorista não encontrado.", 404);
  });

  app.delete("/fleet/drivers/:id", requireAdmin, async (c) => {
    const id = toId(c.req.param("id"));
    if (!id) return bad(c, "Motorista não encontrado.", 404);
    await db.delete(fleetDrivers).where(eq(fleetDrivers.id, id)); // as viagens guardam o nome em texto
    return c.json({ ok: true });
  });

  app.get("/fleet/export", requireAdmin, async (c) => {
    const rows = await db
      .select({ t: fleetTrips, plate: vehicles.plate, model: vehicles.model })
      .from(fleetTrips)
      .innerJoin(vehicles, eq(vehicles.id, fleetTrips.vehicleId))
      .where(tripFilters(c))
      .orderBy(desc(fleetTrips.startedAt), desc(fleetTrips.id));
    const cell = (x: unknown) => {
      let s = String(x ?? "");
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita fórmulas injetadas no Excel
      return `"${s.replace(/"/g, '""')}"`;
    };
    const head = ["Unidade", "Placa", "Modelo", "Motorista", "Destino", "Saída", "KM inicial", "Devolução", "KM final", "KM rodado", "Status"];
    const data = rows.map(({ t, plate, model }) => [
      t.unit, plate, model, t.driverName, t.destination, fmt(t.startedAt), t.startKm, fmt(t.endedAt), t.endKm, t.kmDriven, t.status === "open" ? "Aberta" : "Encerrada",
    ]);
    const csv = "\uFEFF" + [head, ...data].map((r) => r.map(cell).join(";")).join("\r\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="frota-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
