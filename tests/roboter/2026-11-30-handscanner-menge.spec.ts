// Christoph 30.11.2026: „Ich habe so einen Android-Scanner mit Bildschirm und Tastatur unten. QR-Code scannen, dann
// soll er gleich fragen: Anzahl — 2, 3, je nach Einheit Meter oder Stück. Überall gleich.“
// Solche Geräte tippen den Code in wenigen ms je Zeichen + Enter (Keyboard-Wedge). Nachgestellt mit
// keyboard.type(…, { delay: 5 }) — ohne Fokus im Feld (Kamera lief) und im Mengenfeld (nächster Scan).
import { expect, test, type Page } from "@playwright/test";
import { admin, anmelden, HANDY, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();

const wort = () => `Hsc${Math.random().toString(36).slice(2, 8)}`;

async function artikel(kuerzel: string, bezeichnung: string, einheit: string) {
  const { data, error } = await admin.from("artikel").insert({
    lieferant: `${LAUF} Lief`, artikelnummer: `${LAUF}${kuerzel}`, bezeichnung, einheit, ek_preis: 1, vk_preis: 2,
  }).select("id, bezeichnung").single();
  if (error) throw error;
  return { ...(data as { id: string; bezeichnung: string }), code: `https://setec.handwerkapp.at/artikel/${data!.id}` };
}

/** Wie ein Scanner-Gerät: schnell tippen, Enter */
async function geraetScannt(page: Page, code: string) {
  await page.keyboard.type(code, { delay: 5 });
  await page.keyboard.press("Enter");
}

test("Android-Scanner: Code scannen → „Anzahl in Stk/m“ → Zahl + Enter, auch der nächste Scan im Mengenfeld", async ({ browser }) => {
  const chef = await konto("chef");
  const w = wort();
  const klemme = await artikel(`H-${w}-1`, `${w} Wago Klemme 221-413`, "Stk");
  const kabel = await artikel(`H-${w}-2`, `${w} Kabel NYM-J 3x1,5`, "m");
  const dose = await artikel(`H-${w}-3`, `${w} Abzweigdose AP`, "Stk");
  const p = await testProjekt("Handscanner");
  const { data: ort, error } = await admin.from("lagerorte").insert({ name: `${LAUF} Regal H`, art: "lager" }).select("id").single();
  if (error) throw error;

  const ctx = await browser.newContext({ ...HANDY });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);
  await page.evaluate(() => { localStorage.removeItem("scanner-handscanner"); localStorage.removeItem("scanner-menge-fragen"); });

  await page.goto(`/scan?modus=ausfassung&projekt=${p.projektId}`);
  await page.getByRole("button", { name: new RegExp(`${LAUF} Regal H`) }).click();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  const scanner = page.getByRole("dialog");
  await expect(scanner.getByRole("switch", { name: "Menge nach jedem Scan abfragen" })).toHaveAttribute("aria-checked", "false");

  // 1. Gerät scannt ohne Fokus im Feld → erkannt, Mengenfrage geht auf (Stk)
  await page.locator("body").focus().catch(() => {});
  await expect(page.getByLabel("Code eintippen")).not.toBeFocused();
  await geraetScannt(page, klemme.code);
  const stk = scanner.getByLabel("Anzahl in Stk");
  await expect(stk).toBeVisible({ timeout: 20_000 });
  await expect(stk).toBeFocused();
  await expect(stk).toHaveValue("1");
  await expect(scanner.getByRole("switch", { name: "Menge nach jedem Scan abfragen" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await expect(scanner.getByText("jetzt 3 Stk in der Liste")).toBeVisible();
  await expect(page.getByLabel("Code eintippen")).toBeFocused();

  // 2. Kabel in Metern
  await geraetScannt(page, kabel.code);
  const meter = scanner.getByLabel("Anzahl in m");
  await expect(meter).toBeFocused({ timeout: 20_000 });
  await page.keyboard.type("12,5");
  await page.keyboard.press("Enter");
  await expect(scanner.getByText(/12,5 m in der Liste/)).toBeVisible();

  // 3. Nochmal Klemme, aber das Gerät scannt gleich die Dose ins Mengenfeld → Klemme +1 (Vorschlag), Dose neu
  await geraetScannt(page, klemme.code);
  await expect(stk).toBeFocused({ timeout: 20_000 });
  await geraetScannt(page, dose.code);
  await expect(scanner.getByText(dose.bezeichnung)).toBeVisible({ timeout: 20_000 });
  await expect(stk).toBeFocused();
  await page.keyboard.press("Escape"); // Vorschlag 1 lassen, Scanner bleibt offen
  await expect(stk).toHaveCount(0);
  await expect(scanner.getByLabel("Code eintippen")).toBeVisible();

  await scanner.getByRole("button", { name: /Fertig/ }).click();
  await expect(page.locator(`input[aria-label^="Menge ${klemme.bezeichnung}"]`)).toHaveValue("4");
  await expect(page.locator(`input[aria-label^="Menge ${kabel.bezeichnung}"]`)).toHaveValue("12,5");
  await expect(page.locator(`input[aria-label^="Menge ${dose.bezeichnung}"]`)).toHaveValue("1");
  await page.getByRole("button", { name: /ausfassen$/ }).click();
  // Der Test-Lagerplatz ist leer → die App fragt bei Metern „Wirklich so viel?“
  await page.getByRole("button", { name: "Trotzdem buchen" }).click({ timeout: 10_000 }).catch(() => {});
  await expect.poll(async () => {
    const { data } = await admin.from("material_buchungen").select("artikel_id, menge, lagerort_id").eq("projekt_id", p.projektId);
    return Object.fromEntries((data ?? []).map((b) => [b.artikel_id, Number(b.menge)]));
  }, { timeout: 20_000 }).toEqual({ [klemme.id]: 4, [kabel.id]: 12.5, [dose.id]: 1 });

  // 4. Das Gerät ist gemerkt: nächstes Öffnen ohne Kamera, Fokus gleich im Code-Feld
  await page.reload();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  await expect(page.getByLabel("Code eintippen")).toBeFocused();
  await expect(page.getByRole("dialog").getByText("Mit dem Gerät scannen oder Code eintippen")).toBeVisible();
  expect(ort.id).toBeTruthy();
  await ctx.close();
});

test("Regiebericht: dieselbe Mengenfrage beim Scannen", async ({ browser }) => {
  const chef = await konto("chef");
  const w = wort();
  const kabel = await artikel(`R-${w}-1`, `${w} Kabel NYY-J 5x2,5`, "m");
  const p = await testProjekt("Handscanner Regie");
  const ctx = await browser.newContext({ ...HANDY });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);
  await page.evaluate(() => { localStorage.setItem("scanner-handscanner", "1"); localStorage.removeItem("scanner-menge-fragen"); });
  await page.goto(`/regie/neu?projekt=${p.projektId}`);
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  await expect(page.getByLabel("Code eintippen")).toBeFocused({ timeout: 20_000 });
  await geraetScannt(page, kabel.code);
  await expect(page.getByLabel("Anzahl in m")).toBeFocused({ timeout: 20_000 });
  await page.keyboard.type("7,5");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByText(/\+7,5 m in der Liste/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: /Fertig/ }).click();
  await expect(page.getByLabel(`Menge ${kabel.bezeichnung}`)).toHaveValue("7,5");
  await ctx.close();
});

test("Handy mit Kamera ohne Scanner-Gerät: keine Mengenfrage, außer man schaltet sie ein", async ({ browser }) => {
  const chef = await konto("chef");
  const w = wort();
  const dose = await artikel(`K-${w}-1`, `${w} Abzweigdose UP`, "Stk");
  const p = await testProjekt("Handscanner aus");
  const { error } = await admin.from("lagerorte").insert({ name: `${LAUF} Regal K`, art: "lager" });
  if (error) throw error;
  const ctx = await browser.newContext({ ...HANDY });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);
  await page.evaluate(() => { localStorage.removeItem("scanner-handscanner"); localStorage.removeItem("scanner-menge-fragen"); });
  await page.goto(`/scan?modus=ausfassung&projekt=${p.projektId}`);
  await page.getByRole("button", { name: new RegExp(`${LAUF} Regal K`) }).click();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  const feld = page.getByLabel("Code eintippen");
  // Von Hand eingetippt (langsam) → kein Scanner-Gerät, keine Frage
  await feld.click();
  await feld.pressSequentially(dose.code, { delay: 90 });
  await feld.press("Enter");
  await expect(page.getByRole("dialog").getByText("jetzt 1 Stk in der Liste")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel("Anzahl in Stk")).toHaveCount(0);
  // Selbst eingeschaltet → fragt
  await page.getByRole("switch", { name: "Menge nach jedem Scan abfragen" }).click();
  await feld.pressSequentially(dose.code, { delay: 90 });
  await feld.press("Enter");
  await expect(page.getByLabel("Anzahl in Stk")).toBeVisible({ timeout: 20_000 });
  await ctx.close();
});

