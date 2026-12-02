import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { cp850, istMuell, mimeAusName, zipLesen } from "./zipLesen";
import { nachOrdner, ordnerSauber, pfadeAufteilen } from "@/components/dokumentenbaum/baumLogik";

describe("zipLesen (Odoo-Export, ohne alles in den Speicher)", () => {
  it("liest Namen mit Umlauten, gespeicherte und gepackte Einträge, ohne Mac-Müll", async () => {
    const gross = strToU8("Wechselrichter ".repeat(5000));
    const zip = zipSync({
      "Export/Müller Johann/PV-Anlage 2023/Typenschild.txt": [strToU8("SN 12345"), { level: 0 }],
      "Export/Müller Johann/PV-Anlage 2023/Bericht.txt": [gross, { level: 9 }],
      "Export/Müller Johann/Badsanierung/Plan.txt": strToU8("Plan"),
      "Export/Müller Johann/": new Uint8Array(0),
      "__MACOSX/Export/._Plan.txt": strToU8("x"),
      "Export/.DS_Store": strToU8("x"),
    });
    const liste = await zipLesen(new Blob([zip]));
    expect(liste.map((e) => e.pfad).sort()).toEqual([
      "Export/Müller Johann/Badsanierung/Plan.txt",
      "Export/Müller Johann/PV-Anlage 2023/Bericht.txt",
      "Export/Müller Johann/PV-Anlage 2023/Typenschild.txt",
    ]);
    const typ = liste.find((e) => e.pfad.endsWith("Typenschild.txt"))!;
    expect(new TextDecoder().decode(await typ.lesen())).toBe("SN 12345");
    const ber = liste.find((e) => e.pfad.endsWith("Bericht.txt"))!;
    expect(ber.groesse).toBe(gross.length);
    expect((await ber.lesen()).length).toBe(gross.length);
  });

  it("Namen ohne UTF-8-Kennzeichen (Windows-Explorer, DOS-Codepage) behalten ihre Umlaute", async () => {
    const zip = zipSync({ "MXller Johann/Typenschild.txt": strToU8("SN") });
    // „X“ in Lokal- und Zentralkopf durch CP850-Byte 0x81 (ü) ersetzen; Kennzeichen 0x800 ist bei ASCII nicht gesetzt
    const muster = strToU8("MXller");
    for (let i = 0; i + muster.length <= zip.length; i++) {
      if (muster.every((b, j) => zip[i + j] === b)) zip[i + 1] = 0x81;
    }
    const liste = await zipLesen(new Blob([zip]));
    expect(liste.map((e) => e.pfad)).toEqual(["Müller Johann/Typenschild.txt"]);
    expect(cp850(Uint8Array.from([0x84, 0x94, 0x81, 0x8e, 0x99, 0x9a, 0xe1]))).toBe("äöüÄÖÜß");
  });

  it("lehnt Nicht-ZIPs verständlich ab", async () => {
    await expect(zipLesen(new Blob([strToU8("kein zip ".repeat(10))]))).rejects.toThrow(/keine ZIP/);
  });

  it("Müll und Dateitypen", () => {
    expect(istMuell("a/Thumbs.db")).toBe(true);
    expect(istMuell("a/b.jpg")).toBe(false);
    expect(mimeAusName("Foto.JPG")).toBe("image/jpeg");
    expect(mimeAusName("x.pdf")).toBe("application/pdf");
  });
});

describe("Ordner aus ZIP-Pfaden", () => {
  it("schneidet den gemeinsamen Anfang ab, oberster Ordner = Projekt", () => {
    const a = pfadeAufteilen([
      "Export/Müller/PV 2023/Fotos/a.jpg",
      "Export/Müller/Bad/b.pdf",
      "Export/Müller/c.pdf",
    ]);
    expect(a).toEqual([
      { ordner: "PV 2023 / Fotos", oben: "PV 2023", name: "a.jpg" },
      { ordner: "Bad", oben: "Bad", name: "b.pdf" },
      { ordner: null, oben: null, name: "c.pdf" },
    ]);
  });
  it("einzelne Dateien ohne Ordner", () => {
    expect(pfadeAufteilen(["a.jpg"])).toEqual([{ ordner: null, oben: null, name: "a.jpg" }]);
  });
  it("nur ein Ordner: bleibt als Ordner erhalten (nie den Dateinamen abschneiden)", () => {
    expect(pfadeAufteilen(["X/a.jpg", "X/b.jpg"])).toEqual([
      { ordner: null, oben: null, name: "a.jpg" },
      { ordner: null, oben: null, name: "b.jpg" },
    ]);
  });
  it("Ordner sauber und Gruppen", () => {
    expect(ordnerSauber(" PV //Fotos\\x ")).toBe("PV / Fotos / x");
    expect(ordnerSauber("  ")).toBeNull();
    expect(nachOrdner([{ ordner: "B" }, { ordner: null }, { ordner: "A" }]).map((g) => g.ordner)).toEqual([null, "A", "B"]);
  });
});
