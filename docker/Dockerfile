# Development image for compose.yaml. It holds the toolchain only; the repo is
# bind-mounted at /workspace at run time.

# Node 22, the Rust toolchain from rust-toolchain.toml, wasm-pack, sccache, and
# Emscripten (which scripts/wasm-bridges.mjs needs to build ReferenceFinder).
FROM node:22-bookworm
ENV RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo PATH=/usr/local/cargo/bin:$PATH
COPY rust-toolchain.toml /opt/toolchain/
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none \
 && cd /opt/toolchain && rustup toolchain install
# sccache: the compile cache compose.yaml shares between checkouts.
RUN cd /opt/toolchain \
 && cargo install sccache --version 0.10.0 --locked --no-default-features \
 && rm -rf "$CARGO_HOME/registry" "$CARGO_HOME/git"
# wasm-pack: the prebuilt release binary, checked against the sha256 in
# scripts/wasm-pack.json, as .github/actions/install-wasm-pack does in CI.
COPY scripts/wasm-pack.json /opt/toolchain/
RUN target="$(uname -m)-unknown-linux-musl" \
 && version="$(node -p "require('/opt/toolchain/wasm-pack.json').version")" \
 && sha256="$(node -p "require('/opt/toolchain/wasm-pack.json').sha256['$target']")" \
 && archive="wasm-pack-v$version-$target" \
 && curl -fsSL -o /tmp/wasm-pack.tar.gz "https://github.com/rustwasm/wasm-pack/releases/download/v$version/$archive.tar.gz" \
 && echo "$sha256  /tmp/wasm-pack.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/wasm-pack.tar.gz -C /tmp \
 && mv "/tmp/$archive/wasm-pack" "$CARGO_HOME/bin/wasm-pack" \
 && rm -rf /tmp/wasm-pack.tar.gz "/tmp/$archive" \
 && wasm-pack --version
# Same pin as .github/actions/install-emsdk.
COPY scripts/reference-finder-emsdk.json /opt/toolchain/
RUN version="$(node -p "require('/opt/toolchain/reference-finder-emsdk.json').emsdk")" \
 && commit="$(node -p "require('/opt/toolchain/reference-finder-emsdk.json').emsdkRepoCommit")" \
 && git clone --quiet https://github.com/emscripten-core/emsdk.git /opt/emsdk \
 && git -C /opt/emsdk checkout --quiet "$commit" \
 && /opt/emsdk/emsdk install "$version" && /opt/emsdk/emsdk activate "$version" \
 && mkdir -p /opt/emsdk/upstream/emscripten/cache \
 && chmod -R a+rwX /opt/emsdk/upstream/emscripten/cache
ENV PATH=/opt/emsdk/upstream/emscripten:$PATH

# compose.yaml runs the container as the host user's uid, which has no account
# here. Give it a home, and make writable what it writes to: cargo's lock file
# in CARGO_HOME, Emscripten's cache (above), and every volume mount point — a
# new named volume takes the mode of the directory it is first mounted over.
ENV HOME=/tmp/home npm_config_cache=/cache/npm SCCACHE_DIR=/cache/sccache
RUN mkdir -p "$HOME" /cache/npm /cache/sccache "$CARGO_HOME/registry" "$CARGO_HOME/git" \
      /workspace/node_modules /workspace/apps/web/node_modules /workspace/target \
 && chmod 1777 "$HOME" \
 && chmod 0777 "$CARGO_HOME" /cache/npm /cache/sccache "$CARGO_HOME/registry" "$CARGO_HOME/git" \
      /workspace/node_modules /workspace/apps/web/node_modules /workspace/target
# wasm-bridges.mjs fingerprints with `git ls-files`. The bind-mounted repo (and,
# in a worktree, the main checkout's .git) is owned by the host user, so git
# would refuse it as "dubious ownership". --system because HOME is synthetic.
RUN git config --system --add safe.directory '*'
WORKDIR /workspace
