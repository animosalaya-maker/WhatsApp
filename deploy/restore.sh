#!/usr/bin/env bash
# REPLACES the current database and media with a backup. Usage: ./restore.sh <backup directory> --yes
set -euo pipefail
[[ $# -eq 2 && "$2" == "--yes" ]] || { echo "Usage: $0 <backup directory> --yes (replaces current data)" >&2; exit 1; }
source_dir="$(cd "$1" && pwd)"
cd "$(dirname "$0")"
[[ -s "$source_dir/database.dump" && -s "$source_dir/media.tar.gz" ]] || { echo "Incomplete backup." >&2; exit 1; }
docker compose exec -T api sh -c 'find /var/lib/wasl/media -mindepth 1 -delete && tar -C /var/lib/wasl/media -xzf -' < "$source_dir/media.tar.gz"
docker compose stop api
docker compose exec -T postgres pg_restore -U wasl -d wasl --clean --if-exists --single-transaction --exit-on-error < "$source_dir/database.dump"
docker compose up -d --wait api
echo "Restored $source_dir"
