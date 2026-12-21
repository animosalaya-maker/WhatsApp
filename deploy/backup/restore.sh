#!/bin/sh
# REPLACES the current database and media. Usage: restore.sh <backup name> --yes
set -eu
if [ $# -ne 2 ] || [ "$2" != "--yes" ]; then echo "Usage: $0 <backup name> --yes" >&2; ls /backups >&2; exit 1; fi
source_dir="/backups/$1"
[ -s "$source_dir/database.dump" ] && [ -s "$source_dir/media.tar.gz" ] || { echo "Incomplete backup." >&2; exit 1; }
pg_restore --dbname=wasl --clean --if-exists --single-transaction --exit-on-error "$source_dir/database.dump"
find /media -mindepth 1 -delete
tar -C /media -xzf "$source_dir/media.tar.gz"
echo "Restored $1"
