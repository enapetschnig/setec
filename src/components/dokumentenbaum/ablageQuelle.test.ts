import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { quelleAus } from "./ablageQuelle";

const datei = (name: string, inhalt: Uint8Array | string = "x") =>
  new File([(typeof inhalt === "string" ? strToU8(inhalt) : inhalt) as Uint8Array<ArrayBuffer>], name);

describe("quelleAus — Dateien, Ordner, ZIP ohne Unterscheidung (Christoph 03.12.)", () => {
  it("lose Dateien: keine Ordner, Fotos werden verkleinert (kein Archiv)", async () => {
    const q = await quelleAus([{ datei: datei("a.jpg"), pfad: "a.jpg" }, { datei: datei("b.pdf"), pfad: "b.pdf" }]);
    expect(q.eintraege.map((e) => e.pfad)).toEqual(["a.jpg", "b.pdf"]);
    expect(q.archiv).toBe(false);
    expect(q.name).toBeNull();
  });

  it("ein einzelnes ZIP wird ausgepackt und behält seine eigenen Ordner, Müll fällt weg", async () => {
    const zip = zipSync({ "Export/PV/Plan.pdf": strToU8("p"), "Export/Foto.jpg": strToU8("f"), "__MACOSX/Export/._Plan.pdf": strToU8("x") });
    const q = await quelleAus([{ datei: datei("Odoo.zip", zip), pfad: "Odoo.zip" }]);
    expect(q.eintraege.map((e) => e.pfad).sort()).toEqual(["Export/Foto.jpg", "Export/PV/Plan.pdf"]);
    expect(q.archiv).toBe(true);
    expect(q.name).toBe("Odoo.zip");
    expect(await (await q.eintraege.find((e) => e.pfad.endsWith("Plan.pdf"))!.lesen()).text()).toBe("p");
  });

  it("ZIP zusammen mit anderen Dateien: das ZIP wird zum Ordner mit seinem Namen", async () => {
    const zip = zipSync({ "Plan.pdf": strToU8("p") });
    const q = await quelleAus([{ datei: datei("Pläne.zip", zip), pfad: "Pläne.zip" }, { datei: datei("Foto.jpg"), pfad: "Foto.jpg" }]);
    expect(q.eintraege.map((e) => e.pfad).sort()).toEqual(["Foto.jpg", "Pläne/Plan.pdf"]);
    expect(q.archiv).toBe(true);
  });

  it("Ordner mit Unterordnern (hineingezogen oder gewählt)", async () => {
    const q = await quelleAus([
      { datei: datei("WR.jpg"), pfad: "Anlage/Fotos/WR.jpg" },
      { datei: datei("Thumbs.db"), pfad: "Anlage/Thumbs.db" },
    ], true);
    expect(q.eintraege.map((e) => e.pfad)).toEqual(["Anlage/Fotos/WR.jpg"]);
    expect(q.archiv).toBe(true);
  });
});
