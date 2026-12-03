import { istMuell, zipLesen } from "@/lib/zipLesen";

/**
 * Was abgelegt werden soll — egal ob gewählt, als Ordner gewählt oder hineingezogen.
 * ZIPs werden immer ausgepackt (Christoph 03.12.: „einfach Dateien reinziehen“ — ohne vorher
 * zu überlegen, ob das jetzt „Dateien“, „Ordner“ oder „ZIP“ ist).
 */
export type Eintrag = { pfad: string; groesse: number; lesen: () => Promise<Blob> };
export type Quelle = {
  eintraege: Eintrag[];
  /** aus Ordner/ZIP: Unterordner bleiben, Fotos im Original (Archiv) */
  archiv: boolean;
  /** z. B. „Pläne.zip“ oder „Ordner“ — nur zur Anzeige */
  name: string | null;
  /** hineingezogener Ordner: sein Name bleibt als Ordner (sonst fällt der gemeinsame oberste Ordner weg) */
  ordnerBehalten?: boolean;
};

const istZip = (name: string) => /\.zip$/i.test(name);
const ohneZip = (name: string) => name.replace(/\.zip$/i, "");

async function zipAuspacken(f: Blob, vorne: string): Promise<Eintrag[]> {
  const liste = await zipLesen(f);
  return liste
    .filter((e) => !e.problem)
    .map((e) => ({
      pfad: vorne ? `${vorne}/${e.pfad}` : e.pfad,
      groesse: e.groesse,
      lesen: async () => new Blob([(await e.lesen()) as Uint8Array<ArrayBuffer>]),
    }));
}

/**
 * Dateien mit Pfad → Einträge. Ein einzelnes ZIP behält seine eigenen Ordner; mehrere Dinge auf einmal:
 * jedes ZIP wird zu einem Ordner mit seinem Namen. Müll (Thumbs.db, __MACOSX …) fällt weg.
 */
export async function quelleAus(dateien: { datei: File; pfad: string }[], alsOrdner = false): Promise<Quelle> {
  const eintraege: Eintrag[] = [];
  const zips = dateien.filter((d) => istZip(d.datei.name));
  const allein = dateien.length === 1 && zips.length === 1;
  for (const d of dateien) {
    if (istZip(d.datei.name)) {
      const ordner = allein ? "" : d.pfad.replace(/\.zip$/i, "");
      eintraege.push(...(await zipAuspacken(d.datei, ordner)));
    } else {
      eintraege.push({ pfad: d.pfad, groesse: d.datei.size, lesen: async () => d.datei });
    }
  }
  const sauber = eintraege.filter((e) => !istMuell(e.pfad));
  const archiv = alsOrdner || zips.length > 0 || dateien.some((d) => d.pfad.includes("/"));
  const name = allein ? zips[0].datei.name : alsOrdner ? "Ordner" : zips.length ? zips.map((z) => ohneZip(z.datei.name)).join(", ") : null;
  return { eintraege: sauber, archiv, name };
}

/** Datei-Auswahl (auch „Ganzer Ordner“ mit webkitRelativePath) */
export function quelleAusAuswahl(liste: FileList | File[] | null, alsOrdner: boolean): Promise<Quelle> {
  const files = [...(liste ?? [])];
  return quelleAus(files.map((f) => ({ datei: f, pfad: (alsOrdner && f.webkitRelativePath) || f.name })), alsOrdner);
}

type Eintragung = FileSystemEntry & { isFile: boolean; isDirectory: boolean };

function dateiVon(e: FileSystemFileEntry): Promise<File> {
  return new Promise((ok, schlecht) => e.file(ok, schlecht));
}

async function ordnerLesen(e: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const leser = e.createReader();
  const alle: FileSystemEntry[] = [];
  // readEntries liefert in Häppchen (Chrome: 100) — so lange, bis nichts mehr kommt
  for (;;) {
    const teil = await new Promise<FileSystemEntry[]>((ok, schlecht) => leser.readEntries(ok, schlecht));
    if (!teil.length) return alle;
    alle.push(...teil);
  }
}

async function sammeln(e: Eintragung, vorne: string, aus: { datei: File; pfad: string }[]) {
  const pfad = vorne ? `${vorne}/${e.name}` : e.name;
  if (e.isFile) {
    aus.push({ datei: await dateiVon(e as unknown as FileSystemFileEntry), pfad });
  } else if (e.isDirectory) {
    for (const k of await ordnerLesen(e as unknown as FileSystemDirectoryEntry)) await sammeln(k as Eintragung, pfad, aus);
  }
}

/** Hineingezogene Dateien, Ordner (samt Unterordnern) und ZIPs */
export async function quelleAusZiehen(dt: DataTransfer): Promise<Quelle> {
  // Einträge sofort holen — nach dem ersten await ist die DataTransfer-Liste leer
  const items = [...dt.items].filter((i) => i.kind === "file");
  const eintragungen = items.map((i) => i.webkitGetAsEntry?.() as Eintragung | null);
  const lose = [...dt.files];
  const gesammelt: { datei: File; pfad: string }[] = [];
  if (eintragungen.length && eintragungen.every(Boolean)) {
    for (const e of eintragungen) await sammeln(e as Eintragung, "", gesammelt);
  } else {
    lose.forEach((f) => gesammelt.push({ datei: f, pfad: f.name }));
  }
  const mitOrdner = eintragungen.some((e) => e?.isDirectory);
  return { ...(await quelleAus(gesammelt, mitOrdner)), ordnerBehalten: mitOrdner };
}

/** Zieht jemand Dateien (nicht Text/Links aus der Seite)? */
export const ziehtDateien = (dt: DataTransfer | null) => !!dt && [...dt.types].includes("Files");
