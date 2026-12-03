import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oeffne, osmUebernehmen, ortLesen } from '../src/db.js';
import { neueGrenzen, Fenster, Gedaechtnis } from '../src/grenzen.js';
import { pruefeMeldung, parseBbox, imGebiet } from '../src/regeln.js';
import { umwandeln } from '../src/osm.js';
import { netzVon } from '../src/api.js';
import { baueApp, konfig } from '../src/server.js';

const BERLIN = { lat: 52.52, lon: 13.405 };
const bbox = '13.3,52.4,13.5,52.6';

function aufbau() {
  const db = oeffne(':memory:');
  const grenzen = neueGrenzen();
  const app = baueApp({ db, grenzen, k: { ...konfig({}), osmAbgleich: false } });
  // Absender-IP über Kopfzeile simulieren
  process.env.TRUST_PROXY = '1';
  const anfrage = (pfad, { ip = '10.0.0.1', ...opt } = {}) => app.request(pfad, {
    ...opt, headers: { 'x-forwarded-for': ip, 'content-type': 'application/json', ...(opt.headers || {}) } });
  const post = (pfad, body, ip) => anfrage(pfad, { method: 'POST', body: JSON.stringify(body), ip });
  return { db, grenzen, anfrage, post };
}

const meldung = (x = {}) => ({ name: 'dm Testplatz', ...BERLIN, merkmale: ['sauber'], dauer: 5000, ...x });

test('Regeln: Meldung prüfen', () => {
  assert.equal(pruefeMeldung(meldung()).ok, true);
  assert.equal(pruefeMeldung(meldung({ name: 'x' })).ok, false);
  assert.equal(pruefeMeldung(meldung({ name: 'Super Angebot www.spam.de' })).ok, false);
  assert.equal(pruefeMeldung(meldung({ name: '<script>' })).ok, false);
  assert.equal(pruefeMeldung(meldung({ lat: 48.85, lon: 2.35 })).fehler, 'Bisher nur Deutschland und Österreich');
  assert.deepEqual(pruefeMeldung(meldung({ website: 'x' })), { ok: false, fehler: 'lockfeld', still: true });
  assert.equal(pruefeMeldung(meldung({ dauer: 500 })).still, true);
  assert.deepEqual(pruefeMeldung(meldung({ merkmale: ['sauber', 'weg', 'hack', 'sauber'] })).wert.merkmale, ['sauber']);
  assert.equal(imGebiet(48.2, 16.37), true); // Wien
  assert.equal(parseBbox('0,0,5,5').zuGross, true);
  assert.ok(parseBbox('a,b').fehler);
});

test('Grenzen: Fenster und Gedächtnis vergessen nach Ablauf', () => {
  const f = new Fenster(2, 1000);
  assert.equal(f.erlaubt('a', 0), true);
  assert.equal(f.erlaubt('a', 1), true);
  assert.equal(f.erlaubt('a', 2), false);
  assert.equal(f.erlaubt('a', 1001), true);
  const g = new Gedaechtnis(1000);
  g.merke('x', 0);
  assert.equal(g.hat('x', 999), true);
  assert.equal(g.hat('x', 1000), false);
});

test('Melden, doppelt melden, Lockfeld', async () => {
  const { anfrage, post } = aufbau();
  const r = await post('/api/orte', meldung());
  assert.equal(r.status, 201);
  const { ort } = await r.json();
  assert.equal(ort.status, 'ungeprueft');
  assert.equal(ort.zaehler.sauber, 1);

  const doppelt = await post('/api/orte', meldung({ lat: BERLIN.lat + 0.00005 }), '10.0.0.2');
  assert.equal(doppelt.status, 409);

  const bot = await post('/api/orte', meldung({ lat: 52.53, website: 'spam' }), '10.0.0.3');
  assert.equal(bot.status, 201);
  const liste = await (await anfrage(`/api/orte?bbox=${bbox}`)).json();
  assert.equal(liste.orte.length, 1, 'Lockfeld-Meldung darf nicht gespeichert werden');
});

