// SQLite: Orte, Summen je Merkmal, Prüfprotokoll. Keine personenbezogenen Daten.
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { SCHWELLE, abstand } from './regeln.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS ort (
  id        INTEGER PRIMARY KEY,
  quelle    TEXT NOT NULL CHECK (quelle IN ('osm', 'eigen')),
  osm_ref   TEXT UNIQUE,
  lat       REAL NOT NULL,
  lon       REAL NOT NULL,
  name      TEXT NOT NULL,
  art       TEXT,
  wo        TEXT,
  gebuehr   INTEGER NOT NULL DEFAULT 0,
  oeffnung  TEXT,
  osm_wert  TEXT,
  status    TEXT NOT NULL DEFAULT 'aktiv' CHECK (status IN ('ungeprueft', 'aktiv', 'ausgeblendet')),
  in_osm    INTEGER NOT NULL DEFAULT 1,
  angelegt  TEXT NOT NULL DEFAULT (datetime('now')),
  geaendert TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ort_lage ON ort (lat, lon);

CREATE TABLE IF NOT EXISTS zaehler (
  ort_id    INTEGER NOT NULL REFERENCES ort (id) ON DELETE CASCADE,
  merkmal   TEXT NOT NULL,
  anzahl    INTEGER NOT NULL DEFAULT 0 CHECK (anzahl >= 0),
  geaendert TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (ort_id, merkmal)
);

CREATE TABLE IF NOT EXISTS ereignis (
  id     INTEGER PRIMARY KEY,
  ort_id INTEGER REFERENCES ort (id) ON DELETE SET NULL,
  art    TEXT NOT NULL,
  grund  TEXT,
  wann   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS abgleich (
  id      INTEGER PRIMARY KEY,
  wann    TEXT NOT NULL DEFAULT (datetime('now')),
  ok      INTEGER NOT NULL,
  anzahl  INTEGER,
  meldung TEXT
);
`;

const SICHTBAR = `status IN ('aktiv', 'ungeprueft') AND (quelle = 'eigen' OR in_osm = 1)`;

export function oeffne(pfad = process.env.DB_PATH || './data/wickel.sqlite3') {
  if (pfad !== ':memory:') mkdirSync(dirname(pfad), { recursive: true });
  const db = new Database(pfad);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA);
  return db;
}

function zaehlerVon(db, ids) {
  if (!ids.length) return new Map();
  const zeilen = db.prepare(`SELECT ort_id, merkmal, anzahl FROM zaehler
    WHERE anzahl > 0 AND ort_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids));
  const m = new Map();
  for (const z of zeilen) {
    if (!m.has(z.ort_id)) m.set(z.ort_id, {});
    m.get(z.ort_id)[z.merkmal] = z.anzahl;
  }
  return m;
}

function oeffentlich(o, z) {
  return { id: o.id, lat: o.lat, lon: o.lon, name: o.name, quelle: o.quelle, status: o.status,
    wo: o.wo || '', gebuehr: !!o.gebuehr, oeffnung: o.oeffnung || '', eingeschraenkt: o.osm_wert === 'limited',
    zaehler: z || {} };
}

/** Sichtbare Orte in einem Ausschnitt, mit Summen. */
export function orteImAusschnitt(db, { w, s, o, n }, grenze = 2000) {
  const orte = db.prepare(`SELECT * FROM ort WHERE ${SICHTBAR}
    AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? LIMIT ?`).all(s, n, w, o, grenze);
  const z = zaehlerVon(db, orte.map((x) => x.id));
  return orte.map((x) => oeffentlich(x, z.get(x.id)));
}

export function ortLesen(db, id) {
  const o = db.prepare(`SELECT * FROM ort WHERE id = ? AND ${SICHTBAR}`).get(id);
  if (!o) return null;
  return oeffentlich(o, zaehlerVon(db, [o.id]).get(o.id));
}

/** Gibt es in der Nähe schon einen sichtbaren Ort? (gegen Doppelmeldungen) */
export function ortInDerNaehe(db, lat, lon, meter = 15) {
  const d = 0.0005; // ~50 m Vorauswahl
  const kandidaten = db.prepare(`SELECT id, lat, lon FROM ort WHERE ${SICHTBAR}
    AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`).all(lat - d, lat + d, lon - d, lon + d);
  return kandidaten.find((k) => abstand({ lat, lon }, k) <= meter) || null;
}

export function meldungAnlegen(db, { name, lat, lon, merkmale }) {
  return db.transaction(() => {
    const { lastInsertRowid: id } = db.prepare(`INSERT INTO ort (quelle, lat, lon, name, status, in_osm)
      VALUES ('eigen', ?, ?, ?, 'ungeprueft', 0)`).run(lat, lon, name);
    for (const m of merkmale) aendereZaehler(db, id, m, +1);
    db.prepare(`INSERT INTO ereignis (ort_id, art) VALUES (?, 'gemeldet')`).run(id);
    return Number(id);
  })();
}

