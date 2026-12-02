import { describe, expect, it } from "vitest";
import { importPlanen, kontaktIndex, klingtNachAnlage, namensWoerter, ordnerUnterKontakt } from "./odooImport";

const kontakte = [
  { id: "k1", name: "Huber Johann", nummer: 1010, namen: null },
  { id: "k2", name: "Müller GmbH", nummer: 1011, namen: ["Mueller Elektro"] },
  { id: "k3", name: "Maier Anna", nummer: 1012, namen: null },
  { id: "k4", name: "Maier Anna", nummer: 1013, namen: null },
  { id: "l1", name: "Sonepar", nummer: 2000, namen: null, art: "lieferant" },
];
const anlagen = [{ id: "a1", kunde_id: "k1" }, { id: "a2", kunde_id: "k2" }, { id: "a3", kunde_id: "k2" }];

describe("Odoo-Export zuordnen — nur eindeutig, nie unscharf", () => {
  it("Name in anderer Reihenfolge, Umlaute, Odoo-ID in Klammern, Kundennummer", () => {
    const i = kontaktIndex(kontakte);
    expect(i.finden("Johann Huber").id).toBe("k1");
    expect(i.finden("Huber, Johann (4711)").id).toBe("k1");
    expect(i.finden("Mueller GmbH").id).toBe("k2");
    expect(i.finden("Müller Elektro").id).toBe("k2"); // „Auf Belegen auch“
    expect(i.finden("K1012 Irgendwas").id).toBe("k3");
    expect(i.finden("Maier Anna")).toEqual({ id: null, grund: "2 Kontakte mit diesem Namen" });
    expect(i.finden("Huber").id).toBeNull(); // nur ein Teil des Namens: nicht raten
    expect(i.finden("Sonepar").id).toBeNull(); // Lieferanten nicht
    expect(namensWoerter("Straße 12 (x)")).toEqual(["strasse"]);
  });

  it("findet die Kontakt-Ebene selbst, Projekt-Ordner mit PV an die einzige Anlage", () => {
    const pfade = [
      "Odoo Export/Dokumente/Huber Johann/PV-Anlage 2023/Fotos/WR.jpg",
      "Odoo Export/Dokumente/Huber Johann/Badsanierung/Plan.pdf",
      "Odoo Export/Dokumente/Huber Johann/Vollmacht.pdf",
      "Odoo Export/Dokumente/Müller GmbH/PV 30 kWp/Abnahme.pdf",
      "Odoo Export/Dokumente/Unbekannt Fritz/x.pdf",
      "Odoo Export/Dokumente/liesmich.txt",
    ];
    const plan = importPlanen(pfade, kontakte, anlagen);
    expect(plan.ebene).toBe(2);
    expect(plan.ohneKontakt).toEqual([5]);
    const [unbekannt, huber, mueller] = plan.gruppen;
    expect(unbekannt).toMatchObject({ ordner: "Unbekannt Fritz", kundeId: null });
    expect(huber).toMatchObject({ kundeId: "k1", anlageId: "a1" });
    expect(huber.projekte.map((p) => [p.name, p.anAnlage, p.dateien])).toEqual([
      [null, false, [2]], ["Badsanierung", false, [1]], ["PV-Anlage 2023", true, [0]],
    ]);
    // zwei Anlagen: nicht raten, zum Kunden
    expect(mueller).toMatchObject({ kundeId: "k2", anlageId: null });
    expect(mueller.projekte[0].anAnlage).toBe(false);
    expect(ordnerUnterKontakt(pfade[0], 2)).toBe("PV-Anlage 2023 / Fotos");
    expect(ordnerUnterKontakt(pfade[2], 2)).toBeNull();
  });

  it("PV-Wörter", () => {
    expect(klingtNachAnlage("Photovoltaik Dach Süd")).toBe(true);
    expect(klingtNachAnlage("Speichernachrüstung")).toBe(true);
    expect(klingtNachAnlage("Privatwohnung")).toBe(false);
    expect(klingtNachAnlage("Speicher")).toBe(true);
    expect(klingtNachAnlage("Badsanierung Partner")).toBe(false);
  });
});
