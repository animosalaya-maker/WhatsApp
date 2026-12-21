#!/usr/bin/env bash
# Database first, then media: every attachment in the dump therefore exists in the media archive.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
target="${WASL_BACKUP_DIR:-/var/backups/wasl}"
keep_days="${WASL_BACKUP_KEEP_DAYS:-14}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$target"
work="$(mktemp -d "$target/.partial-XXXXXX")"
trap 'rm -rf "$work"' EXIT
docker compose exec -T postgres pg_dump -U wasl -d wasl --format=custom > "$work/database.dump"
docker compose exec -T postgres pg_restore --list < "$work/database.dump" > /dev/null
docker compose exec -T api tar -C /var/lib/wasl/media -czf - . > "$work/media.tar.gz"
mv "$work" "$target/$stamp"
trap - EXIT
find "$target" -mindepth 1 -maxdepth 1 -type d -name '20*Z' -mtime +"$keep_days" -exec rm -rf {} +
echo "Backup written to $target/$stamp"
