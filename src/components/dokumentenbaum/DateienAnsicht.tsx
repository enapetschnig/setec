import { lazy, Suspense, useState } from "react";
import { toast } from "sonner";
import { Download, FileText, Folder, FolderInput, Image as BildIcon, Lock, LockOpen, MoreVertical, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import FormularDialog from "@/components/FormularDialog";
import { Avatar } from "@/components/Bausteine";
import { BildBetrachter } from "@/components/projekt/BildBetrachter";
import { istBild, istPdf, type DateiMitPerson } from "@/components/projekt/FotosTab";
import { fehlerText } from "@/components/stamm/stammDaten";
import { useNeuLaden } from "@/hooks/useDaten";
import { useSitzung } from "@/hooks/useSitzung";
import { datum } from "@/lib/format";
import { name } from "@/lib/types";
import { nachOrdner, ordnerSauber, useAdressen, zielAus, zielSchluessel, zielSpalten, zielVon } from "./baumDaten";

const PdfVollbild = lazy(() => import("@/components/projekt/PdfAnsicht").then((m) => ({ default: m.PdfVollbild })));

export type ZielWahl = { schluessel: string; text: string };

/**
 * Dateien eines Knotens im Dokumentenbaum, nach Ordnern: Fotos als Kacheln,
 * Dokumente als Liste. Adressen werden erst geholt, wenn der Knoten offen ist.
 */
export function DateienAnsicht({ liste, ziele }: { liste: DateiMitPerson[]; ziele: ZielWahl[] }) {
  const { profil, istChef } = useSitzung();
  const neuLaden = useNeuLaden();
  const { data: urls = {} } = useAdressen(liste.map((d) => d.pfad), true);
  const [bild, setBild] = useState<{ liste: DateiMitPerson[]; index: number } | null>(null);
  const [pdf, setPdf] = useState<{ url: string; name: string } | null>(null);
  const [loeschFrage, setLoeschFrage] = useState<DateiMitPerson | null>(null);
  const [verschieben, setVerschieben] = useState<DateiMitPerson | null>(null);

  const darfAendern = (d: DateiMitPerson) => istChef || d.user_id === profil?.id;
  // Fotos aus Regieberichten/Erstaufnahmen gehören dorthin — nicht verschieben
  const eigen = (d: DateiMitPerson) => !d.regiebericht_id && !d.erstaufnahme_foto_id;
  const verschiebbar = (d: DateiMitPerson) => darfAendern(d) && eigen(d);

  const oeffnen = (d: DateiMitPerson, bilder: DateiMitPerson[]) => {
    const url = urls[d.pfad];
    if (!url) return toast.error("Datei lädt noch — gleich nochmal tippen.");
    if (istPdf(d)) return setPdf({ url, name: d.name });
    if (istBild(d)) return setBild({ liste: bilder, index: Math.max(0, bilder.indexOf(d)) });
    window.open(url, "_blank", "noopener");
  };

  const loeschen = async (d: DateiMitPerson) => {
    setLoeschFrage(null);
    const { data: weg, error } = await supabase.from("dateien").delete().eq("id", d.id).select("id");
    if (error) return toast.error("Nicht gelöscht", { description: fehlerText(error) });
    if (!weg?.length) return toast.error("Nicht gelöscht", { description: "Löschen kann nur, wer hochgeladen hat, oder der Chef." });
    if (!d.erstaufnahme_foto_id) await supabase.storage.from("projekt-dateien").remove([d.pfad]);
    toast.success(d.art === "foto" ? "Foto gelöscht" : "Dokument gelöscht");
    setBild(null);
    await neuLaden("dateien");
  };

  const nurChefSetzen = async (d: DateiMitPerson, nurChef: boolean) => {
    const { data: neu, error } = await supabase.from("dateien").update({ nur_chef: nurChef }).eq("id", d.id).select("id");
    if (error || !neu?.length) return toast.error("Nicht geändert", { description: error ? fehlerText(error) : "Ändern kann nur der Chef." });
    toast.success(nurChef ? "Nur noch für den Chef sichtbar" : "Für alle sichtbar");
    await neuLaden("dateien");
  };

  const gruppen = nachOrdner(liste);
  const aktuelles = bild ? bild.liste[bild.index] : null;

  const menue = (d: DateiMitPerson, dunkel = false) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={dunkel ? "h-11 w-11 text-white hover:bg-white/10" : "h-11 w-11 shrink-0"} aria-label={`${d.name}: mehr`}>
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {urls[d.pfad] && (
          <DropdownMenuItem asChild>
            <a href={urls[d.pfad]} target="_blank" rel="noreferrer" download={d.name}><Download className="mr-2 h-4 w-4" /> Herunterladen</a>
          </DropdownMenuItem>
        )}
        {verschiebbar(d) && (
          <DropdownMenuItem onClick={() => setVerschieben(d)}><FolderInput className="mr-2 h-4 w-4" /> Verschieben …</DropdownMenuItem>
        )}
        {/* nicht bei Regie-/Erstaufnahmefotos: fehlten sonst im Regie-PDF bzw. in der Erstaufnahme selbst */}
        {istChef && eigen(d) && (
          <DropdownMenuItem onClick={() => nurChefSetzen(d, !d.nur_chef)}>
            {d.nur_chef ? <><LockOpen className="mr-2 h-4 w-4" /> Für alle sichtbar</> : <><Lock className="mr-2 h-4 w-4" /> Nur für den Chef</>}
          </DropdownMenuItem>
        )}
        {darfAendern(d) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive" onClick={() => setLoeschFrage(d)}><Trash2 className="mr-2 h-4 w-4" /> Löschen</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-3">
      {gruppen.map((g) => {
        const fotos = g.dateien.filter((d) => d.art === "foto");
        const doks = g.dateien.filter((d) => d.art !== "foto");
        return (
          <div key={g.ordner ?? ""} className="space-y-1.5" data-ordner={g.ordner ?? ""}>
            {g.ordner && (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Folder className="h-3.5 w-3.5" /> {g.ordner} <span className="font-normal">· {g.dateien.length}</span>
              </p>
            )}
            {fotos.length > 0 && (
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-8">
                {fotos.map((d, i) => (
                  <button key={d.id} type="button" className="relative aspect-square overflow-hidden rounded-md border bg-muted"
                    onClick={() => oeffnen(d, fotos)} aria-label={`Foto ${d.name} groß ansehen`}>
                    {urls[d.pfad] && <img src={urls[d.pfad]} alt={d.beschreibung || d.name} loading="lazy" className="h-full w-full object-cover" />}
                    {d.nur_chef && <Lock className="absolute right-1 top-1 h-3.5 w-3.5 rounded bg-black/55 p-0.5 text-white" aria-label="Nur für den Chef" />}
                    <span className="sr-only">{i + 1}</span>
                  </button>
                ))}
              </div>
            )}
            {doks.length > 0 && (
              <ul className="divide-y rounded-lg border bg-card">
                {doks.map((d) => (
                  <li key={d.id} className="flex items-center gap-1 pr-1">
                    <button type="button" onClick={() => oeffnen(d, doks.filter(istBild))}
                      className="flex min-h-12 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left hover:bg-muted/50">
                      {istBild(d) ? <BildIcon className="h-5 w-5 shrink-0 text-primary" /> : <FileText className="h-5 w-5 shrink-0 text-primary" />}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{d.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[d.beschreibung, datum(d.created_at), name(d.profiles)].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {d.nur_chef && <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Nur für den Chef" />}
                    </button>
                    {menue(d)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      <BildBetrachter
        bilder={(bild?.liste ?? []).map((d) => ({ url: urls[d.pfad] ?? "", alt: d.beschreibung || d.name }))}
        index={bild?.index ?? null}
        onIndex={(index) => setBild((b) => (b ? { ...b, index } : b))}
        onSchliessen={() => setBild(null)}
        fuss={aktuelles && (
          <div className="flex items-center gap-2 p-3 text-sm text-white">
            <Avatar profil={aktuelles.profiles} className="h-6 w-6 text-[10px]" />
            <span className="flex-1 truncate">{[aktuelles.ordner, aktuelles.beschreibung || aktuelles.name].filter(Boolean).join(" · ")} · {datum(aktuelles.created_at)}</span>
            {menue(aktuelles, true)}
          </div>
        )}
      />
      {pdf && <Suspense fallback={null}><PdfVollbild datei={pdf} onSchliessen={() => setPdf(null)} /></Suspense>}

      <VerschiebenDialog datei={verschieben} ziele={ziele} onSchliessen={() => { setVerschieben(null); setBild(null); }} />

      <AlertDialog open={!!loeschFrage} onOpenChange={(o) => !o && setLoeschFrage(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{loeschFrage?.art === "foto" ? "Foto löschen?" : "Dokument löschen?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {loeschFrage?.beschreibung || loeschFrage?.name} wird endgültig gelöscht — auch für alle Kollegen.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Behalten</AlertDialogCancel>
            <Button variant="destructive" className="h-11" onClick={() => loeschFrage && loeschen(loeschFrage)}>Löschen</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function VerschiebenDialog({ datei, ziele, onSchliessen }: { datei: DateiMitPerson | null; ziele: ZielWahl[]; onSchliessen: () => void }) {
  const neuLaden = useNeuLaden();
  const [ziel, setZiel] = useState("");
  const [ordner, setOrdner] = useState("");
  const [laedt, setLaedt] = useState(false);
  const [fuer, setFuer] = useState<string | null>(null);
  if (datei && fuer !== datei.id) {
    const z = zielVon(datei);
    setFuer(datei.id);
    setZiel(z ? zielSchluessel(z) : ziele[0]?.schluessel ?? "");
    setOrdner(datei.ordner ?? "");
  }
  const speichern = async () => {
    if (!datei || !ziel) return;
    setLaedt(true);
    const { data, error } = await supabase.from("dateien")
      .update({ ...zielSpalten(zielAus(ziel)), ordner: ordnerSauber(ordner) }).eq("id", datei.id).select("id");
    setLaedt(false);
    if (error || !data?.length) return toast.error("Nicht verschoben", { description: error ? fehlerText(error) : "Verschieben kann nur, wer hochgeladen hat, oder der Chef." });
    toast.success("Verschoben");
    setFuer(null);
    onSchliessen();
    await neuLaden("dateien");
  };
  return (
    <FormularDialog open={!!datei} onOpenChange={(o) => { if (!o) { setFuer(null); onSchliessen(); } }} titel="Verschieben" beschreibung={datei?.name}
      gesperrt={laedt}
      fuss={<>
        <Button variant="outline" onClick={() => { setFuer(null); onSchliessen(); }} disabled={laedt}>Abbrechen</Button>
        <Button onClick={speichern} disabled={laedt || !ziel}>Verschieben</Button>
      </>}>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label>Ablegen bei</Label>
          <Select value={ziel} onValueChange={setZiel}>
            <SelectTrigger className="h-12" aria-label="Ablegen bei"><SelectValue placeholder="Wählen …" /></SelectTrigger>
            <SelectContent>{ziele.map((z) => <SelectItem key={z.schluessel} value={z.schluessel}>{z.text}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="verschieben-ordner">Ordner (frei lassen = keiner)</Label>
          <Input id="verschieben-ordner" value={ordner} onChange={(e) => setOrdner(e.target.value)} placeholder="z. B. Wechselrichter" className="h-12" />
        </div>
      </div>
    </FormularDialog>
  );
}
