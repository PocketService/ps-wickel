// Impressum und Datenschutz als eigene, schlichte Seiten (ohne Skripte).
const KONTAKT = 'wickel@pocket-service.com';
const STAND = 'Dezember 2026';

function rahmen(titel, inhalt) {
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titel} – wickel.cloud</title><link rel="stylesheet" href="/static/app.css"><link rel="stylesheet" href="/static/text.css"></head>
<body class="text"><header class="text-kopf"><a class="logo" href="/">wickel<span>.cloud</span></a>
<nav><a href="/impressum">Impressum</a> · <a href="/datenschutz">Datenschutz</a></nav></header>
<main>${inhalt}</main></body></html>`;
}

export function impressum() {
  return rahmen('Impressum', `<h1>Impressum</h1>
<p>wickel.cloud ist ein Projekt von Pocket Service.</p>
<h2>Anbieter</h2>
<p>Pocket Service Digital e.U.<br>Inhaber: Konstantin Michalek<br>Klosterneuburger Gasse 62<br>3400 Klosterneuburg, Österreich</p>
<p>E-Mail: <a href="mailto:${KONTAKT}">${KONTAKT}</a></p>
<h2>Firmenangaben</h2>
<p>Unternehmensgegenstand: Dienstleistung in der automatischen Datenverarbeitung und Informationstechnik<br>
UID-Nummer: ATU76469304<br>GISA-Zahl: 38750779<br>Firmenbuchnummer: FN 550448 h, Firmenbuchgericht: Bezirksgericht Korneuburg<br>
Firmensitz: 3400 Klosterneuburg<br>Aufsichtsbehörde: Bezirkshauptmannschaft Tulln, Außenstelle Klosterneuburg<br>
Berufsrecht: Gewerbeordnung, <a href="https://www.ris.bka.gv.at">www.ris.bka.gv.at</a></p>
<h2>Blattlinie</h2>
<p>wickel.cloud zeigt, wo man unterwegs ein Baby wickeln kann. Die Seite ist kostenlos und werbefrei.</p>
<h2>Kartendaten</h2>
<p>Wickeltische und Karte: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende (ODbL),
Kartenbild mit <a href="https://protomaps.com">Protomaps</a>. Angaben ohne Gewähr – Wickeltische können sich ändern.
Gemeldete Orte tragen Menschen ein, die die Seite nutzen.</p>
<h2>Quellcode</h2>
<p>Offen unter der AGPL-3.0: <a href="https://github.com/PocketService/ps-wickel">github.com/PocketService/ps-wickel</a></p>`);
}

export function datenschutz() {
  return rahmen('Datenschutz', `<h1>Datenschutz</h1>
<p class="kurz">Kurz gesagt: Wir speichern nichts über dich. Kein Konto, keine Cookies, kein Tracking, keine Werbung.</p>

<h2>Wer ist verantwortlich?</h2>
<p>Pocket Service Digital e.U., Konstantin Michalek, Klosterneuburger Gasse 62, 3400 Klosterneuburg, Österreich.
E-Mail: <a href="mailto:${KONTAKT}">${KONTAKT}</a></p>

<h2>Was passiert, wenn du die Seite aufrufst?</h2>
<p>Dein Gerät schickt wie bei jeder Website seine IP-Adresse mit. Unser Server nutzt sie nur, um Missbrauch zu bremsen:
zum Beispiel, damit niemand tausendfach abstimmt oder Orte massenhaft ausblendet. Dafür bleibt sie höchstens
24 Stunden im Arbeitsspeicher und wird nie auf die Festplatte geschrieben. Es gibt keine Zugriffsprotokolle.
Grundlage ist unser berechtigtes Interesse an einer funktionierenden, fairen Seite (Art. 6 Abs. 1 lit. f DSGVO).</p>

<h2>Dein Standort</h2>
<p>Wenn du auf „Wo bin ich“ tippst, fragt dein Browser um Erlaubnis. Der Standort bleibt in deinem Browser. Unser Server
bekommt nur den Kartenausschnitt, für den er Wickeltische schicken soll, und speichert ihn nicht.</p>

<h2>Bewerten und Melden</h2>
<p>Wenn du einen Ort bewertest, zählen wir nur die Summe (zum Beispiel „sauber: 4“). Wer was gedrückt hat, speichern wir nicht.
Damit du deine Stimme zurücknehmen kannst, merkt sich dein Browser selbst, was du gedrückt hast (im lokalen Speicher
deines Geräts, nicht bei uns). Du kannst das jederzeit über die Browser-Einstellungen löschen.</p>
<p>Wenn du einen Wickeltisch meldest, speichern wir den Ort, den Namen, den du eingibst, und die angekreuzten Merkmale.
Das ist öffentlich sichtbar. Bitte schreib keine Namen von Personen hinein.</p>

<h2>Keine fremden Dienste</h2>
<p>Karte, Schriften und Programmteile kommen von unserem eigenen Server. Erst wenn du auf „Weg dorthin“ tippst, öffnet
sich openstreetmap.org; dort gilt deren <a href="https://wiki.osmfoundation.org/wiki/Privacy_Policy">Datenschutzerklärung</a>.</p>

<h2>Hosting</h2>
<p>Der Server steht in einem Rechenzentrum in Düsseldorf (Deutschland). Betreiber ist Hostinger International Ltd.
(Larnaka, Zypern). Mit Hostinger besteht ein Vertrag zur Auftragsverarbeitung.</p>

<h2>Deine Rechte</h2>
<p>Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch.
Weil wir nichts über dich speichern, gibt es meist nichts herauszugeben. Wenn du eine Meldung entfernt haben
möchtest, schreib uns an <a href="mailto:${KONTAKT}">${KONTAKT}</a>.
Beschweren kannst du dich bei der österreichischen Datenschutzbehörde (<a href="https://www.dsb.gv.at">dsb.gv.at</a>).</p>

<p class="stand">Stand: ${STAND}</p>`);
}