// Christoph 30.11. (F7): „Ein Artikel funktioniert, aber mehrere nicht.“ Abgedeckt: Scanner ohne Enter am Ende, der
// nächste Scan kommt, bevor die Antwort zum vorigen da ist (Fokus darf nicht mitten im Code ins Mengenfeld springen),
// fünf Codes hintereinander ohne Menge zu tippen; das Scanner-Protokoll zeigt, was ankam.
test("Mehrere Artikel hintereinander: ohne Enter, schnell nacheinander, Protokoll", async ({ browser }) => {
  const chef = await konto("chef");
  const w = wort();
  const a = await Promise.all([1, 2, 3].map((i) => artikel(`M-${w}-${i}`, `${w} Teil ${i}`, "Stk")));
  const p = await testProjekt("Handscanner mehrere");
  const { error } = await admin.from("lagerorte").insert({ name: `${LAUF} Regal M`, art: "lager" });
  if (error) throw error;
  const ctx = await browser.newContext({ ...HANDY });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);
  await page.evaluate(() => { localStorage.setItem("scanner-handscanner", "1"); localStorage.removeItem("scanner-menge-fragen"); });
  await page.goto(`/scan?modus=ausfassung&projekt=${p.projektId}`);
  await page.getByRole("button", { name: new RegExp(`${LAUF} Regal M`) }).click();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(page.getByLabel("Code eintippen")).toBeFocused();

  // 1. Ohne Enter: Code kommt, nach kurzer Pause gilt er als abgeschickt → Mengenfrage
  await page.keyboard.type(a[0].code, { delay: 5 });
  await expect(dlg.getByLabel("Anzahl in Stk")).toBeFocused({ timeout: 20_000 });
  await page.keyboard.type("2");
  await page.keyboard.press("Enter");
  await expect(dlg.getByText("jetzt 2 Stk in der Liste")).toBeVisible();
  // 2. Nächster Code ohne Enter ins Mengenfeld → zählt als Code
  await page.keyboard.type(a[1].code, { delay: 5 });
  await expect(dlg.getByLabel("Anzahl in Stk")).toBeFocused({ timeout: 20_000 });
  await expect(dlg.getByText(a[1].bezeichnung)).toBeVisible();
  await page.keyboard.press("Escape");
  // 3. Fünf Scans so schnell hintereinander, dass die Antwort zum vorigen noch unterwegs ist (mit Enter)
  for (const x of [a[2], a[0], a[2], a[1], a[2]]) {
    await page.keyboard.type(x.code, { delay: 1 });
    await page.keyboard.press("Enter");
  }
  await page.waitForTimeout(2500);
  await page.keyboard.press("Escape");
  await expect(dlg.getByLabel("Anzahl in Stk")).toHaveCount(0);
  // Protokoll zeigt die Codes
  await dlg.getByRole("button", { name: "Scanner-Protokoll" }).click();
  await expect(dlg.getByLabel("Scanner-Protokoll")).toContainText(`CODE ${a[2].code}`);
  await dlg.getByRole("button", { name: "Protokoll aus" }).click();
  await dlg.getByRole("button", { name: /Fertig/ }).click();
  await expect(page.locator(`input[aria-label^="Menge ${a[0].bezeichnung}"]`)).toHaveValue("3");
  await expect(page.locator(`input[aria-label^="Menge ${a[1].bezeichnung}"]`)).toHaveValue("2");
  await expect(page.locator(`input[aria-label^="Menge ${a[2].bezeichnung}"]`)).toHaveValue("3");
  await ctx.close();
});
