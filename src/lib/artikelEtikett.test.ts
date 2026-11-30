import { describe, expect, it } from "vitest";
import QR from "qrcode";
import * as Z from "@zxing/library";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import { eigenesFormat, qrGrossGenug, lesbaresMuster, qrZeichnen, artikelAdresse, artikelIdAusCode, ETIKETT_FORMATE, etikettAufbau, feldPosition, felderJeSeite, formatVon } from "./artikelEtikett";

const ID = "3f2a9c4e-1b7d-4e8a-9c0f-2d6b8e1a5c73";

describe("artikelIdAusCode", () => {
  it("liest die eigene Adresse", () => {
    expect(artikelIdAusCode(artikelAdresse(ID))).toBe(ID);
  });
  it("auch alte Domains, Großbuchstaben und Leerzeichen", () => {
    expect(artikelIdAusCode(` https://mayr.handwerkapp.at/artikel/${ID.toUpperCase()} `)).toBe(ID);
    expect(artikelIdAusCode(`https://setec-gmbh.vercel.app/artikel/${ID}?x=1`)).toBe(ID);
  });
  it("kein Artikel-Code", () => {
    expect(artikelIdAusCode("4012345678901")).toBeNull();
    expect(artikelIdAusCode(`https://setec.handwerkapp.at/anlagen/${ID}`)).toBeNull();
    expect(artikelIdAusCode(`https://setec.handwerkapp.at/artikel/${ID}0`)).toBeNull();
    expect(artikelIdAusCode(null)).toBeNull();
  });
});

describe("Formate", () => {
  it("A4-Bögen passen aufs Blatt", () => {
    for (const f of ETIKETT_FORMATE.filter((x) => x.bogen)) {
      const b = f.bogen!;
      const rechts = b.links + b.spalten * f.breite + (b.spalten - 1) * b.abstandX;
      const unten = b.oben + b.zeilen * f.hoehe + (b.zeilen - 1) * b.abstandY;
      expect(rechts, f.id).toBeLessThanOrEqual(210.01);
      expect(unten, f.id).toBeLessThanOrEqual(297.01);
    }
  });
  it("QR und Text passen ins Etikett, QR mindestens 12 mm", () => {
    for (const f of ETIKETT_FORMATE) {
      const m = etikettAufbau(f);
      const text = m.zeile * (f.namenZeilen + (f.nummer ? 1 : 0));
      expect(m.qr, f.id).toBeGreaterThanOrEqual(12);
      expect(m.textY + text, f.id).toBeLessThanOrEqual(f.hoehe + 0.01);
      expect(m.qrX, f.id).toBeGreaterThanOrEqual(0);
    }
  });
  it("Feld-Raster: zeilenweise, neue Seite nach dem letzten Feld", () => {
    const f = formatVon("a4-24");
    expect(felderJeSeite(f)).toBe(24);
    expect(feldPosition(f, 0)).toEqual({ seite: 0, x: 0, y: 0.5 });
    expect(feldPosition(f, 4)).toEqual({ seite: 0, x: 70, y: 37.5 });
    expect(feldPosition(f, 24)).toEqual({ seite: 1, x: 0, y: 0.5 });
    const klein = formatVon("a4-65");
    expect(feldPosition(klein, 6).x).toBeCloseTo(4.65 + 38.1 + 2.5);
  });
  it("Etikettendrucker: eine Seite je Etikett; Unbekanntes → Standard", () => {
    const f = formatVon("rolle-62x29");
    expect(felderJeSeite(f)).toBe(1);
    expect(feldPosition(f, 3)).toEqual({ seite: 3, x: 0, y: 0 });
    expect(formatVon("gibtsnicht").id).toBe("a4-24");
  });
});

