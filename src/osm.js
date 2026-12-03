// OSM-Abgleich: einmal täglich alle Wickeltische in DE + AT von Overpass holen.
// Nie live aus dem Browser: öffentliche Overpass-Server sind oft ausgelastet; dann bleibt der letzte gute Stand.
import { pathToFileURL } from 'node:url';
import { oeffne, osmUebernehmen, abgleichMerken, letzterGuterAbgleich } from './db.js';

const SERVER = (process.env.OVERPASS_URLS || 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter')
  .split(',').map((s) => s.trim()).filter(Boolean);
const PROGRAMM = 'wickel.cloud/0.1 (+https://github.com/PocketService/ps-wickel)';

export const ABFRAGE = `[out:json][timeout:300];
(area["ISO3166-1"="DE"][admin_level=2];area["ISO3166-1"="AT"][admin_level=2];)->.gebiet;
nwr["changing_table"~"^(yes|limited|room)$"](area.gebiet);
out center tags;`;

const WO = {
  female: 'im Damen-WC', male: 'im Herren-WC', unisex: 'im Unisex-WC', wheelchair_toilet: 'im barrierefreien WC',
  dedicated_room: 'eigener Raum', room: 'eigener Raum', sales_area: 'im Verkaufsraum', toilets: 'im WC',
};
const ART = { toilets: 'Öffentliches WC', restaurant: 'Restaurant', cafe: 'Café', fast_food: 'Imbiss' };

/** Ein Overpass-Element in unsere Form bringen. */
export function umwandeln(e) {
  const t = e.tags || {};
  const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const art = t.amenity || t.shop || t.tourism || t.leisure || '';
  const name = String(t.name || t.brand || ART[t.amenity] || 'Wickeltisch').slice(0, 120);
  return {
    ref: `${e.type}/${e.id}`, lat, lon, name, art,
    wo: WO[t['changing_table:location']] || '',
    gebuehr: t['changing_table:fee'] === 'yes' ? 1 : 0,
    oeffnung: String(t.opening_hours || '').slice(0, 200),
    wert: t.changing_table,
  };
}

export async function holen({ fetchFn = fetch, server = SERVER } = {}) {
  let letzterFehler;
  for (const url of server) {
    try {
      const r = await fetchFn(url, {
        method: 'POST',
        headers: { 'User-Agent': PROGRAMM, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(ABFRAGE),
        signal: AbortSignal.timeout(6 * 60_000),
      });
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      const text = await r.text();
      let j;
      // Überlastet antwortet Overpass teils mit 200 und einer XML/HTML-Fehlerseite
      try { j = JSON.parse(text); } catch { throw new Error(`${url}: keine JSON-Antwort (${text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)})`); }
      if (!Array.isArray(j.elements)) throw new Error(`${url}: keine elements`);
      if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(`${url}: ${j.remark.slice(0, 200)}`);
      return j.elements.map(umwandeln).filter(Boolean);
    } catch (err) {
      letzterFehler = err;
      console.warn('[osm]', err.message);
    }
  }
  throw letzterFehler || new Error('kein Overpass-Server konfiguriert');
}

/** Ein Durchlauf mit Wiederholungen. Fehler landen im Protokoll, der alte Stand bleibt. */
export async function abgleichen(db, { versuche = 3, pause = 10 * 60_000, ...opt } = {}) {
  for (let i = 1; i <= versuche; i++) {
    try {
      const orte = await holen(opt);
      const erg = osmUebernehmen(db, orte);
      abgleichMerken(db, true, erg.anzahl, erg.vollstaendig ? `${erg.verschwunden} verschwunden` : 'unvollständig, nichts entfernt');
      console.log(`[osm] ${erg.anzahl} Orte übernommen, ${erg.verschwunden} verschwunden`);
      return erg;
    } catch (err) {
      abgleichMerken(db, false, null, `Versuch ${i}: ${err.message}`.slice(0, 500));
      if (i < versuche) await new Promise((r) => setTimeout(r, pause));
    }
  }
  return null;
}

/** Nachts gegen 3 Uhr (Serverzeit) abgleichen, beim Start sofort, wenn der letzte gute Stand älter als 24 h ist. */
export function planen(db) {
  let laeuft = false;
  const pruefe = async (beimStart) => {
    if (laeuft) return;
    const letzter = letzterGuterAbgleich(db);
    const alter = letzter ? Date.now() - Date.parse(letzter.wann + 'Z') : Infinity;
    const nachts = new Date().getHours() === 3;
    if ((beimStart && alter > 24 * 3600_000) || (nachts && alter > 20 * 3600_000)) {
      laeuft = true;
      try { await abgleichen(db); } finally { laeuft = false; }
    }
  };
  pruefe(true);
  return setInterval(() => pruefe(false), 15 * 60_000).unref();
}

// Von Hand: npm run osm
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const db = oeffne();
  const erg = await abgleichen(db, { versuche: 1 });
  process.exit(erg ? 0 : 1);
}
