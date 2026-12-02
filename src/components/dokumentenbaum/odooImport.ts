/**
 * Odoo-Export (Fotos/Dokumente aller Kontakte, je Kontakt nach Projekt sortiert)
 * auf einmal in den Dokumentenbaum — reine Logik, getestet in odooImport.test.ts.
 *
 * Aufbau des Exports ist nicht fest bekannt (Stand 02.12.2026). Deshalb:
 * - Die Ebene, auf der die Kontakt-Ordner liegen, sucht die App selbst: die
 *   Ordner-Ebene, deren Namen die meisten Kontakte treffen.
 * - Zuordnen nur eindeutig (Kundennummer „K1234“ im Ordnernamen, sonst gleiche
 *   Namenswörter in beliebiger Reihenfolge, auch „Auf Belegen auch“) — nie
 *   unscharf: lieber „nicht zugeordnet“ (von Hand wählen) als beim falschen Kunden.
 * - Projekt-Ordner, die nach PV/Anlage klingen, gehen an die Anlage des Kunden,
 *   wenn er genau eine hat; sonst zum Kunden. Der Projektname bleibt als Ordner.
 */

export type KontaktFuerImport = { id: string; name: string; nummer: number | null; namen: string[] | null; art?: string | null };
export type AnlageFuerImport = { id: string; kunde_id: string | null };

/** Namenswörter: klein, ohne Umlaute/Satzzeichen, ohne Klammer-Zusätze und Odoo-IDs */
export function namensWoerter(s: string): string[] {
  return s
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !/^\d+$/.test(w) && !/^k\d+$/.test(w));
}
const schluessel = (s: string) => [...new Set(namensWoerter(s))].sort().join(" ");

export type KontaktIndex = { finden: (ordner: string) => { id: string | null; grund: string } };

export function kontaktIndex(kontakte: KontaktFuerImport[]): KontaktIndex {
  const nachNummer = new Map<number, string>();
  const nachName = new Map<string, Set<string>>();
  for (const k of kontakte) {
    if (k.art === "lieferant") continue;
    if (k.nummer != null) nachNummer.set(Number(k.nummer), k.id);
    for (const n of [k.name, ...(k.namen ?? [])]) {
      const s = schluessel(n);
      if (!s) continue;
      if (!nachName.has(s)) nachName.set(s, new Set());
      nachName.get(s)!.add(k.id);
    }
  }
  return {
    finden(ordner) {
      const nr = ordner.match(/(?:^|[^a-z0-9])k\s?-?(\d{3,6})(?![0-9])/i);
      if (nr && nachNummer.has(Number(nr[1]))) return { id: nachNummer.get(Number(nr[1]))!, grund: `Kundennummer K${nr[1]}` };
      const treffer = nachName.get(schluessel(ordner));
      if (treffer?.size === 1) return { id: [...treffer][0], grund: "Name" };
      if (treffer && treffer.size > 1) return { id: null, grund: `${treffer.size} Kontakte mit diesem Namen` };
      return { id: null, grund: "kein Kontakt mit diesem Namen" };
    },
  };
}

/** Ordnerteile eines Pfads (ohne Dateiname) */
const ordnerTeile = (pfad: string) => pfad.replace(/\\/g, "/").split("/").filter(Boolean).slice(0, -1);

/** Auf welcher Ordner-Ebene liegen die Kontakte? Die mit den meisten Treffern (bei Gleichstand die obere) */
export function kontaktEbene(pfade: string[], index: KontaktIndex): number {
  let beste = 0, besteZahl = -1;
  for (let ebene = 0; ebene < 5; ebene++) {
    const namen = new Set(pfade.map((p) => ordnerTeile(p)[ebene]).filter((x): x is string => !!x));
    if (namen.size === 0) break;
    const zahl = [...namen].filter((n) => index.finden(n).id).length;
    if (zahl > besteZahl) { beste = ebene; besteZahl = zahl; }
  }
  return beste;
}

const PV_WORT = /(^|[^a-z])pv([^a-z]|$)|photovoltaik|fotovoltaik|solar|anlage|kwp|speicher|wechselrichter|wallbox/i;
export const klingtNachAnlage = (projekt: string) => PV_WORT.test(projekt);

/** Häufige Wörter, die allein keinen Kontakt kennzeichnen */
const ALLGEMEIN = new Set(["gmbh", "co", "kg", "og", "eu", "ag", "und", "u", "fam", "familie", "herr", "frau", "hr", "fr", "dr", "ing", "mag", "di", "bau", "elektro", "pv", "anlage", "projekt", "dokumente", "fotos", "export"]);

