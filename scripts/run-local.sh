#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
product_root="$project_root/.build/product"
: "${DATABASE_DSN:?set DATABASE_DSN to the dedicated Praxis Console PostgreSQL database}"

"$project_root/scripts/build.sh"
cd "$product_root"
exec env \
  APP_ENV=development \
  PORT=31800 \
  HTTP_BIND_HOST=127.0.0.1 \
  DATABASE_DRIVER=postgres \
  DATABASE_DSN="$DATABASE_DSN" \
  KNOWLEDGE_FILE_STORAGE_DRIVER="${KNOWLEDGE_FILE_STORAGE_DRIVER:-local}" \
  KNOWLEDGE_STORAGE_PATH="${KNOWLEDGE_STORAGE_PATH:-$project_root/data/knowledge-storage}" \
  AUTH_DEFAULT_PASSWORD='Domainry!123' \
  AUTH_INITIAL_CREDENTIAL_ROTATION_REQUIRED=false \
  "$product_root/bin/praxis-console"

