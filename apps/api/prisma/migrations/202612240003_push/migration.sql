ALTER TABLE "sessions" ADD COLUMN "push_token" TEXT;
ALTER TABLE "sessions" ADD COLUMN "push_key" TEXT;
CREATE INDEX "sessions_push_token_idx" ON "sessions"("push_token");
CREATE TABLE "server_identity" (
    "id" TEXT NOT NULL,
    "private_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "server_identity_pkey" PRIMARY KEY ("id")
);
