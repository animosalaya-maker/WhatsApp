ALTER TABLE "message_attachments" ADD COLUMN "duration_ms" INTEGER;
ALTER TABLE "conversation_participants" ADD COLUMN "favorite" BOOLEAN NOT NULL DEFAULT false;
