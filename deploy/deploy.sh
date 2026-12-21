#!/usr/bin/env bash
# Builds and starts the checked-out version. A failed migration leaves the running API in place.
set -euo pipefail
cd "$(dirname "$0")"
[[ -f .env ]] || { echo "Run ./init-env.sh first." >&2; exit 1; }
if [[ -n "$(docker compose ps -q postgres)" ]]; then ./backup.sh; fi
docker compose build --pull
docker compose run --rm migrate
docker compose up -d --remove-orphans --wait --wait-timeout 180
docker compose exec -T api node -e "fetch('http://127.0.0.1:4000/api/health/ready').then(async r=>{console.log(await r.text());process.exit(r.ok?0:1)})"
