#!/usr/bin/env bash
#
# One-time setup for running Ori Studio natively (without Docker).
#
#   npm run setup            # or: scripts/setup-dev.sh
#   scripts/setup-dev.sh -y  # do not ask before installing Rust
#
# `npm ci` alone is not enough: every `dev`, `build`, `test` and `typecheck`
# compiles the Rust engines to WebAssembly first, which needs
#
#   1. Rust through rustup — rust-toolchain.toml pins the version and the
#      wasm32-unknown-unknown target, and only rustup reads that file;
#   2. wasm-pack, at the version CI uses;
#   3. the npm dependencies.
#
# This installs whichever of those is missing and is safe to re-run. The
# desktop app also needs the platform's native build tools, which this checks
# for and tells you how to install but does not install itself (they need sudo
# or a system dialog). Emscripten is optional; see README.md.
set -euo pipefail

# Keep in step with .github/actions/install-wasm-pack and docker/Dockerfile.
WASM_PACK_VERSION=0.13.1
NODE_MAJOR_MIN=22

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ASSUME_YES=0
RUN_NPM=1
for arg in "$@"; do
  case "$arg" in
    -y | --yes) ASSUME_YES=1 ;;
    --no-npm) RUN_NPM=0 ;;
    -h | --help)
      sed -n '3,19p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "setup-dev: unknown option $arg" >&2
      exit 2
      ;;
  esac
done

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
ok() { printf '    ok: %s\n' "$*"; }
note() { printf '    note: %s\n' "$*"; }
fail() {
  printf '\n    error: %s\n' "$*" >&2
  exit 1
}

confirm() {
  [ "$ASSUME_YES" = 1 ] && return 0
  [ -t 0 ] || fail "$1 Re-run with -y to allow it non-interactively."
  local reply
  read -r -p "    $1 [Y/n] " reply
  case "$reply" in '' | [Yy]*) return 0 ;; *) return 1 ;; esac
}

# --- Node -------------------------------------------------------------------
step "Node.js"
command -v node >/dev/null 2>&1 ||
  fail "Node.js is not installed. Install Node ${NODE_MAJOR_MIN} (https://nodejs.org or nvm/fnm) and re-run."
node_major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$node_major" -lt "$NODE_MAJOR_MIN" ]; then
  note "Node $(node --version) is older than the Node ${NODE_MAJOR_MIN} CI uses; things may break."
else
  ok "node $(node --version)"
fi

# --- Rust -------------------------------------------------------------------
step "Rust (rustup)"
# A shell started before rustup was installed does not have it on PATH yet.
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
if ! command -v rustup >/dev/null 2>&1; then
  if command -v cargo >/dev/null 2>&1; then
    fail "cargo is installed but rustup is not (Homebrew's or a distro's Rust?).
    rust-toolchain.toml pins the compiler and the wasm32 target, and only rustup
    honours it. Uninstall that Rust and re-run this script to install rustup."
  fi
  confirm "Rust is not installed. Install it with rustup (https://rustup.rs)?" ||
    fail "Rust is required. Install it from https://rustup.rs and re-run."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs |
    sh -s -- -y --profile minimal --default-toolchain stable
  . "$HOME/.cargo/env"
  note "rustup added ~/.cargo/bin to your shell profile; open a new terminal for it to take effect."
fi
ok "$(rustup --version 2>/dev/null)"

# Installs the channel, target and components rust-toolchain.toml names.
# `rustup toolchain install` with no arguments reads that file (rustup >= 1.28);
# older rustup installs it as a side effect of `rustup show`.
(cd "$ROOT" && { rustup toolchain install 2>/dev/null || rustup show >/dev/null; })
ok "$(cd "$ROOT" && rustc --version)"

# --- wasm-pack ----------------------------------------------------------------
step "wasm-pack"
have_wasm_pack="$(wasm-pack --version 2>/dev/null | awk '{print $2}' || true)"
if [ "$have_wasm_pack" = "$WASM_PACK_VERSION" ]; then
  ok "wasm-pack $have_wasm_pack"
else
  if [ -n "$have_wasm_pack" ]; then
    note "wasm-pack $have_wasm_pack found; installing $WASM_PACK_VERSION to match CI."
  fi
  # From crates.io source, so the same command works on every OS and CPU.
  (cd "$ROOT" && cargo install wasm-pack --version "$WASM_PACK_VERSION" --locked)
  ok "$(wasm-pack --version)"
fi

# --- Desktop prerequisites (checked, not installed) ---------------------------
step "Desktop app prerequisites"
case "$(uname -s)" in
  Darwin)
    if xcode-select -p >/dev/null 2>&1; then
      ok "Xcode Command Line Tools"
    else
      note "Xcode Command Line Tools are missing; the desktop app needs them. Run: xcode-select --install"
    fi
    ;;
  Linux)
    if pkg-config --exists webkit2gtk-4.1 2>/dev/null; then
      ok "webkit2gtk-4.1"
    else
      note "Tauri's system libraries are missing; the desktop app needs them. On Debian/Ubuntu:"
      note "  sudo apt-get install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev"
      note "Other distributions: https://v2.tauri.app/start/prerequisites/"
    fi
    ;;
  *)
    note "See https://v2.tauri.app/start/prerequisites/ for the desktop app's native prerequisites."
    ;;
esac

# --- npm ----------------------------------------------------------------------
if [ "$RUN_NPM" = 1 ]; then
  step "npm dependencies"
  (cd "$ROOT" && npm ci --no-audit --no-fund)
fi

step "Done"
cat <<'EOF'
    npm run dev:web        # browser app on http://localhost:5173
    npm run dev:desktop    # desktop app

    The first run compiles every Rust engine to WebAssembly and takes a few minutes.
EOF
