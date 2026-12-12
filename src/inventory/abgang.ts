/**
 * Ware ausbuchen lesen (seit 1.52.0): die Abgaenge eines Zeitraums mit der
 * Umsatzsteuer der Entnahmen (`listStockLosses`) und der Monatsbericht
 * (`getStockLossReport`) als Daten oder als Datei (PDF, CSV). Buchen und
 * Vorschau stehen bei den uebrigen Buchungen (`recordStockLoss`,
 * `previewStockLoss`).
 *
 * Werte (`…Cents`, die Quelle des Entnahmewerts) nur mit dem Recht `costs`
 * (Konto-Schalter `lagerApi.kosten`); der Monatsbericht nur mit ihm
 * (`inventory_api_not_enabled`).
 *
 * Der Bericht rechnet den ganzen Monat am Stueck (der Server bis zu 120 s).
 * Er hat darum ein eigenes Zeitlimit je Aufruf ([STOCK_LOSS_REPORT_TIMEOUT_MS],
 * mit `timeoutMs` setzbar) und geht ueber den Datei-oder-Daten-Weg
 * (`createFileOrDataTransport`): die Datei erkennt der Client an der Kopfzeile
 * `Content-Disposition`, Daten und Fehler kommen als Huelle.
 */

import type { InternerDateiOderDatenTransport, InternerTransport } from '../client/aufrufe.js';
import { abfrage, anfragefehler, seitenweise } from './endpunkte.js';
import { abgang, abgangsBericht, antwortfehler, liste, naechsterCursor } from './lesen.js';
import type {
  StockLoss,
  StockLossPage,
  StockLossQuery,
  StockLossReport,
  StockLossReportFile,
  StockLossReportFileOptions,
  StockLossReportOptions,
} from './typen.js';
import { STOCK_LOSS_REPORT_FILE_FORMATS, STOCK_LOSS_REPORT_TIMEOUT_MS, type StockLossReportFileFormat } from './vertrag.js';

/** Ein Wiener Monat `YYYY-MM`, wie der Server ihn annimmt. */
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Inhaltstyp der Datei, wenn die Antwort keinen nennt (der Server sendet ihn immer). */
const VORGABE_TYP: Record<StockLossReportFileFormat, string> = { pdf: 'application/pdf', csv: 'text/csv; charset=utf-8' };

/**
 * Abgaenge eines Zeitraums (hoechstens [STOCK_LOSS_PERIOD_MAX_DAYS] Tage,
 * prueft der Server), neueste zuerst. `from` und `to` sind Pflicht; ein `Date`
 * geht als ISO 8601 UTC hinaus.
 */
export async function listStockLosses(transport: InternerTransport, query: StockLossQuery): Promise<StockLossPage> {
  const name = 'listStockLosses';
  const p = abfrage(name, query);
  for (const feld of ['from', 'to'] as const) {
    const w = p[feld];
    if (typeof w !== 'string' || w.trim() === '') throw anfragefehler(name, `${feld} fehlt (Zeitpunkt ISO 8601 oder Date)`);
  }
  const daten = await transport(name, p);
  return { losses: liste(name, daten, 'losses', abgang), nextCursor: naechsterCursor(name, daten) };
}

/** Alle Abgaenge des Zeitraums, Seite fuer Seite ueber `nextCursor`. */
export function iterateStockLosses(transport: InternerTransport, query: StockLossQuery): AsyncGenerator<StockLoss, void, undefined> {
  const { cursor, ...rest } = query ?? ({} as StockLossQuery);
  return seitenweise('listStockLosses', cursor, async (c) => {
    const s = await listStockLosses(transport, { ...rest, cursor: c } as StockLossQuery);
    return { eintraege: s.losses, nextCursor: s.nextCursor };
  });
}

/** Monat und Zeitlimit des Berichts; was ohne Netz sicher falsch ist, geht nicht hinaus. */
function berichtAngaben(options: StockLossReportOptions | null | undefined): { month: string; timeoutMs: number } {
  const name = 'getStockLossReport';
  if (options === null || typeof options !== 'object') throw anfragefehler(name, 'Angaben fehlen ({ month })');
  const { month, timeoutMs = STOCK_LOSS_REPORT_TIMEOUT_MS } = options;
  if (typeof month !== 'string' || !MONAT.test(month)) throw anfragefehler(name, 'month muss ein Monat JJJJ-MM sein');
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw anfragefehler(name, 'timeoutMs muss eine positive Zahl sein');
  }
  return { month, timeoutMs };
}

/**
 * Der Monatsbericht der Abgaenge als Daten (`getStockLossReport`, Format
 * json): Voranmeldung, Einzelliste, Geschenke je Empfaenger, Personal,
 * Summe zum Lagerwert, nachtraegliche Aenderungen, Hinweise. Gesendet wird nur
 * der Monat.
 */
export async function getStockLossReport(transport: InternerDateiOderDatenTransport, options: StockLossReportOptions): Promise<StockLossReport> {
  const name = 'getStockLossReport';
  const { month, timeoutMs } = berichtAngaben(options);
  const ergebnis = await transport(name, { month }, { timeoutMs });
  if ('file' in ergebnis) throw antwortfehler(name, 'Antwort ist eine Datei statt des Berichts als Daten');
  return abgangsBericht(name, ergebnis.data);
}

/**
 * Der Monatsbericht als Datei (`getStockLossReport` mit `format: 'pdf'` oder
 * `'csv'`), die Bytes unveraendert: die CSV beginnt mit BOM (Excel erkennt so
 * UTF-8). Name und Inhaltstyp aus der Antwort.
 */
export async function downloadStockLossReport(
  transport: InternerDateiOderDatenTransport,
  options: StockLossReportFileOptions,
): Promise<StockLossReportFile> {
  const name = 'getStockLossReport';
  const { month, timeoutMs } = berichtAngaben(options);
  const format = options.format;
  if (!(STOCK_LOSS_REPORT_FILE_FORMATS as readonly unknown[]).includes(format)) {
    throw anfragefehler(name, 'format muss pdf oder csv sein (den Bericht als Daten liefert getStockLossReport)');
  }
  const ergebnis = await transport(name, { month, format }, { timeoutMs });
  if (!('file' in ergebnis)) throw antwortfehler(name, 'Antwort enthaelt keine Datei');
  return {
    format,
    bytes: ergebnis.file.bytes,
    fileName: ergebnis.file.fileName ?? `stock-losses-${month}.${format}`,
    contentType: ergebnis.file.contentType ?? VORGABE_TYP[format],
  };
}
