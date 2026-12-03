// Admin-Seite: Anmeldung über OIDC (Authentik), Freigeben / Ausblenden / Zurückholen.
// Einziges Cookie der Anwendung: die Admin-Sitzung (signiert, HttpOnly, nur unter /admin).
import { Hono } from 'hono';
import { getSignedCookie, setSignedCookie, deleteCookie } from 'hono/cookie';
import { createHash, randomBytes } from 'node:crypto';
import { setzeStatus, letzterGuterAbgleich } from './db.js';

const SITZUNG = 'wc_admin';
const ANMELDUNG = 'wc_login';
const DAUER_S = 8 * 3600;

export function adminKonfig(env = process.env) {
  const k = {
    issuer: (env.OIDC_ISSUER || '').replace(/\/?$/, '/'),
    clientId: env.OIDC_CLIENT_ID || '',
    clientSecret: env.OIDC_CLIENT_SECRET || '',
    redirect: env.OIDC_REDIRECT_URI || '',
    geheim: env.SESSION_SECRET || '',
    gruppen: (env.ADMIN_GRUPPEN || 'ps-admin,wickel-admin').split(',').map((s) => s.trim()).filter(Boolean),
  };
  k.aktiv = !!(env.OIDC_ISSUER && k.clientId && k.clientSecret && k.redirect && k.geheim.length >= 32);
  k.sicher = k.redirect.startsWith('https://');
  return k;
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function ladeOidc(k, fetchFn) {
  const r = await fetchFn(`${k.issuer}.well-known/openid-configuration`);
  if (!r.ok) throw new Error(`OIDC-Konfiguration nicht erreichbar (${r.status})`);
  return r.json();
}

function rahmen(titel, inhalt) {
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(titel)} – wickel.cloud</title>
<link rel="stylesheet" href="/static/app.css"><link rel="stylesheet" href="/static/admin.css"></head>
<body class="admin"><header class="admin-kopf"><h1 class="logo">wickel<span>.cloud</span> <small>Admin</small></h1>${inhalt.kopf || ''}</header>
<main>${inhalt.main}</main></body></html>`;
}

/**
 * Gleiche Herkunft für Schreib-Aktionen (zusätzlich zu SameSite=Lax). Wegen Referrer-Policy no-referrer schicken
 * Browser bei Formularen „Origin: null“ – maßgeblich ist daher Sec-Fetch-Site, das Seiten nicht setzen können.
 */
function gleicheHerkunft(c) {
  const seite = c.req.header('sec-fetch-site');
  if (seite) return seite === 'same-origin';
  const origin = c.req.header('origin');
  if (!origin || origin === 'null') return false;
  const host = c.req.header('x-forwarded-host') || c.req.header('host');
  try { return new URL(origin).host === host; } catch { return false; }
}

export function admin(db, { k = adminKonfig(), fetchFn = fetch } = {}) {
  const app = new Hono();
  let entdeckung;
  const oidc = async () => (entdeckung ||= await ladeOidc(k, fetchFn));

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Robots-Tag', 'noindex');
    if (!k.aktiv) return c.html(rahmen('Admin', { main: '<p>Admin-Anmeldung ist nicht eingerichtet.</p>' }), 503);
    await next();
  });

  const cookieOpt = (maxAge) => ({ path: '/admin', httpOnly: true, secure: k.sicher, sameSite: 'Lax', maxAge });

  async function wer(c) {
    const roh = await getSignedCookie(c, k.geheim, SITZUNG);
    if (!roh) return null;
    try {
      const s = JSON.parse(roh);
      return s.bis > Date.now() ? s : null;
    } catch { return null; }
  }

  app.get('/login', async (c) => {
    const o = await oidc();
    const state = b64url(randomBytes(24)), nonce = b64url(randomBytes(24)), verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    await setSignedCookie(c, ANMELDUNG, JSON.stringify({ state, nonce, verifier }), k.geheim, cookieOpt(600));
    const u = new URL(o.authorization_endpoint);
    u.search = new URLSearchParams({ response_type: 'code', client_id: k.clientId, redirect_uri: k.redirect,
      scope: 'openid profile email ps-oidc-groups', state, nonce, code_challenge: challenge, code_challenge_method: 'S256' });
    return c.redirect(u.href);
  });

  app.get('/callback', async (c) => {
    const roh = await getSignedCookie(c, k.geheim, ANMELDUNG);
    deleteCookie(c, ANMELDUNG, { path: '/admin' });
    const a = roh ? JSON.parse(roh) : null;
    if (!a || c.req.query('state') !== a.state || !c.req.query('code')) return c.text('Anmeldung abgelaufen, bitte neu starten.', 400);
    const o = await oidc();
    // Code gegen Token tauschen – direkt beim Anbieter über TLS, als vertraulicher Client mit PKCE
    const t = await fetchFn(o.token_endpoint, { method: 'POST', headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(`${encodeURIComponent(k.clientId)}:${encodeURIComponent(k.clientSecret)}`).toString('base64') },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: c.req.query('code'), redirect_uri: k.redirect, code_verifier: a.verifier }) });
    if (!t.ok) return c.text('Anmeldung fehlgeschlagen.', 401);
    const token = await t.json();
    const id = JSON.parse(Buffer.from(String(token.id_token).split('.')[1] || '', 'base64url').toString() || '{}');
    const audOk = id.aud === k.clientId || (Array.isArray(id.aud) && id.aud.includes(k.clientId));
    if (id.nonce !== a.nonce || !audOk || id.iss !== o.issuer) {
      return c.text('Anmeldung fehlgeschlagen.', 401);
    }
    const ui = await fetchFn(o.userinfo_endpoint, { headers: { Authorization: `Bearer ${token.access_token}` } });
    if (!ui.ok) return c.text('Anmeldung fehlgeschlagen.', 401);
    const info = await ui.json();
    const gruppen = Array.isArray(info.groups) ? info.groups : [];
    if (!gruppen.some((g) => k.gruppen.includes(g))) return c.text('Kein Zugang.', 403);
    await setSignedCookie(c, SITZUNG, JSON.stringify({ name: info.preferred_username || info.name || 'admin', bis: Date.now() + DAUER_S * 1000 }),
      k.geheim, cookieOpt(DAUER_S));
    return c.redirect('/admin');
  });

  app.post('/logout', async (c) => {
    if (!gleicheHerkunft(c)) return c.text('Abgelehnt.', 403);
    deleteCookie(c, SITZUNG, { path: '/admin' });
    return c.redirect('/');
  });

  app.get('/', async (c) => {
    const s = await wer(c);
    if (!s) return c.redirect('/admin/login');
    const neu = db.prepare(`SELECT o.*, (SELECT group_concat(merkmal || ' ' || anzahl, ', ') FROM zaehler z WHERE z.ort_id = o.id AND anzahl > 0) AS z
      FROM ort o WHERE status = 'ungeprueft' ORDER BY angelegt DESC LIMIT 200`).all();
    const weg = db.prepare(`SELECT o.*, (SELECT grund FROM ereignis e WHERE e.ort_id = o.id ORDER BY e.id DESC LIMIT 1) AS grund
      FROM ort o WHERE status = 'ausgeblendet' ORDER BY geaendert DESC LIMIT 200`).all();
    const abgleich = letzterGuterAbgleich(db);
    const fehler = db.prepare(`SELECT wann, meldung FROM abgleich WHERE ok = 0 ORDER BY id DESC LIMIT 1`).get();
    const knopf = (id, aktion, text) => `<form method="post" action="/admin/orte/${id}/${aktion}"><button class="tag" type="submit">${text}</button></form>`;
    const zeile = (o, knoepfe, extra = '') => `<li class="admin-ort"><div><b>${esc(o.name)}</b>
      <span class="marke">${o.quelle === 'osm' ? 'OSM' : 'gemeldet'}</span> <small>${esc(o.angelegt)}</small><br>
      <a class="weg" href="/?ort=${o.id}" target="_blank" rel="noopener">auf der Karte</a> ${extra}</div><div class="admin-knoepfe">${knoepfe}</div></li>`;
    return c.html(rahmen('Admin', {
      kopf: `<form method="post" action="/admin/logout"><button class="tag" type="submit">${esc(s.name)} abmelden</button></form>`,
      main: `<section><p class="kicker">OSM-Abgleich</p><p>${abgleich ? `zuletzt ${esc(abgleich.wann)} UTC, ${abgleich.anzahl} Orte` : 'noch keiner'}${fehler ? `<br><small>letzter Fehler ${esc(fehler.wann)}: ${esc(fehler.meldung)}</small>` : ''}</p></section>
<section><p class="kicker">Neu gemeldet (${neu.length})</p><ul class="admin-liste">${neu.map((o) => zeile(o,
        knopf(o.id, 'freigeben', 'Freigeben') + knopf(o.id, 'ausblenden', 'Ausblenden'), o.z ? `<small>${esc(o.z)}</small>` : '')).join('') || '<li class="leer">Nichts offen.</li>'}</ul></section>
<section><p class="kicker">Ausgeblendet (${weg.length})</p><ul class="admin-liste">${weg.map((o) => zeile(o,
        knopf(o.id, 'zurueckholen', 'Zurückholen'), o.grund ? `<small>${esc(o.grund)}</small>` : '')).join('') || '<li class="leer">Nichts ausgeblendet.</li>'}</ul></section>`,
    }));
  });

  app.post('/orte/:id/:aktion', async (c) => {
    const s = await wer(c);
    if (!s) return c.redirect('/admin/login');
    if (!gleicheHerkunft(c)) return c.text('Abgelehnt.', 403);
    const id = Number(c.req.param('id'));
    const ort = db.prepare('SELECT id, status FROM ort WHERE id = ?').get(id);
    if (!ort) return c.text('Nicht gefunden.', 404);
    const aktion = c.req.param('aktion');
    const grund = `von ${s.name}`;
    if (aktion === 'freigeben' && ort.status === 'ungeprueft') setzeStatus(db, id, 'aktiv', `freigegeben ${grund}`);
    else if (aktion === 'ausblenden') setzeStatus(db, id, 'ausgeblendet', `ausgeblendet ${grund}`);
    else if (aktion === 'zurueckholen' && ort.status === 'ausgeblendet') {
      // „gibt es nicht mehr“ zurücksetzen, sonst blendet die nächste Stimme gleich wieder aus
      db.prepare(`UPDATE zaehler SET anzahl = 0, geaendert = datetime('now') WHERE ort_id = ? AND merkmal = 'weg'`).run(id);
      setzeStatus(db, id, 'aktiv', `zurückgeholt ${grund}`);
    } else return c.text('Ungültig.', 400);
    return c.redirect('/admin');
  });

  return app;
}
