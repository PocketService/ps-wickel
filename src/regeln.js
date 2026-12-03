// Fachregeln: was gemeldet und bewertet werden darf. Reine Funktionen, ohne Datenbank.

/** Merkmale, die man an einem Ort antippen kann. `weg` blendet aus, `stimmt` bestätigt eine neue Meldung. */
export const MERKMALE = {
  hoch: '👍',
  runter: '👎',
  sauber: 'sauber',
  frei: 'ohne Kauf nutzbar',
  kostenlos: 'kostenlos',
  wagen: 'Platz für Kinderwagen',
  unisex: 'nicht nur Damen-WC',
  weg: 'gibt es nicht mehr',
  stimmt: 'gibt es wirklich',
};

/** Merkmale, die man beim Melden vorab setzen darf. */
export const MELDE_MERKMALE = ['sauber', 'frei', 'kostenlos', 'wagen', 'unisex'];

/** Ab so vielen Stimmen greift die Regel. */
export const SCHWELLE = { weg: 2, stimmt: 2 };

/**
 * Gebiet: Deutschland + Österreich als grobe Rechtecke. Reicht gegen Unsinn-Meldungen;
 * der genaue Grenzverlauf ist hier egal (ein Wickeltisch in Basel stört niemanden).
 */
const GEBIET = [
  { s: 47.27, w: 5.86, n: 55.06, o: 15.05 }, // DE
  { s: 46.37, w: 9.53, n: 49.03, o: 17.17 }, // AT
];

export function imGebiet(lat, lon) {
  return GEBIET.some((g) => lat >= g.s && lat <= g.n && lon >= g.w && lon <= g.o);
}

/** Größter Kartenausschnitt, den die Liste ausliefert (Grad). Schützt vor „gib mir alles“. */
export const MAX_AUSSCHNITT = { breite: 1.0, hoehe: 0.6 };

export function parseBbox(text) {
  const teile = String(text || '').split(',').map(Number);
  if (teile.length !== 4 || teile.some((n) => !Number.isFinite(n))) return { fehler: 'bbox fehlt oder ist ungültig' };
  const [w, s, o, n] = teile;
  if (w >= o || s >= n || s < -90 || n > 90 || w < -180 || o > 180) return { fehler: 'bbox ist ungültig' };
  if (o - w > MAX_AUSSCHNITT.breite || n - s > MAX_AUSSCHNITT.hoehe) return { fehler: 'zu groß', zuGross: true };
  return { w, s, o, n };
}

const LINK = /(https?:|www\.|\.(de|at|com|net|org|info|ru|io)\b|<|>)/i;
const STEUERZEICHEN = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/;

export const MIN_AUSFUELLZEIT_MS = 3000;

/** Prüft eine Meldung. Gibt { ok, wert } oder { ok:false, fehler } zurück. */
export function pruefeMeldung(body) {
  if (!body || typeof body !== 'object') return { ok: false, fehler: 'leer' };
  // Lockfeld: Menschen sehen es nicht, einfache Bots füllen es aus. Antwort sieht erfolgreich aus.
  if (body.website) return { ok: false, fehler: 'lockfeld', still: true };
  if (!(Number(body.dauer) >= MIN_AUSFUELLZEIT_MS)) return { ok: false, fehler: 'zu schnell', still: true };

  const name = String(body.name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 80) return { ok: false, fehler: 'Name: 2 bis 80 Zeichen' };
  if (LINK.test(name) || STEUERZEICHEN.test(name)) return { ok: false, fehler: 'Name: bitte ohne Links und Sonderzeichen' };

  const lat = Number(body.lat), lon = Number(body.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, fehler: 'Ort fehlt' };
  if (!imGebiet(lat, lon)) return { ok: false, fehler: 'Bisher nur Deutschland und Österreich' };

  const merkmale = Array.isArray(body.merkmale) ? [...new Set(body.merkmale)].filter((m) => MELDE_MERKMALE.includes(m)) : [];
  return { ok: true, wert: { name, lat: runde(lat), lon: runde(lon), merkmale } };
}

/** 6 Nachkommastellen ≈ 10 cm – mehr Genauigkeit speichern wir nicht. */
export function runde(x) {
  return Math.round(x * 1e6) / 1e6;
}

/** Abstand in Metern (Näherung, für kurze Strecken genau genug). */
export function abstand(a, b) {
  const r = 6371000, rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * r;
}
