#!/bin/bash
# Installs the LaunchAgent for the ATP Grand Slam articles (tools/news-ticker/refresh-atp-slam.sh; founder 2026-12-02):
# launchd every 30 minutes -> ~/.bsp-atp-slam/bootstrap.sh -> a dedicated clean clone of main -> the versioned script.
# The script does nothing outside a Grand Slam. Idempotent.
#   bash tools/install-atp-slam-agent.sh            install + load
#   bash tools/install-atp-slam-agent.sh --uninstall
set -euo pipefail
BASE="$HOME/.bsp-atp-slam"; LABEL="com.stennisfy.atp-slam"; PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [ "${1:-}" = "--uninstall" ]; then launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "uninstalled $LABEL"; exit 0; fi
mkdir -p "$BASE"
cat > "$BASE/bootstrap.sh" <<'EOS'
#!/bin/bash
set -euo pipefail
BASE="$HOME/.bsp-atp-slam"; REPO="$BASE/SAAS"
[ -d "$REPO/.git" ] || git clone --quiet https://github.com/Michaeldk1996/SAAS.git "$REPO"
cd "$REPO"; git fetch --quiet origin main; git checkout --quiet -B main origin/main; git reset --quiet --hard origin/main
exec /bin/bash tools/news-ticker/refresh-atp-slam.sh
EOS
chmod +x "$BASE/bootstrap.sh"
NODE_DIR="$(dirname "$(command -v node)")"
cat > "$PLIST" <<EOP
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$BASE/bootstrap.sh</string></array>
  <!-- every 30 minutes; outside a Grand Slam the script stops at once. A sleeping Mac runs it on wake. -->
  <key>StartInterval</key><integer>1800</integer>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$NODE_DIR:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>StandardOutPath</key><string>$BASE/launchd.out.log</string>
  <key>StandardErrorPath</key><string>$BASE/launchd.err.log</string>
  <key>RunAtLoad</key><false/>
</dict>
</plist>
EOP
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed $LABEL: every 30 min during a Grand Slam -> $BASE/bootstrap.sh (logs: $BASE/run.log, last-run.json)"
