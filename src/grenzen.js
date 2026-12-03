// Grenzen gegen Missbrauch – nur im Arbeitsspeicher, nie auf der Platte.
// Nach Ablauf (bzw. bei Neustart) ist alles vergessen. Bewusst so: datensparsam vor lückenlos.

export class Fenster {
  /** Höchstens `max` Ereignisse je Schlüssel in `ms` Millisekunden (festes Zeitfenster). */
  constructor(max, ms) {
    this.max = max;
    this.ms = ms;
    this.eintraege = new Map();
  }

  erlaubt(schluessel, jetzt = Date.now()) {
    const e = this.eintraege.get(schluessel);
    if (!e || jetzt - e.start >= this.ms) {
      this.eintraege.set(schluessel, { start: jetzt, n: 1 });
      return true;
    }
    if (e.n >= this.max) return false;
    e.n++;
    return true;
  }

  aufraeumen(jetzt = Date.now()) {
    for (const [k, e] of this.eintraege) if (jetzt - e.start >= this.ms) this.eintraege.delete(k);
  }
}

export class Gedaechtnis {
  /** Merkt sich Schlüssel für `ms` Millisekunden (z. B. „diese IP hat hier schon abgestimmt“). */
  constructor(ms) {
    this.ms = ms;
    this.eintraege = new Map();
  }

  hat(schluessel, jetzt = Date.now()) {
    const t = this.eintraege.get(schluessel);
    if (t === undefined) return false;
    if (jetzt - t >= this.ms) { this.eintraege.delete(schluessel); return false; }
    return true;
  }

  merke(schluessel, jetzt = Date.now()) { this.eintraege.set(schluessel, jetzt); }
  vergiss(schluessel) { this.eintraege.delete(schluessel); }

  aufraeumen(jetzt = Date.now()) {
    for (const [k, t] of this.eintraege) if (jetzt - t >= this.ms) this.eintraege.delete(k);
  }
}

const MINUTE = 60_000, STUNDE = 60 * MINUTE;

export function neueGrenzen() {
  return {
    lesen: new Fenster(300, MINUTE),
    stimmen: new Fenster(60, STUNDE),
    melden: new Fenster(5, STUNDE),
    wegNetz: new Fenster(5, STUNDE),
    wegGesamt: new Fenster(30, STUNDE),
    abgestimmt: new Gedaechtnis(24 * STUNDE),
  };
}

export function starteAufraeumen(grenzen) {
  return setInterval(() => Object.values(grenzen).forEach((g) => g.aufraeumen()), 10 * MINUTE).unref();
}
