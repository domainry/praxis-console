#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
build_root="$project_root/.build"
product_root="$build_root/product"
frontend_list="$build_root/frontend-files.txt"

"$project_root/scripts/verify-architecture.sh"
npm --prefix "$project_root/frontend" ci --no-audit --no-fund
npm --prefix "$project_root/frontend" run build

rm -rf "$product_root"
mkdir -p "$product_root/bin" "$product_root/backend" "$product_root/frontend" "$product_root/data"
(
  cd "$project_root/frontend/dist"
  find . -type f -print | sed 's#^\./##' | LC_ALL=C sort > "$frontend_list"
  tar -cf "$product_root/frontend/source-owned-app.tar" -T "$frontend_list"
)
(
  cd "$project_root/backend"
  GOWORK=off go build -mod=readonly -trimpath -ldflags "-X main.version=${PRAXIS_CONSOLE_VERSION:-development}" -o "$product_root/bin/praxis-console" ./cmd/runtime
)
cp "$project_root/backend/model.json" "$product_root/backend/model.json"

