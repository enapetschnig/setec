import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, FileArchive, FolderOpen, Loader2, Sun, User } from "lucide-react";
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
import { istMuell, zipLesen } from "@/lib/zipLesen";
import { cn } from "@/lib/utils";
import { ablegen, ordnerSauber, type Ablage } from "./baumDaten";
import {
  dateiName, dubletteSchluessel, importPlanen, klingtNachAnlage, ordnerUnterKontakt, type ImportGruppe, type ImportPlan,
} from "./odooImport";

type Eintrag = { pfad: string; groesse: number; lesen: () => Promise<Blob> };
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
  const stopp = useRef(false);
  const zipFeld = useRef<HTMLInputElement>(null);
  const ordnerFeld = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setEintraege([]); setQuelle(""); setPlan(null); setAuf(new Set()); setWahl(new Set()); setNurChef(false); setFortschritt(null); setErgebnis(null);
  }, [open]);

  const kundeName = useMemo(() => new Map(kunden.map((k) => [k.id, k.name])), [kunden]);
  const anlageJeKunde = useMemo(() => {
    const m = new Map<string, string[]>();
    anlagen.forEach((a) => { if (a.kunde_id) m.set(a.kunde_id, [...(m.get(a.kunde_id) ?? []), a.id]); });
    return m;
  }, [anlagen]);

  const planen = (liste: Eintrag[], name: string) => {
    setEintraege(liste);
    setQuelle(name);
    setErgebnis(null);
    setPlan(importPlanen(liste.map((e) => e.pfad), kunden, anlagen));
  };

  const zipsGewaehlt = async (files: File[]) => {
    if (!files.length) return;
    setLesen(true);
    try {
      const alle: Eintrag[] = [];
      for (const f of files) {
        const liste = await zipLesen(f);
        // mehrere ZIPs: je ZIP ein eigener oberster Ordner, damit die Ebenen gleich bleiben
        liste.forEach((e) => alle.push({ pfad: files.length > 1 ? `${f.name}/${e.pfad}` : e.pfad, groesse: e.groesse, lesen: async () => new Blob([(await e.lesen()) as Uint8Array<ArrayBuffer>]) }));
      }
      if (!alle.length) toast.error("Im ZIP sind keine Dateien.");
      planen(alle, files.map((f) => f.name).join(", "));
    } catch (e) {
      toast.error("ZIP nicht lesbar", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setLesen(false);
    }
  };

  const ordnerGewaehlt = (files: File[]) => {
    const liste = files.map((f) => ({ pfad: f.webkitRelativePath || f.name, groesse: f.size, lesen: async () => f as Blob }))
      .filter((e) => !istMuell(e.pfad));
    planen(liste, "Ordner");
  };

  const gruppeSetzen = (ordner: string, aendern: (g: ImportGruppe) => ImportGruppe) =>
    setPlan((p) => (p ? { ...p, gruppen: p.gruppen.map((g) => (g.ordner === ordner ? aendern(g) : g)) } : p));

  const kundeWaehlen = (g: ImportGruppe, kundeId: string | null) => gruppeSetzen(g.ordner, (alt) => {
    const eigene = kundeId ? anlageJeKunde.get(kundeId) ?? [] : [];
    const anlageId = eigene.length === 1 ? eigene[0] : null;
    return {
      ...alt, kundeId, grund: kundeId ? "von Hand" : alt.grund, anlageId,
      projekte: alt.projekte.map((pr) => ({ ...pr, anAnlage: !!pr.name && !!anlageId && klingtNachAnlage(pr.name) })),
    };
  });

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
    setFortschritt({ fertig: 0, gesamt: auftrag.length });
    const r = await ablegen(auftrag, {
      nurChef, verkleinern: false, gleichzeitig: 4,
      abgebrochen: () => stopp.current,
      beiFortschritt: (fertig, gesamt) => setFortschritt({ fertig, gesamt }),
    });
    setFortschritt(null);
    setErgebnis({ ok: r.ok, doppelt, fehler: r.fehler, abgebrochen: stopp.current });
    await neuLaden("dateien");
  };

  const laeuft = !!fortschritt || lesen;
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
        <Button onClick={einlesen} disabled={laeuft || !zugeordnet.length || !!ergebnis} className="gap-2">
          {fortschritt && <Loader2 className="h-4 w-4 animate-spin" />}
          {fortschritt ? `${zahl(fortschritt.fertig)} von ${zahl(fortschritt.gesamt)} …` : `${zahl(dateienZahl(zugeordnet))} Dateien einlesen`}
        </Button>
      </>}>
      <div className="space-y-5">
        <div className="grid gap-2 sm:grid-cols-2">
          <Button type="button" className="h-auto flex-col gap-1 py-4" onClick={() => zipFeld.current?.click()} disabled={laeuft}>
            {lesen ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileArchive className="h-6 w-6" />} ZIP-Export wählen (auch mehrere)
          </Button>
          <Button type="button" variant="outline" className="hidden h-auto flex-col gap-1 py-4 sm:flex" onClick={() => ordnerFeld.current?.click()} disabled={laeuft}>
            <FolderOpen className="h-6 w-6" /> Entpackten Ordner wählen
          </Button>
          <input ref={zipFeld} type="file" multiple accept=".zip,application/zip,application/x-zip-compressed" hidden data-testid="odoo-zip"
            onChange={(e) => { void zipsGewaehlt([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <input ref={ordnerFeld} type="file" multiple hidden {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => { ordnerGewaehlt([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </div>

        {plan && (
          <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="import-zusammenfassung">
            <p className="font-medium">{quelle}: {zahl(eintraege.length)} Dateien · {mb(eintraege.reduce((s, e) => s + e.groesse, 0))}</p>
            <p className="text-muted-foreground">
              {zahl(zugeordnet.length)} Kontakte zugeordnet ({zahl(dateienZahl(zugeordnet))} Dateien)
              {offen.length > 0 && <> · <span className="text-destructive">{zahl(offen.length)} nicht zugeordnet ({zahl(dateienZahl(offen))} Dateien) — unten wählen oder weglassen</span></>}
              {plan.ohneKontakt.length > 0 && <> · {zahl(plan.ohneKontakt.length)} Dateien außerhalb der Kontakt-Ordner bleiben weg</>}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Projekt-Ordner mit PV/Anlage/Speicher im Namen gehen an die Anlage des Kunden (wenn er genau eine hat), alles andere zum Kunden. Fotos bleiben in Originalgröße.</p>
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
            <p className="text-sm font-semibold">Nicht zugeordnet · {zahl(offen.length)}</p>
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
