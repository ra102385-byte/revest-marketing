ALTER TABLE "materials" ADD COLUMN "low_stock_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "materials" ADD COLUMN "low_stock_limit" integer;
--> statement-breakpoint
-- Reservas passam a valer só nas datas do evento (sem descontar o saldo do item inteiro).
-- As reservas abertas antigas já tinham descontado o saldo: devolve essas unidades ao saldo físico e registra no histórico.
UPDATE "materials" m SET "quantity" = m."quantity" + s."q", "updated_at" = now() FROM (SELECT "material_id", SUM("quantity")::int AS "q" FROM "material_reservations" WHERE "status" = 'reservado' GROUP BY "material_id") s WHERE m."id" = s."material_id";
--> statement-breakpoint
INSERT INTO "stock_movements" ("material_id", "type", "quantity", "balance_after", "person", "notes", "source")
SELECT r."material_id", 'entrada', r."quantity",
  (m."quantity" - t."q") + SUM(r."quantity") OVER (PARTITION BY r."material_id" ORDER BY r."id"),
  'Sistema',
  'Ajuste — reserva agora vale só nas datas do evento: ' || r."event_title" || ' (' || r."start_date" || ' a ' || r."end_date" || ')',
  'app'
FROM "material_reservations" r
JOIN "materials" m ON m."id" = r."material_id"
JOIN (SELECT "material_id", SUM("quantity")::int AS "q" FROM "material_reservations" WHERE "status" = 'reservado' GROUP BY "material_id") t ON t."material_id" = r."material_id"
WHERE r."status" = 'reservado';