describe("qrZeichnen", () => {
  // Gemalt wird in ein Raster mit `px` Pixeln je Modul und 4 Modulen Ruhezone (das weiße Etikett darum)
  function malen(q: { size: number; get: (z: number, s: number) => number | boolean }, px: number) {
    const rand = 4 * px, n = q.size * px + 2 * rand;
    const bild = new Uint8ClampedArray(n * n).fill(255);
    qrZeichnen({
      setFillColor: () => undefined,
      rect: (x, y, w, h) => {
        const x0 = Math.round(x * px) + rand, y0 = Math.round(y * px) + rand;
        const x1 = Math.round((x + w) * px) + rand, y1 = Math.min(Math.round((y + h) * px), q.size * px) + rand;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) bild[yy * n + xx] = 0;
      },
    }, q, 0, 0, q.size); // 1 Einheit = 1 Modul
    return { bild, n, rand };
  }

  it("jedes Modul landet genau an seinem Platz", () => {
    for (const id of [ID, "00000000-0000-4000-8000-000000000000", "ffffffff-ffff-4fff-bfff-ffffffffffff"]) {
      const q = QR.create(artikelAdresse(id), { errorCorrectionLevel: "M" }).modules;
      const px = 5, { bild, n, rand } = malen(q, px);
      for (let z = 0; z < q.size; z++) for (let s = 0; s < q.size; s++) {
        const mitte = bild[(rand + z * px + 2) * n + rand + s * px + 2];
        expect(mitte === 0, `${id} Modul ${z}/${s}`).toBe(!!q.get(z, s));
      }
    }
  });

  it("der Leser des App-Scanners (zxing, iPhone) liest jeden Code in jeder Größe — auch wo die Standardmaske scheitert", () => {
    // ID ist so ein Fall: mit der Standardmaske findet zxing ihn bei 4, 6, 8 px je Modul nicht
    const lesen = (q: Parameters<typeof malen>[0], px: number) => {
      const { bild, n } = malen(q, px);
      try { return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(bild, n, n)))).getText(); } catch { return null; }
    };
    const standard = QR.create(artikelAdresse(ID), { errorCorrectionLevel: "M" }).modules;
    expect([4, 6, 8].some((px) => lesen(standard, px) === null)).toBe(true);
    const ids = [ID, ...Array.from({ length: 20 }, (_, i) => `${String(i).padStart(8, "0")}-1b7d-4e8a-9c0f-2d6b8e1a5c73`)];
    for (const id of ids) {
      const adresse = artikelAdresse(id);
      const q = lesbaresMuster(adresse, QR, Z);
      for (const px of [3, 4, 5, 6, 7, 8, 10, 12]) expect(lesen(q, px), `${id} bei ${px} px`).toBe(adresse);
    }
  });
});

describe("eigenes Maß", () => {
  it("40 × 30 gibt es fest, und jedes eingetippte Maß im Bereich passt (QR und Text im Etikett)", () => {
    expect(formatVon("rolle-40x30")).toMatchObject({ breite: 40, hoehe: 30 });
    for (const [b, h] of [[20, 20], [40, 30], [25, 54], [100, 50], [150, 150], [62.5, 23.5]]) {
      const f = eigenesFormat(b, h)!;
      expect(f, `${b}×${h}`).not.toBeNull();
      expect(felderJeSeite(f)).toBe(1);
      const m = etikettAufbau(f);
      expect(m.textY + m.zeile * (f.namenZeilen + (f.nummer ? 1 : 0)), `${b}×${h}`).toBeLessThanOrEqual(h + 0.01);
      expect(qrGrossGenug(f), `${b}×${h}`).toBe(true);
    }
    expect(eigenesFormat(62.5, 23.5)!.name).toBe("Etikettendrucker · 62,5 × 23,5 mm");
  });
  it("außerhalb 20–150 mm oder keine Zahl → null", () => {
    expect(eigenesFormat(19, 30)).toBeNull();
    expect(eigenesFormat(40, 151)).toBeNull();
    expect(eigenesFormat(Number.NaN, 30)).toBeNull();
  });
});
