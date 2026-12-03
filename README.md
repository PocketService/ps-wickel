# wickel.cloud

Eine Karte mit Wickeltischen in Deutschland und Österreich: den nächsten finden, sehen ob er taugt, fehlende melden.
Ohne Konto, ohne Tracking, ohne Cookie-Banner. Grundlage sind die Wickeltisch-Angaben aus
[OpenStreetMap](https://www.openstreetmap.org/copyright) (Merkmal `changing_table`).

Ein Nebenprojekt von [Pocket Service](https://pocket-service.com). Stand: erste Fassung (Karte, Bewerten, Melden, OSM-Abgleich, Admin-Seite unter `/admin`).

- Konzept: [docs/konzept.md](docs/konzept.md)
- Lizenz: [AGPL-3.0](LICENSE). Kartendaten © OpenStreetMap-Mitwirkende, ODbL.

## Lokal starten

```sh
npm install
npm run osm   # einmal: Wickeltische DE + AT aus OpenStreetMap holen (dauert ein paar Minuten)
npm run dev   # http://127.0.0.1:8790 – Kartendatei wird von Protomaps durchgereicht, Schriften holt scripts/karten-assets.sh
npm test
```

Aufbau: Node 22, [Hono](https://hono.dev), SQLite, [MapLibre](https://maplibre.org) mit einer
[Protomaps](https://protomaps.com)-Karte. Keine Cookies, keine fremden Skripte, keine gespeicherten IPs.

## Betrieb

Merge auf `main` testet, baut das Image und rollt es aus (`.forgejo/workflows/deploy.yml`). Auf dem Server liegen nur
`.env`, `data/` (SQLite) und `karte/karte.pmtiles` (Ausschnitt Deutschland + Österreich aus dem Protomaps-Tagesbuild).
Kein Zugriffsprotokoll im vorgeschalteten Webserver – das sagt die Datenschutzerklärung zu.
