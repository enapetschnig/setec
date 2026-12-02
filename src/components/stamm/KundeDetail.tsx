import { useMemo, type ComponentType, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, ClipboardList, FileText, Mail, MessageCircle, Navigation, PackageCheck, Pencil, Phone, Receipt } from "lucide-react";
import { Karte, Kennzahl, ProjektStatusBadge, StatusBadge, StatusPille } from "@/components/Bausteine";
import { Button } from "@/components/ui/button";
import type { ProjektMitKunde } from "@/hooks/useDaten";
import { euro, isoTag, zahl } from "@/lib/format";
import { bezahltImJahr, imJahr, jahreAus } from "@/lib/jahre";
import { BelegZeile, JahrWahl, MonatsListe, useJahrWahl } from "@/components/JahrWahl";
import { belegStatus, type Kunde } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useKundeBelege } from "./stammDaten";
import { KundeAnlagen } from "@/components/anlagen/KundeAnlagen";
import { KundeDokumente } from "@/components/dokumentenbaum/KundeDokumente";
import { KONTAKT_ART, kontaktArt } from "@/components/kontakte/kontaktLogik";
import { useKreditor } from "@/components/kontakte/kontaktDaten";
import { LieferantBelege } from "@/components/kontakte/LieferantBelege";
import { KontaktPersonen } from "@/components/kontakte/KontaktPersonen";
import { istFestnetz, waNummer } from "@/lib/whatsapp";
import { KundeLieferscheine } from "@/components/kundenlieferschein/KundeLieferscheine";
import { KundeAufgaben } from "@/components/aufgaben/KundeAufgaben";
import { KundeErstaufnahmen } from "@/components/erstaufnahme/KundeErstaufnahmen";
import { useSitzung } from "@/hooks/useSitzung";

