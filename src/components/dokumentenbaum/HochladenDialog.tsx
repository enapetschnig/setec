import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, FileUp, FolderOpen, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import FormularDialog from "@/components/FormularDialog";
import { useNeuLaden } from "@/hooks/useDaten";
import { useSitzung } from "@/hooks/useSitzung";
import { zahl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ablegen, pfadeAufteilen, zielAus, type Ablage } from "./baumDaten";
import type { ZielWahl } from "./DateienAnsicht";
import { quelleAusAuswahl, quelleAusZiehen, ziehtDateien, type Eintrag, type Quelle } from "./ablageQuelle";


const mb = (b: number) => `${zahl(Math.max(0.1, Math.round(b / 1024 / 102.4) / 10))} MB`;

/**
 * Dateien in den Dokumentenbaum: einzelne Dateien, ein ganzer Ordner (PC)
 * oder ein ZIP (z. B. der Export aus Odoo, nach Projekten sortiert). Bei
 * Ordner/ZIP bleiben die Unterordner erhalten; jeder oberste Ordner lässt
 * sich dem Kontakt, einer Anlage oder einem Projekt zuordnen.
 */
export function HochladenDialog({
  open, onOpenChange, ziele, vorZiel,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  ziele: ZielWahl[];
  vorZiel: string;
}) {
  const { istChef } = useSitzung();
  const neuLaden = useNeuLaden();
  const [eintraege, setEintraege] = useState<Eintrag[]>([]);
  const [quelle, setQuelle] = useState<string | null>(null);
  const [archiv, setArchiv] = useState(false);
  const [zieht, setZieht] = useState(false);
  const [ziel, setZiel] = useState(vorZiel);
  const [ordnerZiel, setOrdnerZiel] = useState<Record<string, string>>({});
  const [ordner, setOrdner] = useState("");
  const [nurChef, setNurChef] = useState(false);
  const [lesen, setLesen] = useState(false);
  const [fortschritt, setFortschritt] = useState<{ fertig: number; gesamt: number } | null>(null);
  const [fehler, setFehler] = useState<string[]>([]);
  /** nach Fehlern: genau diese nochmal (mit schon berechnetem Ordner/Ziel) */
  const [nochmal, setNochmal] = useState<Ablage[] | null>(null);
  const dateiFeld = useRef<HTMLInputElement>(null);
  const ordnerFeld = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setEintraege([]); setQuelle(null); setArchiv(false); setZieht(false); setZiel(vorZiel); setOrdnerZiel({}); setOrdner(""); setNurChef(false);
    setFortschritt(null); setFehler([]); setNochmal(null);
  }, [open, vorZiel]);

  const aufgeteilt = useMemo(() => pfadeAufteilen(eintraege.map((e) => e.pfad)), [eintraege]);
  const mitOrdnern = aufgeteilt.some((a) => a.oben);
  const obereOrdner = useMemo(() => {
    const m = new Map<string, number>();
    aufgeteilt.forEach((a) => { if (a.oben) m.set(a.oben, (m.get(a.oben) ?? 0) + 1); });
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, "de", { numeric: true }));
  }, [aufgeteilt]);
  const gesamtGroesse = eintraege.reduce((s, e) => s + e.groesse, 0);

  /** Dateien, Ordner, ZIP — gewählt oder hineingezogen; ZIPs werden immer ausgepackt */
  const uebernehmen = async (holen: () => Promise<Quelle>) => {
    setLesen(true);
    try {
      const q = await holen();
      if (q.eintraege.length === 0) toast.error("Nichts zum Ablegen", { description: "Leerer Ordner oder ZIP?" });
      setEintraege(q.eintraege);
      setQuelle(q.name);
      setArchiv(q.archiv);
      setNochmal(null); setFehler([]);
      setOrdnerZiel({});
    } catch (e) {
      toast.error("Nicht lesbar", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setLesen(false);
    }
  };

  const hochladen = async () => {
    const auftrag: Ablage[] = nochmal ?? eintraege.map((e, i) => {
      const a = aufgeteilt[i];
      const zielS = (a.oben && ordnerZiel[a.oben]) || ziel;
      return {
        name: a.name,
        lesen: e.lesen,
        // einzelne Dateien: der eingegebene Ordner; Ordner/ZIP: ihre Unterordner
        ordner: mitOrdnern ? a.ordner : ordner,
        ziel: zielAus(zielS),
      };
    });
    setFehler([]);
    setFortschritt({ fertig: 0, gesamt: auftrag.length });
    const { ok, fehler: f, schief } = await ablegen(auftrag, { nurChef, verkleinern: !archiv, beiFortschritt: (fertig, gesamt) => setFortschritt({ fertig, gesamt }) });
    setFortschritt(null);
    await neuLaden("dateien");
    if (f.length) {
      setFehler(f);
      // die geklappten nicht nochmal hochladen
      setNochmal(schief);
      toast.error(`${zahl(ok)} abgelegt, ${zahl(f.length)} nicht`);
    } else {
      toast.success(`${zahl(ok)} ${ok === 1 ? "Datei" : "Dateien"} abgelegt`);
      onOpenChange(false);
    }
  };

  const laedt = !!fortschritt || lesen;
  const zielWahl = (wert: string, setzen: (w: string) => void, label: string) => (
    <Select value={wert} onValueChange={setzen}>
      <SelectTrigger className="h-11" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{ziele.map((z) => <SelectItem key={z.schluessel} value={z.schluessel}>{z.text}</SelectItem>)}</SelectContent>
    </Select>
  );

  return (
    <FormularDialog open={open} onOpenChange={onOpenChange} titel="Dokumente & Fotos ablegen" gesperrt={laedt}
      ungespeichert={eintraege.length > 0}
      fuss={<>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={laedt}>Abbrechen</Button>
        <Button onClick={hochladen} disabled={laedt || eintraege.length === 0} className="gap-2">
          {fortschritt && <Loader2 className="h-4 w-4 animate-spin" />}
          {fortschritt ? `${zahl(fortschritt.fertig)} von ${zahl(fortschritt.gesamt)} …`
            : nochmal ? `${zahl(nochmal.length)} nochmal versuchen`
            : `${zahl(eintraege.length)} ${eintraege.length === 1 ? "Datei" : "Dateien"} ablegen`}
        </Button>
      </>}>
      <div className="space-y-5">
        <div
          onDragOver={(e) => { if (!ziehtDateien(e.dataTransfer)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setZieht(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setZieht(false); }}
          onDrop={(e) => {
            if (!ziehtDateien(e.dataTransfer)) return;
            e.preventDefault(); setZieht(false);
            const dt = e.dataTransfer;
            if (!laedt) void uebernehmen(() => quelleAusZiehen(dt));
          }}
          data-testid="ablage-flaeche"
          className={cn("space-y-3 rounded-lg border-2 border-dashed p-3 transition-colors", zieht ? "border-primary bg-primary/10" : "border-border")}>
          <p className="hidden items-center justify-center gap-2 py-2 text-sm text-muted-foreground sm:flex">
            <Download className="h-4 w-4" /> Dateien, Ordner oder ZIP hierher ziehen — oder:
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" className="h-auto flex-col gap-1 py-4" onClick={() => dateiFeld.current?.click()} disabled={laedt}>
              {lesen ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileUp className="h-6 w-6" />} Dateien oder ZIP wählen
            </Button>
            <Button type="button" variant="outline" className="hidden h-auto flex-col gap-1 py-4 sm:flex" onClick={() => ordnerFeld.current?.click()} disabled={laedt}>
              <FolderOpen className="h-6 w-6" /> Ganzen Ordner
            </Button>
          </div>
          <input ref={dateiFeld} type="file" multiple hidden data-testid="dateien-feld"
            onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void uebernehmen(() => quelleAusAuswahl(f, false)); }} />
          <input ref={ordnerFeld} type="file" multiple hidden
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void uebernehmen(() => quelleAusAuswahl(f, true)); }} />
        </div>

        {eintraege.length > 0 && (
          <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              {quelle ? `${quelle}: ` : ""}{zahl(eintraege.length)} {eintraege.length === 1 ? "Datei" : "Dateien"} · {mb(gesamtGroesse)}
            </span>
            <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Auswahl leeren" onClick={() => { setEintraege([]); setQuelle(null); setArchiv(false); setNochmal(null); setFehler([]); }} disabled={laedt}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}

        <div className="space-y-1.5">
          <Label>{mitOrdnern ? "Ablegen bei (wenn unten nichts anderes steht)" : "Ablegen bei"}</Label>
          {zielWahl(ziel, setZiel, "Ablegen bei")}
        </div>

        {mitOrdnern ? (
          <div className="space-y-2">
            <Label>Ordner{quelle ? ` in „${quelle}“` : ""} — bleiben als Unterordner erhalten</Label>
            <ul className="divide-y rounded-lg border">
              {obereOrdner.map(([o, n]) => (
                <li key={o} className="grid gap-2 p-3 sm:grid-cols-[1fr_minmax(0,18rem)] sm:items-center">
                  <p className="min-w-0 truncate text-sm font-medium">{o} <span className="font-normal text-muted-foreground">· {zahl(n)}</span></p>
                  {zielWahl(ordnerZiel[o] ?? ziel, (w) => setOrdnerZiel((alt) => ({ ...alt, [o]: w })), `Ordner ${o} ablegen bei`)}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="ablage-ordner">Ordner (frei lassen = keiner)</Label>
            <Input id="ablage-ordner" value={ordner} onChange={(e) => setOrdner(e.target.value)} placeholder="z. B. Wechselrichter, Pläne, Abnahme" className="h-12" />
          </div>
        )}

        {istChef && (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox checked={nurChef} onCheckedChange={(c) => setNurChef(c === true)} />
            Nur für den Chef (Monteure sehen diese Dateien nicht)
          </label>
        )}

        {fehler.length > 0 && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p className="font-medium text-destructive">Nicht abgelegt ({zahl(fehler.length)}) — „nochmal versuchen“ legt nur diese ab:</p>
            <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5 text-xs">{fehler.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        )}
      </div>
    </FormularDialog>
  );
}
