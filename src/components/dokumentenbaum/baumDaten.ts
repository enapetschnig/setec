import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { alleZeilen } from "@/lib/abfrage";
import { bildVerkleinern, sichererDateiname, signierteAdressen } from "@/lib/upload";
import { mimeAusName } from "@/lib/zipLesen";
import type { DateiMitPerson } from "@/components/projekt/FotosTab";
import { ordnerSauber } from "./baumLogik";
export { nachOrdner, ordnerSauber, pfadeAufteilen } from "./baumLogik";

/**
 * Dokumentenbaum (Wunsch SETEC 02.12.2026, „wie in TAIFUN“):
 * Kunde → Anlagen → Projekte. Alles liegt in `dateien` — am Kontakt
 * (`kunde_id`), an der Anlage (`anlage_id`, ohne Kunde: die Anlage kann
 * den Kunden wechseln) oder am Projekt (`projekt_id`, wie bisher).
 */
export type Ziel =
  | { art: "kunde"; id: string }
  | { art: "anlage"; id: string }
  | { art: "projekt"; id: string };

export const zielSchluessel = (z: Ziel) => `${z.art}:${z.id}`;
export const zielAus = (s: string): Ziel => {
  const [art, id] = s.split(":");
  return { art: art as Ziel["art"], id };
};

/** Gehört die Datei genau zu diesem Knoten? Projekt vor Anlage vor Kunde */
export function zielVon(d: Pick<DateiMitPerson, "projekt_id" | "anlage_id" | "kunde_id">): Ziel | null {
  if (d.projekt_id) return { art: "projekt", id: d.projekt_id };
  if (d.anlage_id) return { art: "anlage", id: d.anlage_id };
  if (d.kunde_id) return { art: "kunde", id: d.kunde_id };
  return null;
}

/** Spalten, die eine Datei an genau einen Knoten hängen (andere leeren) */
export function zielSpalten(z: Ziel) {
  return {
    kunde_id: z.art === "kunde" ? z.id : null,
    anlage_id: z.art === "anlage" ? z.id : null,
    projekt_id: z.art === "projekt" ? z.id : null,
  };
}

/** Alle Dateien eines Kontakts: am Kontakt, an seinen Anlagen, in seinen Projekten */
export function useKundeDateien(kundeId: string, anlageIds: string[], projektIds: string[]) {
  const filter = [
    `kunde_id.eq.${kundeId}`,
    anlageIds.length ? `anlage_id.in.(${anlageIds.join(",")})` : null,
    projektIds.length ? `projekt_id.in.(${projektIds.join(",")})` : null,
  ].filter(Boolean).join(",");
  return useQuery({
    queryKey: ["dateien", "kunde", kundeId, anlageIds.join(","), projektIds.join(",")],
    queryFn: () => alleZeilen<DateiMitPerson>((a, b) => supabase.from("dateien")
      .select("*, profiles(vorname, nachname, farbe)").or(filter)
      .order("created_at", { ascending: false }).order("id").range(a, b)),
  });
}

/** Dateien nur einer Anlage (Anlagen-Seite) */
export function useAnlageDateien(anlageId: string) {
  return useQuery({
    queryKey: ["dateien", "anlage", anlageId],
    queryFn: () => alleZeilen<DateiMitPerson>((a, b) => supabase.from("dateien")
      .select("*, profiles(vorname, nachname, farbe)").eq("anlage_id", anlageId)
      .order("created_at", { ascending: false }).order("id").range(a, b)),
  });
}

/** Signierte Adressen erst, wenn ein Knoten offen ist — ein Kontakt kann Hunderte Dateien haben */
export function useAdressen(pfade: string[], aktiv: boolean) {
  const schluessel = pfade.join("|");
  return useQuery({
    queryKey: ["dateien", "adressen", schluessel],
    enabled: aktiv && pfade.length > 0,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const aus: Record<string, string> = {};
      for (let i = 0; i < pfade.length; i += 200) Object.assign(aus, await signierteAdressen(pfade.slice(i, i + 200)));
      return aus;
    },
  });
}