const adresse = (k: Pick<Kunde, "strasse" | "plz" | "ort">) =>
  [k.strasse, [k.plz, k.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ");

/** tel:-Link nur aus Ziffern und + — Leerzeichen und Schrägstriche mag nicht jedes Telefon */
export const telLink = (t: string | null | undefined) => {
  const n = (t ?? "").replace(/[^\d+]/g, "");
  return n ? `tel:${n}` : null;
};
export const mailLink = (e: string | null | undefined) => (e?.trim() ? `mailto:${e.trim()}` : null);
export const kartenLink = (k: Pick<Kunde, "strasse" | "plz" | "ort">) => {
  const a = adresse(k);
  return a ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}` : null;
};

/**
 * Ein Kontakt auf einen Blick: Anrufen/Mail/Navigation; beim Kunden (und
 * Partner) Projekte, Anlagen und — für den Chef — Angebote und Rechnungen;
 * beim Lieferanten seine Eingangsrechnungen, Lieferscheine, Bestellungen.
 */
export function KundeDetail({
  kunde, projekte, istChef, onBearbeiten, mitKopf,
}: {
  kunde: Kunde;
  projekte: ProjektMitKunde[];
  istChef: boolean;
  onBearbeiten: () => void;
  /** Name und Bearbeiten oben in der Karte (PC); am Handy steht beides im Seitenkopf */
  mitKopf?: boolean;
}) {
  const art = kontaktArt(kunde.art);
  const lieferant = art === "lieferant";
  const { darf } = useSitzung();
  const dRech = istChef && darf("rechnungen");
  const { data: belege = [], isLoading: belegeLaden } = useKundeBelege(kunde.id, dRech && !lieferant);
  const { data: kreditor } = useKreditor([kunde.name, ...(kunde.namen ?? [])], istChef && art !== "kunde");
  const heute = isoTag();
  // Jahresansicht wie Rechnungen: Liste im gewählten Jahr, „Bezahlt“ nach dem Zahltag im Jahr, „Offen“ über alle Jahre
  const [jahr, setJahr] = useJahrWahl("kontakt-kunde");
  const jahre = useMemo(() => jahreAus(belege.map((b) => b.datum), new Date().getFullYear()), [belege]);
  const sichtbar = useMemo(() => belege.filter((b) => imJahr(b.datum, jahr)), [belege, jahr]);
  const rechnungen = belege.filter((b) => b.typ === "rechnung");
  const offen = rechnungen.filter((b) => b.status === "offen");
  const ueberfaellig = offen.filter((b) => belegStatus(b, heute) === "ueberfaellig");
  const summe = (l: typeof belege) => l.reduce((s, b) => s + Number(b.brutto ?? 0), 0);
  const bezahlt = rechnungen.filter((b) => b.status === "bezahlt" && bezahltImJahr(b, jahr));
  const adr = adresse(kunde);
  // WhatsApp nur bei einer Handynummer (Vorlagen gibt es im Projekt)
  const waRoh = waNummer(kunde.telefon);
  const wa = waRoh && !istFestnetz(waRoh) ? waRoh : null;

  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-lg border bg-card p-4 lg:p-5">
        {mitKopf && (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold leading-tight">{kunde.name}</h2>
              <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                {art !== "kunde" && <StatusPille eintrag={KONTAKT_ART[art]} />}
                <span>{[lieferant ? null : `K${kunde.nummer}`, kunde.ansprechpartner].filter(Boolean).join(" · ")}</span>
              </p>
            </div>
            <Button variant="outline" className="h-11 shrink-0" onClick={onBearbeiten}>
              <Pencil className="h-4 w-4" /> Bearbeiten
            </Button>
          </div>
        )}
        {!mitKopf && art !== "kunde" && <StatusPille eintrag={KONTAKT_ART[art]} />}
        {!lieferant && (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" data-kunde-aktionen>
            {dRech && <>
            <Button asChild className="h-11"><Link to={`/belege/neu?typ=angebot&kunde=${kunde.id}`}><FileText className="h-4 w-4" /> Neues Angebot</Link></Button>
            <Button asChild variant="outline" className="h-11"><Link to={`/belege/neu?typ=rechnung&kunde=${kunde.id}`}><Receipt className="h-4 w-4" /> Neue Rechnung</Link></Button>
            <Button asChild variant="outline" className="h-11"><Link to={`/kunden-lieferscheine/neu?kunde=${kunde.id}`}><PackageCheck className="h-4 w-4" /> Lieferschein</Link></Button>
            </>}
            <Button asChild variant={dRech ? "outline" : "default"} className="h-11"><Link to={`/erstaufnahmen/neu?kunde=${kunde.id}`}><ClipboardList className="h-4 w-4" /> Erstaufnahme</Link></Button>
          </div>
        )}
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {!mitKopf && kunde.ansprechpartner && <Angabe titel="Ansprechpartner">{kunde.ansprechpartner}</Angabe>}
          <Angabe titel="Adresse">
            {kunde.strasse || kunde.plz || kunde.ort ? (
              <>{kunde.strasse && <span className="block">{kunde.strasse}</span>}{[kunde.plz, kunde.ort].filter(Boolean).join(" ")}</>
            ) : null}
          </Angabe>
          <Angabe titel="Telefon">{kunde.telefon}</Angabe>
          <Angabe titel="E-Mail"><span className="break-all">{kunde.email}</span></Angabe>
          {kunde.uid && <Angabe titel="UID-Nummer"><span className="font-mono">{kunde.uid}</span></Angabe>}
          {kunde.kundennummer_extern && <Angabe titel="Unsere Kundennummer"><span className="font-mono">{kunde.kundennummer_extern}</span></Angabe>}
          {art !== "kunde" && kreditor != null && <Angabe titel="Kreditor (Buchhaltung)"><span className="font-mono">{kreditor}</span></Angabe>}
          {lieferant && (kunde.namen ?? []).length > 0 && <Angabe titel="Auf Belegen auch">{(kunde.namen ?? []).join(", ")}</Angabe>}
        </dl>
        <div className={cn("grid gap-2", wa ? "grid-cols-4" : "grid-cols-3")}>
          <AktionsLink href={telLink(kunde.telefon)} icon={Phone} text="Anrufen" />
          {wa && <AktionsLink href={`https://wa.me/${wa}`} icon={MessageCircle} text="WhatsApp" extern />}
          <AktionsLink href={mailLink(kunde.email)} icon={Mail} text="E-Mail" />
          <AktionsLink href={kartenLink(kunde)} icon={Navigation} text="Navigation" extern titel={adr ? `Route zu ${adr}` : undefined} />
        </div>
      </section>

      {art !== "kunde" && <KontaktPersonen kundeId={kunde.id} />}

      {kunde.notiz && (
        <Karte titel="Notiz">
          <p className="whitespace-pre-wrap text-sm">{kunde.notiz}</p>
        </Karte>
      )}

      <KundeAufgaben kundeId={kunde.id} projektIds={projekte.map((p) => p.id)} />

      {!lieferant && <KundeErstaufnahmen kundeId={kunde.id} />}

      {art !== "kunde" && <LieferantBelege kontakt={kunde} istChef={istChef && darf("eingang")} />}

      {!lieferant && (<>
      <Karte titel={`Projekte${projekte.length ? ` · ${zahl(projekte.length)}` : ""}`} ohnePolster>
        {projekte.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground lg:px-5">Noch keine Projekte.</p>
        ) : (
          <ul className="divide-y border-t">
            {projekte.map((p) => (
              <li key={p.id}>
                <Link to={`/projekte/${p.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50 lg:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{[p.nummer, p.ort].filter(Boolean).join(" · ")}</p>
                  </div>
                  <ProjektStatusBadge status={p.status} />
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Karte>

      <KundeAnlagen kundeId={kunde.id} />

      <KundeDokumente kundeId={kunde.id} kundeName={kunde.name} projekte={projekte} />
      </>)}

      {istChef && !lieferant && <KundeLieferscheine kundeId={kunde.id} />}

      {dRech && !lieferant && (
        <Karte titel="Angebote & Rechnungen" ohnePolster
          aktion={belege.length > 0 ? <JahrWahl jahre={jahre} jahr={jahr} onWahl={setJahr} className="flex-nowrap justify-end" /> : undefined}>
          {belegeLaden ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground lg:px-5">Lädt…</p>
          ) : belege.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground lg:px-5">Noch keine Angebote oder Rechnungen.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 px-4 pb-3 lg:px-5">
                <Kennzahl titel="Offen" wert={euro(summe(offen))}
                  unter={offen.length ? `${zahl(offen.length)} Rechnung${offen.length === 1 ? "" : "en"}${ueberfaellig.length ? `, ${zahl(ueberfaellig.length)} überfällig` : ""}` : "nichts offen"} />
                <Kennzahl titel={jahr ? `Bezahlt ${jahr}` : "Bezahlt"} wert={euro(summe(bezahlt))} unter={`${zahl(bezahlt.length)} Rechnung${bezahlt.length === 1 ? "" : "en"}`} />
              </div>
              {sichtbar.length === 0 ? (
                <p className="border-t px-4 py-4 text-sm text-muted-foreground lg:px-5">{jahr} keine Angebote oder Rechnungen — ältere unter „Archiv“.</p>
              ) : (
                <MonatsListe
                  eintraege={sichtbar}
                  rahmen={false}
                  schluessel={(b) => b.id}
                  datum={(b) => b.datum}
                  betrag={(b) => (b.typ === "rechnung" && (b.status === "offen" || b.status === "bezahlt") ? Number(b.brutto) : null)}
                  zeile={(b) => (
                    <BelegZeile
                      to={`/belege/${b.id}`}
                      icon={b.typ === "angebot" ? FileText : Receipt}
                      name={<>{b.typ === "angebot" ? "Angebot" : "Rechnung"} {b.nummer ?? <span className="font-normal text-muted-foreground">Entwurf</span>}</>}
                      unter={b.betreff}
                      datum={b.datum}
                      odoo={!!b.altbestand}
                      betrag={euro(b.brutto)}
                      pillen={<StatusBadge status={belegStatus(b, heute)} />}
                    />
                  )}
                />
              )}
            </>
          )}
        </Karte>
      )}
    </div>
  );
}

function Angabe({ titel, children }: { titel: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{titel}</dt>
      <dd className="mt-0.5">{children || <span className="text-muted-foreground">–</span>}</dd>
    </div>
  );
}

function AktionsLink({ href, icon: I, text, extern, titel }: {
  href: string | null; icon: ComponentType<{ className?: string }>; text: string; extern?: boolean; titel?: string;
}) {
  if (!href) {
    return (
      <Button variant="outline" className="h-12 flex-col gap-0.5 px-1 text-xs" disabled>
        <I className="h-4 w-4" />{text}
      </Button>
    );
  }
  return (
    <Button asChild variant="outline" className="h-12 flex-col gap-0.5 px-1 text-xs">
      <a href={href} title={titel} {...(extern ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        <I className="h-4 w-4" />{text}
      </a>
    </Button>
  );
}
