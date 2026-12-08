CREATE TABLE "inspections" (
	"id" serial PRIMARY KEY,
	"vehicle_id" integer NOT NULL,
	"condition" text NOT NULL,
	"inspector" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"inspected_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"id" serial PRIMARY KEY,
	"inspection_id" integer NOT NULL,
	"blob_key" text NOT NULL,
	"angle" text DEFAULT 'outro' NOT NULL,
	"content_type" text DEFAULT 'image/jpeg' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" serial PRIMARY KEY,
	"plate" text NOT NULL UNIQUE,
	"model" text NOT NULL,
	"unit" text DEFAULT '' NOT NULL,
	"driver" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "inspections_vehicle_idx" ON "inspections" ("vehicle_id");--> statement-breakpoint
CREATE INDEX "photos_inspection_idx" ON "photos" ("inspection_id");--> statement-breakpoint
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_vehicle_id_vehicles_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_inspection_id_inspections_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE;