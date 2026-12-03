#!/usr/bin/env bash
# Lokal starten: Kartendatei wird als Bereichsabruf von Protomaps durchgereicht, OSM-Abgleich aus
# (Daten einmalig mit `npm run osm` holen). Datenbank unter ./data/.
set -euo pipefail
cd "$(dirname "$0")/.."
export PORT="${PORT:-8790}"
export DB_PATH="${DB_PATH:-./data/dev.sqlite3}"
export PMTILES_UPSTREAM="${PMTILES_UPSTREAM:-https://build.protomaps.com/20261203.pmtiles}"
export OSM_ABGLEICH="${OSM_ABGLEICH:-0}"
sh scripts/karten-assets.sh ./karte-assets
# Admin lokal: Zugangsdaten aus ~/.ps-secrets/ps-lab/wickel-oidc.env, Weiterleitung auf 127.0.0.1:8790
if [ -f "$HOME/.ps-secrets/ps-lab/wickel-oidc.env" ]; then
  set -a; . "$HOME/.ps-secrets/ps-lab/wickel-oidc.env"; set +a
  export OIDC_REDIRECT_URI="http://127.0.0.1:${PORT}/admin/callback"
fi
exec node --watch-path=src src/server.js