/**
 * Kandidaten für die KI (nur für nicht eindeutig zugeordnete Ordner): Kontakte,
 * die mindestens ein kennzeichnendes Namenswort mit dem Ordner teilen, die mit
 * den meisten gemeinsamen Wörtern zuerst. So geht nie die ganze Kontaktliste an
 * die KI — und sie kann nur aus diesen wählen.
 */
export function kiKandidaten(ordner: string, kontakte: KontaktFuerImport[], max = 12): string[] {
  const w = new Set(namensWoerter(ordner).filter((x) => x.length >= 3 && !ALLGEMEIN.has(x)));
  if (!w.size) return [];
  const treffer: { id: string; n: number }[] = [];
  for (const k of kontakte) {
    if (k.art === "lieferant") continue;
    const eigene = new Set([k.name, ...(k.namen ?? [])].flatMap(namensWoerter));
    let n = 0;
    for (const x of w) if (eigene.has(x)) n++;
    if (n) treffer.push({ id: k.id, n });
  }
  return treffer.sort((a, b) => b.n - a.n).slice(0, max).map((t) => t.id);
}

/** Name eines ZIPs als Ordner: „Huber Franz.zip“ → „Huber Franz“ (je Kontakt ein ZIP) */
export const zipOrdner = (name: string) => name.replace(/\\/g, "/").split("/").pop()!.replace(/\.zip$/i, "").trim() || "ZIP";

export type ImportProjekt = { name: string | null; anAnlage: boolean; dateien: number[] };
export type ImportGruppe = {
  /** Name des Kontakt-Ordners im ZIP */
  ordner: string;
  kundeId: string | null;
  grund: string;
  anlageId: string | null;
  /** Vorschlag der KI — zählt erst, wenn er übernommen ist (dann kundeId) */
  ki?: { kundeId: string; begruendung: string } | null;
  projekte: ImportProjekt[];
};

export type ImportPlan = {
  gruppen: ImportGruppe[];
  /** Dateien oberhalb der Kontakt-Ebene — gehören zu keinem Kontakt */
  ohneKontakt: number[];
  ebene: number;
};

/**
 * Plan für einen Export: je Kontakt-Ordner der Kontakt, je Projekt-Ordner
 * Kunde oder Anlage. `pfade[i]` ↔ Datei i.
 */
export function importPlanen(pfade: string[], kontakte: KontaktFuerImport[], anlagen: AnlageFuerImport[]): ImportPlan {
  const index = kontaktIndex(kontakte);
  const ebene = kontaktEbene(pfade, index);
  const anlagenJeKunde = new Map<string, string[]>();
  for (const a of anlagen) if (a.kunde_id) anlagenJeKunde.set(a.kunde_id, [...(anlagenJeKunde.get(a.kunde_id) ?? []), a.id]);

  const gruppen = new Map<string, ImportGruppe>();
  const ohneKontakt: number[] = [];
  pfade.forEach((p, i) => {
    const teile = ordnerTeile(p);
    const kontaktOrdner = teile[ebene];
    if (!kontaktOrdner) { ohneKontakt.push(i); return; }
    let g = gruppen.get(kontaktOrdner);
    if (!g) {
      const f = index.finden(kontaktOrdner);
      const eigene = f.id ? anlagenJeKunde.get(f.id) ?? [] : [];
      g = { ordner: kontaktOrdner, kundeId: f.id, grund: f.grund, anlageId: eigene.length === 1 ? eigene[0] : null, projekte: [] };
      gruppen.set(kontaktOrdner, g);
    }
    const projekt = teile[ebene + 1] ?? null;
    let pr = g.projekte.find((x) => x.name === projekt);
    if (!pr) {
      pr = { name: projekt, anAnlage: !!projekt && !!g.anlageId && klingtNachAnlage(projekt), dateien: [] };
      g.projekte.push(pr);
    }
    pr.dateien.push(i);
  });
  const liste = [...gruppen.values()].sort((a, b) =>
    (a.kundeId ? 1 : 0) - (b.kundeId ? 1 : 0) || a.ordner.localeCompare(b.ordner, "de", { numeric: true }));
  liste.forEach((g) => g.projekte.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "de", { numeric: true })));
  return { gruppen: liste, ohneKontakt, ebene };
}

/** Unterordner einer Datei unterhalb des Kontakt-Ordners (Projekt / Fotos …) */
export function ordnerUnterKontakt(pfad: string, ebene: number): string | null {
  const t = ordnerTeile(pfad).slice(ebene + 1);
  return t.length ? t.join(" / ") : null;
}

export const dateiName = (pfad: string) => pfad.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? pfad;

/** Schon da? (zweiter Lauf nach Abbruch, dasselbe ZIP nochmal) — gleiche Stelle, Ordner, Name, Größe */
export const dubletteSchluessel = (ziel: string, ordner: string | null, name: string, groesse: number | null) =>
  `${ziel}|${ordner ?? ""}|${name}|${groesse ?? ""}`;
