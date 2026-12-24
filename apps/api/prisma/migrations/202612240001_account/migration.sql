ALTER TABLE "profiles" ADD COLUMN "verified_at" TIMESTAMP(3);
ALTER TABLE "user_privacy_settings" ADD COLUMN "call_visibility" "PrivacyVisibility" NOT NULL DEFAULT 'EVERYONE';
ALTER TABLE "user_privacy_settings" ADD COLUMN "status_visibility" "PrivacyVisibility" NOT NULL DEFAULT 'CONTACTS';
CREATE TABLE "verification_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "details" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),
    CONSTRAINT "verification_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "verification_requests_user_id_key" ON "verification_requests"("user_id");
CREATE INDEX "verification_requests_status_created_at_idx" ON "verification_requests"("status", "created_at");
ALTER TABLE "verification_requests" ADD CONSTRAINT "verification_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
