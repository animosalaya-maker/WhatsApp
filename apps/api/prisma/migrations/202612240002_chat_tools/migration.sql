ALTER TABLE "conversations" ADD COLUMN "disappear_seconds" INTEGER;
ALTER TABLE "conversations" ADD COLUMN "restricted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "conversation_participants" ADD COLUMN "muted_until" TIMESTAMP(3);
ALTER TABLE "conversation_participants" ADD COLUMN "cleared_at" TIMESTAMP(3);
ALTER TABLE "conversation_participants" ADD COLUMN "pinned_at" TIMESTAMP(3);
ALTER TABLE "conversation_participants" ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "conversation_participants" ADD COLUMN "save_media" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "conversation_participants" ADD COLUMN "lists" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "messages" ADD COLUMN "expires_at" TIMESTAMP(3);
CREATE INDEX "messages_expires_at_idx" ON "messages"("expires_at");
CREATE TABLE "message_stars" (
    "user_id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "message_stars_pkey" PRIMARY KEY ("user_id","message_id")
);
CREATE INDEX "message_stars_message_id_idx" ON "message_stars"("message_id");
ALTER TABLE "message_stars" ADD CONSTRAINT "message_stars_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "message_stars" ADD CONSTRAINT "message_stars_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
