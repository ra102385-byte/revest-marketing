ALTER TABLE "fleet_vehicle_state" ADD COLUMN IF NOT EXISTS "hidden_in_fleet" boolean DEFAULT false NOT NULL;
