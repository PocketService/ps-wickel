import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oeffne, meldungAnlegen } from '../src/db.js';
import { neueGrenzen } from '../src/grenzen.js';
import { adminKonfig } from '../src/admin.js';
import { baueApp, konfig } from '../src/server.js';

const ISSUER = 'https://sso.test/application/o/ps-wickel/';
const ENV = { OIDC_ISSUER: ISSUER, OIDC_CLIENT_ID: 'cid', OIDC_CLIENT_SECRET: 'geheim',
  OIDC_REDIRECT_URI: 'http://localhost/admin/callback', SESSION_SECRET: 'x'.repeat(40) };

function fakeAnbieter({ gruppen = ['ps-admin'], nonce: nonceUeberschreiben } = {}) {
  let nonce;
  const json = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const fetchFn = async (url, opt = {}) => {
    if (url.endsWith('.well-known/openid-configuration')) return json({ issuer: ISSUER,
      authorization_endpoint: 'https://sso.test/authorize', token_endpoint: 'https://sso.test/token', userinfo_endpoint: 'https://sso.test/userinfo' });
    if (url === 'https://sso.test/token') {
      assert.match(String(opt.body), /code_verifier=/);
      const nutzlast = Buffer.from(JSON.stringify({ iss: ISSUER, aud: 'cid', nonce: nonceUeberschreiben ?? nonce })).toString('base64url');
      return json({ access_token: 'at', id_token: `e30.${nutzlast}.sig` });
    }
    if (url === 'https://sso.test/userinfo') return json({ preferred_username: 'konstantin', groups: gruppen });
    throw new Error('unerwartet ' + url);
  };
  return { fetchFn, merkeNonce: (n) => { nonce = n; } };
}

const kekse = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

async function anmelden(app, anbieter) {
  const login = await app.request('/admin/login', { headers: { host: 'localhost' } });
  assert.equal(login.status, 302);
  const ziel = new URL(login.headers.get('location'));
  anbieter.merkeNonce(ziel.searchParams.get('nonce'));
  assert.equal(ziel.searchParams.get('code_challenge_method'), 'S256');
  return app.request(`/admin/callback?code=abc&state=${ziel.searchParams.get('state')}`, { headers: { host: 'localhost', cookie: kekse(login) } });
}

function aufbau(opt) {
  const db = oeffne(':memory:');
  const anbieter = fakeAnbieter(opt);
  const app = baueApp({ db, grenzen: neueGrenzen(), k: { ...konfig({}), osmAbgleich: false },
    adminOpt: { k: adminKonfig(ENV), fetchFn: anbieter.fetchFn } });
  return { db, app, anbieter };
}

test('Admin: ohne Einrichtung 503', async () => {
  const app = baueApp({ db: oeffne(':memory:'), grenzen: neueGrenzen(), k: { ...konfig({}), osmAbgleich: false }, adminOpt: { k: adminKonfig({}) } });
  assert.equal((await app.request('/admin')).status, 503);
});

test('Admin: ohne Sitzung zur Anmeldung', async () => {
  const { app } = aufbau();
  const r = await app.request('/admin');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/admin/login');
});

test('Admin: Anmeldung, Liste, Freigeben – nur mit gleicher Herkunft', async () => {
  const { app, db, anbieter } = aufbau();
  const id = meldungAnlegen(db, { name: 'Neu-Ort', lat: 52.5, lon: 13.4, merkmale: [] });
  const cb = await anmelden(app, anbieter);
  assert.equal(cb.status, 302);
  const sitzung = kekse(cb);
  assert.match(cb.headers.get('set-cookie'), /HttpOnly/i);

  const liste = await app.request('/admin', { headers: { cookie: sitzung } });
  assert.equal(liste.status, 200);
  assert.match(await liste.text(), /Neu-Ort/);

  const fremd = await app.request(`/admin/orte/${id}/freigeben`, { method: 'POST', headers: { cookie: sitzung, host: 'localhost', origin: 'https://boese.example' } });
  assert.equal(fremd.status, 403);
  const quer = await app.request(`/admin/orte/${id}/freigeben`, { method: 'POST', headers: { cookie: sitzung, host: 'localhost', origin: 'null', 'sec-fetch-site': 'cross-site' } });
  assert.equal(quer.status, 403);
  // So schickt es ein echter Browser bei no-referrer
  const ok = await app.request(`/admin/orte/${id}/freigeben`, { method: 'POST', headers: { cookie: sitzung, host: 'localhost', origin: 'null', 'sec-fetch-site': 'same-origin' } });
  assert.equal(ok.status, 302);
  assert.equal(db.prepare('SELECT status FROM ort WHERE id = ?').get(id).status, 'aktiv');
});

test('Admin: Zurückholen setzt „gibt es nicht mehr“ zurück', async () => {
  const { app, db, anbieter } = aufbau();
  const id = meldungAnlegen(db, { name: 'Weg-Ort', lat: 52.5, lon: 13.4, merkmale: [] });
  db.prepare(`INSERT INTO zaehler (ort_id, merkmal, anzahl) VALUES (?, 'weg', 2)`).run(id);
  db.prepare(`UPDATE ort SET status = 'ausgeblendet' WHERE id = ?`).run(id);
  const sitzung = kekse(await anmelden(app, anbieter));
  await app.request(`/admin/orte/${id}/zurueckholen`, { method: 'POST', headers: { cookie: sitzung, host: 'localhost', origin: 'http://localhost' } });
  assert.equal(db.prepare('SELECT status FROM ort WHERE id = ?').get(id).status, 'aktiv');
  assert.equal(db.prepare(`SELECT anzahl FROM zaehler WHERE ort_id = ? AND merkmal = 'weg'`).get(id).anzahl, 0);
});

test('Admin: falsche Gruppe oder falsche Nonce kommen nicht rein', async () => {
  const a = aufbau({ gruppen: ['irgendwer'] });
  assert.equal((await anmelden(a.app, a.anbieter)).status, 403);
  const b = aufbau({ nonce: 'falsch' });
  assert.equal((await anmelden(b.app, b.anbieter)).status, 401);
});

test('Admin: gefälschtes Sitzungs-Cookie zählt nicht', async () => {
  const { app } = aufbau();
  const r = await app.request('/admin', { headers: { cookie: `wc_admin=${encodeURIComponent(JSON.stringify({ name: 'x', bis: Date.now() + 1e9 }))}.AAAA` } });
  assert.equal(r.status, 302);
});
