ALTER TABLE "audit_log" ADD COLUMN "entity_id" integer;--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" ("entity","entity_id");