// Nachtschicht-Gegenprobe 01.12.2026 zu den Änderungen vom 30.11.:
// 1. Vorlage bearbeiten: die gerade offene Vorlage über „Mehr → Aus Vorlage → ⋮ → Umbenennen / Kategorie“ geändert →
//    der Editor zieht Name/Kategorie nach, Speichern schreibt nicht mehr den alten Namen zurück.
// 2. QR-Etikett eines stillgelegten Artikels, das „Code unbekannt → zuordnen“ einem anderen Artikel gegeben hat,
//    findet beim nächsten Scan diesen Artikel (vorher brach die Suche bei …/artikel/<id> vorher ab).
// 3. Scanner: ein eingefügter Code macht das Handy nicht zum „Gerät mit Scan-Taste“; wer es doch ist, kommt über
//    „Kein Gerät mit Scan-Taste?“ zurück — die Kamera startet wieder von selbst.
import { expect, test } from "@playwright/test";
import { admin, anmelden, HANDY, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();
test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] } });

test("Vorlage bearbeiten: Umbenennen der offenen Vorlage geht beim Speichern nicht verloren", async ({ page }) => {
  const chef = await konto("chef");
  const NAME = `${LAUF} Vorlage umbenennen`;
  const NEU_NAME = `${LAUF} Vorlage neuer Name`;
  const positionen = [
    { art: "pauschale", bezeichnung: "Montage", langtext: null, menge: 1, einheit: "Psch", einzelpreis: 200, ek_preis: null, minuten: null, artikel_id: null, leistung_id: null },
  ];
  const { data: v, error } = await admin.from("angebot_vorlagen")
    .insert({ name: NAME, kategorie: "Alt", positionen, netto: 200 }).select("id").single();
  if (error) throw error;

  await page.setViewportSize({ width: 1440, height: 900 });
  wache(page);
  await anmelden(page, chef);
  try {
    await page.goto(`/belege/neu?typ=angebot&vorlage=${v!.id}&bearbeiten=1`);
    await expect(page.getByLabel("Name der Vorlage")).toHaveValue(NAME, { timeout: 60_000 });

    await page.getByRole("button", { name: "Mehr" }).first().click();
    await page.getByRole("menuitem", { name: "Aus Vorlage" }).click();
    await page.getByLabel("Vorlagen suchen").fill(LAUF);
    await page.getByRole("button", { name: `Vorlage ${NAME} verwalten` }).click();
    await page.getByRole("menuitem", { name: "Umbenennen / Kategorie" }).click();
    const umb = page.getByRole("alertdialog");
    await umb.getByLabel("Name").fill(NEU_NAME);
    await umb.getByLabel("Kategorie").fill("Neu");
    await umb.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Vorlage umbenannt")).toBeVisible();
    await page.getByRole("button", { name: "Schließen", exact: true }).last().click();
    await expect(page.getByLabel("Vorlagen suchen")).toHaveCount(0);
    await expect(page.getByLabel("Name der Vorlage")).toHaveValue(NEU_NAME);
    await expect(page.getByLabel("Kategorie", { exact: true })).toHaveValue("Neu");
    // schon gespeichert → keine ungespeicherte Änderung
    await expect(page.getByRole("button", { name: "Gespeichert" }).first()).toBeDisabled();

    // Etwas anderes ändern und speichern → Name und Kategorie bleiben die neuen
    const eingabe = page.getByPlaceholder(/Position eingeben/);
    await eingabe.fill("2 Kabelkanal Freitext");
    await eingabe.press("Enter");
    await expect(eingabe).toHaveValue("");
    await page.keyboard.press("Control+s");
    await expect(page.getByText(`Vorlage „${NEU_NAME}“ gespeichert`)).toBeVisible();
    const { data: nachher } = await admin.from("angebot_vorlagen").select("name, kategorie, positionen").eq("id", v!.id).single();
    expect(nachher).toMatchObject({ name: NEU_NAME, kategorie: "Neu" });
    expect((nachher!.positionen as unknown[]).length).toBe(2);
  } finally {
    await admin.from("angebot_vorlagen").delete().eq("id", v!.id);
  }
});