test('Bestätigen: eigene Meldung zählt nicht, zwei andere schalten frei', async () => {
  const { post } = aufbau();
  const { ort } = await (await post('/api/orte', meldung(), '10.0.0.1')).json();
  const selbst = await (await post(`/api/orte/${ort.id}/stimme`, { merkmal: 'stimmt' }, '10.0.0.1')).json();
  assert.equal(selbst.gezaehlt, false);
  await post(`/api/orte/${ort.id}/stimme`, { merkmal: 'stimmt' }, '10.0.0.2');
  const zwei = await (await post(`/api/orte/${ort.id}/stimme`, { merkmal: 'stimmt' }, '10.0.0.3')).json();
  assert.equal(zwei.ort.status, 'aktiv');
});

test('Stimmen: doppelt zählt nicht, zurücknehmen nur eigenes', async () => {
  const { post, db } = aufbau();
  osmUebernehmen(db, [{ ref: 'node/1', ...BERLIN, name: 'WC', art: 'toilets', wo: '', gebuehr: 0, oeffnung: '', wert: 'yes' }]);
  const id = db.prepare('SELECT id FROM ort').get().id;
  await post(`/api/orte/${id}/stimme`, { merkmal: 'hoch' }, '10.0.0.1');
  await post(`/api/orte/${id}/stimme`, { merkmal: 'hoch' }, '10.0.0.1');
  assert.equal(ortLesen(db, id).zaehler.hoch, 1);
  await post(`/api/orte/${id}/stimme`, { merkmal: 'hoch', an: false }, '10.0.0.9');
  assert.equal(ortLesen(db, id).zaehler.hoch, 1, 'fremde IP darf nicht zurücknehmen');
  await post(`/api/orte/${id}/stimme`, { merkmal: 'hoch', an: false }, '10.0.0.1');
  assert.equal(ortLesen(db, id).zaehler.hoch ?? 0, 0);
  const falsch = await post(`/api/orte/${id}/stimme`, { merkmal: 'admin' }, '10.0.0.1');
  assert.equal(falsch.status, 400);
});

test('Ausblenden nach zwei „gibt es nicht mehr“ – und OSM-Abgleich holt ihn nicht zurück', async () => {
  const { post, anfrage, db } = aufbau();
  const roh = { ref: 'node/2', ...BERLIN, name: 'Drogerie', art: 'shop', wo: '', gebuehr: 0, oeffnung: '', wert: 'yes' };
  osmUebernehmen(db, [roh]);
  const id = db.prepare('SELECT id FROM ort').get().id;
  await post(`/api/orte/${id}/stimme`, { merkmal: 'weg' }, '10.0.0.1');
  await post(`/api/orte/${id}/stimme`, { merkmal: 'weg' }, '10.0.0.2');
  assert.equal((await (await anfrage(`/api/orte?bbox=${bbox}`)).json()).orte.length, 0);
  osmUebernehmen(db, [roh]);
  assert.equal((await (await anfrage(`/api/orte?bbox=${bbox}`)).json()).orte.length, 0);
});

test('OSM: verschwundene Orte nur bei vollständiger Antwort entfernen', () => {
  const db = oeffne(':memory:');
  const viele = Array.from({ length: 10 }, (_, i) => ({ ref: `node/${i}`, lat: 52 + i / 100, lon: 13, name: `O${i}`, art: '', wo: '', gebuehr: 0, oeffnung: '', wert: 'yes' }));
  osmUebernehmen(db, viele);
  const halb = osmUebernehmen(db, viele.slice(0, 5));
  assert.equal(halb.vollstaendig, false);
  assert.equal(halb.verschwunden, 0);
  const fast = osmUebernehmen(db, viele.slice(0, 9));
  assert.equal(fast.verschwunden, 1);
});

test('OSM: Element umwandeln', () => {
  const o = umwandeln({ type: 'way', id: 7, center: { lat: 48.2, lon: 16.3 }, tags: { amenity: 'toilets', 'changing_table:location': 'unisex', changing_table: 'yes' } });
  assert.equal(o.ref, 'way/7');
  assert.equal(o.name, 'Öffentliches WC');
  assert.equal(o.wo, 'im Unisex-WC');
  assert.equal(umwandeln({ type: 'node', id: 1, tags: {} }), null);
});

