CREATE TYPE "PrivacyVisibility" AS ENUM ('EVERYONE', 'CONTACTS', 'NOBODY');
CREATE TABLE "user_privacy_settings" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "last_seen_visibility" "PrivacyVisibility" NOT NULL DEFAULT 'CONTACTS',
  "profile_visibility" "PrivacyVisibility" NOT NULL DEFAULT 'EVERYONE',
  "about_visibility" "PrivacyVisibility" NOT NULL DEFAULT 'CONTACTS',
  "read_receipts" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "user_privacy_settings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "user_privacy_settings_user_id_key" ON "user_privacy_settings"("user_id");
ALTER TABLE "user_privacy_settings" ADD CONSTRAINT "user_privacy_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