test("QR-Etikett eines stillgelegten Artikels, einem anderen Artikel zugeordnet → Scan findet ihn", async ({ browser }) => {
  const chef = await konto("chef");
  const w = Math.random().toString(36).slice(2, 8);
  const { data: alt, error: e1 } = await admin.from("artikel").insert({
    lieferant: `${LAUF} Lief`, artikelnummer: `${LAUF}GQ-alt-${w}`, bezeichnung: `Galt${w} Dose alt`, einheit: "Stk", ek_preis: 1, vk_preis: 2, aktiv: false,
  }).select("id").single();
  if (e1) throw e1;
  const { data: neu, error: e2 } = await admin.from("artikel").insert({
    lieferant: `${LAUF} Lief`, artikelnummer: `${LAUF}GQ-neu-${w}`, bezeichnung: `Gneu${w} Dose neu`, einheit: "Stk", ek_preis: 1, vk_preis: 2,
  }).select("id").single();
  if (e2) throw e2;
  const code = `https://setec.handwerkapp.at/artikel/${alt!.id}`;
  // so speichert „Code unbekannt → Vorhandenen Artikel zuordnen“ den Code
  const { error: e3 } = await admin.from("artikel_codes").insert({ code, artikel_id: neu!.id, menge: 1 });
  if (e3) throw e3;
  const p = await testProjekt("QR zugeordnet");
  const { error: e4 } = await admin.from("lagerorte").insert({ name: `${LAUF} Regal GQ`, art: "lager" });
  if (e4) throw e4;

  const ctx = await browser.newContext({ ...HANDY });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);
  await page.goto(`/scan?modus=ausfassung&projekt=${p.projektId}`);
  await page.getByRole("button", { name: new RegExp(`${LAUF} Regal GQ`) }).click();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  await page.getByPlaceholder("Code eintippen").fill(code);
  await page.getByPlaceholder("Code eintippen").press("Enter");
  await expect(page.getByRole("dialog").getByText(`Gneu${w} Dose neu`).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Code unbekannt")).toHaveCount(0);
  await ctx.close();
});

test("Scanner: eingefügter Code merkt kein Scan-Gerät; „Kein Gerät mit Scan-Taste?“ setzt zurück", async ({ browser }) => {
  const chef = await konto("chef");
  const ctx = await browser.newContext({
    ...HANDY, permissions: ["camera"],
  });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);
  const p = await testProjekt("Scanner zurück");
  const { error } = await admin.from("lagerorte").insert({ name: `${LAUF} Regal GZ`, art: "lager" });
  if (error) throw error;
  const kameraAn = () => page.evaluate(() => {
    const v = document.querySelector("video[aria-label='Kamerabild']") as HTMLVideoElement | null;
    const s = v?.srcObject as MediaStream | null;
    return !!s && s.getVideoTracks().some((t) => t.readyState === "live");
  });
  const gemerkt = () => page.evaluate(() => localStorage.getItem("scanner-handscanner"));

  await page.evaluate(() => { localStorage.removeItem("scanner-handscanner"); localStorage.removeItem("scanner-menge-fragen"); });
  await page.goto(`/scan?modus=ausfassung&projekt=${p.projektId}`);
  await page.getByRole("button", { name: new RegExp(`${LAUF} Regal GZ`) }).click();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByText("Code in den Rahmen halten").first()).toBeVisible({ timeout: 20_000 });

  // Einfügen (Strg+V / lange drücken): Einfüge-Ereignis, dann der ganze Code auf einmal im Feld
  const feld = page.getByPlaceholder("Code eintippen");
  await feld.dispatchEvent("paste");
  await feld.fill("4006381333931");
  await feld.press("Enter");
  await expect(dlg.getByText("Code unbekannt").first()).toBeVisible({ timeout: 20_000 });
  expect(await gemerkt()).toBeNull();

  // Versehentlich gemerkt → Kamera startet nicht von selbst; der Knopf setzt zurück
  await page.evaluate(() => localStorage.setItem("scanner-handscanner", "1"));
  await page.reload();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  await page.waitForTimeout(800);
  expect(await kameraAn()).toBe(false);
  await expect(page.getByRole("dialog").getByRole("switch", { name: "Menge nach jedem Scan abfragen" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("dialog").getByRole("button", { name: /Kein Gerät mit Scan-Taste/ }).click();
  await expect.poll(kameraAn, { timeout: 20_000 }).toBe(true);
  expect(await gemerkt()).toBeNull();
  await expect(page.getByRole("dialog").getByRole("switch", { name: "Menge nach jedem Scan abfragen" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Gerät mit Scan-Taste" })).toBeVisible();
  await ctx.close();
});
