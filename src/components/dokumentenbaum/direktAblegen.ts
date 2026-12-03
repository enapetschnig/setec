import { useState } from "react";
import { toast } from "sonner";
import { useNeuLaden } from "@/hooks/useDaten";
import { zahl } from "@/lib/format";
import { ablegen, pfadeAufteilen, type Ablage, type Ziel } from "./baumDaten";
import type { Quelle } from "./ablageQuelle";

/**
 * Hineingezogenes gleich ablegen — ohne Dialog, genau dort, wo losgelassen wurde.
 * Ordner/ZIP behalten ihre Unterordner. Fortschritt und Ergebnis als Meldung, bei
 * Fehlern „Nochmal“ für genau die fehlgeschlagenen.
 */
export function useDirektAblegen() {
  const neuLaden = useNeuLaden();
  const [laeuft, setLaeuft] = useState(false);

  const los = async (auftrag: Ablage[], archiv: boolean, wohin: string) => {
    setLaeuft(true);
    const id = toast.loading(`${zahl(auftrag.length)} ${auftrag.length === 1 ? "Datei" : "Dateien"} → ${wohin} …`);
    const { ok, fehler, schief } = await ablegen(auftrag, {
      verkleinern: !archiv,
      gleichzeitig: 3,
      beiFortschritt: (fertig, gesamt) => toast.loading(`${zahl(fertig)} von ${zahl(gesamt)} → ${wohin} …`, { id }),
    });
    await neuLaden("dateien");
    setLaeuft(false);
    if (fehler.length) {
      toast.error(`${zahl(ok)} abgelegt, ${zahl(fehler.length)} nicht`, {
        id, duration: 30_000, description: fehler.slice(0, 3).join("\n") + (fehler.length > 3 ? "\n…" : ""),
        action: { label: "Nochmal", onClick: () => void los(schief, archiv, wohin) },
      });
    } else {
      toast.success(`${zahl(ok)} ${ok === 1 ? "Datei" : "Dateien"} bei ${wohin} abgelegt`, { id });
    }
  };

  const direktAblegen = async (quelle: Quelle, ziel: Ziel, wohin: string) => {
    if (!quelle.eintraege.length) {
      toast.error("Nichts zum Ablegen", { description: "Leerer Ordner oder ZIP?" });
      return;
    }
    const teile = quelle.ordnerBehalten
      ? quelle.eintraege.map((e) => {
        const t = e.pfad.split("/").filter(Boolean);
        return { name: t[t.length - 1] ?? e.pfad, ordner: t.length > 1 ? t.slice(0, -1).join(" / ") : null };
      })
      : pfadeAufteilen(quelle.eintraege.map((e) => e.pfad));
    const auftrag: Ablage[] = quelle.eintraege.map((e, i) => ({ name: teile[i].name, lesen: e.lesen, ordner: teile[i].ordner, ziel }));
    await los(auftrag, quelle.archiv, wohin);
  };

  return { direktAblegen, laeuft };
}
