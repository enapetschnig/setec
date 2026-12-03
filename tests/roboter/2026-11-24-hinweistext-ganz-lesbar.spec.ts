// Stefan 24.11.2026: „Bitte wenn ein Text eingebaut wird das Feld entsprechend vergrößern, dass der ganze Text
// lesbar ist.“ Der Hinweistext im Angebot war am PC ein einzeiliges Feld — langer Text war abgeschnitten.
// Jetzt wächst das Feld mit dem Text (beim Tippen, nach dem Laden, wenn die Spalte schmäler wird).
import { expect, test, type Locator } from "@playwright/test";
import { anmelden, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();

const TEXT = "Erneuern des Zählerverteilers inklusive Stammarbeiten. Es wird ausdrücklich darauf hingewiesen, dass "
  + "Arbeiten des Netzbetreibers (Zählertausch, Plombierung) nicht im Angebot enthalten sind und gesondert verrechnet werden. "
  + "Die Abschaltung erfolgt nach Terminvereinbarung mit dem Kunden.";

const ganzSichtbar = (feld: Locator) =>
  feld.evaluate((el) => ({ ok: el.scrollHeight <= el.clientHeight + 1, hoehe: el.clientHeight }));

test("PC: langer Hinweistext, lange Bezeichnung und Einleitung sind ganz lesbar, auch nach dem Speichern", async ({ page }) => {
  const chef = await konto("chef");
  const p = await testProjekt("Hinweistext lang");
  await page.setViewportSize({ width: 1440, height: 900 });
  wache(page);
  await anmelden(page, chef);
  await page.goto(`/belege/neu?typ=angebot&projekt=${p.projektId}`);
  await expect(page.getByPlaceholder(/Position eingeben/)).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: "Text", exact: true }).click();
  const feld = page.getByLabel("Hinweistext", { exact: true });
  await expect(feld).toBeFocused();
  const leer = await ganzSichtbar(feld);
  await feld.fill(`${LAUF} ${TEXT}`);
  const voll = await ganzSichtbar(feld);
  expect(voll.ok).toBe(true);
  expect(voll.hoehe).toBeGreaterThan(leer.hoehe * 1.5); // mehrere Zeilen statt einer
  expect(leer.hoehe).toBeLessThan(50); // leer bleibt es eine Zeile

  // Lange Bezeichnung einer Position: Feld bricht um statt abzuschneiden, Enter macht keinen Zeilenumbruch
  const eingabe = page.getByPlaceholder(/Position eingeben/);
  await eingabe.fill("1 Freitext Zeile");
  await eingabe.press("Enter");
  const bez = page.getByLabel("Bezeichnung 1", { exact: true });
  const NAME = `${LAUF} SOLAX Triple Power S36 Speicher Set 11 kWh bestehend aus Controller, drei Batteriemodulen und Sockel samt Kabelsatz`;
  await bez.fill(NAME);
  // Kein Escape: das holt laut Regel (Tauschen in der Zeile, 24.11.) den alten Text zurück, sobald die Trefferliste
  // offen ist — mit Echtdaten findet „SOLAX …“ Artikel. Enter ohne gewählten Treffer behält den getippten Text.
  await bez.press("End");
  await bez.press("Enter");
  await expect(bez).toHaveValue(NAME);
  const bezMass = await ganzSichtbar(bez);
  expect(bezMass.ok).toBe(true);
  expect(bezMass.hoehe).toBeGreaterThan(40);

  // Einleitung: langer Text wächst mit
  const einl = page.getByLabel("Einleitung (über den Positionen)");
  await einl.fill(Array.from({ length: 8 }, (_, i) => `Absatz ${i + 1}: ${TEXT}`).join("\n"));
  expect((await ganzSichtbar(einl)).ok).toBe(true);

  // Spalte schmäler (Fenster kleiner) → Feld wächst nach
  await page.setViewportSize({ width: 1100, height: 900 });
  await expect.poll(async () => (await ganzSichtbar(feld)).ok).toBe(true);

  // Speichern und neu laden: der gespeicherte Text ist sofort ganz zu sehen
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await expect(page).toHaveURL(/\/belege\/[0-9a-f-]{36}/, { timeout: 20_000 });
  await page.reload();
  const geladen = page.getByLabel("Hinweistext", { exact: true });
  await expect(geladen).toHaveValue(`${LAUF} ${TEXT}`, { timeout: 60_000 });
  expect((await ganzSichtbar(geladen)).ok).toBe(true);
  await expect(page.getByLabel("Bezeichnung 1", { exact: true })).toHaveValue(NAME);
  expect((await ganzSichtbar(page.getByLabel("Bezeichnung 1", { exact: true }))).ok).toBe(true);
  expect((await ganzSichtbar(page.getByLabel("Einleitung (über den Positionen)"))).ok).toBe(true);
  if (process.env.BILD) await page.screenshot({ path: "test-results/hinweistext-lang.png" });
});
