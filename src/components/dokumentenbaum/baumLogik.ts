/** Reine Logik des Dokumentenbaums (ohne Supabase — getestet in zipLesen.test.ts) */

/** Ordner sauber: „/“ als Trenner, ohne leere Teile, höchstens 200 Zeichen */
export function ordnerSauber(o: string | null | undefined): string | null {
  const s = (o ?? "").replace(/\\/g, "/").split("/").map((t) => t.trim()).filter(Boolean).join(" / ");
  return s ? s.slice(0, 200) : null;
}

/** Gruppen je Ordner — ohne Ordner zuerst, dann alphabetisch */
export function nachOrdner<T extends { ordner: string | null }>(liste: T[]): { ordner: string | null; dateien: T[] }[] {
  const m = new Map<string, T[]>();
  for (const d of liste) {
    const k = ordnerSauber(d.ordner) ?? "";
    m.set(k, [...(m.get(k) ?? []), d]);
  }
  return [...m.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, "de", { numeric: true })))
    .map(([k, dateien]) => ({ ordner: k || null, dateien }));
}

/**
 * Aus Pfaden im ZIP/Ordner: gemeinsamen Anfang abschneiden (ein ZIP hat oft
 * genau einen Ordner ganz oben), Rest = Unterordner. Gibt je Datei den
 * Ordner und den obersten Ordner (zum Zuordnen) zurück.
 */
export function pfadeAufteilen(pfade: string[]): { ordner: string | null; oben: string | null; name: string }[] {
  const teile = pfade.map((p) => p.replace(/\\/g, "/").split("/").filter(Boolean));
  // gemeinsame Ordner vorne (nur Ordner, nie der Dateiname)
  let gemeinsam = 0;
  if (teile.length > 0) {
    const min = Math.min(...teile.map((t) => t.length - 1));
    while (gemeinsam < min && teile.every((t) => t[gemeinsam] === teile[0][gemeinsam])) gemeinsam++;
  }
  return teile.map((t) => {
    const ordnerTeile = t.slice(gemeinsam, -1);
    return {
      ordner: ordnerTeile.length ? ordnerTeile.join(" / ") : null,
      oben: ordnerTeile[0] ?? null,
      name: t[t.length - 1] ?? "",
    };
  });
}
