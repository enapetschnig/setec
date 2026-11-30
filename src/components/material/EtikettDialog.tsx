import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, QrCode } from "lucide-react";
import { FormularDialog } from "@/components/FormularDialog";
import { PdfVorschau, type PdfDatei } from "@/components/op/PdfVorschau";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { istMobilGeraet, pdfTeilenOderLaden } from "@/lib/pdfBasis";
import { zahl } from "@/lib/format";
import {
  artikelAdresse, artikelEtikettenPdf, EIGEN_ID, EIGEN_MAX, EIGEN_MIN, eigenesFormat, ETIKETT_FORMATE, etikettAufbau,
  felderJeSeite, formatVon, qrGrossGenug, type EtikettArtikel, type EtikettFormat,
} from "@/lib/artikelEtikett";

const FORMAT_MERKEN = "artikel-etikett-format";
const EIGEN_MERKEN = "artikel-etikett-eigen";

function gemerkt(schluessel: string): string | null {
  try { return localStorage.getItem(schluessel); } catch { return null; }
}
function merken(schluessel: string, wert: string) {
  try { localStorage.setItem(schluessel, wert); } catch { /* privates Fenster */ }
}
function formatIdLesen(): string {
  const id = gemerkt(FORMAT_MERKEN);
  return id === EIGEN_ID ? id : formatVon(id).id;
}
/** „Breite×Höhe“ des eigenen Maßes, Vorgabe 40 × 30 */
function eigenLesen(): [string, string] {
  const [b, h] = (gemerkt(EIGEN_MERKEN) ?? "").split("x");
  return [b || "40", h || "30"];
}
const mmLesen = (s: string) => Number(s.replace(",", ".").trim());

/**
 * QR-Etiketten drucken — für einen Artikel (Artikelansicht) oder viele
 * (Artikelliste: Suchtreffer bzw. alle mit den gewählten Filtern; `laden`
 * holt sie erst beim Erstellen). Das Format merkt sich das Gerät.
 */
