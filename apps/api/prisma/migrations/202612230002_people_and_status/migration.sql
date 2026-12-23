ALTER TABLE "profiles" ADD COLUMN "phone" TEXT;
ALTER TABLE "profiles" ADD COLUMN "links" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "user_privacy_settings" ADD COLUMN "phone_visibility" "PrivacyVisibility" NOT NULL DEFAULT 'CONTACTS';
CREATE TABLE "status_posts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "body" TEXT,
    "image_url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "status_posts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "status_posts_user_id_expires_at_idx" ON "status_posts"("user_id", "expires_at");
CREATE INDEX "status_posts_expires_at_idx" ON "status_posts"("expires_at");
ALTER TABLE "status_posts" ADD CONSTRAINT "status_posts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
