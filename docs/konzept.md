# wickel.cloud — Konzept (Entwurf 03.12.2026)

> Öffentliches Nebenprojekt von Pocket Service.
> Mit **(nicht geprüft)** markiert: Annahmen, die vor dem Bau an der Quelle zu prüfen sind.

## Ziel

Eltern finden unterwegs in Deutschland und Österreich den nächsten Wickeltisch, sehen, ob er taugt, und melden
fehlende. Ohne Konto, ohne Cookie-Banner, schnell auf dem Handy.

Schon entschieden: Code öffentlich (AGPL), eigener Server in Deutschland, Admin-Login über den Anmeldedienst von Pocket Service (OIDC), Kartenbild
selbst gehostet, **so datensparsam wie möglich**. OSM-Daten als Grundlage, eigene Meldungen und Bewertungen, Meldungen ohne Konto mit Prüfung
(Admin-Seite + automatisch nach 2 Bestätigungen), Bewertung = Daumen + Merkmale ohne Freitext, Rückmeldung an
OSM später, PS-Stil gedämpft.

## Warum eigene App und kein PS-App-Modul

`docs/architektur.md` sagt: vertikale Funktionen als Modul in der PS App, eigene App nur bei eigener Laufzeit
oder grundlegend anderer Oberfläche. Hier trifft beides zu: keine Kundeninstanz, keine Anmeldung, offen für alle
und ein eigenes Lastprofil (viele anonyme Lesezugriffe). Datenhaltung hat sonst niemand, es gibt also keine zwei
Wahrheiten.

## Architektur

**Ein Container `ps-wickel`**, gleicher Aufbau wie ps-daily: Node 22, Hono, SQLite-Datei unter `/data`,
Seiten vom Server erzeugt + wenig JavaScript, MapLibre GL (statt Leaflet, wegen der Vektorkarte). Kein Framework-Build, keine zweite Datenbank. Reicht für
DACH locker: Lesen ist ein Rechteck-Abruf auf einen Index, Schreiben ist selten.

```
Handy ──HTTPS──> Caddy ──> ps-wickel (Node, 127.0.0.1)
                                         ├─ /data/wickel.sqlite   Orte, Stimmen, Meldungen
                                         ├─ /data/tiles.pmtiles   Kartenbild DACH (falls selbst gehostet)
                                         └─ täglich: OSM-Abgleich (Overpass, eigener Programmname)
```

**Daten**

| Tabelle | Inhalt |
|---|---|
| `ort` | id, Quelle (`osm`/`eigen`), OSM-Bezug, Lage, Name, Merkmale aus OSM (wo im WC, Gebühr, Öffnungszeiten), Status `ungeprueft`/`aktiv`/`ausgeblendet`, Zeitstempel |
| `zaehler` | Ort, Merkmal (`hoch`, `runter`, `sauber`, `weg` …), Anzahl, zuletzt geändert. **Nur Summen**, keine Einzelstimmen, keine Kennung |
| `ereignis` | Prüfprotokoll: Meldung, Freigabe, Ausblenden, mit Grund — nichts wird hart gelöscht |

**OSM-Abgleich** einmal täglich nachts: Overpass-Abfrage für DE + AT, bei Fehler bis zu dreimal später erneut,
sonst bleibt der letzte gute Stand. OSM-Felder werden überschrieben, eigene Stimmen bleiben am Ort hängen.
Verschwindet ein Ort aus OSM, wird er ausgeblendet, nicht gelöscht. Heute gesehen: overpass-api.de lehnt `curl`
ohne eigenen Programmnamen ab (406), Spiegelserver waren kaputt → nie live aus dem Browser abfragen.

**Kartenbild selbst gehostet:** eine Vektor-Kartendatei (PMTiles, Protomaps-Basiskarte, Ausschnitt DE + AT,
Größe einige GB, **nicht geprüft**) liegt auf dem Server und wird direkt von Caddy ausgeliefert, dazu Schriften für
Ortsnamen und die Symbole. Die Optik bestimmt eine Stil-Datei: Farben, welche Ebenen sichtbar sind, welche
Beschriftungen, wie dick Straßen sind. Wir können die Karte also ganz in den PS-Stil ziehen (Papier-Grund,
graue Straßen, Orange nur für Wickeltische) und Unwichtiges weglassen, etwa Hausnummern oder Gewerbegebiete.
Gewählt am 03.12. aus drei Varianten: **„Papier warm“** (warmer Papiergrund, grüne Parks, blaues Wasser, weiße
Straßen, keine Geschäftssymbole) — Farben in `public/karte/stil.js`. Aktualisieren: Kartendatei alle paar Monate neu ziehen, reicht völlig.

