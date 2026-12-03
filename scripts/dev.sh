#!/usr/bin/env bash
# Lokal starten: Kartendatei wird als Bereichsabruf von Protomaps durchgereicht, OSM-Abgleich aus
# (Daten einmalig mit `npm run osm` holen). Datenbank unter ./data/.
set -euo pipefail
cd "$(dirname "$0")/.."
export PORT="${PORT:-8790}"
export DB_PATH="${DB_PATH:-./data/dev.sqlite3}"
export PMTILES_UPSTREAM="${PMTILES_UPSTREAM:-https://build.protomaps.com/20261203.pmtiles}"
export OSM_ABGLEICH="${OSM_ABGLEICH:-0}"
exec node --watch-path=src src/server.js
