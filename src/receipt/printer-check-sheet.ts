/**
 * Der Pruefbon zum Verbinden eines Druckers.
 *
 * Findet die Kasse im Netz einen Bondrucker und der Chef drueckt „Verbinden“,
 * druckt sie auf genau diesem Drucker einen Pruefbon mit einer zufaelligen
 * zweistelligen Zahl, doppelt hoch und doppelt breit. Der Chef tippt die Zahl
 * am Bildschirm ein; erst dann gilt der Drucker als verbunden. Kommt kein Bon
 * oder steht eine andere Zahl darauf, aendert sich nichts an den Einstellungen.
 *
 * Reihenfolge: Ueberschrift, Leerzeile, Zahl (zentriert, doppelt gross, fett),
 * Leerzeile, Pruefzeile mit den Umlauten, Modell (wenn bekannt), auf Wunsch die
 * Pruefzeile ueber die volle Breite mit ihrem Hinweis, Schnitt.
 *
 * Nur die Pruefzeile steht in der Code-Tabelle des Druckers (`codePage`):
 * druckt sie falsch, passt die Tabelle nicht. Ueberschrift, Hinweis und Modell
 * gehen als ASCII hinaus, je Zeichen ein Byte: alle drei gehen vorher durch
 * `escPosPrintableText(text, 'replacement')` („Kasseneck - Drucker verbinden“,
 * „waehlen“), das Modell wird danach ganz auf ASCII gefaltet (jedes Zeichen
 * ueber 0x7E wird `?`). So bleibt der Bon auch auf einem Drucker mit anderer
 * echter Tabelle lesbar, und npm und Dart brechen dieselben Zeilen um. Am
 * Bildschirm der Kasse bleibt der Katalogtext unveraendert.
 *
 * Bildschirm und Papier zeigen dasselbe Blatt: `printerCheckSheet` liefert es
 * im Zeilenmodell des Beleg-Blatts, `printerCheckSheetBytes` druckt genau diese
 * Zeilen. Gemeinsamer Prueffall mit dem Dart-Zwilling:
 * `fixtures/expected/printer-check-sheet.{mm80,mm58,mm58-umbruch,mm58-pc437}.hex`
 * und `.lines.json`.
 */
import type { ReceiptSheet, SheetBlock } from './blatt.js';
import { CHARS_PER_PAPER_SIZE } from './grid.js';
import { labelText, messageText } from '../pos/texte.js';
import { CODE_TABLES, type CodeTableId } from '../printing/code-tables.js';
import { escPosPrintableText } from '../printing/printable.js';
import {
  createEscPosDocument,
  escPosBytes,
  escPosCut,
  escPosEmptyLines,
  escPosReset,
  escPosText,
  wrapText,
  type PosAlign,
  type PosCodeTable,
  type PosPaperSize,
} from '../printing/escpos.js';

export interface PrinterCheckSheetInput {
  /** Die Pruefzahl, eine ganze Zahl von 10 bis 99; alles andere wirft `RangeError`. */
  number: number;
  paperSize: PosPaperSize;
  /**
   * Code-Tabelle des Druckers, Pflicht und ohne Vorgabe. Genommen wird eine
   * Tabelle des Katalogs (`CodeTableId`) oder ein Name der Kassen, und zwar
   * ausdruecklich abgebildet:
   * - `'CP1252'` -> `wpc1252`, `'CP437'` -> `pc437`: so stehen sie in der
   *   Geraete-Einstellung `codePage` (`PosCodePage`) und im Druckerkatalog;
   * - `PosCodeTable` (die Web-Kasse aus `bonZeichensatz`) nach derselben
   *   Bedeutung: die beiden alten Namen wie oben, eine Tabelle des Katalogs
   *   bleibt sie selbst.
   * Alles andere wirft `RangeError`, auch `'cp1252'`/`'cp437'` klein; nie
   * still `wpc1252`. Darum nicht ueber `codeTableFromSetting` gehen: die nimmt
   * nur die kleinen Namen und macht aus `'CP437'` `wpc1252`.
   */
  codePage: PosCodeTable;
  /**
   * Modell des Druckers, wenn bekannt; sonst (oder leer) entfaellt die Zeile.
   * Steuerzeichen (0x00-0x1F, 0x7F) werden Leerzeichen, nie Befehle an den
   * Drucker; dann druckbar (`replacement`) und ganz ASCII (jedes Zeichen
   * ueber 0x7E wird `?`, „Café“ -> „Caf?“), gedruckt werden hoechstens 64
   * Zeichen.
   */
  model: string | null;
  /** Die Pruefzeile ueber die volle Breite (Einrichten am Computer mit Breitenwahl). */
  checkLine: boolean;
}

