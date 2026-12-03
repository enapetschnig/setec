import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, FileArchive, FolderOpen, Loader2, Sparkles, Sun, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import FormularDialog from "@/components/FormularDialog";
import { KundeWahl } from "@/components/KundeWahl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { useAnlagen } from "@/components/anlagen/anlagenDaten";
import { useKunden, useNeuLaden } from "@/hooks/useDaten";
import { alleZeilen } from "@/lib/abfrage";
import { zahl } from "@/lib/format";
import { istMuell, zipLesen, type ZipEintrag } from "@/lib/zipLesen";
import { ordnerZuordnen } from "@/lib/ki";
import { cn } from "@/lib/utils";
import { ablegen, ordnerSauber, type Ablage } from "./baumDaten";
import {
  dateiName, dubletteSchluessel, importPlanen, kiKandidaten, klingtNachAnlage, zipOrdner, ordnerUnterKontakt, type ImportGruppe, type ImportPlan,
} from "./odooImport";

type Eintrag = { pfad: string; groesse: number; lesen: () => Promise<Blob> };
type Kaputt = { pfad: string; grund: string };

/**
 * ZIP samt ZIPs darin (Odoo: je Kontakt ein ZIP im großen ZIP) als eine Liste.
 * Ein inneres ZIP wird zum Ordner mit seinem Namen; lässt es sich nicht lesen,
 * kommt es als Datei mit. Einträge, die sich nicht auspacken lassen, gehen in `kaputt`.
 */
async function zipAufklappen(liste: ZipEintrag[], vorne: string, aus: Eintrag[], kaputt: Kaputt[], tiefe = 0): Promise<void> {
  for (const e of liste) {
    const pfad = vorne ? `${vorne}/${e.pfad}` : e.pfad;
    if (e.problem) { kaputt.push({ pfad, grund: e.problem }); continue; }
    if (tiefe < 3 && /\.zip$/i.test(e.pfad) && e.groesse < 2 * 1024 ** 3) {
      try {
        const innen = await zipLesen(new Blob([(await e.lesen()) as Uint8Array<ArrayBuffer>]));
        const ordner = [...pfad.split("/").slice(0, -1), zipOrdner(pfad)].join("/");
        await zipAufklappen(innen, ordner, aus, kaputt, tiefe + 1);
        continue;
      } catch { /* kein lesbares ZIP → als Datei behalten */ }
    }
    aus.push({ pfad, groesse: e.groesse, lesen: async () => new Blob([(await e.lesen()) as Uint8Array<ArrayBuffer>]) });
  }
}
const mb = (b: number) => `${zahl(Math.max(0.1, Math.round(b / 1024 / 102.4) / 10))} MB`;

/**
 * Odoo-Export aller Kontakte (ZIP, je Kontakt nach Projekt sortiert) auf einmal
 * in den Dokumentenbaum: Vorschau mit Zuordnung, nicht Zugeordnete von Hand,
 * dann einlesen. Ein zweiter Lauf (Abbruch, dasselbe ZIP) überspringt, was schon da ist.
 */
