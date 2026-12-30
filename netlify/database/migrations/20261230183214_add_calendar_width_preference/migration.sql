ALTER TABLE "user_preferences" ADD COLUMN IF NOT EXISTS "calendar_width" text DEFAULT 'full' NOT NULL;
