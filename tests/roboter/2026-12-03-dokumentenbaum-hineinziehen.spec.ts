// Christoph 03.12.2026: „einfach, dass er da Dateien reinziehen kann — und ob man das noch vereinfachen kann“.
// Dateien auf eine Zeile im Dokumentenbaum ziehen → sofort dort abgelegt (ohne Dialog). ZIP wird ausgepackt.
// Im Dialog „Ablegen“: hineinziehen, und „Dateien oder ZIP wählen“ erkennt ZIPs selbst.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { admin, anmelden, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

type Datei = { name: string; b64: string; typ: string };

/** Wie aus dem Explorer gezogen: dragenter → dragover → drop mit echten File-Objekten */
async function ziehen(page: Page, ziel: Locator, dateien: Datei[]) {
  const dt = await page.evaluateHandle((liste) => {
    const d = new DataTransfer();
    for (const f of liste) {
      const bin = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
      d.items.add(new File([bin], f.name, { type: f.typ }));
    }
    return d;
  }, dateien);
  await ziel.dispatchEvent("dragenter", { dataTransfer: dt });
  await ziel.dispatchEvent("dragover", { dataTransfer: dt });
  await ziel.dispatchEvent("drop", { dataTransfer: dt });
}
const b64 = (s: string | Uint8Array | Buffer) => Buffer.from(s).toString("base64");

test("Dateien und ZIP auf Projekt bzw. Kunde ziehen → sofort dort abgelegt; im Dialog ebenso", async ({ page }) => {
  const chef = await konto("chef");
  const p = await testProjekt("Hineinziehen");
  await page.setViewportSize({ width: 1440, height: 900 });
  wache(page);
  await anmelden(page, chef);
  await page.goto(`/kunden?k=${p.kundeId}`);
  const baum = page.getByRole("list", { name: "Dokumentenbaum" });
  await expect(baum).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Dateien, Ordner oder ZIP einfach auf Kunde, Anlage oder Projekt ziehen.")).toBeVisible();

  // 1. Foto + PDF auf die Projekt-Zeile
  await ziehen(page, baum.locator(`[data-knoten="projekt:${p.projektId}"]`), [
    { name: `${LAUF}-Zaehler.png`, b64: b64(PNG), typ: "image/png" },
    { name: `${LAUF}-Angebot.pdf`, b64: b64(PDF), typ: "application/pdf" },
  ]);
  await expect(page.getByText(/2 Dateien bei .* abgelegt/)).toBeVisible({ timeout: 30_000 });
  const projektDateien = async () => (await admin.from("dateien").select("name, ordner, art, projekt_id, kunde_id").eq("projekt_id", p.projektId).order("name")).data ?? [];
  expect((await projektDateien()).map((d) => [d.name, d.art])).toEqual([[`${LAUF}-Angebot.pdf`, "dokument"], [`${LAUF}-Zaehler.png`, "foto"]]);

  // 2. ZIP auf „Kunde allgemein“ → ausgepackt, Unterordner bleiben
  const zip = zipSync({ "Export/Pläne/Grundriss.pdf": strToU8(PDF), "Export/Typenschild.png": [new Uint8Array(PNG), { level: 0 }] });
  await ziehen(page, baum.locator(`[data-knoten="kunde:${p.kundeId}"]`), [{ name: "Altbestand.zip", b64: b64(zip), typ: "application/zip" }]);
  await expect(page.getByText(/2 Dateien bei Kunde allgemein abgelegt/)).toBeVisible({ timeout: 30_000 });
  const { data: kd } = await admin.from("dateien").select("name, ordner").eq("kunde_id", p.kundeId).order("name");
  expect(kd!.map((d) => [d.name, d.ordner])).toEqual([["Grundriss.pdf", "Pläne"], ["Typenschild.png", null]]);
  // Zähler in der Zeile
  await expect(baum.locator(`[data-knoten="kunde:${p.kundeId}"]`)).toContainText("1 Dokument · 1 Foto");

  // 3. Dialog: hineinziehen in die Fläche, Ordner-Name eintippen, ablegen
  await page.getByRole("button", { name: "Bei Kunde allgemein ablegen" }).click();
  const dialog = page.getByRole("dialog");
  await ziehen(page, dialog.getByTestId("ablage-flaeche"), [{ name: `${LAUF}-Abnahme.pdf`, b64: b64(PDF), typ: "application/pdf" }]);
  await expect(dialog.getByText("1 Datei ·")).toBeVisible();
  await dialog.getByLabel("Ordner (frei lassen = keiner)").fill("Abnahme");
  await dialog.getByRole("button", { name: "1 Datei ablegen" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const { data: ab } = await admin.from("dateien").select("ordner").eq("kunde_id", p.kundeId).eq("name", `${LAUF}-Abnahme.pdf`).single();
  expect(ab!.ordner).toBe("Abnahme");

  // aufräumen: Speicher + Zeilen (Kontakt/Projekt räumt die Testumgebung)
  const { data: alle } = await admin.from("dateien").select("id, pfad").or(`kunde_id.eq.${p.kundeId},projekt_id.eq.${p.projektId}`);
  if (alle?.length) {
    await admin.storage.from("projekt-dateien").remove(alle.map((d) => d.pfad));
    await admin.from("dateien").delete().in("id", alle.map((d) => d.id));
  }
});