test('Grenzen: zu viele Meldungen pro IP', async () => {
  const { post } = aufbau();
  let letzte;
  for (let i = 0; i < 6; i++) letzte = await post('/api/orte', meldung({ lat: 52.5 + i / 100 }), '10.0.0.7');
  assert.equal(letzte.status, 429);
});

test('Sicherheit: Kopfzeilen, Ausschnitt-Grenze, große Körper', async () => {
  const { anfrage, post } = aufbau();
  const r = await anfrage('/');
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  const gross = await anfrage('/api/orte?bbox=5,45,17,55');
  assert.equal(gross.status, 400);
  const riesig = await post('/api/orte', meldung({ name: 'x'.repeat(10000) }));
  assert.equal(riesig.status, 413);
  const vendor = await anfrage('/vendor/../../package.json');
  assert.equal(vendor.status, 404);
});

test('Netz: IPv6 zählt als /64-Block, IPv4 einzeln', async () => {
  assert.equal(netzVon('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
  assert.equal(netzVon('2001:db8:1:2:ffff:1:2:3'), '2001:db8:1:2::/64');
  assert.equal(netzVon('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(netzVon('::ffff:10.0.0.1'), '10.0.0.1');
  assert.equal(netzVon('10.0.0.1'), '10.0.0.1');
  // Zwei Adressen aus demselben Block können nicht zweimal „gibt es nicht mehr“ drücken
  const { post, db } = aufbau();
  osmUebernehmen(db, [{ ref: 'node/3', ...BERLIN, name: 'WC', art: '', wo: '', gebuehr: 0, oeffnung: '', wert: 'yes' }]);
  const id = db.prepare('SELECT id FROM ort').get().id;
  await post(`/api/orte/${id}/stimme`, { merkmal: 'weg' }, '2001:db8:1:2::a');
  await post(`/api/orte/${id}/stimme`, { merkmal: 'weg' }, '2001:db8:1:2::b');
  assert.equal(ortLesen(db, id)?.zaehler.weg, 1);
});

test('„gibt es nicht mehr“: unbekannte Orte verbrauchen nichts, je Netz begrenzt', async () => {
  const { post, db, grenzen } = aufbau();
  for (let i = 0; i < 40; i++) await post(`/api/orte/${9000 + i}/stimme`, { merkmal: 'weg' }, '10.0.0.66');
  assert.equal(grenzen.wegGesamt.eintraege.get('alle'), undefined, 'unbekannte Orte dürfen das Gesamtbudget nicht anfassen');
  const orte = Array.from({ length: 7 }, (_, i) => ({ ref: `node/${i}`, lat: 52.5 + i / 1000, lon: 13.4, name: `O${i}`, art: '', wo: '', gebuehr: 0, oeffnung: '', wert: 'yes' }));
  osmUebernehmen(db, orte);
  const ids = db.prepare('SELECT id FROM ort').all().map((x) => x.id);
  const status = [];
  for (const id of ids) status.push((await post(`/api/orte/${id}/stimme`, { merkmal: 'weg' }, '10.0.0.77')).status);
  assert.deepEqual(status.slice(5), [429, 429]);
});

test('Impressum und Datenschutz sind erreichbar', async () => {
  const { anfrage } = aufbau();
  for (const pfad of ['/impressum', '/datenschutz']) {
    const r = await anfrage(pfad);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /wickel@pocket-service\.com/);
  }
});

test('Kartenschriften und Kartendatei kommen vom eigenen Server, ohne Pfad-Ausbruch', async () => {
  const { anfrage } = aufbau();
  for (const p of ['/karte-assets/..%2F..%2Fpackage.json', '/karte-assets/%2e%2e/package.json', '/karte-assets/../package.json']) {
    assert.equal((await anfrage(p)).status, 404, p);
  }
  // Ohne Datei: 404 statt Absturz
  assert.equal((await anfrage('/karte.pmtiles', { headers: { range: 'bytes=0-15' } })).status, 404);
});
