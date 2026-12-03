import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { oeffne } from './db.js';
import { api } from './api.js';
import { neueGrenzen, starteAufraeumen } from './grenzen.js';
import { planen } from './osm.js';
import { seite } from './seite.js';
import { admin } from './admin.js';
import { impressum, datenschutz } from './rechtliches.js';

export function konfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    pmtilesUrl: env.PMTILES_URL || '/karte.pmtiles',
    pmtilesUpstream: env.PMTILES_UPSTREAM || '',
    kartenAssets: (env.KARTEN_ASSETS || '/karte-assets').replace(/\/$/, ''),
    kartenDatei: env.KARTEN_DATEI || '/karte/karte.pmtiles',
    osmAbgleich: env.OSM_ABGLEICH !== '0',
    version: env.GIT_SHA || 'dev',
  };
}

function herkunft(url) {
  try { return new URL(url).origin; } catch { return null; }
}

export function sicherheitsKoepfe(k) {
  const fremd = [herkunft(k.pmtilesUrl), herkunft(k.kartenAssets)].filter(Boolean);
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${fremd.join(' ')}`.trim(),
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=(), interest-cohort=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
  };
}

// Fremdbibliotheken selbst ausliefern (keine CDN, keine Google Fonts) – nur diese Liste.
const require = createRequire(import.meta.url);
const paket = (name) => dirname(require.resolve(`${name}/package.json`));
const VENDOR = {
  'maplibre-gl-csp.js': join(paket('maplibre-gl'), 'dist/maplibre-gl-csp.js'),
  'maplibre-gl-csp-worker.js': join(paket('maplibre-gl'), 'dist/maplibre-gl-csp-worker.js'),
  'maplibre-gl.css': join(paket('maplibre-gl'), 'dist/maplibre-gl.css'),
  'pmtiles.js': join(paket('pmtiles'), 'dist/pmtiles.js'),
  'basemaps.js': join(paket('@protomaps/basemaps'), 'dist/basemaps.js'),
  'fonts/grotesk-400.woff2': join(paket('@fontsource/space-grotesk'), 'files/space-grotesk-latin-400-normal.woff2'),
  'fonts/grotesk-500.woff2': join(paket('@fontsource/space-grotesk'), 'files/space-grotesk-latin-500-normal.woff2'),
  'fonts/grotesk-700.woff2': join(paket('@fontsource/space-grotesk'), 'files/space-grotesk-latin-700-normal.woff2'),
  'fonts/mono-400.woff2': join(paket('@fontsource/space-mono'), 'files/space-mono-latin-400-normal.woff2'),
  'fonts/mono-700.woff2': join(paket('@fontsource/space-mono'), 'files/space-mono-latin-700-normal.woff2'),
};
const TYP = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2' };

export function baueApp({ db, grenzen, k = konfig(), adminOpt = {} }) {
  const app = new Hono();
  const koepfe = sicherheitsKoepfe(k);
  const vendor = Object.fromEntries(Object.entries(VENDOR).map(([n, p]) => [n, readFileSync(p)]));

  app.use('*', async (c, next) => {
    await next();
    for (const [h, v] of Object.entries(koepfe)) c.res.headers.set(h, v);
  });

  app.get('/healthz', (c) => c.json({ ok: true }));

  app.get('/vendor/*', (c) => {
    const name = c.req.path.slice('/vendor/'.length);
    const inhalt = vendor[name];
    if (!inhalt) return c.notFound();
    c.header('Content-Type', TYP[name.split('.').pop()]);
    c.header('Cache-Control', 'public, max-age=31536000, immutable');
    return c.body(inhalt);
  });

  // Schriften und Symbole der Karte: im Image unter ./karte-assets (scripts/karten-assets.sh)
  app.use('/karte-assets/*', async (c, next) => { await next(); if (c.res.status === 200) c.header('Cache-Control', 'public, max-age=604800'); });
  app.use('/karte-assets/*', serveStatic({ root: './karte-assets', rewriteRequestPath: (p) => p.replace(/^\/karte-assets/, '') }));

  // Kartendatei: im Betrieb eine Datei auf dem Server (Bereichsabruf beantwortet serveStatic mit 206).
  // In der Entwicklung als Bereichsabruf von Protomaps durchgereicht.
  if (!k.pmtilesUpstream) {
    app.use('/karte.pmtiles', async (c, next) => { await next(); if (c.res.ok) c.header('Cache-Control', 'public, max-age=86400'); });
    app.get('/karte.pmtiles', serveStatic({ path: k.kartenDatei }));
  } else {
    app.get('/karte.pmtiles', async (c) => {
      const headers = { 'User-Agent': 'wickel.cloud-dev/0.1' };
      if (c.req.header('range')) headers.Range = c.req.header('range');
      const r = await fetch(k.pmtilesUpstream, { headers });
      const h = {};
      for (const n of ['content-range', 'content-type', 'etag', 'content-length']) if (r.headers.get(n)) h[n] = r.headers.get(n);
      return new Response(r.body, { status: r.status, headers: h });
    });
  }

  // Kurz cachen, dann beim Server nachfragen (Last-Modified) – sonst bleibt nach einem Update altes JS hängen
  app.use('/static/*', async (c, next) => { await next(); c.header('Cache-Control', 'no-cache'); });
  app.use('/static/*', serveStatic({ root: './public', rewriteRequestPath: (p) => p.replace(/^\/static/, '') }));
  app.use('/api/*', bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ fehler: 'zu groß' }, 413) }));
  app.route('/api', api(db, grenzen));
  app.route('/admin', admin(db, adminOpt));

  app.get('/', (c) => c.html(seite(k)));
  app.get('/impressum', (c) => c.html(impressum()));
  app.get('/datenschutz', (c) => c.html(datenschutz()));

  app.onError((err, c) => {
    console.error(err);
    return c.json({ fehler: 'interner Fehler' }, 500);
  });

  return app;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const k = konfig();
  const db = oeffne();
  const grenzen = neueGrenzen();
  starteAufraeumen(grenzen);
  if (k.osmAbgleich) planen(db);
  serve({ fetch: baueApp({ db, grenzen, k }).fetch, port: k.port, hostname: '0.0.0.0' });
  console.log(`wickel.cloud läuft auf :${k.port}`);
}
