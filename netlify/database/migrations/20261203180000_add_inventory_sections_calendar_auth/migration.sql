ALTER TABLE "materials" ADD COLUMN "section" text DEFAULT 'materiais' NOT NULL;
--> statement-breakpoint
CREATE INDEX "materials_section_idx" ON "materials" ("section");
--> statement-breakpoint
-- Brindes saem da aba de materiais e ganham aba própria.
UPDATE "materials" SET "section" = 'brindes', "category" = 'outro' WHERE "category" = 'brinde';
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" serial PRIMARY KEY,
	"material_id" integer NOT NULL,
	"type" text NOT NULL,
	"quantity" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"person" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"source" text DEFAULT 'app' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "stock_movements_material_idx" ON "stock_movements" ("material_id");
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_material_id_materials_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY,
	"name" text NOT NULL,
	"username" text NOT NULL CONSTRAINT "users_username_key" UNIQUE,
	"password_hash" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activity_types" (
	"id" serial PRIMARY KEY,
	"name" text NOT NULL,
	"color" text DEFAULT '#3b82f6' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activities" (
	"id" serial PRIMARY KEY,
	"title" text NOT NULL,
	"type_id" integer NOT NULL,
	"date" text NOT NULL,
	"end_date" text,
	"recurrence" text DEFAULT 'none' NOT NULL,
	"stores" text[] DEFAULT '{}' NOT NULL,
	"responsibles" text[] DEFAULT '{}' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"done_dates" text[] DEFAULT '{}' NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "activities_date_idx" ON "activities" ("date");
--> statement-breakpoint
CREATE INDEX "activities_type_idx" ON "activities" ("type_id");
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_type_id_activity_types_id_fkey" FOREIGN KEY ("type_id") REFERENCES "activity_types"("id");
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY,
	"user_id" integer,
	"user_name" text NOT NULL,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_name" text DEFAULT '' NOT NULL,
	"changes" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "audit_log_created_idx" ON "audit_log" ("created_at");
--> statement-breakpoint
INSERT INTO "activity_types" ("name", "color") VALUES
	('Datas Importantes', '#06b6d4'),
	('Campanhas', '#ec4899'),
	('Reunião/visita externa', '#84cc16'),
	('Aniversários Cidades', '#c026d3'),
	('Eventos', '#f59e0b'),
	('Posts', '#3b82f6'),
	('Atividades', '#10b981');
