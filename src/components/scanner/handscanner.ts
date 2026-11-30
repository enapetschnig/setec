/**
 * Android-Scanner mit eingebautem Lesegerät und Tastatur (MDE, z. B. Zebra, Urovo, Honeywell) — Christoph
 * 30.11.2026: „QR-Code scannen, dann gleich fragen: Anzahl — 2, 3, je nach Einheit Meter oder Stück“.
 *
 * Solche Geräte „tippen“ den gelesenen Code wie eine Tastatur (Keyboard-Wedge) und schicken Enter. Das ist
 * viel schneller als ein Mensch tippt — daran erkennt der Scanner-Dialog das Gerät und merkt es sich (je Gerät,
 * localStorage): Kamera startet nicht mehr von selbst, das Eingabefeld hat den Fokus, nach jedem Scan
 * wird die Menge abgefragt (abschaltbar).
 */

const GERAET = "scanner-handscanner";
const MENGE_FRAGEN = "scanner-menge-fragen";

function lesen(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}
function schreiben(k: string, v: string) {
  try { localStorage.setItem(k, v); } catch { /* privates Fenster */ }
}

export const istHandscanner = () => lesen(GERAET) === "1";
export const handscannerMerken = () => schreiben(GERAET, "1");
export const handscannerVergessen = () => {
  try { localStorage.removeItem(GERAET); } catch { /* egal */ }
};

/** Menge nach jedem Scan abfragen? Selbst gewählt gilt; sonst an, wenn das Gerät ein Handscanner ist. */
export function mengeFragenLesen(): boolean {
  const v = lesen(MENGE_FRAGEN);
  return v === null ? istHandscanner() : v === "1";
}
export const mengeFragenGewaehlt = () => lesen(MENGE_FRAGEN) !== null;
export const mengeFragenSetzen = (an: boolean) => schreiben(MENGE_FRAGEN, an ? "1" : "0");

/** Höchstens so viel Zeit (ms) zwischen zwei Zeichen, damit es als Scanner gilt — Menschen tippen ≥ 80 ms */
export const SCANNER_ABSTAND_MS = 45;

/**
 * Kamen diese Zeichen vom Scanner? Mindestens 4 Zeichen, die Abstände im Mittel unter `SCANNER_ABSTAND_MS`
 * und keiner über dem Doppelten (ein Mensch macht mal eine Pause).
 */
export function vomScanner(zeiten: number[]): boolean {
  if (zeiten.length < 4) return false;
  const abstaende = zeiten.slice(1).map((t, i) => t - zeiten[i]);
  const mittel = abstaende.reduce((s, a) => s + a, 0) / abstaende.length;
  return mittel < SCANNER_ABSTAND_MS && abstaende.every((a) => a < SCANNER_ABSTAND_MS * 2);
}

/**
 * Ist das eine Menge (z. B. „3“, „12,5“, „0,25“) — oder hat der Scanner schon den nächsten Code ins
 * Mengenfeld getippt? Strichcodes haben ≥ 7 Ziffern oder Buchstaben/Zeichen; Mengen höchstens 6 Stellen
 * vor und 3 nach dem Komma.
 */
export function istMengeEingabe(s: string): boolean {
  return /^\d{1,6}([.,]\d{1,3})?$/.test(s.trim());
}
