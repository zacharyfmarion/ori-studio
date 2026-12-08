#!/usr/bin/env bash
# Runs the desktop app on a virtual display, viewable at http://localhost:6080/vnc.html
set -euo pipefail
export DISPLAY=:99 WEBKIT_DISABLE_DMABUF_RENDERER=1 LIBGL_ALWAYS_SOFTWARE=1

rm -f /tmp/.X99-lock
Xvfb :99 -screen 0 1600x1000x24 &
sleep 1
fluxbox >/dev/null 2>&1 &
x11vnc -display :99 -forever -shared -nopw -localhost -quiet >/dev/null 2>&1 &
websockify --web /usr/share/novnc 6080 localhost:5900 >/dev/null 2>&1 &

# Same as `npm run dev:desktop`, but the Vite it starts skips the predev hook:
# compose.yaml has already rebuilt whichever wasm units were stale.
exec dbus-run-session -- npm --workspace @treemaker/tauri run tauri -- dev \
  --config '{"build":{"beforeDevCommand":{"script":"npm run dev --ignore-scripts","cwd":"../../web"}}}'