/** Die Pruefzeile: dieselben Zeichen wie die Vorlage des Zeichensatz-Testblatts, in der Tabelle des Druckers. */
const PRUEFZEILE = 'Ä Ö Ü ä ö ü ß €';

const MIN_ZAHL = 10;
const MAX_ZAHL = 99;

/** Hoechstens so viele Zeichen des Modells kommen auf den Bon, gezaehlt nach dem Druckbarmachen. */
const MODELL_MAX = 64;

/** Die Zahl muss zweistellig und ganz sein: sie wird abgetippt und verglichen. */
function pruefeZahl(number: number): void {
  if (!Number.isInteger(number) || number < MIN_ZAHL || number > MAX_ZAHL) {
    throw new RangeError(`Die Pruefzahl muss eine ganze Zahl von ${MIN_ZAHL} bis ${MAX_ZAHL} sein: ${String(number)}`);
  }
}

/** Die Tabelle des Druckers aus `codePage` (siehe `PrinterCheckSheetInput.codePage`). */
function tabelleDesDruckers(codePage: PosCodeTable): CodeTableId {
  if (codePage === 'CP1252') return 'wpc1252';
  if (codePage === 'CP437') return 'pc437';
  const tabelle = CODE_TABLES.find((t) => t.id === codePage);
  if (tabelle === undefined) throw new RangeError(`Unbekannte Code-Tabelle fuer den Pruefbon: ${String(codePage)}`);
  return tabelle.id;
}

/** Nur Leerzeichen an den Raendern weg (nicht `trim()`: npm und Dart sollen gleich kuerzen). */
const ohneRandLeerzeichen = (text: string): string => text.replace(/^ +| +$/g, '');

/** Ueberschrift, Hinweis und Modell: ohne Zeichen, die nur einzelne Tabellen kennen. */
const druckbar = (text: string): string => escPosPrintableText(text, 'replacement');

/**
 * Das Modell, wie es auf den Bon kommt: Steuerzeichen werden Leerzeichen
 * (ein `ESC p` im Namen oeffnete sonst die Lade), dann druckbar, dann ganz
 * ASCII (was danach noch ueber 0x7E liegt, etwa „é“, wird `?`: sonst stuende
 * es je Tabelle als anderes Byte da), zuletzt hoechstens 64 Zeichen.
 */
function modellZeile(model: string | null): string {
  if (model === null) return '';
  const ascii = druckbar(model.replace(/[\x00-\x1f\x7f]/g, ' ')).replace(/[^\x00-\x7e]/gu, '?');
  return ohneRandLeerzeichen(ohneRandLeerzeichen(ascii).slice(0, MODELL_MAX));
}

/** Ein Block mit der Ausrichtung, in der ihn der Drucker setzt. */
interface Eintrag {
  readonly block: SheetBlock & { readonly kind: 'line' };
  readonly align: PosAlign;
}

