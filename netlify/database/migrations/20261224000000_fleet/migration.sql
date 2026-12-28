CREATE TABLE "fleet_drivers" (
	"id" serial PRIMARY KEY,
	"unit" text DEFAULT '' NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fleet_trips" (
	"id" serial PRIMARY KEY,
	"vehicle_id" integer NOT NULL,
	"unit" text NOT NULL,
	"driver_name" text NOT NULL,
	"destination" text NOT NULL,
	"started_at" timestamp NOT NULL,
	"start_km" integer NOT NULL,
	"ended_at" timestamp,
	"end_km" integer,
	"km_driven" integer,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "fleet_trips_km_check" CHECK (start_km >= 0 AND (end_km IS NULL OR end_km >= start_km)),
	CONSTRAINT "fleet_trips_time_check" CHECK (ended_at IS NULL OR ended_at >= started_at)
);
--> statement-breakpoint
CREATE TABLE "fleet_vehicle_state" (
	"vehicle_id" integer PRIMARY KEY,
	"current_km" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'available' NOT NULL,
	"active_trip_id" integer,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "fleet_trips_one_open_idx" ON "fleet_trips" ("vehicle_id") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "fleet_trips_unit_started_idx" ON "fleet_trips" ("unit","started_at");--> statement-breakpoint
ALTER TABLE "fleet_trips" ADD CONSTRAINT "fleet_trips_vehicle_id_vehicles_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "fleet_vehicle_state" ADD CONSTRAINT "fleet_vehicle_state_vehicle_id_vehicles_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE;