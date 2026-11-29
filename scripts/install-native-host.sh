#!/usr/bin/env bash
# Lets the extension's "Start server" button launch the server, by registering a native
# messaging host with Chrome (and other Chromium browsers you have installed).
# Rerun it after you move this folder or change Node versions. --uninstall removes it.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"

host=lecture_memo
wrapper="$root/server/native-host"
support="$HOME/Library/Application Support"
browsers=(
  "Google/Chrome" "Google/Chrome Beta" "Google/Chrome Dev" "Google/Chrome Canary"
  "Chromium" "BraveSoftware/Brave-Browser" "Microsoft Edge" "Vivaldi" "Arc/User Data"
)

if [ "$(uname)" != "Darwin" ]; then
  echo "This script only knows where macOS browsers look for native hosts." >&2
  exit 1
fi

if [ "${1:-}" = "--uninstall" ]; then
  for browser in "${browsers[@]}"; do rm -f "$support/$browser/NativeMessagingHosts/$host.json"; done
  rm -f "$wrapper"
  echo "Removed. Start the server with  cd server && npm start  instead."
  exit 0
fi

if ! command -v node >/dev/null; then
  echo "Node isn't on your PATH. Install Node 23.6 or newer first." >&2
  exit 1
fi

# Chrome starts the host with a bare PATH, so write down the node binary and the PATH that
# finds whisper-server and claude, as they are in this terminal.
node_bin="$(node -p process.execPath)"
cat >"$wrapper" <<EOF
#!/bin/bash
# Written by scripts/install-native-host.sh: Chrome runs this to start the Lecture Memo server.
export PATH=$(printf %q "$(dirname "$node_bin"):$PATH")
exec $(printf %q "$node_bin") $(printf %q "$root/server/src/native-host.ts") "\$@"
EOF
chmod +x "$wrapper"

# The extension ID follows from the public key in manifest.json.
manifest="$(node -e '
  const crypto = require("node:crypto");
  const [manifestPath, name, wrapper] = process.argv.slice(1);
  const { key } = require(manifestPath);
  const hex = crypto.createHash("sha256").update(Buffer.from(key, "base64")).digest("hex").slice(0, 32);
  const id = [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
  console.log(JSON.stringify({
    name,
    description: "Starts the Lecture Memo server",
    path: wrapper,
    type: "stdio",
    allowed_origins: [`chrome-extension://${id}/`],
  }, null, 2));
' "$root/extension/manifest.json" "$host" "$wrapper")"

installed=0
for browser in "${browsers[@]}"; do
  [ -d "$support/$browser" ] || continue
  mkdir -p "$support/$browser/NativeMessagingHosts"
  printf '%s\n' "$manifest" >"$support/$browser/NativeMessagingHosts/$host.json"
  echo "Registered with $browser"
  installed=$((installed + 1))
done

if [ "$installed" -eq 0 ]; then
  echo "Didn't find Chrome or another Chromium browser under $support." >&2
  exit 1
fi
echo "The extension's Start server button works now. Server output goes to server/data/server.log."
