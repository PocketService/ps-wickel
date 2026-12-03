// wickel.cloud – Oberfläche. Alles wird per DOM gebaut (textContent), nie per innerHTML mit Fremdtext.
import { papierWarm } from './karte/stil.js';

const K = JSON.parse(document.getElementById('konfig').textContent);
const $ = (id) => document.getElementById(id);

const MERKMALE = [
  ['sauber', 'sauber'], ['frei', 'ohne Kauf nutzbar'], ['kostenlos', 'kostenlos'],
  ['wagen', 'Platz für Kinderwagen'], ['unisex', 'nicht nur Damen-WC'], ['weg', 'gibt es nicht mehr'],
];
const MELDE_MERKMALE = MERKMALE.filter(([k]) => k !== 'weg');

// Was auf diesem Gerät gedrückt wurde – bleibt im Browser, geht nie an den Server.
const gedrueckt = {
  alle() { try { return JSON.parse(localStorage.getItem('wc:gedrueckt')) || {}; } catch { return {}; } },
  hat(id, m) { return !!this.alle()[id]?.[m]; },
  setze(id, m, an) {
    const a = this.alle(); a[id] ||= {};
    if (an) a[id][m] = true; else delete a[id][m];
    try { localStorage.setItem('wc:gedrueckt', JSON.stringify(a)); } catch { /* privat-Modus: dann eben nicht */ }
  },
};

function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kinder.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}

const status = (t) => { $('status').textContent = t; };
const fmt = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

// ---------- Karte ----------
maplibregl.setWorkerUrl('/vendor/maplibre-gl-csp-worker.js');
const protokoll = new pmtiles.Protocol();
maplibregl.addProtocol('pmtiles', protokoll.tile);
const pmtilesUrl = new URL(K.pmtiles, location.href).href;
// MapLibre verlangt volle Adressen für Schriften und Symbole
const assetsUrl = new URL(K.assets, location.href).href.replace(/\/$/, '');

const karte = new maplibregl.Map({
  container: 'karte',
  style: {
    version: 8,
    glyphs: `${assetsUrl}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${assetsUrl}/sprites/v4/light`,
    sources: {
      protomaps: { type: 'vector', url: `pmtiles://${pmtilesUrl}`,
        attribution: '© <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende' },
    },
    layers: basemaps.layers('protomaps', papierWarm(basemaps.namedFlavor('light')), { lang: 'de' }),
  },
  center: [13.405, 52.52],
  zoom: 14,
  minZoom: 5,
  maxBounds: [[2, 44], [21, 57]],
  attributionControl: { compact: true, customAttribution: '<a href="/impressum">Impressum</a> · <a href="/datenschutz">Datenschutz</a> · <a href="https://github.com/PocketService/ps-wickel">Quellcode</a>' },
});

function raute(farbe) {
  const s = 40, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d'); g.translate(s / 2, s / 2); g.rotate(Math.PI / 4);
  g.fillStyle = '#0a0a0a'; g.fillRect(-11, -11, 24, 24);
  g.fillStyle = farbe; g.fillRect(-13, -13, 24, 24);
  g.lineWidth = 3; g.strokeStyle = '#0a0a0a'; g.strokeRect(-13, -13, 24, 24);
  return g.getImageData(0, 0, s, s);
}

const orte = new Map();
let ich = null, ichMarker = null, meldeModus = false;

function geojson() {
  return { type: 'FeatureCollection', features: [...orte.values()].map((o) => ({
    type: 'Feature', id: o.id, geometry: { type: 'Point', coordinates: [o.lon, o.lat] },
    properties: { id: o.id, neu: o.status === 'ungeprueft' } })) };
}

