// Die eine HTML-Seite. Konfiguration geht als JSON-Block mit (wird nicht ausgeführt, CSP-sicher).
export function seite(k) {
  const v = encodeURIComponent(k.version);
  const daten = JSON.stringify({ pmtiles: k.pmtilesUrl, assets: k.kartenAssets }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>wickel.cloud – Wickeltische in der Nähe</title>
<meta name="description" content="Wickeltische in Deutschland und Österreich finden, bewerten und melden. Ohne Konto, ohne Tracking.">
<meta name="theme-color" content="#f6f1e7">
<link rel="stylesheet" href="/vendor/maplibre-gl.css">
<link rel="stylesheet" href="/static/app.css?v=${v}">
<script type="application/json" id="konfig">${daten}</script>
<script src="/vendor/maplibre-gl-csp.js"></script>
<script src="/vendor/pmtiles.js"></script>
<script src="/vendor/basemaps.js"></script>
<script type="module" src="/static/app.js?v=${v}"></script>
</head>
<body>
<div id="karte" role="application" aria-label="Karte mit Wickeltischen"></div>
<header class="kopf">
  <h1 class="logo">wickel<span>.cloud</span></h1>
  <p class="status" id="status" role="status">lädt …</p>
</header>
<p class="hinweis" id="hinweis" hidden>Tippe auf die Karte, wo der Wickeltisch ist</p>
<button class="knopf knopf-ort" id="knopf-ort" type="button">◎ Wo bin ich</button>
<button class="knopf knopf-melden" id="knopf-melden" type="button">+ Wickeltisch melden</button>
<section class="naehe" aria-label="In der Nähe">
  <p class="kicker">In der Nähe</p>
  <div class="reihe" id="naehe"></div>
</section>
<section class="blatt" id="blatt" hidden aria-live="polite">
  <button class="zu" id="blatt-zu" type="button" aria-label="Schließen">×</button>
  <div id="blatt-inhalt"></div>
</section>
<noscript><p class="ohne-js">wickel.cloud braucht JavaScript für die Karte.</p></noscript>
</body>
</html>`;
}
