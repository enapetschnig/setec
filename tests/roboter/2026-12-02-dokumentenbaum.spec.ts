// Dokumentenbaum im Kontakt (Stefan 02.12.2026, „wie in TAIFUN“): Kunde allgemein → Anlagen → Projekte.
// Chef liest ein ZIP (wie der Odoo-Export, nach Projekten sortiert) ein, ordnet den Ordner „PV 2023“ der Anlage zu,
// der Rest bleibt beim Kunden; Unterordner bleiben erhalten. „Nur für den Chef“ verbirgt Zeile UND Datei vor dem
// Monteur, „Verschieben“ hängt um. Anlage gelöscht → Dateien bleiben beim Kunden; Kontakt mit Dateien → nicht löschbar.
import { expect, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { admin, als, anmelden, handySeite, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();

const PDF = strToU8("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));

test("Chef liest ein Odoo-ZIP in den Dokumentenbaum ein — Ordner zur Anlage, Rest zum Kunden, Monteur sieht „nur Chef“ nicht", async ({ page, browser }) => {
  const chef = await konto("chef");
  const monteur = await konto("monteur");
  const p = await testProjekt("Dokbaum");
  const { data: anlage, error: eA } = await admin.from("anlagen")
    .insert({ kunde_id: p.kundeId, bezeichnung: `${LAUF} PV Anlage 16 kWp`, art: "pv" }).select("id").single();
  if (eA) throw eA;

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    const w = wache(page);
    await anmelden(page, chef);
    await page.goto(`/kunden?k=${p.kundeId}`);
    const baum = page.getByRole("list", { name: "Dokumentenbaum" });
    await expect(baum).toBeVisible({ timeout: 60_000 });
    // drei Zweige: Kunde, Anlage, Projekt
    await expect(baum.locator("[data-knoten]")).toHaveCount(3);

    await page.getByRole("button", { name: "Bei Kunde allgemein ablegen" }).click();
    const dialog = page.getByRole("dialog");
    const zip = zipSync({
      "Odoo Export/Müller/PV 2023/Fotos/Wechselrichter.png": [PNG, { level: 0 }],
      "Odoo Export/Müller/PV 2023/Abnahme.pdf": PDF,
      "Odoo Export/Müller/Badsanierung/Plan.pdf": PDF,
      "__MACOSX/Odoo Export/._Plan.pdf": strToU8("x"),
    });
    await dialog.getByTestId("dateien-feld").setInputFiles({ name: "odoo.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
    await expect(dialog.getByText("odoo.zip: 3 Dateien")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Ordner PV 2023 ablegen bei" }).click();
    await page.getByRole("option", { name: new RegExp(`PV Anlage 16 kWp`) }).click();
    await dialog.getByRole("button", { name: "3 Dateien ablegen" }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    const { data: zeilen } = await admin.from("dateien").select("id, name, ordner, kunde_id, anlage_id, projekt_id, pfad, art, nur_chef")
      .or(`kunde_id.eq.${p.kundeId},anlage_id.eq.${anlage.id}`).order("name");
    expect(zeilen!.map((z) => [z.name, z.ordner, z.kunde_id ? "kunde" : z.anlage_id ? "anlage" : "?", z.art])).toEqual([
      ["Abnahme.pdf", "PV 2023", "anlage", "dokument"],
      ["Plan.pdf", "Badsanierung", "kunde", "dokument"],
      ["Wechselrichter.png", "PV 2023 / Fotos", "anlage", "foto"],
    ]);
    const plan = zeilen!.find((z) => z.name === "Plan.pdf")!;
    const abnahme = zeilen!.find((z) => z.name === "Abnahme.pdf")!;
    expect(plan.pfad).toMatch(new RegExp(`^kunde/${p.kundeId}/`));
    expect(abnahme.pfad).toMatch(new RegExp(`^anlage/${anlage.id}/`));

    // Zweig aufklappen: Ordner + Datei; „Nur für den Chef“
    const kundeZweig = baum.locator(`[data-knoten="kunde:${p.kundeId}"]`);
    await expect(kundeZweig).toContainText("1 Dokument · 0 Fotos");
    await kundeZweig.locator("button[aria-expanded]").click();
    await expect(kundeZweig.locator('[data-ordner="Badsanierung"]')).toContainText("Plan.pdf");
    await kundeZweig.getByRole("button", { name: "Plan.pdf: mehr" }).click();
    await page.getByRole("menuitem", { name: "Nur für den Chef" }).click();
    await expect.poll(async () => (await admin.from("dateien").select("nur_chef").eq("id", plan.id).single()).data?.nur_chef).toBe(true);

    // Verschieben: Abnahme von der Anlage zum Kunden
    const anlageZweig = baum.locator(`[data-knoten="anlage:${anlage.id}"]`);
    await expect(anlageZweig).toContainText("1 Dokument · 1 Foto");
    await anlageZweig.locator("button[aria-expanded]").click();
    await expect(anlageZweig.locator('[data-ordner="PV 2023 / Fotos"] img')).toBeVisible();
    await anlageZweig.getByRole("button", { name: "Abnahme.pdf: mehr" }).click();
    await page.getByRole("menuitem", { name: "Verschieben …" }).click();
    const vd = page.getByRole("dialog");
    await vd.getByRole("combobox", { name: "Ablegen bei" }).click();
    await page.getByRole("option", { name: "Kunde allgemein" }).click();
    await vd.getByRole("button", { name: "Verschieben", exact: true }).click();
    await expect.poll(async () => {
      const { data } = await admin.from("dateien").select("kunde_id, anlage_id, ordner").eq("id", abnahme.id).single();
      return data;
    }).toEqual({ kunde_id: p.kundeId, anlage_id: null, ordner: "PV 2023" });

    // Anlagen-Seite zeigt ihre Dateien
    await page.goto(`/anlagen/${anlage.id}`);
    await expect(page.getByText("Dokumente & Fotos · 1")).toBeVisible({ timeout: 30_000 });
    expect(w.abstuerze).toEqual([]);
    expect(w.abgelehnt).toEqual([]);

    // Monteur: sieht die normale Datei, „nur Chef“ weder als Zeile noch im Speicher
    const m = await als(monteur);
    const { data: sicht } = await m.from("dateien").select("name").eq("kunde_id", p.kundeId).order("name");
    expect(sicht!.map((z) => z.name)).toEqual(["Abnahme.pdf"]);
    expect((await m.storage.from("projekt-dateien").download(plan.pfad)).data).toBeNull();
    expect((await m.storage.from("projekt-dateien").download(abnahme.pfad)).data).not.toBeNull();
    // auch nicht über eine signierte Adresse
    expect((await m.storage.from("projekt-dateien").createSignedUrl(plan.pfad, 60)).data).toBeNull();

    // Monteur am Handy: klappt den Kunden auf, sieht Abnahme, nicht den Plan, kein „Nur für den Chef“, legt ein Foto ab
    const hp = await handySeite(browser);
    const hw = wache(hp);
    await anmelden(hp, monteur);
    await hp.goto(`/kunden?k=${p.kundeId}`);
    const hb = hp.getByRole("list", { name: "Dokumentenbaum" });
    await expect(hb).toBeVisible({ timeout: 60_000 });
    const kz = hb.locator(`[data-knoten="kunde:${p.kundeId}"]`);
    await kz.locator("button[aria-expanded]").click();
    await expect(kz).toContainText("Abnahme.pdf");
    await expect(kz).not.toContainText("Plan.pdf");
    await kz.getByRole("button", { name: "Abnahme.pdf: mehr" }).click();
    await expect(hp.getByRole("menuitem", { name: "Herunterladen" })).toBeVisible();
    await expect(hp.getByRole("menuitem", { name: "Nur für den Chef" })).toHaveCount(0);
    await hp.keyboard.press("Escape");
    await hp.getByRole("button", { name: "Bei Kunde allgemein ablegen" }).click();
    const hd = hp.getByRole("dialog");
    await hd.getByTestId("dateien-feld").setInputFiles({ name: "Zaehlerkasten.png", mimeType: "image/png", buffer: Buffer.from(PNG) });
    await hd.getByRole("button", { name: "1 Datei ablegen" }).click();
    await expect(hd).toBeHidden({ timeout: 30_000 });
    await expect(kz).toContainText("1 Foto");
    const { data: mz } = await admin.from("dateien").select("kunde_id, user_id, art, nur_chef").eq("name", "Zaehlerkasten.png").eq("kunde_id", p.kundeId).single();
    expect(mz).toEqual({ kunde_id: p.kundeId, user_id: monteur.id, art: "foto", nur_chef: false });
    expect(hw.abstuerze).toEqual([]);
    expect(hw.abgelehnt).toEqual([]);
    await hp.context().close();

    // Kontakt mit Dateien lässt sich nicht löschen; Anlage gelöscht → Dateien bleiben beim Kunden
    const { error: eK } = await admin.from("kunden").delete().eq("id", p.kundeId);
    expect(eK?.message ?? "").toMatch(/noch Fotos\/Dokumente/);
    await admin.from("anlagen").delete().eq("id", anlage.id);
    const { data: wr } = await admin.from("dateien").select("kunde_id, anlage_id, ordner").eq("name", "Wechselrichter.png").eq("kunde_id", p.kundeId).single();
    expect(wr).toEqual({ kunde_id: p.kundeId, anlage_id: null, ordner: "PV 2023 / Fotos" });
  } finally {
    const { data: rest } = await admin.from("dateien").select("id, pfad").or(`kunde_id.eq.${p.kundeId},anlage_id.eq.${anlage.id},projekt_id.eq.${p.projektId}`);
    if (rest?.length) {
      await admin.storage.from("projekt-dateien").remove(rest.map((r) => r.pfad));
      await admin.from("dateien").delete().in("id", rest.map((r) => r.id));
    }
    await admin.from("anlagen").delete().eq("id", anlage.id);
    await admin.from("projekte").delete().eq("id", p.projektId);
    await admin.from("kunden").delete().eq("id", p.kundeId);
  }
});