karte.on('load', () => {
  karte.addImage('raute', raute('#ff4a1c'), { pixelRatio: 2 });
  karte.addImage('raute-neu', raute('#e0a100'), { pixelRatio: 2 });
  karte.addSource('orte', { type: 'geojson', data: geojson() });
  karte.addLayer({ id: 'orte', type: 'symbol', source: 'orte', layout: {
    'icon-image': ['case', ['get', 'neu'], 'raute-neu', 'raute'], 'icon-allow-overlap': true,
    'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.55, 16, 1] } });
  karte.on('click', 'orte', (e) => { e.preventDefault(); const o = orte.get(e.features[0].properties.id); if (o) zeigeOrt(o); });
  karte.on('mouseenter', 'orte', () => { karte.getCanvas().style.cursor = 'pointer'; });
  karte.on('mouseleave', 'orte', () => { karte.getCanvas().style.cursor = ''; });
  laden();
  // Direktlink /?ort=123 (z. B. aus der Admin-Seite)
  const direkt = Number(new URLSearchParams(location.search).get('ort'));
  if (direkt) fetch(`/api/orte/${direkt}`).then((r) => (r.ok ? r.json() : null)).then((o) => {
    if (!o) { status('Ort nicht (mehr) sichtbar'); return; }
    orte.set(o.id, o);
    karte.jumpTo({ center: [o.lon, o.lat], zoom: 17 });
    zeigeOrt(o);
  }).catch(() => {});
});

karte.on('click', (e) => {
  if (e.defaultPrevented) return;
  if (meldeModus) zeigeMelden(e.lngLat); else schliesse();
});

let warte, letzteAbfrage = 0;
karte.on('moveend', () => { clearTimeout(warte); warte = setTimeout(laden, 300); });

async function laden() {
  const b = karte.getBounds();
  const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((n) => n.toFixed(4)).join(',');
  const nr = ++letzteAbfrage;
  try {
    const r = await fetch(`/api/orte?bbox=${bbox}`);
    const j = await r.json();
    if (nr !== letzteAbfrage) return;
    if (!r.ok) { status(j.zuGross ? 'Näher heranzoomen' : (j.fehler || 'Fehler')); return; }
    // Im Ausschnitt gilt die Antwort: was nicht mehr drin ist (ausgeblendet), fliegt raus
    const neu = new Set(j.orte.map((o) => o.id));
    for (const [id, o] of orte) if (b.contains([o.lon, o.lat]) && !neu.has(id)) orte.delete(id);
    for (const o of j.orte) orte.set(o.id, o);
    karte.getSource('orte')?.setData(geojson());
    const n = j.orte.length;
    status(n === 1 ? '1 Wickeltisch hier' : `${n} Wickeltische hier`);
    zeigeNaehe();
  } catch {
    status('Keine Verbindung');
  }
}

function abstandZu(o) {
  const c = ich || karte.getCenter();
  return new maplibregl.LngLat(c.lng, c.lat).distanceTo(new maplibregl.LngLat(o.lon, o.lat));
}

function zeigeNaehe() {
  const b = karte.getBounds();
  const liste = [...orte.values()].filter((o) => b.contains([o.lon, o.lat]))
    .sort((a, c) => abstandZu(a) - abstandZu(c)).slice(0, 8);
  $('naehe').replaceChildren(...(liste.length ? liste.map((o) => el('button', {
    class: 'eintrag' + (o.status === 'ungeprueft' ? ' neu' : ''), type: 'button',
    onclick: () => { karte.easeTo({ center: [o.lon, o.lat], zoom: Math.max(karte.getZoom(), 17) }); zeigeOrt(o); },
  }, o.name, el('b', {}, fmt(abstandZu(o))))) : [el('p', { class: 'leer' }, 'Hier ist noch kein Wickeltisch eingetragen.')]));
}

// ---------- Blatt: Ort ----------
function oeffne(...inhalt) {
  $('blatt-inhalt').replaceChildren(...inhalt.filter((x) => x != null && x !== false));
  $('blatt').hidden = false;
}
function schliesse() { $('blatt').hidden = true; }
$('blatt-zu').addEventListener('click', schliesse);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { schliesse(); setzeMelden(false); } });

async function stimme(o, merkmal, an) {
  const r = await fetch(`/api/orte/${o.id}/stimme`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ merkmal, an }) });
  if (r.status === 429) { status('Bitte kurz warten'); return o; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 404) { orte.delete(o.id); karte.getSource('orte')?.setData(geojson()); schliesse(); }
    return o;
  }
  gedrueckt.setze(o.id, merkmal, an);
  orte.set(j.ort.id, j.ort);
  return j.ort;
}

function zeigeOrt(o) {
  const z = o.zaehler || {};
  const druck = async (merkmal, gegenteil) => {
    const an = !gedrueckt.hat(o.id, merkmal);
    let neu = o;
    if (an && gegenteil && gedrueckt.hat(o.id, gegenteil)) neu = await stimme(neu, gegenteil, false);
    neu = await stimme(neu, merkmal, an);
    if (merkmal === 'weg' && (neu.zaehler?.weg || 0) >= 2) { await laden(); }
    karte.getSource('orte')?.setData(geojson());
    if (!$('blatt').hidden) zeigeOrt(orte.get(o.id) || neu);
  };
  const marken = [
    o.status === 'ungeprueft' ? el('span', { class: 'marke neu' }, 'ungeprüft') : el('span', { class: 'marke osm' }, o.quelle === 'osm' ? 'OpenStreetMap' : 'bestätigt'),
    o.wo && el('span', { class: 'marke' }, o.wo),
    o.gebuehr && el('span', { class: 'marke' }, 'kostet'),
    o.eingeschraenkt && el('span', { class: 'marke' }, 'eingeschränkt'),
  ];
  const ziel = `https://www.openstreetmap.org/directions?route=%3B${o.lat}%2C${o.lon}#map=18/${o.lat}/${o.lon}`;
  oeffne(
    el('p', { class: 'kicker' }, 'Wickeltisch'),
    el('h2', {}, o.name),
    el('div', { class: 'meta' }, ...marken, el('br'), `${fmt(abstandZu(o))} entfernt`, o.oeffnung ? ` · ${o.oeffnung}` : ''),
    o.status === 'ungeprueft' && gedrueckt.hat(o.id, 'eigen') && el('div', { class: 'bestaetigen' },
      'Deine Meldung. Sobald zwei andere sie bestätigen, gilt sie als geprüft.'),
    o.status === 'ungeprueft' && !gedrueckt.hat(o.id, 'eigen') && el('div', { class: 'bestaetigen' },
      'Neu gemeldet. Warst du dort?',
      el('br'),
      el('button', { class: 'tag', type: 'button', 'aria-pressed': String(gedrueckt.hat(o.id, 'stimmt')), onclick: () => druck('stimmt') },
        'Ja, gibt es wirklich', z.stimmt ? el('span', { class: 'n' }, z.stimmt) : null)),
    el('div', { class: 'daumen' },
      el('button', { type: 'button', 'aria-label': 'gut', 'aria-pressed': String(gedrueckt.hat(o.id, 'hoch')), onclick: () => druck('hoch', 'runter') }, `👍 ${z.hoch || ''}`),
      el('button', { type: 'button', 'aria-label': 'schlecht', 'aria-pressed': String(gedrueckt.hat(o.id, 'runter')), onclick: () => druck('runter', 'hoch') }, `👎 ${z.runter || ''}`)),
    el('div', { class: 'tags' }, MERKMALE.map(([k, l]) => el('button', { class: 'tag', type: 'button',
      'aria-pressed': String(gedrueckt.hat(o.id, k)), onclick: () => druck(k) }, l, z[k] ? el('span', { class: 'n' }, z[k]) : null))),
    el('a', { class: 'weg', href: ziel, target: '_blank', rel: 'noopener noreferrer' }, 'Weg dorthin ↗'),
    el('p', { class: 'notiz' }, 'Angaben von Nutzenden, ohne Gewähr. Was du hier drückst, merkt sich nur dein Browser.'),
  );
}

