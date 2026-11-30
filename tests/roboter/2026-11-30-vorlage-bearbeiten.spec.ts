// Stefan 30.11.2026 (Seite /angebote, „Aus Vorlage“ eingekreist): „Wo bzw. wie kann ich die Angebotsvorlagen bearbeiten?“
// Angebote → Aus Vorlage → Vorlage antippen → „Vorlage bearbeiten“ (oder ⋮ → Bearbeiten) öffnet sie im Angebots-Editor;
// Speichern schreibt in die Vorlage — nie ein Angebot. Unverändert Gespeichertes bleibt gleich (Preise der Vorlage,
// Artikel-Verweis, optional, Langtext, leere Texte/Betreff bleiben leer).
import { expect, test } from "@playwright/test";
import { admin, anmelden, konto, LAUF, nurTestumgebung, wache } from "./grundtest-hilfe";

nurTestumgebung();

test("Angebotsvorlage bearbeiten: Speichern ändert nur die Vorlage", async ({ page }) => {
  const chef = await konto("chef");
  const NAME = `${LAUF} Vorlage bearbeiten`;
  // ohne LAUF: sonst schlägt die Eingabezeile den Test-Artikel vor
  const NEU = `Kabelkanal Freitext ${Math.random().toString(36).slice(2, 8)}`;
  // Artikel heute 150 €, in der Vorlage 99 € — beim Bearbeiten bleibt der Preis der Vorlage
  const { data: art, error: eA } = await admin.from("artikel").insert({
    lieferant: `${LAUF} Lief`, artikelnummer: `${LAUF}VB-1`, bezeichnung: `${LAUF} Wechselrichter`, einheit: "Stk", ek_preis: 80, vk_preis: 150,
  }).select("id").single();
  if (eA) throw eA;
  const positionen = [
    { art: "titel", bezeichnung: "Dach", langtext: null, menge: 1, einheit: "Stk", einzelpreis: 0, ek_preis: null, minuten: null, artikel_id: null, leistung_id: null },
    { art: "artikel", bezeichnung: `${LAUF} Wechselrichter`, langtext: "Langtext bleibt", menge: 1, einheit: "Stk", einzelpreis: 99, ek_preis: 70, minuten: null, artikel_id: art!.id, leistung_id: null },
    { art: "pauschale", bezeichnung: "Montage optional", langtext: null, menge: 1, einheit: "Psch", einzelpreis: 200, ek_preis: null, minuten: null, artikel_id: null, leistung_id: null, variante: "optional" },
  ];
  const { data: v, error } = await admin.from("angebot_vorlagen")
    .insert({ name: NAME, betreff: null, einleitung: null, schlusstext: null, kategorie: "PV-Anlage", positionen, netto: 99 })
    .select("id").single();
  if (error) throw error;

  await page.setViewportSize({ width: 1440, height: 900 });
  wache(page);
  await anmelden(page, chef);
  try {
    // Weg wie Stefan: Angebote → Aus Vorlage → Vorlage antippen → Vorlage bearbeiten
    await page.goto("/angebote");
    await page.getByRole("button", { name: "Aus Vorlage" }).first().click();
    await page.getByLabel("Vorlagen suchen").fill(LAUF);
    await page.getByRole("button", { name: new RegExp(NAME) }).first().click();
    await page.getByRole("button", { name: "Vorlage bearbeiten" }).click();
    await expect(page).toHaveURL(/bearbeiten=1/);
    await expect(page.getByLabel("Name der Vorlage")).toHaveValue(NAME, { timeout: 60_000 });
    await expect(page.getByLabel("Titel 1", { exact: true })).toHaveValue("Dach");
    await expect(page.getByLabel("Betreff im Angebot")).toHaveValue("");
    await expect(page.getByText("Nicht gespeicherte Änderungen gefunden")).toHaveCount(0);
    // Nichts geändert → nichts zu speichern
    await expect(page.getByRole("button", { name: "Gespeichert" }).first()).toBeDisabled();

    const eingabe = page.getByPlaceholder(/Position eingeben/);
    await eingabe.fill(`3 ${NEU}`);
    await eingabe.press("Enter");
    await expect(eingabe).toHaveValue("");
    await page.getByLabel("Kategorie").fill("Speicher");
    // Strg+S speichert in die Vorlage
    await page.keyboard.press("Control+s");
    await expect(page.getByText(`Vorlage „${NAME}“ gespeichert`)).toBeVisible();

    const { data: nachher } = await admin.from("angebot_vorlagen").select("name, kategorie, betreff, einleitung, schlusstext, positionen").eq("id", v!.id).single();
    const pos = nachher!.positionen as Record<string, unknown>[];
    expect(nachher!.kategorie).toBe("Speicher");
    expect(nachher!.betreff).toBeNull();
    expect(nachher!.einleitung).toBeNull();
    expect(nachher!.schlusstext).toBeNull();
    expect(pos.map((p) => p.bezeichnung)).toEqual(["Dach", `${LAUF} Wechselrichter`, "Montage optional", NEU]);
    expect(pos[1]).toMatchObject({ einzelpreis: 99, ek_preis: 70, artikel_id: art!.id, langtext: "Langtext bleibt" });
    expect(pos[2]).toMatchObject({ variante: "optional", einzelpreis: 200 });
    expect(pos[3]).toMatchObject({ menge: 3 });
    // Kein Angebot angelegt
    const { count } = await admin.from("beleg_positionen").select("id", { count: "exact", head: true }).eq("bezeichnung", NEU);
    expect(count).toBe(0);

    if (process.env.BILD) await page.screenshot({ path: "test-results/vorlage-bearbeiten-editor.png", fullPage: true });
    // Neues Angebot aus der Vorlage hat den neuen Stand, die Sicherung „neues Angebot“ ist unberührt
    await page.goto(`/belege/neu?typ=angebot&vorlage=${v!.id}&preise=vorlage`);
    await expect(page.getByLabel("Bezeichnung 1.3", { exact: true })).toHaveValue(NEU, { timeout: 60_000 });
    await expect(page.getByText("Nicht gespeicherte Änderungen gefunden")).toHaveCount(0);
    if (process.env.BILD) await page.screenshot({ path: "test-results/vorlage-bearbeiten.png" });
  } finally {
    await admin.from("angebot_vorlagen").delete().eq("id", v!.id);
    await admin.from("artikel").delete().eq("id", art!.id);
  }
});

