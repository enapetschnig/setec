// Christoph 02.12.2026: „alle Formate richtig übernehmen, alles importieren, keine Größensperre, schnell erledigen —
// oder KI einbauen“. Ein ZIP mit je Kontakt einem ZIP darin (wird ausgepackt, ZIP-Name = Kontakt-Ordner),
// beliebige Endungen (Video, DWG, unbekannt, TIFF) kommen alle an; ein nicht zugeordneter Ordner bekommt einen
// KI-Vorschlag (Edge Function nachgestellt), der erst nach „Übernehmen“ zählt — die KI sieht nur Kandidaten-IDs.
import { expect, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { admin, anmelden, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();

test("ZIP mit ZIPs je Kontakt, alle Dateiarten, KI-Vorschlag erst nach Übernehmen", async ({ page }) => {
  const chef = await konto("chef");
  const a = await testProjekt("Huber Johann");
  const b = await testProjekt("Maier Anna");
  const huberZip = zipSync({
    "Baustelle/Rundgang.mov": strToU8("x".repeat(3000)),
    "Baustelle/Plan.dwg": strToU8("AC1032"),
    "Baustelle/Scan.tif": strToU8("II*\0"),
    "Komisch.xyz": strToU8("?"),
  });
  const maierZip = zipSync({ "Angebot alt.pdf": strToU8("%PDF-1.4\n%%EOF\n") });
  const aussen = zipSync({
    [`Export/${LAUF} Huber Johann.zip`]: [huberZip, { level: 0 }],
    [`Export/${LAUF} Maierin Ana.zip`]: [maierZip, { level: 0 }],
  });

  // KI nachstellen (Testumgebung hat keinen Schlüssel): schlägt für den Maier-Ordner b vor
  let kiAnfrage: { ordner: { ordner: string; kandidaten: string[] }[] } | null = null;
  await page.route("**/functions/v1/ki", async (r) => {
    kiAnfrage = r.request().postDataJSON();
    await r.fulfill({ json: { daten: kiAnfrage!.ordner.map((o) => ({ ordner: o.ordner, kunde_id: o.kandidaten.includes(b.kundeId) ? b.kundeId : null, begruendung: "Maierin Ana = Maier Anna" })) } });
  });

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    const w = wache(page);
    await anmelden(page, chef);
    await page.goto("/kunden");
    await page.getByRole("button", { name: "Odoo-Dokumente einlesen" }).click();
    const d = page.getByRole("dialog", { name: "Odoo-Dokumente einlesen" });
    await d.getByTestId("odoo-zip").setInputFiles({ name: "odoo.zip", mimeType: "application/zip", buffer: Buffer.from(aussen) });
    const summe = d.getByTestId("import-zusammenfassung");
    await expect(summe).toContainText("5 Dateien");
    await expect(summe).toContainText("1 Kontakte zugeordnet (4 Dateien)");
    await expect(summe).toContainText("1 nicht zugeordnet (1 Dateien)");

    await d.getByRole("button", { name: "Mit KI zuordnen" }).click();
    const vorschlag = d.locator(`[data-ki-vorschlag="${LAUF} Maierin Ana"]`);
    await expect(vorschlag).toContainText(b.name);
    // nur Kandidaten-IDs, nicht die ganze Kontaktliste
    expect(kiAnfrage!.ordner).toHaveLength(1);
    expect(kiAnfrage!.ordner[0].kandidaten.length).toBeLessThanOrEqual(12);
    // Vorschlag zählt noch nicht
    await expect(summe).toContainText("1 Kontakte zugeordnet (4 Dateien)");
    await vorschlag.getByRole("button", { name: "Übernehmen" }).click();
    await expect(summe).toContainText("2 Kontakte zugeordnet (5 Dateien)");

    await d.getByRole("button", { name: "5 Dateien einlesen" }).click();
    await expect(d.getByTestId("import-ergebnis")).toContainText("5 eingelesen", { timeout: 30_000 });

    const { data: zeilen } = await admin.from("dateien").select("name, ordner, kunde_id, art, mime")
      .in("kunde_id", [a.kundeId, b.kundeId]).order("name");
    expect(zeilen!.map((z) => [z.name, z.ordner, z.kunde_id === a.kundeId ? "huber" : "maier", z.art, z.mime])).toEqual([
      ["Angebot alt.pdf", null, "maier", "dokument", "application/pdf"],
      ["Komisch.xyz", null, "huber", "dokument", "application/octet-stream"],
      ["Plan.dwg", "Baustelle", "huber", "dokument", "application/acad"],
      ["Rundgang.mov", "Baustelle", "huber", "dokument", "video/quicktime"],
      ["Scan.tif", "Baustelle", "huber", "dokument", "image/tiff"],
    ]);
    expect(w.abstuerze).toEqual([]);
    expect(w.abgelehnt).toEqual([]);
  } finally {
    const { data: rest } = await admin.from("dateien").select("id, pfad").in("kunde_id", [a.kundeId, b.kundeId]);
    if (rest?.length) {
      await admin.storage.from("projekt-dateien").remove(rest.map((r) => r.pfad));
      await admin.from("dateien").delete().in("id", rest.map((r) => r.id));
    }
    for (const p of [a, b]) {
      await admin.from("projekte").delete().eq("id", p.projektId);
      await admin.from("kunden").delete().eq("id", p.kundeId);
    }
  }
});
