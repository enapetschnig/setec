import { useEffect, useMemo, useRef, useState, type ComponentType, type DragEvent } from "react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, Download, ExternalLink, FolderKanban, Plus, Sun, User, Zap } from "lucide-react";
import { Karte } from "@/components/Bausteine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { zahl } from "@/lib/format";
import type { ProjektMitKunde } from "@/hooks/useDaten";
import { useAnlagen } from "@/components/anlagen/anlagenDaten";
import type { DateiMitPerson } from "@/components/projekt/FotosTab";
import { useAnlageDateien, useKundeDateien, zielSchluessel, zielVon, type Ziel } from "./baumDaten";
import { DateienAnsicht, type ZielWahl } from "./DateienAnsicht";
import { HochladenDialog } from "./HochladenDialog";
import { quelleAusZiehen, ziehtDateien } from "./ablageQuelle";
import { useDirektAblegen } from "./direktAblegen";

type Knoten = { ziel: Ziel; titel: string; unter?: string; icon: ComponentType<{ className?: string }>; link?: string; ebene: 0 | 1 };

/**
 * Dokumentenbaum im Kontakt (wie TAIFUN): oben der Kunde mit allem, was nur
 * ihn betrifft, darunter je Anlage und je Projekt ein eigener Zweig.
 * Zugeklappt nur Zahlen — Vorschaubilder lädt erst der offene Zweig.
 */