// ---------- Melden ----------
function setzeMelden(an) {
  meldeModus = an;
  $('knopf-melden').classList.toggle('aktiv', an);
  $('knopf-melden').textContent = an ? 'Abbrechen' : '+ Wickeltisch melden';
  $('hinweis').hidden = !an;
}
$('knopf-melden').addEventListener('click', () => { schliesse(); setzeMelden(!meldeModus); });

function zeigeMelden(lngLat) {
  const beginn = Date.now();
  const gewaehlt = new Set();
  const name = el('input', { class: 'eingabe', id: 'melde-name', type: 'text', maxlength: '80', autocomplete: 'off', placeholder: 'z. B. dm Alexanderplatz', required: true });
  const lock = el('input', { class: 'lock', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
  const fehler = el('p', { class: 'fehler', role: 'alert' });
  const knopf = el('button', { class: 'primaer', type: 'submit' }, 'Speichern');
  const form = el('form', { onsubmit: async (e) => {
    e.preventDefault();
    knopf.disabled = true; fehler.textContent = '';
    try {
      const r = await fetch('/api/orte', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        name: name.value, lat: lngLat.lat, lon: lngLat.lng, merkmale: [...gewaehlt], website: lock.value, dauer: Date.now() - beginn }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j.ort) { orte.set(j.ort.id, j.ort); setzeMelden(false); zeigeOrt(j.ort); return; }
      if (!r.ok) { fehler.textContent = r.status === 429 ? 'Zu viele Meldungen, bitte später nochmal.' : (j.fehler || 'Das hat nicht geklappt.'); return; }
      setzeMelden(false);
      if (j.ort) {
        orte.set(j.ort.id, j.ort);
        for (const m of gewaehlt) gedrueckt.setze(j.ort.id, m, true);
        gedrueckt.setze(j.ort.id, 'eigen', true);
        karte.getSource('orte')?.setData(geojson());
        zeigeOrt(j.ort);
      } else schliesse();
    } finally { knopf.disabled = false; }
  } },
    el('label', { class: 'feld kicker', for: 'melde-name' }, 'Wo ist er?'), name, lock,
    el('p', { class: 'feld kicker' }, 'Was stimmt?'),
    el('div', { class: 'tags' }, MELDE_MERKMALE.map(([k, l]) => el('button', { class: 'tag', type: 'button', 'aria-pressed': 'false',
      onclick: (e) => { const an = !gewaehlt.has(k); an ? gewaehlt.add(k) : gewaehlt.delete(k); e.currentTarget.setAttribute('aria-pressed', String(an)); } }, l))),
    knopf, fehler);
  oeffne(
    el('h2', {}, 'Wickeltisch melden'),
    el('div', { class: 'meta' }, 'Erscheint sofort als „ungeprüft“ und wird nach zwei Bestätigungen normal angezeigt.'),
    form,
  );
  name.focus();
}

// ---------- Standort ----------
$('knopf-ort').addEventListener('click', () => {
  if (!navigator.geolocation) { status('Ortung nicht verfügbar'); return; }
  status('Suche Standort …');
  navigator.geolocation.getCurrentPosition((p) => {
    ich = { lng: p.coords.longitude, lat: p.coords.latitude };
    if (!ichMarker) ichMarker = new maplibregl.Marker({ element: el('div', { class: 'ich', 'aria-label': 'Du bist hier' }) });
    ichMarker.setLngLat(ich).addTo(karte);
    karte.easeTo({ center: ich, zoom: Math.max(karte.getZoom(), 15) });
  }, () => status('Standort nicht freigegeben'), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
});
