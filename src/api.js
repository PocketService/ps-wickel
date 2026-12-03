// Öffentliche Schnittstelle: Orte lesen, bewerten, melden. Ohne Konto, ohne Cookies.
import { Hono } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { MERKMALE, parseBbox, pruefeMeldung } from './regeln.js';
import { orteImAusschnitt, ortLesen, ortInDerNaehe, meldungAnlegen, stimmeZaehlen } from './db.js';

/**
 * IP nur für die Grenzen im Arbeitsspeicher. Hinter Caddy (TRUST_PROXY=1) zählt der letzte Eintrag in
 * X-Forwarded-For – den hat unser eigener Proxy angehängt, alles davor kann der Absender fälschen.
 */
export function ipVon(c, trustProxy = process.env.TRUST_PROXY === '1') {
  if (trustProxy) {
    const xff = c.req.header('x-forwarded-for');
    if (xff) return xff.split(',').at(-1).trim();
  }
  try { return getConnInfo(c).remote.address || 'unbekannt'; } catch { return 'unbekannt'; }
}

/**
 * Für Grenzen und Doppelstimmen zählt das Netz, nicht die Einzeladresse: Ein IPv6-Anschluss hat einen ganzen
 * /64-Block, darin kann man beliebig viele Adressen nehmen. IPv4 bleibt die einzelne Adresse.
 */
export function netzVon(adresse) {
  const a = String(adresse || '').trim().toLowerCase();
  const v4 = a.match(/^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) return v4[1];
  if (!a.includes(':')) return a || 'unbekannt';
  const [links, rechts = ''] = a.split('::');
  const l = links ? links.split(':') : [];
  const r = rechts ? rechts.split(':') : [];
  const gruppen = a.includes('::') ? [...l, ...Array(8 - l.length - r.length).fill('0'), ...r] : l;
  return gruppen.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

export function api(db, grenzen, { ip = (c) => netzVon(ipVon(c)) } = {}) {
  const app = new Hono();

  const zuViele = (c) => c.json({ fehler: 'Zu viele Anfragen, bitte kurz warten.' }, 429);

  app.get('/orte', (c) => {
    if (!grenzen.lesen.erlaubt(ip(c))) return zuViele(c);
    const b = parseBbox(c.req.query('bbox'));
    if (b.fehler) return c.json({ fehler: b.fehler, zuGross: !!b.zuGross }, 400);
    c.header('Cache-Control', 'public, max-age=30');
    return c.json({ orte: orteImAusschnitt(db, b) });
  });

  app.get('/orte/:id', (c) => {
    if (!grenzen.lesen.erlaubt(ip(c))) return zuViele(c);
    const o = ortLesen(db, Number(c.req.param('id')));
    return o ? c.json(o) : c.json({ fehler: 'nicht gefunden' }, 404);
  });

  app.post('/orte/:id/stimme', async (c) => {
    const wer = ip(c);
    if (!grenzen.stimmen.erlaubt(wer)) return zuViele(c);
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => null);
    const merkmal = body?.merkmal;
    if (!Number.isInteger(id) || !Object.hasOwn(MERKMALE, merkmal)) return c.json({ fehler: 'ungültig' }, 400);
    const an = body.an !== false;
    const schluessel = `${wer}|${id}|${merkmal}`;
    const gesperrt = merkmal === 'stimmt' && grenzen.abgestimmt.hat(`${wer}|${id}|stimmt:gesperrt`);
    const schon = gesperrt || grenzen.abgestimmt.hat(schluessel);
    // Doppelt drücken zählt nicht; zurücknehmen nur, was von hier gedrückt wurde.
    if (gesperrt || an === schon) {
      const o = ortLesen(db, id);
      return o ? c.json({ ort: o, gezaehlt: false }) : c.json({ fehler: 'nicht gefunden' }, 404);
    }
    // Ausblenden ist die einzige zerstörerische Stimme. Erst prüfen, ob der Ort existiert, dann zählen:
    // je Netz höchstens 5 pro Stunde, über alle höchstens 30 – so kann ein Anschluss den Rest nicht aussperren.
    if (merkmal === 'weg' && an) {
      if (!ortLesen(db, id)) return c.json({ fehler: 'nicht gefunden' }, 404);
      if (!grenzen.wegNetz.erlaubt(wer) || !grenzen.wegGesamt.erlaubt('alle')) return zuViele(c);
    }
    const anzahl = stimmeZaehlen(db, id, merkmal, an ? +1 : -1);
    if (anzahl === null) return c.json({ fehler: 'nicht gefunden' }, 404);
    an ? grenzen.abgestimmt.merke(schluessel) : grenzen.abgestimmt.vergiss(schluessel);
    return c.json({ ort: ortLesen(db, id), gezaehlt: true });
  });

  app.post('/orte', async (c) => {
    const wer = ip(c);
    if (!grenzen.melden.erlaubt(wer)) return zuViele(c);
    const p = pruefeMeldung(await c.req.json().catch(() => null));
    // Lockfeld/zu schnell: freundlich tun, nichts speichern
    if (!p.ok && p.still) return c.json({ ok: true }, 201);
    if (!p.ok) return c.json({ fehler: p.fehler }, 400);
    const da = ortInDerNaehe(db, p.wert.lat, p.wert.lon);
    if (da) return c.json({ fehler: 'Hier ist schon ein Wickeltisch eingetragen.', ort: ortLesen(db, da.id) }, 409);
    const id = meldungAnlegen(db, p.wert);
    for (const m of p.wert.merkmale) grenzen.abgestimmt.merke(`${wer}|${id}|${m}`);
    // Die eigene Meldung kann man nicht selbst bestätigen (Bestätigung ohne Zähler: nur gesperrt)
    grenzen.abgestimmt.merke(`${wer}|${id}|stimmt:gesperrt`);
    return c.json({ ok: true, ort: ortLesen(db, id) }, 201);
  });

  return app;
}
