#!/bin/sh
# Database first, then media: every attachment in the dump therefore exists in the media archive.
set -eu
umask 077
work="$(mktemp -d /backups/.partial-XXXXXX)"
trap 'rm -rf "$work"' EXIT
pg_dump --format=custom --file="$work/database.dump"
pg_restore --list "$work/database.dump" > /dev/null
tar -C /media -czf "$work/media.tar.gz" .
target="/backups/$(date -u +%Y%m%dT%H%M%SZ)"
mv "$work" "$target"
trap - EXIT
find /backups -mindepth 1 -maxdepth 1 -type d -name '20*Z' -mtime +14 -exec rm -rf {} +
echo "Backup written to $target"
