CREATE TABLE "notification_settings" (
	"id" integer PRIMARY KEY,
	"whatsapp_enabled" boolean DEFAULT false NOT NULL,
	"whatsapp_phone_number_id" text DEFAULT '' NOT NULL,
	"whatsapp_template_name" text DEFAULT '' NOT NULL,
	"whatsapp_access_token" text DEFAULT '' NOT NULL,
	"whatsapp_recipients" jsonb DEFAULT '[]' NOT NULL,
	"email_enabled" boolean DEFAULT false NOT NULL,
	"email_provider" text DEFAULT 'resend' NOT NULL,
	"email_from" text DEFAULT '' NOT NULL,
	"email_api_key" text DEFAULT '' NOT NULL,
	"smtp_host" text DEFAULT '' NOT NULL,
	"smtp_port" integer DEFAULT 587 NOT NULL,
	"smtp_secure" boolean DEFAULT false NOT NULL,
	"smtp_user" text DEFAULT '' NOT NULL,
	"smtp_pass" text DEFAULT '' NOT NULL,
	"email_recipients" jsonb DEFAULT '[]' NOT NULL,
	"enabled_sections" jsonb DEFAULT '{"includeEvents":true,"includeEventMaterials":true,"includeLowStock":true,"includePendingReturns":true,"includeOverdueInspections":true}' NOT NULL,
	"enabled_categories" jsonb DEFAULT '["brindes","comunicacao_visual","consumiveis","estruturas","ferramentas","materiais","plotagens"]' NOT NULL,
	"schedule_day" integer DEFAULT 1 NOT NULL,
	"schedule_hour" integer DEFAULT 8 NOT NULL,
	"last_sent_at" timestamp,
	"last_email_sent_at" timestamp,
	"last_whatsapp_count" integer DEFAULT 0 NOT NULL,
	"last_email_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_preferences" (
	"id" serial PRIMARY KEY,
	"user_id" integer NOT NULL UNIQUE,
	"theme" text DEFAULT 'gradient' NOT NULL,
	"tabs_layout" text DEFAULT 'extended' NOT NULL,
	"item_size" text DEFAULT 'large' NOT NULL,
	"auto_fill_name" boolean DEFAULT true NOT NULL,
	"calendar_hidden_types" jsonb DEFAULT '[]' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'editor' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
-- Dados: o usuário administrativo inicial/principal (menor id; normalmente "admin") continua administrador.
-- Os demais usuários já cadastrados ficam como "editor" (padrão da coluna).
UPDATE "users" SET "role" = 'admin' WHERE "id" = (SELECT MIN("id") FROM "users");
--> statement-breakpoint
-- Linha única (id = 1) da configuração global de notificações.
INSERT INTO "notification_settings" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;
