-- Every authenticated request looks a session up by its token hash.
CREATE UNIQUE INDEX "sessions_refresh_hash_key" ON "sessions"("refresh_hash");
