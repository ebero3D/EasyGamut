#!/bin/bash
cd "$(dirname "$0")"

echo ""
echo " ChromaSheet"
echo " -----------"
echo ""

if [ ! -f "dist/index.html" ]; then
  echo " The app files are missing (dist/index.html)."
  echo " Re-download the ChromaSheet zip, or ask the sender to run: npm run package"
  echo ""
  read -r -p "Press Enter to close…"
  exit 1
fi

PORT=4521
URL="http://127.0.0.1:${PORT}/"

open_url() {
  sleep 0.6
  if command -v open >/dev/null 2>&1; then
    open "$URL"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL"
  fi
}

echo " Starting local server on ${URL}"
echo " Leave this window open while you use ChromaSheet."
echo " Press Ctrl+C when you are done."
echo ""

open_url &

if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "$PORT" --directory dist --bind 127.0.0.1
fi

if command -v python >/dev/null 2>&1; then
  exec python -m http.server "$PORT" --directory dist --bind 127.0.0.1
fi

echo " Could not find Python 3."
echo " On Mac: install from https://www.python.org/downloads/ or enable"
echo " Developer tools when prompted, then try again."
echo ""
read -r -p "Press Enter to close…"
exit 1