export function OdooImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const neuLaden = useNeuLaden();
  const { data: kunden = [] } = useKunden();
  const { data: anlagen = [] } = useAnlagen();
  const [eintraege, setEintraege] = useState<Eintrag[]>([]);
  const [quelle, setQuelle] = useState("");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [auf, setAuf] = useState<Set<string>>(new Set());
  /** zugeordnete Zeilen zeigen nur den Namen — die Kontaktwahl erst auf „Ändern“ (bei ~900 Zeilen) */
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [nurChef, setNurChef] = useState(false);
  const [lesen, setLesen] = useState(false);
  const [fortschritt, setFortschritt] = useState<{ fertig: number; gesamt: number } | null>(null);
  const [ergebnis, setErgebnis] = useState<{ ok: number; doppelt: number; fehler: string[]; abgebrochen: boolean } | null>(null);
  const [schief, setSchief] = useState<Ablage[]>([]);
  const [kaputt, setKaputt] = useState<Kaputt[]>([]);
  const [kiLaeuft, setKiLaeuft] = useState(false);
  const stopp = useRef(false);
  const zipFeld = useRef<HTMLInputElement>(null);
  const ordnerFeld = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setEintraege([]); setQuelle(""); setPlan(null); setAuf(new Set()); setWahl(new Set()); setNurChef(false); setFortschritt(null); setErgebnis(null);
    setSchief([]); setKaputt([]);
  }, [open]);

  const kundeName = useMemo(() => new Map(kunden.map((k) => [k.id, k.name])), [kunden]);
  const anlageJeKunde = useMemo(() => {
    const m = new Map<string, string[]>();
    anlagen.forEach((a) => { if (a.kunde_id) m.set(a.kunde_id, [...(m.get(a.kunde_id) ?? []), a.id]); });
    return m;
  }, [anlagen]);

  const planen = (liste: Eintrag[], name: string, nichtLesbar: Kaputt[] = []) => {
    setEintraege(liste);
    setQuelle(name);
    setErgebnis(null);
    setSchief([]);
    setKaputt(nichtLesbar);
    setPlan(importPlanen(liste.map((e) => e.pfad), kunden, anlagen));
  };

  const zipsGewaehlt = async (files: File[]) => {
    if (!files.length) return;
    setLesen(true);
    try {
      const alle: Eintrag[] = [];
      const nichtLesbar: Kaputt[] = [];
      for (const f of files) {
        // je ZIP sein Name als oberster Ordner („Huber Franz.zip“ → „Huber Franz“): ist es ein ZIP je
        // Kontakt, findet die App ihn daran; beim Gesamt-Export liegen die Kontakte eine Ebene tiefer
        await zipAufklappen(await zipLesen(f), zipOrdner(f.name), alle, nichtLesbar);
      }
      if (!alle.length) toast.error("Im ZIP sind keine Dateien.");
      planen(alle, files.map((f) => f.name).join(", "), nichtLesbar);
    } catch (e) {
      toast.error("ZIP nicht lesbar", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setLesen(false);
    }
  };

  const ordnerGewaehlt = async (files: File[]) => {
    setLesen(true);
    try {
      const liste: Eintrag[] = [];
      const nichtLesbar: Kaputt[] = [];
      for (const f of files) {
        const pfad = f.webkitRelativePath || f.name;
        if (istMuell(pfad)) continue;
        // ZIP im Ordner (je Kontakt ein ZIP) → ausgepackt als Ordner mit seinem Namen
        if (/\.zip$/i.test(pfad)) {
          try {
            const innen = await zipLesen(f);
            await zipAufklappen(innen, [...pfad.split("/").slice(0, -1), zipOrdner(pfad)].join("/"), liste, nichtLesbar, 1);
            continue;
          } catch { /* kein lesbares ZIP → als Datei */ }
        }
        liste.push({ pfad, groesse: f.size, lesen: async () => f as Blob });
      }
      planen(liste, "Ordner", nichtLesbar);
    } finally {
      setLesen(false);
    }
  };

  const gruppeSetzen = (ordner: string, aendern: (g: ImportGruppe) => ImportGruppe) =>
    setPlan((p) => (p ? { ...p, gruppen: p.gruppen.map((g) => (g.ordner === ordner ? aendern(g) : g)) } : p));

  const kundeWaehlen = (g: ImportGruppe, kundeId: string | null) => gruppeSetzen(g.ordner, (alt) => {
    const eigene = kundeId ? anlageJeKunde.get(kundeId) ?? [] : [];
    const anlageId = eigene.length === 1 ? eigene[0] : null;
    return {
      ...alt, kundeId, grund: kundeId ? "von Hand" : alt.grund, anlageId, ki: kundeId ? null : alt.ki,
      projekte: alt.projekte.map((pr) => ({ ...pr, anAnlage: !!pr.name && !!anlageId && klingtNachAnlage(pr.name) })),
    };
  });

  /** Nicht Zugeordnete: die KI wählt aus Kandidaten mit gemeinsamen Namenswörtern — nur Vorschlag */
  const kiFragen = async () => {
    if (!plan) return;
    const fragen = plan.gruppen.filter((g) => !g.kundeId)
      .map((g) => ({ ordner: g.ordner, kandidaten: kiKandidaten(g.ordner, kunden) }))
      .filter((f) => f.kandidaten.length);
    if (!fragen.length) { toast.info("Für die offenen Ordner gibt es keine Kontakte mit ähnlichem Namen."); return; }
    setKiLaeuft(true);
    const vorschlaege = new Map<string, { kundeId: string; begruendung: string }>();
    let fehler = "";
    const stuecke: typeof fragen[] = [];
    for (let i = 0; i < fragen.length; i += 30) stuecke.push(fragen.slice(i, i + 30));
    let naechstes = 0;
    await Promise.all(Array.from({ length: Math.min(3, stuecke.length) }, async () => {
      while (naechstes < stuecke.length) {
        const stueck = stuecke[naechstes++];
        try {
          for (const w of await ordnerZuordnen(stueck)) if (w.kunde_id) vorschlaege.set(w.ordner, { kundeId: w.kunde_id, begruendung: w.begruendung });
        } catch (e) { fehler = e instanceof Error ? e.message : String(e); }
      }
    }));
    setKiLaeuft(false);
    setPlan((p) => (p ? { ...p, gruppen: p.gruppen.map((g) => (!g.kundeId && vorschlaege.has(g.ordner) ? { ...g, ki: vorschlaege.get(g.ordner)! } : g)) } : p));
    if (fehler) toast.error("KI teilweise nicht erreichbar", { description: fehler });
    toast.success(`${zahl(vorschlaege.size)} von ${zahl(fragen.length)} Ordnern hat die KI einen Kontakt vorgeschlagen — bitte prüfen und übernehmen.`);
  };
  const kiUebernehmen = (gs: ImportGruppe[]) => {
    const ids = new Map(gs.filter((g) => g.ki).map((g) => [g.ordner, g.ki!.kundeId]));
    setPlan((p) => (p ? {
      ...p, gruppen: p.gruppen.map((g) => {
        const id = ids.get(g.ordner);
        if (!id || g.kundeId) return g;
        const eigene = anlageJeKunde.get(id) ?? [];
        const anlageId = eigene.length === 1 ? eigene[0] : null;
        return { ...g, kundeId: id, grund: `KI (${g.ki!.begruendung})`, ki: null, anlageId,
          projekte: g.projekte.map((pr) => ({ ...pr, anAnlage: !!pr.name && !!anlageId && klingtNachAnlage(pr.name) })) };
      }),
    } : p));
  };

  const zugeordnet = plan?.gruppen.filter((g) => g.kundeId) ?? [];
  const offen = plan?.gruppen.filter((g) => !g.kundeId) ?? [];
  const dateienZahl = (gs: ImportGruppe[]) => gs.reduce((s, g) => s + g.projekte.reduce((t, p) => t + p.dateien.length, 0), 0);

  const einlesen = async () => {
    if (!plan) return;
    stopp.current = false;
    // Was schon da ist (zweiter Lauf), nicht nochmal
    const vorhanden = await alleZeilen<{ kunde_id: string | null; anlage_id: string | null; ordner: string | null; name: string; groesse: number | null }>((a, b) =>
      supabase.from("dateien").select("kunde_id, anlage_id, ordner, name, groesse")
        .or("kunde_id.not.is.null,anlage_id.not.is.null").is("projekt_id", null).order("id").range(a, b));
    const schon = new Set(vorhanden.map((d) => dubletteSchluessel(d.anlage_id ? `anlage:${d.anlage_id}` : `kunde:${d.kunde_id}`, ordnerSauber(d.ordner), d.name, d.groesse)));
    const auftrag: Ablage[] = [];
    let doppelt = 0;
    for (const g of zugeordnet) {
      for (const pr of g.projekte) {
        const ziel = pr.anAnlage && g.anlageId ? { art: "anlage" as const, id: g.anlageId } : { art: "kunde" as const, id: g.kundeId! };
        for (const i of pr.dateien) {
          const e = eintraege[i];
          const ordner = ordnerSauber(ordnerUnterKontakt(e.pfad, plan.ebene));
          const name = dateiName(e.pfad);
          if (schon.has(dubletteSchluessel(`${ziel.art}:${ziel.id}`, ordner, name, e.groesse))) { doppelt++; continue; }
          auftrag.push({ name, lesen: e.lesen, ordner, ziel });
        }
      }
    }
    await laufen(auftrag, doppelt);
  };

  /** Hochladen; was schiefging, bleibt für „Fehlgeschlagene nochmal“ */
  const laufen = async (auftrag: Ablage[], doppelt: number) => {
    stopp.current = false;
    setFortschritt({ fertig: 0, gesamt: auftrag.length });
    const r = await ablegen(auftrag, {
      nurChef, verkleinern: false, gleichzeitig: 6,
      abgebrochen: () => stopp.current,
      beiFortschritt: (fertig, gesamt) => setFortschritt({ fertig, gesamt }),
    });
    setFortschritt(null);
    setSchief(r.schief);
    setErgebnis((alt) => ({ ok: (alt?.ok ?? 0) + r.ok, doppelt: (alt?.doppelt ?? 0) + doppelt, fehler: r.fehler, abgebrochen: stopp.current }));
    await neuLaden("dateien");
  };

  const laeuft = !!fortschritt || lesen || kiLaeuft;
  const umschalten = (o: string) => setAuf((alt) => { const n = new Set(alt); if (n.has(o)) n.delete(o); else n.add(o); return n; });

  const zeile = (g: ImportGruppe) => {
    const offenZ = auf.has(g.ordner);
    const n = g.projekte.reduce((t, p) => t + p.dateien.length, 0);
    return (
      <li key={g.ordner} className="space-y-2 p-3" data-import-ordner={g.ordner}>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] sm:items-center">
          <button type="button" onClick={() => umschalten(g.ordner)} className="flex min-h-11 min-w-0 items-center gap-2 text-left" aria-expanded={offenZ}>
            {offenZ ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{g.ordner}</span>
              <span className={cn("block truncate text-xs", g.kundeId ? "text-muted-foreground" : "text-destructive")}>
                {zahl(n)} Dateien · {zahl(g.projekte.filter((p) => p.name).length)} Projekt-Ordner · {g.kundeId ? `zugeordnet über ${g.grund}` : g.grund}
              </span>
            </span>
          </button>
          {!g.kundeId || wahl.has(g.ordner)
            ? <KundeWahl wert={g.kundeId} onChange={(k) => kundeWaehlen(g, k?.id ?? null)} className="h-11" />
            : (
              <div className="flex min-h-11 items-center gap-2 rounded-md border px-3">
                <User className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-sm">{kundeName.get(g.kundeId)}</span>
                <Button variant="ghost" className="h-9 px-2" onClick={() => setWahl((alt) => new Set(alt).add(g.ordner))}>Ändern</Button>
              </div>
            )}
        </div>
        {!g.kundeId && g.ki && (
          <div className="ml-6 flex flex-wrap items-center gap-2 rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-sm" data-ki-vorschlag={g.ordner}>
            <Sparkles className="h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">KI-Vorschlag: <b>{kundeName.get(g.ki.kundeId) ?? "?"}</b> <span className="text-muted-foreground">· {g.ki.begruendung}</span></span>
            <Button variant="outline" className="h-9" onClick={() => kiUebernehmen([g])}>Übernehmen</Button>
          </div>
        )}
        {offenZ && (
          <ul className="ml-6 divide-y rounded-md border text-sm">
            {g.projekte.map((pr) => (
              <li key={pr.name ?? ""} className="flex min-h-11 items-center gap-2 px-3 py-1.5">
                {pr.anAnlage ? <Sun className="h-4 w-4 shrink-0 text-primary" /> : <User className="h-4 w-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1 truncate">{pr.name ?? "(direkt im Kontakt-Ordner)"} <span className="text-muted-foreground">· {zahl(pr.dateien.length)}</span></span>
                {g.anlageId && pr.name && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    an die Anlage
                    <Switch checked={pr.anAnlage} aria-label={`${pr.name} an die Anlage`}
                      onCheckedChange={(c) => gruppeSetzen(g.ordner, (alt) => ({ ...alt, projekte: alt.projekte.map((x) => (x === pr ? { ...x, anAnlage: c } : x)) }))} />
                  </label>
                )}
              </li>
            ))}
          </ul>
        )}
        {offenZ && g.kundeId && <p className="ml-6 text-xs text-muted-foreground">{g.anlageId ? "Der Kontakt hat eine Anlage — „an die Anlage“ je Projekt-Ordner umschaltbar." : "Der Kontakt hat keine bzw. mehrere Anlagen — alles zum Kunden (danach im Kontakt verschiebbar)."}</p>}
      </li>
    );
  };

  return (
    <FormularDialog open={open} onOpenChange={(o) => { if (!o) stopp.current = true; onOpenChange(o); }} titel="Odoo-Dokumente einlesen" breite="breit"
      beschreibung="Fotos und Dokumente aller Kontakte aus dem Odoo-Export — je Kontakt-Ordner der passende Kontakt, Projekt-Ordner bleiben als Ordner."
      gesperrt={laeuft}
      fuss={<>
        {fortschritt
          ? <Button variant="outline" onClick={() => { stopp.current = true; }}>Anhalten</Button>
          : <Button variant="outline" onClick={() => onOpenChange(false)}>Schließen</Button>}
        {ergebnis && schief.length > 0 && !fortschritt && (
          <Button variant="outline" onClick={() => void laufen(schief, 0)}>{zahl(schief.length)} Fehlgeschlagene nochmal</Button>
        )}
        <Button onClick={einlesen} disabled={laeuft || !zugeordnet.length || !!ergebnis} className="gap-2">
          {fortschritt && <Loader2 className="h-4 w-4 animate-spin" />}
          {fortschritt ? `${zahl(fortschritt.fertig)} von ${zahl(fortschritt.gesamt)} …` : `${zahl(dateienZahl(zugeordnet))} Dateien einlesen`}
        </Button>
      </>}>
      <div className="space-y-5">
        <div className="grid gap-2 rounded-lg border-2 border-dashed p-2 sm:grid-cols-2"
          // den ZIP-Export einfach hierher ziehen
          onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
          onDrop={(e) => {
            if (![...e.dataTransfer.types].includes("Files")) return;
            e.preventDefault();
            const zips = [...e.dataTransfer.files].filter((f) => /\.zip$/i.test(f.name));
            if (!zips.length) { toast.error("Bitte den ZIP-Export hierher ziehen", { description: "Einen entpackten Ordner über „Entpackten Ordner wählen“." }); return; }
            if (!laeuft) void zipsGewaehlt(zips);
          }}>
          <Button type="button" className="h-auto flex-col gap-1 py-4" onClick={() => zipFeld.current?.click()} disabled={laeuft}>
            {lesen ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileArchive className="h-6 w-6" />} ZIP-Export wählen oder hierher ziehen
          </Button>
          <Button type="button" variant="outline" className="hidden h-auto flex-col gap-1 py-4 sm:flex" onClick={() => ordnerFeld.current?.click()} disabled={laeuft}>
            <FolderOpen className="h-6 w-6" /> Entpackten Ordner wählen
          </Button>
          <input ref={zipFeld} type="file" multiple accept=".zip,application/zip,application/x-zip-compressed" hidden data-testid="odoo-zip"
            onChange={(e) => { void zipsGewaehlt([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <input ref={ordnerFeld} type="file" multiple hidden {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => { void ordnerGewaehlt([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </div>

        {plan && (
          <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="import-zusammenfassung">
            <p className="font-medium">{quelle}: {zahl(eintraege.length)} Dateien · {mb(eintraege.reduce((s, e) => s + e.groesse, 0))}</p>
            <p className="text-muted-foreground">
              {zahl(zugeordnet.length)} Kontakte zugeordnet ({zahl(dateienZahl(zugeordnet))} Dateien)
              {offen.length > 0 && <> · <span className="text-destructive">{zahl(offen.length)} nicht zugeordnet ({zahl(dateienZahl(offen))} Dateien) — unten wählen oder weglassen</span></>}
              {plan.ohneKontakt.length > 0 && <> · {zahl(plan.ohneKontakt.length)} Dateien außerhalb der Kontakt-Ordner bleiben weg</>}
            </p>
            {kaputt.length > 0 && (
              <details className="mt-1 text-xs text-destructive" data-testid="import-kaputt">
                <summary className="cursor-pointer">{zahl(kaputt.length)} Dateien lassen sich aus dem ZIP nicht auspacken — ZIP am PC entpacken und „Entpackten Ordner wählen“</summary>
                <ul className="mt-1 max-h-32 list-disc overflow-auto pl-5">{kaputt.slice(0, 200).map((k) => <li key={k.pfad}>{k.pfad}: {k.grund}</li>)}</ul>
              </details>
            )}
            <p className="mt-1 text-xs text-muted-foreground">Alle Dateiarten (Fotos, PDF, Office, Pläne, Videos …), ohne Größengrenze, ZIPs im ZIP werden ausgepackt. Projekt-Ordner mit PV/Anlage/Speicher im Namen gehen an die Anlage des Kunden (wenn er genau eine hat), alles andere zum Kunden. Fotos bleiben in Originalgröße.</p>
          </div>
        )}

        {ergebnis && (
          <div className={cn("rounded-lg border p-3 text-sm", ergebnis.fehler.length ? "border-destructive/40 bg-destructive/5" : "bg-muted/40")} data-testid="import-ergebnis">
            <p className="font-medium">
              {zahl(ergebnis.ok)} eingelesen{ergebnis.doppelt ? ` · ${zahl(ergebnis.doppelt)} waren schon da` : ""}{ergebnis.fehler.length ? ` · ${zahl(ergebnis.fehler.length)} nicht` : ""}
              {ergebnis.abgebrochen ? " · angehalten — dasselbe ZIP nochmal einlesen macht dort weiter" : ""}
            </p>
            {ergebnis.fehler.length > 0 && <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5 text-xs">{ergebnis.fehler.slice(0, 200).map((f) => <li key={f}>{f}</li>)}</ul>}
          </div>
        )}

        {fortschritt && <p className="text-sm text-muted-foreground">Läuft — Fenster bitte offen lassen. „Anhalten“ hört nach den laufenden Dateien auf.</p>}

        {plan && (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox checked={nurChef} onCheckedChange={(c) => setNurChef(c === true)} disabled={laeuft} />
            Nur für den Chef (Monteure sehen diese Dateien nicht — später je Datei änderbar)
          </label>
        )}

        {offen.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 text-sm font-semibold">Nicht zugeordnet · {zahl(offen.length)}</p>
              {offen.some((g) => g.ki) && (
                <Button variant="outline" className="h-10" onClick={() => kiUebernehmen(offen)} disabled={laeuft}>
                  Alle {zahl(offen.filter((g) => g.ki).length)} KI-Vorschläge übernehmen
                </Button>
              )}
              <Button variant="outline" className="h-10 gap-2" onClick={() => void kiFragen()} disabled={laeuft || !!ergebnis}>
                {kiLaeuft ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Mit KI zuordnen
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Die KI schlägt nur vor (Schreibvarianten, vertauschte Namen, Ort im Ordner) — eingelesen wird ein Ordner erst nach „Übernehmen“.</p>
            <ul className="divide-y rounded-lg border">{offen.map(zeile)}</ul>
          </div>
        )}
        {zugeordnet.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Zugeordnet · {zahl(zugeordnet.length)}</p>
            <ul className="divide-y rounded-lg border">{zugeordnet.map(zeile)}</ul>
          </div>
        )}
      </div>
    </FormularDialog>
  );
}
