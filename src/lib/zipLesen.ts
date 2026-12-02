import { inflateSync } from "fflate";

/**
 * ZIP lesen, ohne die ganze Datei in den Speicher zu holen: erst nur das
 * Inhaltsverzeichnis am Ende, dann je Eintrag genau seine Bytes (`File.slice`).
 * Ein Odoo-Export mit Fotos hat schnell mehrere hundert MB — `unzip()` auf
 * einmal würde den Browser (am Handy sofort) abstürzen lassen.
 * Kann ZIP64 (über 4 GB / 65.535 Einträge), „gespeichert“ und „deflate“.
 */
export type ZipEintrag = {
  /** Pfad im ZIP mit „/“, z. B. „Kunde Huber/PV 2023/Wechselrichter.jpg“ */
  pfad: string;
  groesse: number;
  /** Lässt sich nicht auspacken (Passwort, unbekanntes Packverfahren) — schon vor dem Einlesen bekannt */
  problem?: string;
  /** Inhalt erst bei Bedarf lesen */
  lesen: () => Promise<Uint8Array>;
};

const le16 = (d: DataView, o: number) => d.getUint16(o, true);
const le32 = (d: DataView, o: number) => d.getUint32(o, true);
const le64 = (d: DataView, o: number) => le32(d, o) + le32(d, o + 4) * 0x100000000;

async function bytes(datei: Blob, von: number, bis: number): Promise<Uint8Array> {
  return new Uint8Array(await datei.slice(von, bis).arrayBuffer());
}

/**
 * Alte ZIPs ohne UTF-8-Kennzeichen (Windows-Explorer, ältere Packer) schreiben
 * Namen in der DOS-Codepage — bei uns CP850 (Umlaute gleich wie CP437).
 * Browser kennen diese Codepage nicht (`TextDecoder("ibm437")` wirft).
 */
const CP850 =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0";

export function cp850(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += x < 0x80 ? String.fromCharCode(x) : CP850[x - 0x80];
  return s;
}

/** Namen: UTF-8, wenn das ZIP es sagt oder es gültiges UTF-8 ist; sonst DOS-Codepage */
function nameLesen(b: Uint8Array, utf8: boolean): string {
  if (!utf8) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return cp850(b); }
  }
  return new TextDecoder("utf-8").decode(b);
}

/** Systemdateien von Mac/Windows, die niemand im Kontakt sehen will */
export function istMuell(pfad: string): boolean {
  const teile = pfad.split("/");
  const name = teile[teile.length - 1];
  return teile.some((t) => t === "__MACOSX" || t.startsWith("._")) || /^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(name) || name === "";
}

