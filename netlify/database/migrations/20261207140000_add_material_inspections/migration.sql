CREATE TABLE "material_inspections" (
	"id" serial PRIMARY KEY,
	"material_id" integer NOT NULL,
	"condition" text NOT NULL,
	"inspector" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"inspected_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "material_inspection_photos" (
	"id" serial PRIMARY KEY,
	"inspection_id" integer NOT NULL,
	"blob_key" text NOT NULL,
	"content_type" text DEFAULT 'image/jpeg' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "material_inspections_material_idx" ON "material_inspections" ("material_id");
--> statement-breakpoint
CREATE INDEX "material_inspection_photos_inspection_idx" ON "material_inspection_photos" ("inspection_id");
--> statement-breakpoint
ALTER TABLE "material_inspections" ADD CONSTRAINT "material_inspections_material_id_materials_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "material_inspection_photos" ADD CONSTRAINT "material_inspection_photos_inspection_id_material_inspections_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "material_inspections"("id") ON DELETE CASCADE;
