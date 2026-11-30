import { KUNDE } from "@/kunde.config";
import { pdfText } from "@/components/regie/regieLogik";

/**
 * QR-Etiketten für Artikel (Stefan 30.11.2026: „das Format soll auswählbar
 * sein … darunter klein der Artikel“). Der Code ist die Adresse des Artikels
 * in der App (`/artikel/<id>`) — wie beim Anlagen-Aufkleber. Jeder Artikel
 * hat ihn also von selbst, er bleibt gleich, auch wenn sich Name, Nummer oder
 * Preis ändern. Die App-Scanner erkennen ihn (`artikelIdAusCode` in
 * `artikelZuCode`), die normale Handy-Kamera öffnet den Artikel.
 *
 * Formate: A4-Bögen (mehrere Etiketten je Seite, „ab Feld“ für angebrauchte
 * Bögen) und Etikettendrucker (eine Seite je Etikett in Etikettengröße).
 */

export type EtikettFormat = {
  id: string;
  name: string;
  /** z. B. passende Etiketten zum Nachkaufen */
  unter: string;
  breite: number;
  hoehe: number;
  /** nur A4-Bögen */
  bogen?: { spalten: number; zeilen: number; links: number; oben: number; abstandX: number; abstandY: number };
  /** Zeilen für den Artikelnamen unter dem QR-Code */
  namenZeilen: number;
  /** Schriftgröße des Namens in pt */
  schrift: number;
  /** Artikelnummer als eigene graue Zeile (nur wo Platz ist) */
  nummer: boolean;
};

export const ETIKETT_FORMATE: EtikettFormat[] = [
  {
    id: "a4-24", name: "A4-Bogen · 24 Stück · 70 × 37 mm", unter: "z. B. Avery Zweckform 3474",
    breite: 70, hoehe: 37, bogen: { spalten: 3, zeilen: 8, links: 0, oben: 0.5, abstandX: 0, abstandY: 0 },
    namenZeilen: 2, schrift: 7, nummer: true,
  },
  {
    id: "a4-40", name: "A4-Bogen · 40 Stück · 52,5 × 29,7 mm", unter: "z. B. Avery Zweckform 3651",
    breite: 52.5, hoehe: 29.7, bogen: { spalten: 4, zeilen: 10, links: 0, oben: 0, abstandX: 0, abstandY: 0 },
    namenZeilen: 2, schrift: 6, nummer: false,
  },
  {
    id: "a4-65", name: "A4-Bogen · 65 Stück · 38,1 × 21,2 mm", unter: "z. B. Avery L7651 — sehr klein, für Fächer und Kisten",
    breite: 38.1, hoehe: 21.2, bogen: { spalten: 5, zeilen: 13, links: 4.65, oben: 10.7, abstandX: 2.5, abstandY: 0 },
    namenZeilen: 1, schrift: 5, nummer: false,
  },
  {
    id: "rolle-62x29", name: "Etikettendrucker · 62 × 29 mm", unter: "z. B. Brother DK-11209",
    breite: 62, hoehe: 29, namenZeilen: 2, schrift: 6, nummer: false,
  },
  {
    id: "rolle-62x40", name: "Etikettendrucker · 62 × 40 mm", unter: "Endlosrolle 62 mm, z. B. Brother DK-22205",
    breite: 62, hoehe: 40, namenZeilen: 2, schrift: 7, nummer: true,
  },
  {
    id: "rolle-54x25", name: "Etikettendrucker · 54 × 25 mm", unter: "z. B. Dymo 11352",
    breite: 54, hoehe: 25, namenZeilen: 1, schrift: 6, nummer: false,
  },
  {
    id: "rolle-40x30", name: "Etikettendrucker · 40 × 30 mm", unter: "z. B. Zebra, Brother oder Thermodrucker mit 40 × 30 mm",
    breite: 40, hoehe: 30, namenZeilen: 2, schrift: 6, nummer: false,
  },
];

/** Grenzen für „Eigenes Maß“ (Etikettendrucker, eine Seite je Etikett) */
export const EIGEN_MIN = 20;
export const EIGEN_MAX = 150;
export const EIGEN_ID = "eigen";

/**
 * Etikettendrucker mit frei eingetipptem Maß (Stefan 30.11.: „generell einstellen können“).
 * Schrift und Zeilen wachsen mit der Höhe; ungültige Werte → null.
 */
export function eigenesFormat(breite: number, hoehe: number): EtikettFormat | null {
  if (![breite, hoehe].every((v) => Number.isFinite(v) && v >= EIGEN_MIN && v <= EIGEN_MAX)) return null;
  const b = Math.round(breite * 10) / 10, h = Math.round(hoehe * 10) / 10;
  const zahl = (v: number) => String(v).replace(".", ",");
  return {
    id: EIGEN_ID, name: `Etikettendrucker · ${zahl(b)} × ${zahl(h)} mm`, unter: "eigenes Maß",
    breite: b, hoehe: h,
    namenZeilen: h >= 28 ? 2 : 1,
    schrift: h < 24 ? 5 : h < 36 ? 6 : 7,
    nummer: h >= 36,
  };
}