export async function zipLesen(datei: Blob): Promise<ZipEintrag[]> {
  const n = datei.size;
  if (n < 22) throw new Error("Das ist keine ZIP-Datei.");
  // Ende des Inhaltsverzeichnisses: in den letzten 64 KB + 22 Byte suchen
  const schwanzVon = Math.max(0, n - 65557);
  const schwanz = await bytes(datei, schwanzVon, n);
  const sv = new DataView(schwanz.buffer);
  let eocd = -1;
  for (let i = schwanz.length - 22; i >= 0; i--) {
    if (le32(sv, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Das ist keine ZIP-Datei (oder sie ist unvollständig heruntergeladen).");
  let anzahl = le16(sv, eocd + 10);
  let cdGroesse = le32(sv, eocd + 12);
  let cdStart = le32(sv, eocd + 16);
  // ZIP64
  if (anzahl === 0xffff || cdGroesse === 0xffffffff || cdStart === 0xffffffff) {
    const loc = eocd - 20;
    if (loc >= 0 && le32(sv, loc) === 0x07064b50) {
      const z64 = le64(sv, loc + 8);
      const kopf = new DataView((await bytes(datei, z64, z64 + 56)).buffer);
      if (le32(kopf, 0) !== 0x06064b50) throw new Error("ZIP64-Verzeichnis nicht lesbar.");
      anzahl = le64(kopf, 32);
      cdGroesse = le64(kopf, 40);
      cdStart = le64(kopf, 48);
    }
  }
  const cd = await bytes(datei, cdStart, cdStart + cdGroesse);
  const v = new DataView(cd.buffer);
  const aus: ZipEintrag[] = [];
  let o = 0;
  for (let i = 0; i < anzahl && o + 46 <= cd.length; i++) {
    if (le32(v, o) !== 0x02014b50) throw new Error("ZIP-Verzeichnis beschädigt.");
    const flags = le16(v, o + 8);
    const methode = le16(v, o + 10);
    let komprimiert = le32(v, o + 20);
    let groesse = le32(v, o + 24);
    const nameLen = le16(v, o + 28);
    const extraLen = le16(v, o + 30);
    const kommLen = le16(v, o + 32);
    let lokal = le32(v, o + 42);
    const pfad = nameLesen(cd.subarray(o + 46, o + 46 + nameLen), (flags & 0x800) !== 0).replace(/\\/g, "/");
    // ZIP64-Zusatzfeld: nur die Werte, die im Kopf auf 0xffffffff stehen, in dieser Reihenfolge
    let e = o + 46 + nameLen;
    const extraEnde = e + extraLen;
    while (e + 4 <= extraEnde) {
      const id = le16(v, e);
      const len = le16(v, e + 2);
      if (id === 0x0001) {
        let p = e + 4;
        if (groesse === 0xffffffff) { groesse = le64(v, p); p += 8; }
        if (komprimiert === 0xffffffff) { komprimiert = le64(v, p); p += 8; }
        if (lokal === 0xffffffff) { lokal = le64(v, p); }
      }
      e += 4 + len;
    }
    o = extraEnde + kommLen;
    if (pfad.endsWith("/") || istMuell(pfad)) continue;
    const verschluesselt = (flags & 1) !== 0;
    const k = komprimiert, start = lokal;
    aus.push({
      pfad,
      groesse,
      problem: verschluesselt ? "verschlüsselt (Passwort-ZIP)"
        : methode !== 0 && methode !== 8 ? `Packverfahren ${methode === 9 ? "Deflate64" : methode} — bitte entpackt als Ordner wählen` : undefined,
      lesen: async () => {
        if (verschluesselt) throw new Error("verschlüsselt (Passwort-ZIP)");
        const kopf = new DataView((await bytes(datei, start, start + 30)).buffer);
        if (le32(kopf, 0) !== 0x04034b50) throw new Error("Eintrag beschädigt");
        const daten = start + 30 + le16(kopf, 26) + le16(kopf, 28);
        const roh = await bytes(datei, daten, daten + k);
        if (methode === 0) return roh;
        if (methode === 8 && k === 0) return new Uint8Array(0);
        if (methode === 8) return inflateSync(roh);
        throw new Error(`Packverfahren ${methode} wird nicht unterstützt`);
      },
    });
  }
  return aus;
}

/** Dateityp aus der Endung — ZIPs kennen keinen */
export function mimeAusName(name: string): string {
  const e = name.toLowerCase().split(".").pop() ?? "";
  const t: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", heif: "image/heif",
    pdf: "application/pdf", txt: "text/plain", csv: "text/csv",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    dwg: "application/acad", dxf: "application/dxf", eml: "message/rfc822", msg: "application/vnd.ms-outlook",
    mp4: "video/mp4", mov: "video/quicktime", zip: "application/zip",
    tif: "image/tiff", tiff: "image/tiff", bmp: "image/bmp", svg: "image/svg+xml",
    m4v: "video/x-m4v", avi: "video/x-msvideo", "3gp": "video/3gpp", webm: "video/webm",
    mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg",
    odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet",
    ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    rtf: "application/rtf", xml: "application/xml", json: "application/json", html: "text/html", htm: "text/html",
    "7z": "application/x-7z-compressed", rar: "application/vnd.rar",
  };
  return t[e] ?? "application/octet-stream";
}