test("Handy: Vorlage bearbeiten ohne Kunde und Fertigstellen, Speichern unten", async ({ page }) => {
  const chef = await konto("chef");
  const NAME = `${LAUF} Vorlage Handy`;
  const positionen = [
    { art: "pauschale", bezeichnung: "Montage", langtext: null, menge: 1, einheit: "Psch", einzelpreis: 100, ek_preis: null, minuten: null, artikel_id: null, leistung_id: null },
  ];
  const { data: v, error } = await admin.from("angebot_vorlagen")
    .insert({ name: NAME, betreff: "Betreff bleibt", einleitung: "Eigene Einleitung", schlusstext: null, kategorie: null, positionen, netto: 100 })
    .select("id").single();
  if (error) throw error;
  await page.setViewportSize({ width: 390, height: 844 });
  wache(page);
  await anmelden(page, chef);
  try {
    await page.goto(`/belege/neu?typ=angebot&vorlage=${v!.id}&bearbeiten=1`);
    await expect(page.getByLabel("Name der Vorlage")).toHaveValue(NAME, { timeout: 60_000 });
    await expect(page.getByLabel("Betreff im Angebot")).toHaveValue("Betreff bleibt");
    await expect(page.getByRole("button", { name: /Fertigstellen/ })).toHaveCount(0);
    await page.getByLabel("Name der Vorlage").fill(`${NAME} neu`);
    await page.getByRole("button", { name: "Speichern", exact: true }).click();
    await expect(page.getByText(`Vorlage „${NAME} neu“ gespeichert`)).toBeVisible();
    const { data: nachher } = await admin.from("angebot_vorlagen").select("name, betreff, einleitung, schlusstext").eq("id", v!.id).single();
    expect(nachher).toEqual({ name: `${NAME} neu`, betreff: "Betreff bleibt", einleitung: "Eigene Einleitung", schlusstext: null });
    if (process.env.BILD) await page.screenshot({ path: "test-results/vorlage-bearbeiten-handy.png" });
  } finally {
    await admin.from("angebot_vorlagen").delete().eq("id", v!.id);
  }
});