function aendereZaehler(db, ortId, merkmal, delta) {
  db.prepare(`INSERT INTO zaehler (ort_id, merkmal, anzahl) VALUES (?, ?, MAX(0, ?))
    ON CONFLICT (ort_id, merkmal) DO UPDATE SET anzahl = MAX(0, anzahl + ?), geaendert = datetime('now')`)
    .run(ortId, merkmal, delta, delta);
  return db.prepare(`SELECT anzahl FROM zaehler WHERE ort_id = ? AND merkmal = ?`).get(ortId, merkmal).anzahl;
}

/** Stimme zählen und die Regeln anwenden (Bestätigen, Ausblenden). */
export function stimmeZaehlen(db, ortId, merkmal, delta) {
  return db.transaction(() => {
    const o = db.prepare(`SELECT id, status FROM ort WHERE id = ? AND ${SICHTBAR}`).get(ortId);
    if (!o) return null;
    const anzahl = aendereZaehler(db, ortId, merkmal, delta);
    if (merkmal === 'stimmt' && o.status === 'ungeprueft' && anzahl >= SCHWELLE.stimmt) {
      setzeStatus(db, ortId, 'aktiv', `${anzahl} Bestätigungen`);
    }
    if (merkmal === 'weg' && anzahl >= SCHWELLE.weg) {
      setzeStatus(db, ortId, 'ausgeblendet', `${anzahl}× „gibt es nicht mehr“`);
    }
    return anzahl;
  })();
}

export function setzeStatus(db, ortId, status, grund) {
  db.prepare(`UPDATE ort SET status = ?, geaendert = datetime('now') WHERE id = ?`).run(status, ortId);
  db.prepare(`INSERT INTO ereignis (ort_id, art, grund) VALUES (?, ?, ?)`).run(ortId, status, grund || null);
}

/**
 * OSM-Stand übernehmen. Neue Orte anlegen, bekannte aktualisieren (Status bleibt – Ausgeblendetes kommt nicht
 * zurück), verschwundene als nicht mehr in OSM markieren. Bewertungen bleiben am Ort hängen.
 */
export function osmUebernehmen(db, orte) {
  return db.transaction(() => {
    const vorher = db.prepare(`SELECT COUNT(*) AS n FROM ort WHERE quelle = 'osm' AND in_osm = 1`).get().n;
    // Schutz gegen halbe Antworten: deutlich weniger als vorher → nichts als verschwunden markieren
    const vollstaendig = vorher === 0 || orte.length >= vorher * 0.8;
    db.exec(`CREATE TEMP TABLE IF NOT EXISTS gesehen (ref TEXT PRIMARY KEY); DELETE FROM gesehen;`);
    const merke = db.prepare(`INSERT OR IGNORE INTO gesehen (ref) VALUES (?)`);
    const upsert = db.prepare(`INSERT INTO ort (quelle, osm_ref, lat, lon, name, art, wo, gebuehr, oeffnung, osm_wert, in_osm)
      VALUES ('osm', @ref, @lat, @lon, @name, @art, @wo, @gebuehr, @oeffnung, @wert, 1)
      ON CONFLICT (osm_ref) DO UPDATE SET lat = @lat, lon = @lon, name = @name, art = @art, wo = @wo,
        gebuehr = @gebuehr, oeffnung = @oeffnung, osm_wert = @wert, in_osm = 1,
        geaendert = CASE WHEN lat IS NOT @lat OR lon IS NOT @lon OR name IS NOT @name OR wo IS NOT @wo
          OR oeffnung IS NOT @oeffnung OR osm_wert IS NOT @wert THEN datetime('now') ELSE geaendert END`);
    for (const o of orte) { upsert.run(o); merke.run(o.ref); }
    let verschwunden = 0;
    if (vollstaendig) {
      verschwunden = db.prepare(`UPDATE ort SET in_osm = 0, geaendert = datetime('now')
        WHERE quelle = 'osm' AND in_osm = 1 AND osm_ref NOT IN (SELECT ref FROM gesehen)`).run().changes;
    }
    return { anzahl: orte.length, verschwunden, vollstaendig };
  })();
}

export function abgleichMerken(db, ok, anzahl, meldung) {
  db.prepare(`INSERT INTO abgleich (ok, anzahl, meldung) VALUES (?, ?, ?)`).run(ok ? 1 : 0, anzahl ?? null, meldung ?? null);
}

export function letzterGuterAbgleich(db) {
  return db.prepare(`SELECT wann, anzahl FROM abgleich WHERE ok = 1 ORDER BY id DESC LIMIT 1`).get() || null;
}
