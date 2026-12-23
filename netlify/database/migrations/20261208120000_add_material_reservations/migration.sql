CREATE TABLE "material_reservations" (
	"id" serial PRIMARY KEY,
	"material_id" integer NOT NULL,
	"activity_id" integer,
	"event_title" text DEFAULT '' NOT NULL,
	"quantity" integer NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"status" text DEFAULT 'reservado' NOT NULL,
	"reserved_by" text DEFAULT '' NOT NULL,
	"returned_by" text DEFAULT '' NOT NULL,
	"returned_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "material_reservations_material_idx" ON "material_reservations" ("material_id");
--> statement-breakpoint
CREATE INDEX "material_reservations_activity_idx" ON "material_reservations" ("activity_id");
--> statement-breakpoint
ALTER TABLE "material_reservations" ADD CONSTRAINT "material_reservations_material_id_materials_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "material_reservations" ADD CONSTRAINT "material_reservations_activity_id_activities_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE SET NULL;
