#!/bin/zsh -l
set -e
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

url="http://127.0.0.1:${PORT:-4785}"
is_chedboard_running() {
  curl -fsS --max-time 2 "$url/" 2>/dev/null | grep -q '<title>Chedboard</title>'
}
if is_chedboard_running; then
  open "$url"
  exit 0
fi

if ! command -v node >/dev/null 2>&1 && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
if ! node -e 'const [major,minor]=process.versions.node.split(".").map(Number); process.exit(major>22||major===22&&minor>=13?0:1)' 2>/dev/null; then
  echo "Chedboard requires Node.js 22.13 or newer."
  exit 1
fi
(
  for attempt in {1..40}; do
    if is_chedboard_running; then
      open "$url"
      break
    fi
    sleep 0.25
  done
) &
echo "Keep this window open to track sessions. Press Control+C to stop."
exec node --no-warnings server.mjs
