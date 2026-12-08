# Docker dev environment and one-step native setup

## Goal

A new developer can run the web and desktop apps with one command, either in
Docker (`docker compose up web` / `docker compose up desktop`) or natively after
`npm run setup`. `npm ci` alone used to leave them without Rust and wasm-pack,
and the build then failed with `wasm-pack: command not found`.

## Approach

- `docker/Dockerfile`: a toolchain-only image (Node 22, Rust from
  `rust-toolchain.toml`, wasm-pack at CI's pin) with `web` and `desktop` stages.
  The checkout is bind-mounted; host-OS-specific directories (`node_modules`,
  `target`, the cargo registry) live in named volumes.
- The desktop stage runs the Linux build of the Tauri app on Xvfb and serves it
  through noVNC, so it works on any host without an X server.
- `scripts/setup-dev.sh` (`npm run setup`) installs rustup, the pinned
  toolchain, wasm-pack and the npm dependencies natively, and checks for the
  desktop app's platform prerequisites.
- `scripts/check-dev-prereqs.mjs` runs first in `apps/web`'s pre-hooks and
  explains what is missing instead of failing inside wasm-pack.
- wasm-pack is not added as an npm dependency: its npm package downloads an
  unverified binary in `postinstall`, which would shadow the checksum-verified
  one CI installs for release builds.

## Affected Areas

- `docker/`, `compose.yaml`, `.dockerignore`
- `scripts/setup-dev.sh`, `scripts/check-dev-prereqs.mjs`
- `package.json`, `apps/web/package.json` (hooks)
- `README.md`, `docs/docker.md`

## Checklist

- [x] Dockerfile, compose file and entrypoints
- [x] Native setup script and prerequisite check
- [x] README Getting Started and `docs/docker.md`
- [x] Web container serves the app on :5173
- [x] Desktop container shows the app through noVNC on :6080
