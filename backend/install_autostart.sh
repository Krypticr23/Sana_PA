#!/usr/bin/env bash
#
# Start SANA automatically when you log in to the Mac, and keep it running.
#
#   ./install_autostart.sh install     # set up + start now
#   ./install_autostart.sh status      # is it running? recent log lines
#   ./install_autostart.sh uninstall   # stop + remove
#
# Installs two macOS LaunchAgents (per-user, no sudo):
#   com.sana.backend  runs ./run_mac.sh (opens Ollama if needed). Wrapped in
#                     `caffeinate -is` so the Mac doesn't idle-sleep while SANA
#                     is up (plugged in). Closing the lid still sleeps it.
#   com.sana.expo     runs the Expo dev server for the app (Expo Go needs it).
#                     Skipped with --no-expo.
# launchd restarts either one if it exits. Logs: ~/Library/Logs/SANA/
#
set -euo pipefail
cd "$(dirname "$0")"

BACKEND_DIR="$(pwd)"
APP_DIR="$(cd ../app && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$HOME/Library/Logs/SANA"
UID_NUM="$(id -u)"
LABELS=(com.sana.backend com.sana.expo)

# Node: whatever is on PATH, else the copy in ~/.local/node.
NODE_BIN="$(dirname "$(command -v node 2>/dev/null || echo "$HOME/.local/node/bin/node")")"
AGENT_PATH="$NODE_BIN:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

write_plist() { # label, log name, command...
  local label="$1" log="$2"; shift 2
  local args=""
  for a in "$@"; do
    a="${a//&/&amp;}"; a="${a//</&lt;}"; a="${a//>/&gt;}"   # XML-escape
    args+="    <string>${a}</string>"$'\n'
  done
  cat > "$AGENTS/$label.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
${args}  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${AGENT_PATH}</string>
    <key>EXPO_NO_TELEMETRY</key>
    <string>1</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>20</integer>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>StandardOutPath</key>
  <string>${LOGS}/${log}.log</string>
  <key>StandardErrorPath</key>
  <string>${LOGS}/${log}.log</string>
</dict>
</plist>
EOF
  plutil -lint "$AGENTS/$label.plist" >/dev/null
}

stop_agent() {
  launchctl bootout "gui/$UID_NUM/$1" 2>/dev/null || true
}

start_agent() {
  launchctl bootstrap "gui/$UID_NUM" "$AGENTS/$1.plist"
}

case "${1:-}" in
  install)
    # macOS privacy rules stop background agents from reading these folders
    # ("Operation not permitted"), so the agent would just fail in a loop.
    for protected in Downloads Documents Desktop; do
      case "$BACKEND_DIR/" in
        "$HOME/$protected/"*)
          echo "!! SANA is in ~/$protected, which macOS blocks background apps from reading."
          echo "   Move the repo somewhere else first (e.g. ~/Developer/sana-repo), then rerun."
          exit 1 ;;
      esac
    done
    mkdir -p "$AGENTS" "$LOGS"
    with_expo=1
    [ "${2:-}" = "--no-expo" ] && with_expo=0

    write_plist com.sana.backend backend \
      /usr/bin/caffeinate -is /bin/bash "$BACKEND_DIR/run_mac.sh"
    if [ "$with_expo" = 1 ]; then
      if [ ! -x "$NODE_BIN/npx" ]; then
        echo "!! npx not found (looked in $NODE_BIN). Install Node or use --no-expo."
        exit 1
      fi
      write_plist com.sana.expo expo \
        /bin/bash -c "cd '$APP_DIR' && exec npx expo start --port 8081 --lan"
    fi

    for label in "${LABELS[@]}"; do stop_agent "$label"; done
    start_agent com.sana.backend
    [ "$with_expo" = 1 ] && start_agent com.sana.expo
    echo "==> Installed. SANA now starts at login and restarts if it stops."
    echo "    Logs: $LOGS   Status: $0 status"
    ;;
  uninstall)
    for label in "${LABELS[@]}"; do
      stop_agent "$label"
      rm -f "$AGENTS/$label.plist"
    done
    echo "==> Removed. SANA won't start at login any more."
    ;;
  status)
    for label in "${LABELS[@]}"; do
      if launchctl print "gui/$UID_NUM/$label" >/dev/null 2>&1; then
        state=$(launchctl print "gui/$UID_NUM/$label" | awk -F'= ' '/^\tstate/ {print $2; exit}')
        echo "$label: loaded (${state:-unknown})"
      else
        echo "$label: not installed"
      fi
    done
    echo "--- backend log (last 5 lines)"; tail -5 "$LOGS/backend.log" 2>/dev/null || true
    echo "--- expo log (last 5 lines)";    tail -5 "$LOGS/expo.log" 2>/dev/null || true
    ;;
  *)
    echo "Usage: $0 install [--no-expo] | status | uninstall"
    exit 1
    ;;
esac