export type Ablage = {
  /** Datei oder Inhalt erst bei Bedarf (ZIP) */
  name: string;
  lesen: () => Promise<Blob>;
  ordner: string | null;
  ziel: Ziel;
};

const PRAEFIX: Record<Ziel["art"], (id: string) => string> = {
  kunde: (id) => `kunde/${id}`,
  anlage: (id) => `anlage/${id}`,
  projekt: (id) => id, // wie bisher: <projekt_id>/…
};

/**
 * Legt Dateien nacheinander ab (Speicher + Zeile). Ein Fehler stoppt die
 * anderen nicht. Fotos werden verkleinert wie auf der Baustelle (2400 px),
 * Dokumente bleiben im Original, beim Archiv-Import (ZIP/Ordner) auch die Fotos.
 */
export async function ablegen(
  eintraege: Ablage[],
  { nurChef = false, verkleinern = true, beiFortschritt, abgebrochen, gleichzeitig = 1 }: {
    nurChef?: boolean;
    /** aus: Original behalten (Archiv aus ZIP/Ordner — gescannte Pläne, Protokolle) */
    verkleinern?: boolean;
    beiFortschritt?: (fertig: number, gesamt: number) => void;
    /** true → aufhören (die restlichen bleiben liegen, ein neuer Lauf überspringt die fertigen) */
    abgebrochen?: () => boolean;
    /** mehrere Dateien zugleich (großer Odoo-Export) */
    gleichzeitig?: number;
  } = {},
): Promise<{ ok: number; fehler: string[]; schief: Ablage[] }> {
  let ok = 0;
  let fertig = 0;
  let naechste = 0;
  const fehler: string[] = [];
  const schief: Ablage[] = [];
  beiFortschritt?.(0, eintraege.length);

  const eine = async (e: Ablage) => {
    try {
      const blob = await e.lesen();
      const typ = blob.type || mimeAusName(e.name);
      const roh = new File([blob], e.name, { type: typ });
      const datei = verkleinern && typ.startsWith("image/") ? await bildVerkleinern(roh) : roh;
      const pfad = `${PRAEFIX[e.ziel.art](e.ziel.id)}/${crypto.randomUUID().slice(0, 8)}-${sichererDateiname(datei.name)}`;
      // Netz-Aussetzer bei großen Exporten: bis zu zweimal nachversuchen (nicht bei 4xx — Rechte, zu groß)
      for (let versuch = 1; ; versuch++) {
        const { error: e1 } = await supabase.storage.from("projekt-dateien")
          .upload(pfad, datei, { contentType: datei.type || "application/octet-stream" });
        if (!e1) break;
        const status = Number((e1 as { statusCode?: string | number; status?: number }).statusCode ?? (e1 as { status?: number }).status);
        if (versuch > 1 && status === 409) break; // der vorige Versuch kam doch an
        if (versuch >= 3 || (status >= 400 && status < 500 && status !== 408 && status !== 429)) throw e1;
        await new Promise((r) => setTimeout(r, 1500 * versuch));
      }
      const { error: e2 } = await supabase.from("dateien").insert({
        ...zielSpalten(e.ziel),
        pfad,
        name: e.name,
        mime: datei.type || null,
        groesse: datei.size,
        // TIFF/SVG zeigt kein Browser als Vorschaubild → als Dokument (öffnen/herunterladen)
        art: /^image\/(jpeg|png|gif|webp|heic|heif|bmp)$/.test(datei.type) ? "foto" : "dokument",
        ordner: ordnerSauber(e.ordner),
        nur_chef: nurChef,
        planung: false,
      });
      if (e2) {
        await supabase.storage.from("projekt-dateien").remove([pfad]);
        throw e2;
      }
      ok++;
    } catch (err) {
      schief.push(e);
      fehler.push(`${e.ordner ? `${e.ordner} / ` : ""}${e.name}: ${err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err)}`);
    }
    fertig++;
    beiFortschritt?.(fertig, eintraege.length);
  };

  const arbeiter = async () => {
    while (naechste < eintraege.length && !abgebrochen?.()) await eine(eintraege[naechste++]);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(gleichzeitig, eintraege.length)) }, arbeiter));
  return { ok, fehler, schief };
}
