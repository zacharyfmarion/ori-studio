#!/usr/bin/env bash
#
# Entrypoint for the Ori Studio dev containers (docker/Dockerfile).
#
# node_modules lives in a named volume rather than in the bind-mounted checkout,
# because the host's copy holds native binaries for the host's OS (esbuild,
# rollup, the Tauri CLI) that cannot run in Linux. This installs into that
# volume whenever package-lock.json differs from the one it last installed, so
# a pull that changes dependencies is picked up by the next `docker compose up`.
set -euo pipefail

cd /workspace

if [ ! -f package-lock.json ]; then
  echo "ori-entrypoint: /workspace has no package-lock.json — is the repo mounted?" >&2
  exit 1
fi

stamp=node_modules/.ori-docker-lock-sha256
want="$(sha256sum package-lock.json | cut -d' ' -f1)"

# The web and desktop services share the volume; the lock keeps two containers
# started together from running `npm ci` over each other.
exec 9>target/.ori-docker-npm.lock
flock 9
if [ ! -f "$stamp" ] || [ "$(cat "$stamp")" != "$want" ]; then
  echo "ori-entrypoint: installing npm dependencies (package-lock.json changed)"
  npm ci --no-audit --no-fund
  echo "$want" >"$stamp"
fi
flock -u 9
exec 9>&-

exec "$@"