function eintraege(eingabe: PrinterCheckSheetInput): Eintrag[] {
  pruefeZahl(eingabe.number);
  tabelleDesDruckers(eingabe.codePage);
  const breite = CHARS_PER_PAPER_SIZE[eingabe.paperSize];
  if (breite === undefined) throw new Error(`Unbekannte Papierbreite: ${String(eingabe.paperSize)}`);
  const zeile = (text: string, align: PosAlign, bold = false, doubleSizeLead?: number): Eintrag => {
    const rest = Math.max(0, breite - text.length);
    const links = align === 'center' ? Math.floor(rest / 2) : 0;
    const gefuellt = ' '.repeat(links) + text + ' '.repeat(rest - links);
    return {
      block: { kind: 'line', text: gefuellt, bold, blank: text === '', ...(doubleSizeLead === undefined ? {} : { doubleSizeLead }) },
      align,
    };
  };
  // Erst druckbar machen, dann umbrechen: der Umbruch zaehlt dann die Zeichen, die auch gedruckt werden.
  const umbrochen = (text: string, align: PosAlign, bold = false): Eintrag[] => wrapText(text, breite).map((t) => zeile(t, align, bold));
  const mehrere = (text: string, align: PosAlign, bold = false): Eintrag[] => umbrochen(druckbar(text), align, bold);

  const liste: Eintrag[] = [
    ...mehrere(labelText('printer.check_title'), 'center', true),
    zeile('', 'left'),
    // Die ganze Zeile ist die Zelle der Zahl: doppelt breit und hoch, mittig.
    zeile(String(eingabe.number), 'center', true, breite),
    zeile('', 'left'),
    zeile(PRUEFZEILE, 'center'),
  ];
  const modell = modellZeile(eingabe.model ?? null);
  if (modell !== '') liste.push(...umbrochen(modell, 'center'));
  if (eingabe.checkLine) {
    liste.push(zeile(`|${'-'.repeat(breite - 2)}|`, 'left'));
    liste.push(...mehrere(messageText('print.test_ruler_hint'), 'center'));
  }
  return liste;
}

/** Der Pruefbon im Zeilenmodell des Beleg-Blatts -- dieselben Zeilen wie am Papier. */
export function printerCheckSheet(input: PrinterCheckSheetInput): ReceiptSheet {
  return { charsPerLine: CHARS_PER_PAPER_SIZE[input.paperSize], blocks: eintraege(input).map((e) => e.block) };
}

/**
 * Der Pruefbon als ESC/POS-Bytes: Reset mit der Code-Tabelle des Druckers, die
 * Zeilen des Blatts (die Zahl mit `GS ! 0x11` doppelt breit und hoch, fett,
 * mittig), voller Schnitt.
 */
export function printerCheckSheetBytes(input: PrinterCheckSheetInput): Uint8Array {
  const zeilen = eintraege(input);
  const doc = createEscPosDocument({ paperSize: input.paperSize, codeTable: tabelleDesDruckers(input.codePage) });
  escPosReset(doc);
  for (const { block, align } of zeilen) {
    if (block.blank) {
      escPosEmptyLines(doc, 1);
      continue;
    }
    const gross = block.doubleSizeLead !== undefined;
    escPosText(doc, block.text.trim(), {
      styles: { align, bold: block.bold, ...(gross ? { width: 2 as const, height: 2 as const } : {}) },
    });
  }
  escPosCut(doc, 'full');
  return escPosBytes(doc);
}

/**
 * Die naechste Pruefzahl: gleichverteilt von 10 bis 99, nie die vom vorigen
 * Versuch (sonst taeuscht ein alter Bon im Schacht). Ist `previous` keine Zahl
 * von 10 bis 99, wird nichts ausgenommen.
 *
 * `random` liefert Werte in [0, 1); Werte darunter oder darueber werden auf
 * diesen Bereich geklemmt (unter 0 die kleinste, ab 1 die groesste Zahl), ein
 * nicht endlicher Wert (`NaN`, `Infinity`) wirft `RangeError`.
 */
export function nextPrinterCheckNumber(previous: number | null, random: () => number = Math.random): number {
  const ausnahme = previous !== null && Number.isInteger(previous) && previous >= MIN_ZAHL && previous <= MAX_ZAHL ? previous : null;
  const anzahl = MAX_ZAHL - MIN_ZAHL + 1 - (ausnahme === null ? 0 : 1);
  const wert = random();
  if (!Number.isFinite(wert)) throw new RangeError(`random muss eine endliche Zahl liefern: ${String(wert)}`);
  const n = MIN_ZAHL + Math.min(anzahl - 1, Math.floor(Math.min(Math.max(wert, 0), 1) * anzahl));
  return ausnahme !== null && n >= ausnahme ? n + 1 : n;
}
