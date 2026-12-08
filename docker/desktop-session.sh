#!/usr/bin/env bash
#
# Runs `npm run dev:desktop` on a virtual display and serves that display to the
# host's browser through noVNC, so the desktop app can be developed in Docker on
# any host without an X server (XQuartz, WSLg, …).
set -euo pipefail

export DISPLAY="${DISPLAY:-:99}"
GEOMETRY="${ORI_DESKTOP_GEOMETRY:-1600x1000x24}"
NOVNC_PORT="${ORI_NOVNC_PORT:-6080}"

# A restarted container keeps /tmp, and Xvfb refuses to start over a stale lock.
rm -f "/tmp/.X${DISPLAY#:}-lock" "/tmp/.X11-unix/X${DISPLAY#:}"

Xvfb "$DISPLAY" -screen 0 "$GEOMETRY" -nolisten tcp >/tmp/xvfb.log 2>&1 &
for _ in $(seq 1 50); do
  xdpyinfo >/dev/null 2>&1 && break
  sleep 0.1
done
if ! xdpyinfo >/dev/null 2>&1; then
  echo "desktop-session: Xvfb did not start" >&2
  cat /tmp/xvfb.log >&2
  exit 1
fi

fluxbox >/tmp/fluxbox.log 2>&1 &
# VNC listens inside the container only; websockify is what compose publishes,
# and compose binds it to the host's 127.0.0.1, so no password is needed.
x11vnc -display "$DISPLAY" -forever -shared -nopw -localhost -rfbport 5900 -quiet \
  >/tmp/x11vnc.log 2>&1 &
websockify --web /usr/share/novnc "$NOVNC_PORT" localhost:5900 >/tmp/novnc.log 2>&1 &

cat <<EOF

  Ori Studio desktop (Linux build) is starting.
  Open http://localhost:${NOVNC_PORT}/vnc.html?autoconnect=1&resize=scale
  The window appears once the first Rust build finishes — that takes a while.

EOF

# WebKitGTK's DMA-BUF renderer needs a GPU the virtual display does not have;
# Mesa's software renderer still gives the simulator WebGL.
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export LIBGL_ALWAYS_SOFTWARE=1

# `npm run dev:desktop` would start Vite through tauri.conf.json's
# beforeDevCommand and give it 180s to come up. In a container the web app's
# `predev` (every wasm kernel) competes with the Tauri shell's Rust build for
# the same CPUs and can miss that window, so start Vite here, wait for it with
# no deadline, and then run Tauri with the beforeDevCommand switched off.
npm --workspace @treemaker/web run dev -- --port 5173 --strictPort &
vite_pid=$!
trap 'kill "$vite_pid" 2>/dev/null || true' EXIT
echo "desktop-session: waiting for the web dev server (first start compiles the wasm kernels)"
until curl -fsS -o /dev/null http://localhost:5173/; do
  if ! kill -0 "$vite_pid" 2>/dev/null; then
    echo "desktop-session: the web dev server exited" >&2
    exit 1
  fi
  sleep 2
done

dbus-run-session -- npm --workspace @treemaker/tauri run tauri -- dev \
  --config '{"build":{"beforeDevCommand":""}}'
