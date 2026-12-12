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
 * Pruefzeile ueber die volle Breite mit ihrem Hinweis, Schnitt. Die Pruefzeile
 * steht in der Code-Tabelle des Druckers (`codePage`): druckt sie falsch, passt
 * die Tabelle nicht.
 *
 * Bildschirm und Papier zeigen dasselbe Blatt: `printerCheckSheet` liefert es
 * im Zeilenmodell des Beleg-Blatts, `printerCheckSheetBytes` druckt genau diese
 * Zeilen. Gemeinsamer Prueffall mit dem Dart-Zwilling:
 * `fixtures/expected/printer-check-sheet.{mm58,mm80}.hex` und `.lines.json`.
 */
import type { ReceiptSheet, SheetBlock } from './blatt.js';
import { CHARS_PER_PAPER_SIZE } from './grid.js';
import { labelText, messageText } from '../pos/texte.js';
import type { CodeTableId } from '../printing/code-tables.js';
import {
  createEscPosDocument,
  escPosBytes,
  escPosCut,
  escPosEmptyLines,
  escPosReset,
  escPosText,
  wrapText,
  type PosAlign,
  type PosPaperSize,
} from '../printing/escpos.js';

export interface PrinterCheckSheetInput {
  /** Die Pruefzahl, zweistellig (10 bis 99). */
  number: number;
  paperSize: PosPaperSize;
  /** Code-Tabelle des Druckers; `wpc1252` ist die Vorgabe des Pakets. */
  codePage: CodeTableId;
  /** Modell des Druckers, wenn bekannt; sonst entfaellt die Zeile. */
  model: string | null;
  /** Die Pruefzeile ueber die volle Breite (Einrichten am Computer mit Breitenwahl). */
  checkLine: boolean;
}

/** Die Pruefzeile: dieselben Zeichen wie die Vorlage des Zeichensatz-Testblatts, in der Tabelle des Druckers. */
const PRUEFZEILE = 'Ä Ö Ü ä ö ü ß €';

const MIN_ZAHL = 10;
const MAX_ZAHL = 99;

/** Ein Block mit der Ausrichtung, in der ihn der Drucker setzt. */
interface Eintrag {
  readonly block: SheetBlock & { readonly kind: 'line' };
  readonly align: PosAlign;
}

function eintraege(eingabe: PrinterCheckSheetInput): Eintrag[] {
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
  const mehrere = (text: string, align: PosAlign, bold = false): Eintrag[] => wrapText(text, breite).map((t) => zeile(t, align, bold));

  const liste: Eintrag[] = [
    ...mehrere(labelText('printer.check_title'), 'center', true),
    zeile('', 'left'),
    // Die ganze Zeile ist die Zelle der Zahl: doppelt breit und hoch, mittig.
    zeile(String(eingabe.number), 'center', true, breite),
    zeile('', 'left'),
    zeile(PRUEFZEILE, 'center'),
  ];
  const modell = eingabe.model?.trim() ?? '';
  if (modell !== '') liste.push(...mehrere(modell, 'center'));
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
  const doc = createEscPosDocument({ paperSize: input.paperSize, codeTable: input.codePage });
  escPosReset(doc);
  for (const { block, align } of eintraege(input)) {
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
 */
export function nextPrinterCheckNumber(previous: number | null, random: () => number = Math.random): number {
  const ausnahme = previous !== null && Number.isInteger(previous) && previous >= MIN_ZAHL && previous <= MAX_ZAHL ? previous : null;
  const anzahl = MAX_ZAHL - MIN_ZAHL + 1 - (ausnahme === null ? 0 : 1);
  const n = MIN_ZAHL + Math.min(anzahl - 1, Math.floor(random() * anzahl));
  return ausnahme !== null && n >= ausnahme ? n + 1 : n;
}