export function EtikettDialog({
  open, onOpenChange, artikel, laden, anzahlArtikel,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  artikel?: EtikettArtikel[];
  laden?: () => Promise<EtikettArtikel[]>;
  anzahlArtikel: number;
}) {
  const [formatId, setFormatId] = useState(formatIdLesen);
  const [eigenB, setEigenB] = useState(() => eigenLesen()[0]);
  const [eigenH, setEigenH] = useState(() => eigenLesen()[1]);
  const [anzahl, setAnzahl] = useState("1");
  const [ab, setAb] = useState("1");
  const [laeuft, setLaeuft] = useState(false);
  const [vorschau, setVorschau] = useState<PdfDatei | null>(null);

  useEffect(() => {
    if (open) { setAnzahl("1"); setAb("1"); }
  }, [open]);

  const formatWaehlen = (id: string) => {
    setFormatId(id);
    setAb("1");
    merken(FORMAT_MERKEN, id);
  };
  const eigenSetzen = (b: string, h: string) => {
    setEigenB(b);
    setEigenH(h);
    merken(EIGEN_MERKEN, `${b}x${h}`);
  };

  // Eigenes Maß ungültig → null (PDF-Knopf gesperrt); fürs Muster dann das Standardformat
  const gewaehlt: EtikettFormat | null = formatId === EIGEN_ID ? eigenesFormat(mmLesen(eigenB), mmLesen(eigenH)) : formatVon(formatId);
  const format = gewaehlt ?? formatVon(null);

  const n = Math.max(1, Math.floor(Number(anzahl.replace(",", ".")) || 1));
  const proSeite = felderJeSeite(format);
  const start = format.bogen ? Math.min(Math.max(1, Math.floor(Number(ab) || 1)), proSeite) : 1;
  const etiketten = anzahlArtikel * n;
  const seiten = format.bogen ? Math.ceil((start - 1 + etiketten) / proSeite) : etiketten;

  const erstellen = async () => {
    setLaeuft(true);
    try {
      const liste = artikel ?? (laden ? await laden() : []);
      if (!liste.length) throw new Error("Keine Artikel ausgewählt.");
      if (!gewaehlt) throw new Error(`Breite und Höhe zwischen ${EIGEN_MIN} und ${EIGEN_MAX} mm eintragen.`);
      const d = await artikelEtikettenPdf(liste, gewaehlt, { anzahl: n, ab: start });
      onOpenChange(false);
      if (istMobilGeraet()) await pdfTeilenOderLaden(d.blob, d.dateiname);
      else setVorschau({ blob: d.blob, dateiname: d.dateiname });
    } catch (e) {
      toast.error("Etiketten nicht erstellt", { description: (e as Error).message });
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <>
      <FormularDialog
        open={open}
        onOpenChange={onOpenChange}
        titel={anzahlArtikel === 1 ? "QR-Etikett drucken" : `QR-Etiketten für ${zahl(anzahlArtikel)} Artikel`}
        beschreibung="Scannen mit der App bucht den Artikel, die Handy-Kamera öffnet ihn."
        gesperrt={laeuft}
        fuss={
          <>
            <Button variant="outline" className="h-12" onClick={() => onOpenChange(false)} disabled={laeuft}>Abbrechen</Button>
            <Button className="h-12" onClick={() => void erstellen()} disabled={laeuft || !gewaehlt}>
              {laeuft ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />} PDF erstellen
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="etikett-format">Format</Label>
            <Select value={formatId} onValueChange={formatWaehlen}>
              <SelectTrigger id="etikett-format" className="h-12 text-base" aria-label="Etikettenformat"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ETIKETT_FORMATE.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                <SelectItem value={EIGEN_ID}>Etikettendrucker · eigenes Maß …</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {formatId === EIGEN_ID ? "Maß wie auf der Etikettenrolle" : format.unter}
              {!format.bogen && " · im Druckdialog dieselbe Etikettengröße wählen, Skalierung 100 %"}
              {format.bogen && " · beim Drucken „Tatsächliche Größe“ bzw. 100 % wählen"}
            </p>
          </div>

          {formatId === EIGEN_ID && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="etikett-breite">Breite (mm)</Label>
                  <Input id="etikett-breite" value={eigenB} onChange={(e) => eigenSetzen(e.target.value, eigenH)} inputMode="decimal" className="h-12 text-base" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="etikett-hoehe">Höhe (mm)</Label>
                  <Input id="etikett-hoehe" value={eigenH} onChange={(e) => eigenSetzen(eigenB, e.target.value)} inputMode="decimal" className="h-12 text-base" />
                </div>
              </div>
              {!gewaehlt && <p className="text-xs text-destructive">Breite und Höhe zwischen {EIGEN_MIN} und {EIGEN_MAX} mm eintragen.</p>}
            </div>
          )}
          {gewaehlt && !qrGrossGenug(gewaehlt) && (
            <p className="text-xs text-destructive">Sehr klein — der QR-Code wird unter 12 mm und lässt sich schlecht scannen.</p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="etikett-anzahl">{anzahlArtikel === 1 ? "Anzahl" : "Anzahl je Artikel"}</Label>
              <Input id="etikett-anzahl" value={anzahl} onChange={(e) => setAnzahl(e.target.value)} inputMode="numeric" className="h-12 text-base" />
            </div>
            {format.bogen && (
              <div className="space-y-1.5">
                <Label htmlFor="etikett-ab">Erstes freies Feld</Label>
                <Input id="etikett-ab" value={ab} onChange={(e) => setAb(e.target.value)} inputMode="numeric" className="h-12 text-base" />
              </div>
            )}
          </div>
          {format.bogen && (
            <p className="-mt-3 text-xs text-muted-foreground">
              Bogen schon angebraucht? Felder zählen zeilenweise von links oben (1 bis {proSeite}).
            </p>
          )}

          <EtikettMuster format={format} artikel={artikel?.[0]} />

          <p className="text-sm text-muted-foreground">
            <span className="zahl">{zahl(etiketten)}</span> {etiketten === 1 ? "Etikett" : "Etiketten"}
            {format.bogen ? ` auf ${zahl(seiten)} ${seiten === 1 ? "Bogen" : "Bögen"}` : ""}
          </p>
        </div>
      </FormularDialog>
      <PdfVorschau datei={vorschau} onClose={() => setVorschau(null)} />
    </>
  );
}

/** Ein Etikett in echter Proportion: QR oben, darunter klein der Artikel */
function EtikettMuster({ format, artikel }: { format: EtikettFormat; artikel?: EtikettArtikel }) {
  const [qr, setQr] = useState<string | null>(null);
  const adresse = artikelAdresse(artikel?.id ?? "00000000-0000-0000-0000-000000000000");
  useEffect(() => {
    let aktiv = true;
    void import("qrcode").then((Q) => Q.toDataURL(adresse, { errorCorrectionLevel: "M", margin: 0, width: 240 }))
      .then((u) => { if (aktiv) setQr(u); }).catch(() => {});
    return () => { aktiv = false; };
  }, [adresse]);

  const mm = Math.min(4, 280 / format.breite);
  const m = etikettAufbau(format);
  return (
    <div className="flex justify-center rounded-md border bg-muted/40 p-4" aria-hidden>
      <div className="relative bg-white text-black shadow-sm ring-1 ring-black/10"
        style={{ width: format.breite * mm, height: format.hoehe * mm }}>
        {qr && <img src={qr} alt="" className="absolute" style={{ left: m.qrX * mm, top: m.qrY * mm, width: m.qr * mm, height: m.qr * mm }} />}
        <div className="absolute inset-x-0 text-center leading-tight"
          style={{ top: m.textY * mm, paddingInline: m.rand * mm, fontSize: format.schrift * 0.3528 * mm }}>
          <div className="line-clamp-2 break-words" style={{ WebkitLineClamp: format.namenZeilen }}>{artikel?.bezeichnung ?? "Artikelbezeichnung"}</div>
          {format.nummer && <div className="text-neutral-500">{artikel?.artikelnummer ?? "Artikelnummer"}</div>}
        </div>
      </div>
    </div>
  );
}
