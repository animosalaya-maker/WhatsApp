#!/usr/bin/env bash
# Creates deploy/.env on the server. The database password is generated here and never leaves the server.
# Usage: ./init-env.sh api.your-domain
set -euo pipefail
cd "$(dirname "$0")"
domain="${1:-}"
[[ "$domain" =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || { echo "Usage: $0 <api domain>" >&2; exit 1; }
[[ ! -e .env ]] || { echo "deploy/.env already exists; not overwriting it." >&2; exit 1; }
umask 077
cat > .env <<ENV
WASL_API_DOMAIN=$domain
POSTGRES_PASSWORD=$(openssl rand -hex 32)
# Comma-separated web origins. The Android app does not need one.
CORS_ORIGINS=
ENV
echo "Created deploy/.env (mode 600)."
