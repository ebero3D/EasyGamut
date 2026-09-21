#!/bin/bash
cd "$(dirname "$0")"

if [ ! -f "dist/index.html" ]; then
  echo ""
  echo "ChromaSheet needs to be built once before offline use."
  echo "Ask whoever set this up to run: npm run build"
  echo ""
  read -r -p "Press Enter to close…"
  exit 1
fi

open_url() {
  if command -v open >/dev/null 2>&1; then
    open "http://127.0.0.1:4521/"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "http://127.0.0.1:4521/"
  fi
}

if command -v python3 >/dev/null 2>&1; then
  open_url
  exec python3 -m http.server 4521 --directory dist
fi

if command -v npx >/dev/null 2>&1; then
  open_url
  exec npx --yes serve dist -l 4521
fi

echo ""
echo "Could not find Python or Node to start the app."
echo "Easiest option: open the hosted ChromaSheet link in Chrome instead."
echo ""
read -r -p "Press Enter to close…"
exit 1