/** Ist der QR-Code auf diesem Format groß genug (≥ 12 mm), um zuverlässig gescannt zu werden? */
export const qrGrossGenug = (f: EtikettFormat) => etikettAufbau(f).qr >= 12;

export const STANDARD_FORMAT = ETIKETT_FORMATE[0];

export function formatVon(id: string | null | undefined): EtikettFormat {
  return ETIKETT_FORMATE.find((f) => f.id === id) ?? STANDARD_FORMAT;
}

/** Felder je A4-Bogen (1 beim Etikettendrucker) */
export const felderJeSeite = (f: EtikettFormat) => (f.bogen ? f.bogen.spalten * f.bogen.zeilen : 1);

export function artikelAdresse(id: string): string {
  return `${KUNDE.appAdresse.replace(/\/+$/, "")}/artikel/${id}`;
}

const UUID = /\/artikel\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![0-9a-f-])/i;

/**
 * Artikel-ID aus einem gelesenen QR-Code. Jede Adresse mit `/artikel/<id>`
 * zählt — auch die alten Domains der App (mayr…, setec-gmbh.vercel.app).
 */
export function artikelIdAusCode(code: string | null | undefined): string | null {
  const m = UUID.exec(String(code ?? "").trim());
  return m ? m[1].toLowerCase() : null;
}

/** Linke obere Ecke von Feld `feld` (0-basiert, zeilenweise von links oben) auf seiner Seite */
export function feldPosition(f: EtikettFormat, feld: number): { seite: number; x: number; y: number } {
  const n = felderJeSeite(f);
  const seite = Math.floor(feld / n);
  if (!f.bogen) return { seite, x: 0, y: 0 };
  const i = feld % n;
  const spalte = i % f.bogen.spalten;
  const zeile = Math.floor(i / f.bogen.spalten);
  return {
    seite,
    x: f.bogen.links + spalte * (f.breite + f.bogen.abstandX),
    y: f.bogen.oben + zeile * (f.hoehe + f.bogen.abstandY),
  };
}

export type EtikettArtikel = { id: string; bezeichnung: string; artikelnummer?: string | null };

/** Maße innerhalb eines Etiketts: QR oben mittig, darunter der Name (klein), ggf. die Nummer */
export function etikettAufbau(f: EtikettFormat) {
  const rand = f.hoehe < 24 ? 1.2 : 2;
  const zeile = f.schrift * 0.3528 * 1.15; // pt → mm, mit Zeilenabstand
  const text = zeile * (f.namenZeilen + (f.nummer ? 1 : 0));
  const luecke = 0.8;
  const qr = Math.max(8, Math.min(f.breite - 2 * rand, f.hoehe - 2 * rand - luecke - text));
  return { rand, zeile, qr, qrX: (f.breite - qr) / 2, qrY: rand, textY: rand + qr + luecke };
}

type QrMuster = { size: number; get: (zeile: number, spalte: number) => number | boolean };
type Zeichenflaeche = { setFillColor: (r: number, g: number, b: number) => unknown; rect: (x: number, y: number, w: number, h: number, stil: string) => unknown };

/**
 * QR-Code als Vektor (schwarze Rechtecke, je Zeile zusammengefasst) — scharf bei jeder Druckerauflösung.
 * Als eingebettetes Bild wurde er beim Skalieren unscharf, und Leser scheiterten an den kleinen Formaten.
 */
export function qrZeichnen(pdf: Zeichenflaeche, q: QrMuster, x: number, y: number, groesse: number) {
  const modul = groesse / q.size;
  pdf.setFillColor(0, 0, 0);
  for (let z = 0; z < q.size; z++) {
    let s = 0;
    while (s < q.size) {
      if (!q.get(z, s)) { s++; continue; }
      const anfang = s;
      while (s < q.size && q.get(z, s)) s++;
      // 0,01 mm Überlappung nach unten: keine hellen Haarlinien zwischen den Zeilen in Bildschirm-Vorschauen
      pdf.rect(x + anfang * modul, y + z * modul, (s - anfang) * modul, modul + 0.01, "F");
    }
  }
}

type QrModul = typeof import("qrcode");
type ZxingModul = typeof import("@zxing/library");

/** Größen (Pixel je Modul), in denen ein Code für den App-Scanner lesbar sein muss — etwa die Spanne im Kamerabild */
const PRUEF_PIXEL = [3, 4, 5, 6, 8, 10];

/**
 * QR-Muster, das der Leser des App-Scanners (zxing, am iPhone ohne BarcodeDetector) in jeder Größe findet.
 * zxing übersieht ~10 % aller gültigen Codes in manchen Größen — je nach Maske (von 8 erlaubten). Die
 * Standardmaske zuerst, sonst die nächste, die überall gelesen wird (getestet: 150 von 150, ~7 ms je Code).
 */
