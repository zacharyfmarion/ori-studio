# Development images for compose.yaml. They hold the toolchain only; the repo is
# bind-mounted at /workspace at run time.

# web: Node 22, the Rust toolchain from rust-toolchain.toml, wasm-pack, and
# Emscripten (which scripts/wasm-bridges.mjs needs to build ReferenceFinder).
FROM node:22-bookworm AS web
ENV RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo PATH=/usr/local/cargo/bin:$PATH
COPY rust-toolchain.toml /opt/toolchain/
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none \
 && cd /opt/toolchain && rustup toolchain install
# Same version as .github/actions/install-wasm-pack.
RUN cd /opt/toolchain && cargo install wasm-pack --version 0.13.1 --locked
# Same pin as .github/actions/install-emsdk.
COPY scripts/reference-finder-emsdk.json /opt/toolchain/
RUN version="$(node -p "require('/opt/toolchain/reference-finder-emsdk.json').emsdk")" \
 && commit="$(node -p "require('/opt/toolchain/reference-finder-emsdk.json').emsdkRepoCommit")" \
 && git clone --quiet https://github.com/emscripten-core/emsdk.git /opt/emsdk \
 && git -C /opt/emsdk checkout --quiet "$commit" \
 && /opt/emsdk/emsdk install "$version" && /opt/emsdk/emsdk activate "$version"
ENV PATH=/opt/emsdk/upstream/emscripten:$PATH
# wasm-bridges.mjs fingerprints with `git ls-files`; the bind-mounted repo is owned
# by the host user, so git would otherwise refuse it as "dubious ownership".
RUN git config --global --add safe.directory /workspace
WORKDIR /workspace

# desktop: adds Tauri's Linux dependencies (as in .github/workflows/ci.yml) and a
# virtual display shown in the browser through noVNC.
FROM web AS desktop
RUN apt-get update && apt-get install -y --no-install-recommends \
      libwebkit2gtk-4.1-dev libxdo-dev libayatana-appindicator3-dev librsvg2-dev file \
      xvfb fluxbox x11vnc novnc websockify dbus-x11 libgl1-mesa-dri fonts-noto-core \
 && rm -rf /var/lib/apt/lists/*
