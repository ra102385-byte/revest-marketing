CREATE TABLE "material_photos" (
	"id" serial PRIMARY KEY,
	"material_id" integer NOT NULL,
	"blob_key" text NOT NULL,
	"content_type" text DEFAULT 'image/jpeg' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "materials" (
	"id" serial PRIMARY KEY,
	"name" text NOT NULL,
	"category" text DEFAULT 'outro' NOT NULL,
	"condition" text DEFAULT 'bom' NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "material_photos_material_idx" ON "material_photos" ("material_id");--> statement-breakpoint
ALTER TABLE "material_photos" ADD CONSTRAINT "material_photos_material_id_materials_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE CASCADE;