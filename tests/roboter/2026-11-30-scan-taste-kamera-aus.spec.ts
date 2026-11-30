// Christoph 30.11.2026 (FARSET F7): „Wenn ich auf ‚Scannen‘ gehe, ist die Taste deaktiviert.“ Das Scanmodul solcher
// Handterminals hängt am Kamera-System — die App startete beim Öffnen die Kamera, damit war die Scan-Taste gesperrt.
// Jetzt: Knopf „Gerät mit Scan-Taste“ über dem Kamerabild → Kamera aus, Gerät gemerkt, nächstes Mal bleibt sie aus.
import { expect, test } from "@playwright/test";
import { admin, anmelden, HANDY, konto, LAUF, nurTestumgebung, testProjekt, wache } from "./grundtest-hilfe";

nurTestumgebung();
test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] } });

test("Kamera läuft → „Gerät mit Scan-Taste“ gibt sie frei und merkt sich das Gerät", async ({ browser }) => {
  const chef = await konto("chef");
  const w = `Kta${Math.random().toString(36).slice(2, 8)}`;
  const { data: art, error } = await admin.from("artikel").insert({
    lieferant: `${LAUF} Lief`, artikelnummer: `${LAUF}T-${w}`, bezeichnung: `${w} Wago Klemme`, einheit: "Stk", ek_preis: 1, vk_preis: 2,
  }).select("id").single();
  if (error) throw error;
  const p = await testProjekt("Scan-Taste");
  const { error: e2 } = await admin.from("lagerorte").insert({ name: `${LAUF} Regal T`, art: "lager" });
  if (e2) throw e2;

  const ctx = await browser.newContext({ ...HANDY, permissions: ["camera"] });
  const page = await ctx.newPage();
  wache(page);
  await anmelden(page, chef);
  await page.evaluate(() => { localStorage.removeItem("scanner-handscanner"); localStorage.removeItem("scanner-menge-fragen"); });
  await page.goto(`/scan?modus=ausfassung&projekt=${p.projektId}`);
  await page.getByRole("button", { name: new RegExp(`${LAUF} Regal T`) }).click();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByText("Code in den Rahmen halten").first()).toBeVisible({ timeout: 20_000 });
  const kameraAn = () => page.evaluate(() => {
    const v = document.querySelector("video[aria-label='Kamerabild']") as HTMLVideoElement | null;
    const s = v?.srcObject as MediaStream | null;
    return !!s && s.getVideoTracks().some((t) => t.readyState === "live");
  });
  expect(await kameraAn()).toBe(true);

  await dlg.getByRole("button", { name: "Gerät mit Scan-Taste" }).click();
  await expect.poll(kameraAn).toBe(false);
  await expect(dlg.getByText("Mit dem Gerät scannen oder Code eintippen")).toBeVisible();
  await expect(page.getByLabel("Code eintippen")).toBeFocused();
  await expect(dlg.getByRole("switch", { name: "Menge nach jedem Scan abfragen" })).toHaveAttribute("aria-checked", "true");

  // Scan-Taste: Code kommt wie getippt, Mengenfrage
  await page.keyboard.type(`https://setec.handwerkapp.at/artikel/${art!.id}`, { delay: 5 });
  await page.keyboard.press("Enter");
  await expect(dlg.getByLabel("Anzahl in Stk")).toBeFocused({ timeout: 20_000 });
  await page.keyboard.type("2");
  await page.keyboard.press("Enter");
  await expect(dlg.getByText("jetzt 2 Stk in der Liste")).toBeVisible();

  // Gemerkt: nach dem Neuladen startet die Kamera nicht mehr; eingeschaltet → „Kamera aus · Scan-Taste“
  await page.reload();
  await page.getByRole("button", { name: "Scannen", exact: true }).click();
  await expect(page.getByLabel("Code eintippen")).toBeFocused();
  await page.waitForTimeout(800);
  expect(await kameraAn()).toBe(false);
  await page.getByRole("dialog").getByRole("button", { name: "Kamera einschalten" }).click();
  await expect.poll(kameraAn, { timeout: 20_000 }).toBe(true);
  await page.getByRole("dialog").getByRole("button", { name: "Kamera aus · Scan-Taste" }).click();
  await expect.poll(kameraAn).toBe(false);
  await ctx.close();
});
