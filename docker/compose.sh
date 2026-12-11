#!/usr/bin/env bash
# `docker compose` for this checkout; use it in place of plain `docker compose`:
#
#   docker/compose.sh up web
#   docker/compose.sh down -v      # before deleting a worktree, to drop its volume
#
# node_modules is shared between checkouts by default. To run checkouts whose
# package-lock.json differs at the same time, give this one its own:
#
#   ORI_PRIVATE_NODE_MODULES=1 docker/compose.sh up web
#
# It sets what compose.yaml cannot work out for itself: a project per checkout
# (ori-studio-<checkout>), where git keeps this checkout's history (a worktree's
# lives in the main checkout's .git), and your uid/gid, so files the container
# writes into the checkout stay yours.
set -euo pipefail

checkout="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
name="$(basename "$checkout" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9_\n-' '-')"
case "$name" in
  ori-studio*) export COMPOSE_PROJECT_NAME="$name" ;;
  *) export COMPOSE_PROJECT_NAME="ori-studio-$name" ;;
esac

# One image per toolchain, shared by every checkout on it: the tag is a hash of
# the files that define the image.
ORI_IMAGE_TAG="$(cd "$checkout" && cat docker/Dockerfile rust-toolchain.toml scripts/reference-finder-emsdk.json scripts/wasm-pack.json | git hash-object --stdin | cut -c1-12)"
export ORI_IMAGE_TAG

# The shared volumes are `external` in compose.yaml so that `down -v` never
# removes them; create them here (a no-op when they exist).
shared=(npm-cache sccache cargo-registry cargo-git)
if [ "${ORI_PRIVATE_NODE_MODULES:-}" = 1 ]; then
  export ORI_NODE_MODULES_PREFIX="$COMPOSE_PROJECT_NAME" ORI_NODE_MODULES_SHARED=false
else
  shared+=(node-modules web-node-modules)
fi
for volume in "${shared[@]}"; do
  docker volume create "ori-studio-shared-$volume" >/dev/null
done

ORI_GIT_COMMON_DIR="$(git -C "$checkout" rev-parse --path-format=absolute --git-common-dir)"
ORI_UID="$(id -u)"
ORI_GID="$(id -g)"
export ORI_GIT_COMMON_DIR ORI_UID ORI_GID

exec docker compose --project-directory "$checkout" -f "$checkout/compose.yaml" "$@"