export function KundeDokumente({ kundeId, kundeName, projekte }: { kundeId: string; kundeName: string; projekte: ProjektMitKunde[] }) {
  const { data: alleAnlagen = [] } = useAnlagen();
  const anlagen = useMemo(() => alleAnlagen.filter((a) => a.kunde_id === kundeId), [alleAnlagen, kundeId]);
  const { data: dateien = [], isLoading } = useKundeDateien(kundeId, anlagen.map((a) => a.id), projekte.map((p) => p.id));
  const [offen, setOffen] = useState<Set<string>>(new Set());
  const [hochladen, setHochladen] = useState<string | null>(null);
  const zielen = useZielen();

  const knoten: Knoten[] = [
    { ziel: { art: "kunde", id: kundeId }, titel: "Kunde allgemein", unter: kundeName, icon: User, ebene: 0 },
    ...anlagen.map((a): Knoten => ({
      ziel: { art: "anlage", id: a.id }, titel: a.bezeichnung, unter: `Anlage A${a.nummer}`,
      icon: a.art === "pv" ? Sun : Zap, link: `/anlagen/${a.id}`, ebene: 1,
    })),
    ...projekte.map((p): Knoten => ({
      ziel: { art: "projekt", id: p.id }, titel: p.name, unter: `Projekt ${p.nummer ?? ""}`.trim(),
      icon: FolderKanban, link: `/projekte/${p.id}`, ebene: 1,
    })),
  ];
  const ziele: ZielWahl[] = knoten.map((k) => ({ schluessel: zielSchluessel(k.ziel), text: k.ebene === 0 ? "Kunde allgemein" : `${k.unter} · ${k.titel}` }));

  const jeKnoten = useMemo(() => {
    const m = new Map<string, DateiMitPerson[]>();
    for (const d of dateien) {
      const z = zielVon(d);
      if (!z) continue;
      const k = zielSchluessel(z);
      m.set(k, [...(m.get(k) ?? []), d]);
    }
    return m;
  }, [dateien]);

  const umschalten = (s: string) => setOffen((alt) => {
    const neu = new Set(alt);
    if (neu.has(s)) neu.delete(s); else neu.add(s);
    return neu;
  });

  return (
    <div {...zielen.bereich}>
    <Karte
      titel={`Dokumente & Fotos${dateien.length ? ` · ${zahl(dateien.length)}` : ""}`}
      aktion={<Button variant="outline" className="h-10 gap-1.5" onClick={() => setHochladen(zielSchluessel({ art: "kunde", id: kundeId }))}><Plus className="h-4 w-4" /> Ablegen</Button>}
      ohnePolster
    >
      <p className="hidden border-t px-4 py-2 text-xs text-muted-foreground lg:block">
        {zielen.zieht ? "Auf Kunde, Anlage oder Projekt loslassen — dort wird abgelegt." : "Dateien, Ordner oder ZIP einfach auf Kunde, Anlage oder Projekt ziehen."}
      </p>
      <ul className="border-t" aria-label="Dokumentenbaum">
        {knoten.map((k) => {
          const s = zielSchluessel(k.ziel);
          const liste = jeKnoten.get(s) ?? [];
          const auf = offen.has(s);
          const fotos = liste.filter((d) => d.art === "foto").length;
          const Icon = k.icon;
          return (
            <li key={s} data-knoten={s}
              className={cn("border-b last:border-b-0", k.ebene === 1 && "bg-muted/20",
                zielen.zieht && "outline-dashed outline-1 -outline-offset-4 outline-primary/40",
                zielen.ueber === s && "bg-primary/10 outline-2 outline-primary")}
              {...zielen.knoten(s, k.ziel, k.ebene === 0 ? `Kunde allgemein` : k.titel)}>
              <div className={cn("flex items-center gap-1 pr-2", k.ebene === 1 ? "pl-6 lg:pl-8" : "pl-2 lg:pl-3")}>
                <button type="button" onClick={() => umschalten(s)} aria-expanded={auf}
                  className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-left hover:bg-muted/50">
                  {auf ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                  <Icon className="h-5 w-5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                      {k.titel}
                      {zielen.ueber === s && <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary"><Download className="h-3.5 w-3.5" /> hier ablegen</span>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[k.ebene === 1 ? k.unter : null,
                        isLoading ? "lädt …" : liste.length === 0 ? "leer" : `${zahl(liste.length - fotos)} ${liste.length - fotos === 1 ? "Dokument" : "Dokumente"} · ${zahl(fotos)} ${fotos === 1 ? "Foto" : "Fotos"}`,
                      ].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </button>
                {k.link && (
                  <Button asChild variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label={`${k.titel} öffnen`}>
                    <Link to={k.link}><ExternalLink className="h-4 w-4" /></Link>
                  </Button>
                )}
                <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label={`Bei ${k.titel} ablegen`} onClick={() => setHochladen(s)}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {auf && (
                <div className={cn("pb-3 pr-4", k.ebene === 1 ? "pl-6 lg:pl-8" : "pl-4 lg:pl-5")}>
                  {liste.length === 0
                    ? <p className="py-2 text-sm text-muted-foreground">Noch nichts abgelegt — „+“ rechts legt hier Fotos, PDFs oder ein ganzes ZIP ab.</p>
                    : <DateienAnsicht liste={liste} ziele={ziele} />}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <HochladenDialog open={!!hochladen} onOpenChange={(o) => !o && setHochladen(null)} ziele={ziele} vorZiel={hochladen ?? ""} />
    </Karte>
    </div>
  );
}

/**
 * Hineinziehen (PC): `bereich` merkt, dass Dateien über der Karte schweben (alle Ziele werden markiert),
 * `knoten(…)` macht eine Zeile zum Ziel — Loslassen legt dort sofort ab.
 */
function useZielen() {
  const { direktAblegen } = useDirektAblegen();
  const [zieht, setZieht] = useState(false);
  const [ueber, setUeber] = useState<string | null>(null);
  const tiefe = useRef(0);
  const ende = () => { tiefe.current = 0; setZieht(false); setUeber(null); };
  // Daneben losgelassen: der Browser würde die Datei öffnen und die App verlassen — auf dieser Seite nie
  useEffect(() => {
    const halt = (e: globalThis.DragEvent) => { if (ziehtDateien(e.dataTransfer)) { e.preventDefault(); if (e.type === "drop") ende(); } };
    window.addEventListener("dragover", halt);
    window.addEventListener("drop", halt);
    return () => { window.removeEventListener("dragover", halt); window.removeEventListener("drop", halt); };
  }, []);
  const bereich = {
    onDragEnter: (e: DragEvent) => { if (!ziehtDateien(e.dataTransfer)) return; tiefe.current++; setZieht(true); },
    onDragLeave: (e: DragEvent) => { if (!ziehtDateien(e.dataTransfer)) return; if (--tiefe.current <= 0) ende(); },
    // außerhalb einer Zeile losgelassen: nicht vom Browser öffnen lassen
    onDragOver: (e: DragEvent) => { if (ziehtDateien(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = "none"; } },
    onDrop: (e: DragEvent) => { if (ziehtDateien(e.dataTransfer)) { e.preventDefault(); ende(); } },
  };
  const knoten = (s: string, ziel: Ziel, wohin: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!ziehtDateien(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      if (ueber !== s) setUeber(s);
    },
    onDrop: async (e: DragEvent) => {
      if (!ziehtDateien(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      ende();
      try {
        const quelle = await quelleAusZiehen(e.dataTransfer);
        await direktAblegen(quelle, ziel, wohin);
      } catch (err) {
        toast.error("Nicht abgelegt", { description: err instanceof Error ? err.message : String(err) });
      }
    },
  });
  return { zieht, ueber, bereich, knoten };
}

/** Dokumente & Fotos an einer Anlage (Anlagen-Seite) — derselbe Zweig wie im Kontakt */
export function AnlageDokumente({ anlageId, titel }: { anlageId: string; titel: string }) {
  const { data: liste = [], isLoading } = useAnlageDateien(anlageId);
  const [hochladen, setHochladen] = useState(false);
  const schluessel = zielSchluessel({ art: "anlage", id: anlageId });
  const ziele: ZielWahl[] = [{ schluessel, text: titel }];
  const zielen = useZielen();
  const ziel: Ziel = { art: "anlage", id: anlageId };
  const k = zielen.knoten(schluessel, ziel, titel);
  return (
    <div {...zielen.bereich} onDragOver={k.onDragOver} onDrop={k.onDrop} data-knoten={schluessel}
      className={cn("rounded-lg", zielen.zieht && "outline-dashed outline-2 outline-offset-2 outline-primary")}>
    <Karte
      titel={`Dokumente & Fotos${liste.length ? ` · ${zahl(liste.length)}` : ""}`}
      aktion={<Button variant="outline" className="h-10 gap-1.5" onClick={() => setHochladen(true)}><Plus className="h-4 w-4" /> Ablegen</Button>}
    >
      {isLoading ? <p className="text-sm text-muted-foreground">Lädt …</p>
        : liste.length === 0 ? <p className="text-sm text-muted-foreground">Noch nichts abgelegt — Fotos vom Wechselrichter, Typenschild, Pläne, Abnahme … <span className="hidden lg:inline">Einfach hierher ziehen.</span></p>
        : <DateienAnsicht liste={liste} ziele={ziele} />}
      <HochladenDialog open={hochladen} onOpenChange={setHochladen} ziele={ziele} vorZiel={schluessel} />
    </Karte>
    </div>
  );
}
