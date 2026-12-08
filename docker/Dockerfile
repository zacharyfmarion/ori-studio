# syntax=docker/dockerfile:1
#
# Development images for Ori Studio. Used by compose.yaml at the repo root:
#
#   docker compose up web        # browser app on http://localhost:5173
#   docker compose up desktop    # Tauri desktop app, viewed at http://localhost:6080
#
# The source is bind-mounted at /workspace, not copied: these images hold the
# toolchain only, so editing a file on the host is picked up by the running dev
# server. See docs/docker.md for how the volumes are laid out and why.

# ---------------------------------------------------------------------------
# base: Node 22 + the pinned Rust toolchain + wasm-pack. Enough for the web app.
# ---------------------------------------------------------------------------
FROM node:22-bookworm AS base

# Keep in step with .github/actions/install-wasm-pack and scripts/setup-dev.sh.
ARG WASM_PACK_VERSION=0.13.1

ENV RUSTUP_HOME=/usr/local/rustup \
    CARGO_HOME=/usr/local/cargo \
    PATH=/usr/local/cargo/bin:$PATH

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential pkg-config libssl-dev ca-certificates curl util-linux \
 && rm -rf /var/lib/apt/lists/*

# The toolchain (version, wasm32 target, clippy, rustfmt) comes from the repo's
# rust-toolchain.toml, so the image can never drift from what CI uses.
COPY rust-toolchain.toml /opt/toolchain/rust-toolchain.toml
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
      | sh -s -- -y --no-modify-path --profile minimal --default-toolchain none \
 && cd /opt/toolchain \
 && rustup toolchain install \
 && rustup default "$(sed -n 's/^channel *= *"\(.*\)"/\1/p' rust-toolchain.toml)" \
 && rustc --version

# Built from crates.io source rather than downloading a release binary, so it
# works on both amd64 and arm64 (Apple Silicon) hosts.
RUN cargo install wasm-pack --version "${WASM_PACK_VERSION}" --locked \
 && rm -rf "${CARGO_HOME}/registry" "${CARGO_HOME}/git" \
 && wasm-pack --version

# Mount points for the named volumes in compose.yaml. A new named volume copies
# the ownership of the directory it is mounted over, so creating them here as
# `node` (uid 1000) is what lets the dev server run unprivileged — and keeps
# files it writes into the bind mount (src/generated, dist) owned by a normal
# user on Linux hosts rather than by root.
RUN mkdir -p /workspace/node_modules /workspace/apps/web/node_modules /workspace/target \
             "${CARGO_HOME}/registry" "${CARGO_HOME}/git" \
 && chown -R node:node /workspace "${CARGO_HOME}" "${RUSTUP_HOME}"

COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/ori-entrypoint

USER node
WORKDIR /workspace
ENTRYPOINT ["ori-entrypoint"]

# ---------------------------------------------------------------------------
# web: the Vite dev server.
# ---------------------------------------------------------------------------
FROM base AS web
EXPOSE 5173
# `--host 0.0.0.0` so the published port reaches it; compose binds that port to
# the host's 127.0.0.1 only, matching what `npm run dev:web` does natively.
CMD ["npm", "--workspace", "@treemaker/web", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]

# ---------------------------------------------------------------------------
# desktop: Tauri's Linux build dependencies plus a virtual display served to the
# host's browser over noVNC. This is the Linux build of the desktop app; it is
# for working on the app, not for checking macOS- or Windows-specific behavior.
# ---------------------------------------------------------------------------
FROM base AS desktop
USER root
# The first line matches TAURI_APT_PACKAGES in .github/workflows/ci.yml; the
# rest is the virtual display (Xvfb + a window manager + VNC + noVNC), a D-Bus
# session for WebKitGTK, Mesa for software WebGL, and fonts.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libwebkit2gtk-4.1-dev wget file libxdo-dev libayatana-appindicator3-dev librsvg2-dev \
      xvfb x11-utils fluxbox x11vnc novnc websockify dbus dbus-x11 \
      libgl1-mesa-dri fonts-noto-core fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*
COPY --chmod=755 docker/desktop-session.sh /usr/local/bin/ori-desktop-session
USER node
EXPOSE 6080
CMD ["ori-desktop-session"]