export function lesbaresMuster(text: string, QR: QrModul, Z: ZxingModul): QrMuster {
  const leser = new Z.QRCodeReader();
  const lesbar = (q: QrMuster) => PRUEF_PIXEL.every((px) => {
    const rand = 4 * px, n = q.size * px + 2 * rand;
    const bild = new Uint8ClampedArray(n * n).fill(255);
    for (let z = 0; z < q.size; z++) for (let s = 0; s < q.size; s++) {
      if (!q.get(z, s)) continue;
      for (let y = 0; y < px; y++) bild.fill(0, (rand + z * px + y) * n + rand + s * px, (rand + z * px + y) * n + rand + (s + 1) * px);
    }
    try {
      return leser.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(bild, n, n)))).getText() === text;
    } catch {
      return false;
    }
  });
  const standard = QR.create(text, { errorCorrectionLevel: "M" }).modules;
  if (lesbar(standard)) return standard;
  for (let maske = 0; maske < 8; maske++) {
    const q = QR.create(text, { errorCorrectionLevel: "M", maskPattern: maske as 0 }).modules;
    if (lesbar(q)) return q;
  }
  return standard;
}

/**
 * PDF mit den Etiketten. `anzahl` = Etiketten je Artikel, `ab` = erstes freies
 * Feld auf dem ersten Bogen (1-basiert, nur A4).
 */
export async function artikelEtikettenPdf(
  artikel: EtikettArtikel[],
  f: EtikettFormat,
  opt: { anzahl?: number; ab?: number } = {},
): Promise<{ blob: Blob; dateiname: string; etiketten: number; seiten: number }> {
  // pdfBasis erst hier laden — es zieht den Supabase-Client mit (Unit-Tests ohne Browser)
  const [{ default: JsPDF }, QR, Z, { pdfDateiname }] = await Promise.all([
    import("jspdf"), import("qrcode"), import("@zxing/library"), import("@/lib/pdfBasis"),
  ]);
  const anzahl = Math.max(1, Math.floor(opt.anzahl ?? 1));
  const start = f.bogen ? Math.min(Math.max(1, Math.floor(opt.ab ?? 1)), felderJeSeite(f)) - 1 : 0;
  const liste = artikel.flatMap((a) => Array.from({ length: anzahl }, () => a));
  if (!liste.length) throw new Error("Keine Artikel für Etiketten.");

  // Viele Etiketten → Seiteninhalte packen (sonst MB-weise Rechtecke); wenige bleiben lesbar (Tests prüfen den Text)
  const compress = liste.length > 60;
  const pdf = f.bogen
    ? new JsPDF({ orientation: "p", unit: "mm", format: "a4", compress })
    : new JsPDF({ orientation: f.breite >= f.hoehe ? "l" : "p", unit: "mm", format: [f.breite, f.hoehe], compress });
  const m = etikettAufbau(f);
  const qrMuster = new Map<string, QrMuster>();
  let seite = 0;

  for (let i = 0; i < liste.length; i++) {
    const a = liste[i];
    const pos = feldPosition(f, start + i);
    while (seite < pos.seite) {
      pdf.addPage(f.bogen ? "a4" : [f.breite, f.hoehe], f.bogen ? "p" : f.breite >= f.hoehe ? "l" : "p");
      seite++;
    }
    let muster = qrMuster.get(a.id);
    if (!muster) {
      muster = lesbaresMuster(artikelAdresse(a.id), QR, Z);
      qrMuster.set(a.id, muster);
    }
    qrZeichnen(pdf, muster, pos.x + m.qrX, pos.y + m.qrY, m.qr);

    const innen = f.breite - 2 * m.rand;
    const mitte = pos.x + f.breite / 2;
    pdf.setTextColor(0, 0, 0);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(f.schrift);
    let name = pdf.splitTextToSize(pdfText(a.bezeichnung) || "–", innen) as string[];
    if (name.length > f.namenZeilen) {
      name = name.slice(0, f.namenZeilen);
      const letzte = name.length - 1;
      let z = name[letzte];
      while (z.length > 1 && pdf.getTextWidth(`${z}…`) > innen) z = z.slice(0, -1);
      name[letzte] = `${z.trimEnd()}…`;
    }
    let y = pos.y + m.textY + m.zeile * 0.75;
    for (const z of name) {
      pdf.text(z, mitte, y, { align: "center" });
      y += m.zeile;
    }
    if (f.nummer && a.artikelnummer) {
      pdf.setTextColor(100, 100, 100);
      pdf.setFontSize(f.schrift - 1);
      pdf.text(pdfText(a.artikelnummer).slice(0, 40), mitte, y, { align: "center" });
    }
  }

  const dateiname = artikel.length === 1
    ? pdfDateiname("Etikett", artikel[0].artikelnummer, artikel[0].bezeichnung)
    : pdfDateiname("Etiketten", `${artikel.length} Artikel`);
  return { blob: pdf.output("blob"), dateiname, etiketten: liste.length, seiten: seite + 1 };
}
