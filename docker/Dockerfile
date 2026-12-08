# Development images for compose.yaml. They hold the toolchain only; the repo is
# bind-mounted at /workspace at run time.

# web: Node 22, the Rust toolchain from rust-toolchain.toml, and wasm-pack.
FROM node:22-bookworm AS web
ENV RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo PATH=/usr/local/cargo/bin:$PATH
COPY rust-toolchain.toml /opt/toolchain/
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none \
 && cd /opt/toolchain && rustup toolchain install
# Same version as .github/actions/install-wasm-pack.
RUN cd /opt/toolchain && cargo install wasm-pack --version 0.13.1 --locked
WORKDIR /workspace

# desktop: adds Tauri's Linux dependencies (as in .github/workflows/ci.yml) and a
# virtual display shown in the browser through noVNC.
FROM web AS desktop
RUN apt-get update && apt-get install -y --no-install-recommends \
      libwebkit2gtk-4.1-dev libxdo-dev libayatana-appindicator3-dev librsvg2-dev file \
      xvfb fluxbox x11vnc novnc websockify dbus-x11 libgl1-mesa-dri fonts-noto-core \
 && rm -rf /var/lib/apt/lists/*
