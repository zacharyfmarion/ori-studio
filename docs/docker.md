# Developing in Docker

`compose.yaml` at the repo root runs the web and desktop apps in containers, so
a new machine needs nothing but Docker. The short version is in the README's
Getting Started; this is how it works.

```sh
docker compose up web        # http://localhost:5173
docker compose up desktop    # http://localhost:6080/vnc.html?autoconnect=1&resize=scale
```

## What is in the images

`docker/Dockerfile` has three stages:

- **base** — Node 22 (Debian bookworm), the Rust toolchain read from
  `rust-toolchain.toml` (version, `wasm32-unknown-unknown`, clippy, rustfmt), and
  wasm-pack built from crates.io at the version CI pins in
  `.github/actions/install-wasm-pack`. Change either pin and the image follows on
  its next build (`docker compose build`).
- **web** — runs `vite` from `apps/web` on `0.0.0.0:5173`. Its `predev` hook
  builds the simulator and every wasm kernel first, exactly as
  `npm run dev:web` does natively.
- **desktop** — adds Tauri's Linux build dependencies (the same packages as
  `TAURI_APT_PACKAGES` in `.github/workflows/ci.yml`) and a virtual display:
  Xvfb, the fluxbox window manager, x11vnc, and noVNC to show the display in a
  browser. `docker/desktop-session.sh` starts those, then the web dev server and
  `tauri dev` (the same pair `npm run dev:desktop` starts).

The images contain only the toolchain. The checkout is bind-mounted at
`/workspace`, so the dev server sees your edits as you make them.

Emscripten is not in the image, so ReferenceFinder uses the prebuilt fallback in
`scripts/build-reference-finder.mjs`. That build gives the same answers, only
slower; it does not matter unless you are working on ReferenceFinder itself.

## Volumes

Some directories cannot be shared with the host, because they hold binaries for
the host's OS that Linux cannot run, or because sharing them would make cargo
rebuild everything whenever you switched between host and container. Named
volumes cover them:

| Volume | Mounted at | Why |
| --- | --- | --- |
| `node_modules`, `web_node_modules` | `/workspace/node_modules`, `/workspace/apps/web/node_modules` | Native npm binaries (esbuild, rollup, the Tauri CLI) for Linux |
| `target` | `/workspace/target` | Cargo's build output for Linux; also what makes later starts fast |
| `cargo_registry`, `cargo_git` | `/usr/local/cargo/…` | Downloaded crates |

`docker/entrypoint.sh` runs `npm ci` into the `node_modules` volume whenever
`package-lock.json` differs from the one it last installed, so pulling a
dependency change needs nothing more than restarting the container.

The wasm kernels are written to `apps/web/src/generated/` in the checkout, as
they are natively. They are the same on every platform, so host and container
can use each other's.

The containers run as the image's `node` user (uid 1000), so files they write
into the checkout are not owned by root on a Linux host.

## Common tasks

Run any npm or cargo command in the toolchain image:

```sh
docker compose run --rm web npm run test:web
docker compose run --rm web cargo test -p oristudio-cp
```

Rebuild the image after a change to `docker/` or `rust-toolchain.toml`:

```sh
docker compose build
```

Start over with fresh dependencies and an empty build cache:

```sh
docker compose down --volumes
```

## The desktop container

It runs the Linux build of the app, in WebKitGTK with Mesa's software renderer,
shown through VNC. It is the right tool for working on shared frontend and
engine code from inside the desktop shell, and for Linux-specific behavior. It
is not a stand-in for macOS or Windows: native menus, file dialogs, signing and
platform webviews differ there, so check those natively.

Port 6080 is bound to `127.0.0.1` only, which is why the VNC session has no
password. Set `ORI_DESKTOP_GEOMETRY` (default `1600x1000x24`) on the service to
change the virtual screen size.