**Ausrollen:** Image über Forgejo-CI, Tag `vX.Y.Z` gepinnt, Diun-Label, Healthcheck auf `127.0.0.1`.
Betrieb (Server, Proxy, Backup) ist in der internen Betriebsdoku von Pocket Service beschrieben, nicht hier. SQLite im WAL-Modus; zusätzlich vor dem Backup `VACUUM INTO` für eine stimmige Kopie.

## Sicherheit — datensparsam

Grundsatz: **auf der Platte liegt nichts, das auf eine Person zurückführt.** Keine IP, kein IP-Hash, keine
Geräte-Kennung, keine Einzelstimmen. Damit ist Missbrauch nicht unmöglich, nur mühsam — der Rest ist Prüfung
durch dich. Für eine Wickeltisch-Karte ist das angemessen; es geht um nichts, das sich zu fälschen lohnt.
Dazu gehört: **kein Zugriffsprotokoll** im vorgeschalteten Webserver (Caddy) und keine Anfrage-Logs in der App.
Die Datenschutzerklärung (`/datenschutz`) sagt genau das zu – wer daran etwas ändert, muss sie mitziehen.

| Gefahr | Maßnahme |
|---|---|
| Doppelt abstimmen | Im Browser merkt sich die Seite, was schon gedrückt ist (wie in der Skizze). Am Server zusätzlich: je IP und Ort höchstens eine Stimme pro Merkmal — **nur im Arbeitsspeicher**, nach 24 h vergessen, bei Neustart weg. Wer Browserdaten löscht und das Netz wechselt, kann mehrfach stimmen; Summen sind darum nur Richtwerte |
| Spam / erfundene Orte | Meldung nur innerhalb DE/AT, Name max. 80 Zeichen, keine Links, unsichtbares Lockfeld, Mindestzeit zum Ausfüllen, Grenze pro IP (nur im Speicher). Neue Orte bleiben „ungeprüft“, bis du freigibst oder 2 Bestätigungen aus verschiedenen IPs kommen (im Speicher gezählt) |
| Vandalismus „gibt es nicht mehr“ | blendet erst nach 2 Stimmen aus, ist rücknehmbar, steht im Prüfprotokoll; OSM-Orte kommen beim nächsten Abgleich nicht von selbst wieder, solange ausgeblendet |
| Massenhaft Anfragen | Grenzen pro IP in der App (Speicher). Lese-Abruf nur für kleine Rechtecke, Antworten kurz zwischengespeichert |
| Schadcode über Namen (XSS) | Alles beim Ausgeben maskieren, strenge Content-Security-Policy: keine fremden Skripte, Schriften, Karten oder Bibliotheken — alles von wickel.cloud selbst |
| Admin-Zugang | Login über OIDC (Anmeldedienst von Pocket Service, mit zweitem Faktor). Admin-Routen nur mit gültiger Sitzung, Schreib-Aktionen mit CSRF-Schutz |
| Standort der Eltern | Ortung nur im Browser, Server bekommt nur den Kartenausschnitt, speichert ihn nicht. Caddy-Zugriffslog für wickel.cloud aus (oder ohne IP und ohne Abfrageteil) |
| Container | läuft nicht als root, Dateisystem nur lesbar außer `/data`, Speicher-/CPU-Grenze, Port nur auf `127.0.0.1` |
| Fotos | in der ersten Fassung **keine** |

Bleibt trotzdem: Die IP läuft kurz durch den Arbeitsspeicher (für die Grenzen) — das ist Verarbeitung und steht so
in der Datenschutzerklärung; mit dem Hoster besteht ein Vertrag zur Auftragsverarbeitung.

## Recht (nicht juristisch geprüft)

- **Impressum + Datenschutz** mit Pocket Service als Betreiber; keine Cookies, kein Tracking → kein Banner.
  Im Browser liegt nur, welche Knöpfe man selbst gedrückt hat — nötig für die gewünschte Funktion;
  ob das als „unbedingt erforderlich“ zählt (TTDSG bzw. § 165 TKG in AT), vor dem Start prüfen.
- **OSM-Lizenz (ODbL):** Quellenangabe sichtbar. Unsere Ergänzungen zusammen mit OSM-Daten sind vermutlich eine
  abgeleitete Datenbank → wenn wir sie herausgeben, unter ODbL. Passt zur späteren Rückmeldung an OSM.
- Hinweis „Angaben von Nutzenden, ohne Gewähr“.

## Später

Rückmeldung an OSM (als Hinweis, nicht direkt editieren), offline nutzbar als PWA, Fotos mit Prüfung, weitere
Länder, „gerade besetzt/kaputt“-Meldung mit Ablauf.
