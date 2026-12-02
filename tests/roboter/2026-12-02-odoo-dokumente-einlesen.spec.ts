// Odoo-Export aller Kontakte auf einmal (Stefan 02.12.2026, Christoph: „so umsetzen, wie er es will“):
// Kontakte → „Odoo-Dokumente einlesen“ → ZIP. Die App findet die Kontakt-Ebene selbst, ordnet Kontakt-Ordner nur
// eindeutig zu (Name in beliebiger Reihenfolge), PV-Projekt-Ordner an die einzige Anlage, Rest zum Kunden mit
// Projektname als Ordner; nicht Zugeordnete wählt der Chef von Hand. Zweiter Lauf: nichts doppelt.
import { expect, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { admin, anmelden, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();

const PDF = strToU8("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

test("Chef liest den Odoo-Export aller Kontakte ein — Zuordnung, Anlage, von Hand, zweiter Lauf ohne Doppelte", async ({ page }) => {
  const chef = await konto("chef");
  const a = await testProjekt("Huber Johann");
  const b = await testProjekt("Maier Anna");
  const { data: anlage, error } = await admin.from("anlagen").insert({ kunde_id: a.kundeId, bezeichnung: `${LAUF} PV 9 kWp`, art: "pv" }).select("id").single();
  if (error) throw error;
  // Ordnername wie in Odoo: Vorname zuerst, Odoo-ID in Klammern
  const huber = `Johann Huber ${LAUF} (4711)`;
  const zip = zipSync({
    [`Odoo/${huber}/PV-Anlage 2023/Fotos/Wechselrichter.png`]: [PNG, { level: 0 }],
    [`Odoo/${huber}/Badsanierung/Plan.pdf`]: PDF,
    [`Odoo/${huber}/Vollmacht.pdf`]: PDF,
    [`Odoo/${LAUF} Maierin Ana/Angebot alt.pdf`]: PDF,
  });

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    const w = wache(page);
    await anmelden(page, chef);
    await page.goto("/kunden");
    await page.getByRole("button", { name: "Odoo-Dokumente einlesen" }).click();
    const d = page.getByRole("dialog", { name: "Odoo-Dokumente einlesen" });
    await d.getByTestId("odoo-zip").setInputFiles({ name: "odoo-export.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
    const summe = d.getByTestId("import-zusammenfassung");
    await expect(summe).toContainText("4 Dateien");
    await expect(summe).toContainText("1 Kontakte zugeordnet (3 Dateien)");
    await expect(summe).toContainText("1 nicht zugeordnet (1 Dateien)");

    // nicht Zugeordnete von Hand
    const offen = d.locator(`[data-import-ordner="${LAUF} Maierin Ana"]`);
    await offen.getByRole("button", { name: /Kunde wählen/ }).click();
    const wahl = page.getByRole("dialog", { name: "Kunde wählen" });
    await wahl.getByRole("textbox", { name: "Kunden suchen" }).fill(b.name);
    await wahl.getByRole("button", { name: new RegExp(b.name) }).last().click();
    await expect(summe).toContainText("2 Kontakte zugeordnet (4 Dateien)");

    // Huber aufklappen: PV-Ordner geht an die Anlage
    const hz = d.locator(`[data-import-ordner="${huber}"]`);
    await hz.locator("button[aria-expanded]").click();
    await expect(hz.getByRole("switch", { name: "PV-Anlage 2023 an die Anlage" })).toBeChecked();
    await expect(hz.getByRole("switch", { name: "Badsanierung an die Anlage" })).not.toBeChecked();

    await d.getByRole("button", { name: "4 Dateien einlesen" }).click();
    await expect(d.getByTestId("import-ergebnis")).toContainText("4 eingelesen", { timeout: 30_000 });

    const { data: zeilen } = await admin.from("dateien").select("name, ordner, kunde_id, anlage_id, art, groesse")
      .or(`kunde_id.in.(${a.kundeId},${b.kundeId}),anlage_id.eq.${anlage.id}`).order("name");
    expect(zeilen!.map((z) => [z.name, z.ordner, z.anlage_id ? "anlage" : z.kunde_id === a.kundeId ? "huber" : z.kunde_id === b.kundeId ? "maier" : "?"])).toEqual([
      ["Angebot alt.pdf", null, "maier"],
      ["Plan.pdf", "Badsanierung", "huber"],
      ["Vollmacht.pdf", null, "huber"],
      ["Wechselrichter.png", "PV-Anlage 2023 / Fotos", "anlage"],
    ]);
    // Original, nicht verkleinert
    expect(zeilen!.find((z) => z.name === "Wechselrichter.png")!.groesse).toBe(PNG.length);

    // dasselbe ZIP nochmal: nichts doppelt
    await d.getByRole("button", { name: "Schließen", exact: true }).last().click();
    await page.getByRole("button", { name: "Odoo-Dokumente einlesen" }).click();
    await d.getByTestId("odoo-zip").setInputFiles({ name: "odoo-export.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
    await expect(summe).toContainText("1 Kontakte zugeordnet (3 Dateien)");
    await d.getByRole("button", { name: "3 Dateien einlesen" }).click();
    await expect(d.getByTestId("import-ergebnis")).toContainText("0 eingelesen · 3 waren schon da", { timeout: 30_000 });
    const { count } = await admin.from("dateien").select("id", { count: "exact", head: true })
      .or(`kunde_id.in.(${a.kundeId},${b.kundeId}),anlage_id.eq.${anlage.id}`);
    expect(count).toBe(4);
    expect(w.abstuerze).toEqual([]);
    expect(w.abgelehnt).toEqual([]);
  } finally {
    const { data: rest } = await admin.from("dateien").select("id, pfad").or(`kunde_id.in.(${a.kundeId},${b.kundeId}),anlage_id.eq.${anlage.id}`);
    if (rest?.length) {
      await admin.storage.from("projekt-dateien").remove(rest.map((r) => r.pfad));
      await admin.from("dateien").delete().in("id", rest.map((r) => r.id));
    }
    await admin.from("anlagen").delete().eq("id", anlage.id);
    for (const p of [a, b]) {
      await admin.from("projekte").delete().eq("id", p.projektId);
      await admin.from("kunden").delete().eq("id", p.kundeId);
    }
  }
});
