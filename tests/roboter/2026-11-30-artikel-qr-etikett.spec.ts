// Christoph 30.11.2026: „Wie lege ich neue Artikel mit QR-Code an, sodass ein QR-Code generiert wird?“ — es gab
// keinen. Jetzt hat jeder Artikel seinen QR-Code (Adresse …/artikel/<id>), gedruckt als Etikett in wählbarem Format
// (A4-Bögen oder Etikettendrucker), darunter klein der Artikel. Die App-Scanner erkennen ihn.
import { expect, test, type Page } from "@playwright/test";
import { admin, anmelden, HANDY, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();

// Bezeichnungen ohne LAUF vorn: andere Tests im selben Arbeiter tippen „${LAUF} …“ in ein Bezeichnungsfeld mit
// unscharfer Artikelsuche — Artikel, die so beginnen, öffnen dort eine Trefferliste und ändern, was Escape tut
const wortNeu = () => `Qetk${Math.random().toString(36).slice(2, 8)}`;

async function artikelAnlegen(kuerzel: string, bezeichnung: string) {
  const { data, error } = await admin.from("artikel").insert({
    lieferant: `${LAUF} Lief`, artikelnummer: `${LAUF}${kuerzel}`, bezeichnung, einheit: "Stk", ek_preis: 2, vk_preis: 4,
  }).select("id, bezeichnung, artikelnummer").single();
  if (error) throw error;
  return data as { id: string; bezeichnung: string; artikelnummer: string };
}

/** Das PDF aus der Vorschau (iframe mit Blob-Adresse) als Text — jsPDF schreibt Seiten und Texte unkomprimiert */
async function pdfAusVorschau(page: Page): Promise<string> {
  const rahmen = page.locator('iframe[title="PDF-Vorschau"]');
  await expect(rahmen).toBeAttached({ timeout: 30_000 });
  const url = await rahmen.getAttribute("src");
  return page.evaluate(async (u) => {
    const b = await (await fetch(u!)).arrayBuffer();
    return Array.from(new Uint8Array(b), (c) => String.fromCharCode(c)).join("");
  }, url);
}

const seitenZahl = (pdf: string) => Number(/\/Type \/Pages[\s\S]*?\/Count (\d+)/.exec(pdf)?.[1] ?? 0);
const seitenMasse = (pdf: string) => [...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
const mm = (pt: number) => Math.round((pt / 72) * 25.4 * 10) / 10;

test("PC: QR-Etikett eines Artikels in wählbarem Format, darunter der Artikel", async ({ page }) => {
  const chef = await konto("chef");
  const a = await artikelAnlegen("Q-1", `${wortNeu()} Hager Hutschienenklemme grau`);
  await page.setViewportSize({ width: 1440, height: 900 });
  wache(page);
  await anmelden(page, chef);
  await page.goto(`/artikel/${a.id}`);
  await page.getByRole("button", { name: "QR-Etikett drucken" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("QR-Etikett drucken")).toBeVisible();
  // Muster zeigt den Artikel unter dem QR
  await expect(dialog.getByText(a.bezeichnung)).toBeVisible();

  // Etikettendrucker 62 × 29 mm, 3 Stück → 3 Seiten in Etikettengröße
  await dialog.getByLabel("Etikettenformat").click();
  await page.getByRole("option", { name: /62 × 29 mm/ }).click();
  await expect(dialog.getByLabel("Erstes freies Feld")).toHaveCount(0);
  await dialog.getByLabel("Anzahl", { exact: true }).fill("3");
  await expect(dialog.getByText("3 Etiketten")).toBeVisible();
  await dialog.getByRole("button", { name: "PDF erstellen" }).click();
  let pdf = await pdfAusVorschau(page);
  expect(seitenZahl(pdf)).toBe(3);
  for (const [b, h] of seitenMasse(pdf)) expect([mm(b), mm(h)]).toEqual([62, 29]);
  expect(pdf).toContain(a.bezeichnung);
  expect((pdf.match(/ re\n/g) ?? []).length).toBeGreaterThan(3 * 100); // QR als Vektor-Rechtecke
  await page.getByRole("button", { name: "Schließen" }).filter({ hasText: "Schließen" }).click();

  // A4-Bogen 24 Stück, ab Feld 24 → 2 Etiketten = 2 Bögen; Format wird gemerkt
  await page.getByRole("button", { name: "QR-Etikett drucken" }).click();
  await expect(dialog.getByLabel("Etikettenformat")).toContainText("62 × 29 mm");
  await dialog.getByLabel("Etikettenformat").click();
  await page.getByRole("option", { name: /24 Stück/ }).click();
  await dialog.getByLabel("Anzahl", { exact: true }).fill("2");
  await dialog.getByLabel("Erstes freies Feld").fill("24");
  await expect(dialog.getByText("2 Etiketten auf 2 Bögen")).toBeVisible();
  await dialog.getByRole("button", { name: "PDF erstellen" }).click();
  pdf = await pdfAusVorschau(page);
  expect(seitenZahl(pdf)).toBe(2);
  for (const [b, h] of seitenMasse(pdf)) expect([mm(b), mm(h)]).toEqual([210, 297]);
  expect(pdf).toContain(a.artikelnummer);
  if (process.env.BILD) await page.screenshot({ path: "test-results/qr-etikett-vorschau.png" });
});

test("PC: Etiketten für alle Suchtreffer der Artikelliste", async ({ page }) => {
  const chef = await konto("chef");
  // Eigenes Suchwort je Test — die Suche ist unscharf und fände sonst die Testartikel anderer Durchläufe mit
  const wort = wortNeu();
  await artikelAnlegen(`${wort}-1`, `${wort} Kabelbinder schwarz 200 mm`);
  await artikelAnlegen(`${wort}-2`, `${wort} Kabelbinder weiß 300 mm`);
  await page.setViewportSize({ width: 1440, height: 900 });
  wache(page);
  await anmelden(page, chef);
  await page.goto("/artikel");
  await page.getByLabel("Artikel suchen").fill(wort);
  await expect(page.getByText(`${wort} Kabelbinder weiß 300 mm`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/^2 Treffer/)).toBeVisible();
  await page.getByRole("button", { name: "QR-Etiketten drucken" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("QR-Etiketten für 2 Artikel")).toBeVisible();
  await dialog.getByLabel("Etikettenformat").click();
  await page.getByRole("option", { name: /40 Stück/ }).click();
  await expect(dialog.getByText("2 Etiketten auf 1 Bogen")).toBeVisible();
  await dialog.getByRole("button", { name: "PDF erstellen" }).click();
  const pdf = await pdfAusVorschau(page);
  expect(seitenZahl(pdf)).toBe(1);
  expect(pdf).toContain(`${wort} Kabelbinder schwarz 200 mm`);
  expect(pdf).toContain(`${wort} Kabelbinder weiß 300 mm`); // WinAnsi-Byte 0xDF = „ß“
});

test("Handy: QR-Code des Etiketts scannen — Artikelliste öffnet ihn, Ausfassen bucht ihn", async ({ browser }) => {
  const chef = await konto("chef");
  const a = await artikelAnlegen("S-1", `${wortNeu()} Wago Klemme 221-413`);
  const p = await testProjekt("QR ausfassen");
  const { data: ort, error } = await admin.from("lagerorte").insert({ name: `${LAUF} Regal`, art: "lager" }).select("id").single();
  if (error) throw error;
  const code = `https://mayr.handwerkapp.at/artikel/${a.id}`; // alte Domain auf älteren Etiketten zählt auch

  const ctx = await browser.newContext({ ...HANDY });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);

  // Artikelliste: Scannen öffnet den Artikel
  await page.goto("/artikel");
  await page.getByRole("button", { name: "Strichcode scannen" }).click();
  const feld = page.getByLabel("Code eintippen");
  await feld.fill(code);
  await feld.press("Enter");
  await page.waitForURL(new RegExp(`/artikel/${a.id}$`), { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: a.bezeichnung })).toBeVisible();

  // Ausfassen auf das Projekt: der Artikel kommt über seinen QR-Code in die Liste
  await page.goto(`/scan?modus=ausfassung&projekt=${p.projektId}`);
  await page.getByRole("button", { name: new RegExp(`${LAUF} Regal`) }).click();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  await page.getByPlaceholder("Code eintippen").fill(code);
  await page.getByPlaceholder("Code eintippen").press("Enter");
  await expect(page.getByText(/jetzt 1 Stk in der Liste/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Schließen" }).click();
  await page.getByRole("button", { name: /ausfassen$/ }).click();
  await expect.poll(async () => {
    const { data } = await admin.from("material_buchungen").select("menge, art, lagerort_id").eq("projekt_id", p.projektId).eq("artikel_id", a.id);
    return data ?? [];
  }, { timeout: 20_000 }).toEqual([{ menge: 1, art: "ausfassung", lagerort_id: ort.id }]);
  await ctx.close();
});

test("Stillgelegter Artikel: Artikelliste öffnet ihn über den QR-Code, die Scan-Seite bucht ihn nicht", async ({ browser }) => {
  const chef = await konto("chef");
  const a = await artikelAnlegen("I-1", `${wortNeu()} Abzweigdose alt`);
  await admin.from("artikel").update({ aktiv: false }).eq("id", a.id);
  const p = await testProjekt("QR stillgelegt");
  const { data: ort, error } = await admin.from("lagerorte").insert({ name: `${LAUF} Regal I`, art: "lager" }).select("id").single();
  if (error) throw error;
  const code = `https://setec.handwerkapp.at/artikel/${a.id}`;
  const ctx = await browser.newContext({ ...HANDY });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);

  await page.goto("/artikel");
  await page.getByRole("button", { name: "Strichcode scannen" }).click();
  await page.getByLabel("Code eintippen").fill(code);
  await page.getByLabel("Code eintippen").press("Enter");
  await page.waitForURL(new RegExp(`/artikel/${a.id}$`), { timeout: 20_000 });

  await page.goto(`/scan?modus=ausfassung&projekt=${p.projektId}`);
  await page.getByRole("button", { name: new RegExp(`${LAUF} Regal I`) }).click();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  await page.getByPlaceholder("Code eintippen").fill(code);
  await page.getByPlaceholder("Code eintippen").press("Enter");
  await expect(page.getByText("Code unbekannt").first()).toBeVisible({ timeout: 20_000 });
  const { data } = await admin.from("material_buchungen").select("id").eq("artikel_id", a.id);
  expect(data ?? []).toEqual([]);
  expect(ort.id).toBeTruthy();
  await ctx.close();
});

test("PC: Etikettendrucker 40 × 30 mm und eigenes Maß (wird gemerkt)", async ({ page }) => {
  const chef = await konto("chef");
  const a = await artikelAnlegen("E-1", `${wortNeu()} Schuko Steckdose weiß`);
  await page.setViewportSize({ width: 1440, height: 900 });
  wache(page);
  await anmelden(page, chef);
  await page.goto(`/artikel/${a.id}`);
  const dialog = page.getByRole("dialog");

  await page.getByRole("button", { name: "QR-Etikett drucken" }).click();
  await dialog.getByLabel("Etikettenformat").click();
  await page.getByRole("option", { name: /40 × 30 mm/ }).click();
  await dialog.getByRole("button", { name: "PDF erstellen" }).click();
  let pdf = await pdfAusVorschau(page);
  expect(seitenMasse(pdf).map(([b, h]) => [mm(b), mm(h)])).toEqual([[40, 30]]);
  expect(pdf).toContain(a.bezeichnung);
  await page.getByRole("button", { name: "Schließen" }).filter({ hasText: "Schließen" }).click();

  // Eigenes Maß: ungültig → Knopf gesperrt mit Hinweis; gültig → Seite in genau diesem Maß
  await page.getByRole("button", { name: "QR-Etikett drucken" }).click();
  await dialog.getByLabel("Etikettenformat").click();
  await page.getByRole("option", { name: /eigenes Maß/ }).click();
  await dialog.getByLabel("Breite (mm)").fill("10");
  await expect(dialog.getByText(/zwischen 20 und 150 mm/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "PDF erstellen" })).toBeDisabled();
  await dialog.getByLabel("Breite (mm)").fill("57");
  await dialog.getByLabel("Höhe (mm)").fill("32,5");
  await dialog.getByLabel("Anzahl", { exact: true }).fill("2");
  await dialog.getByRole("button", { name: "PDF erstellen" }).click();
  pdf = await pdfAusVorschau(page);
  expect(seitenMasse(pdf).map(([b, h]) => [mm(b), mm(h)])).toEqual([[57, 32.5], [57, 32.5]]);
  await page.getByRole("button", { name: "Schließen" }).filter({ hasText: "Schließen" }).click();

  // Nach dem Neuladen steht das eigene Maß wieder da
  await page.reload();
  await page.getByRole("button", { name: "QR-Etikett drucken" }).click();
  await expect(dialog.getByLabel("Etikettenformat")).toContainText("eigenes Maß");
  await expect(dialog.getByLabel("Breite (mm)")).toHaveValue("57");
  await expect(dialog.getByLabel("Höhe (mm)")).toHaveValue("32,5");
});
