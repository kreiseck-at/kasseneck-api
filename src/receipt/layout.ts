import { VatRate, VoucherAction, VoucherType } from '../enums/index.js';
import {
  receiptCompanyTaxInfo,
  receiptItemTotalCents,
  isDepositItem,
  isDepositReturnItem,
  isDiscountItem,
  isForeignTaxItem,
  isInvoicePaymentItem,
  isTipItem,
  receiptSubSumCents,
  receiptSumCents,
  receiptValueVoucherSign,
  voucherIsValid,
  isExternalVoucher,
  type InvoicePaymentRef,
  type InvoicePaymentTaxNote,
  type Receipt,
  type ReceiptCompany,
  type ReceiptItem,
  type ReceiptPayment,
  type RegistrationInfo,
  type Voucher,
} from '../models/index.js';
import { centsJeSatz, ganzeCent, rabattwirkung, steuerSchluessel, type SteuerSchluessel } from '../models/rabattgutschein.js';
import { parseServerTimeStamp, toViennaWallClock } from '../vienna-time.js';
import { KasseneckValidationError } from '../client/errors.js';
import type { PosPaperSize } from '../printing/escpos.js';
import { addOnDisplayOrder, istGueltigerZusatz } from '../pos/zusaetze.js';
import { foreignTaxNotices } from './foreign-tax-notices.js';
import {
  belegtyp,
  nacherfassungTeile,
  receiptSignatureFailed,
  signaturausfallVermerk,
  stornoVermerk,
  testkasseVermerk,
  testsignaturVermerk,
  trainingVermerk,
  type ReceiptNote,
} from './vermerke.js';

export { receiptSignatureFailed };

/**
 * Beleg-Layout — der Bauplan eines Kasseneck-Belegs als reines Datenmodell.
 *
 * Aufbau und Reihenfolge stammen aus dem Flutter-Vorbild
 * `kasseneck_api/lib/models/print_paper.dart` (`setKeckReceipt`). Der
 * Unterschied: dort entstehen unmittelbar Druckerbytes, hier entsteht **eine
 * Folge von Zeilen**. Wer sie zeichnet, entscheidet der Aufrufer — der
 * React-Adapter (`@kreiseck/kasseneck-api/react`) fuer den Bildschirm,
 * [escPosLayoutBytes] (`./layout-escpos.js`) fuer den Bondrucker, ein
 * PDF-Erzeuger im Backend. Damit steht die Reihenfolge der Belegangaben genau
 * einmal da und nicht je Ausgabeweg erneut.
 *
 * Kein Framework, keine Druckerabhaengigkeit, keine Bildverarbeitung: das
 * Modell laeuft unveraendert im Browser und in Node.
 *
 * **Der Text im Modell ist echter Text.** Ein Euro-Zeichen ist hier ein „€",
 * kein „EUR". Bondrucker koennen es nicht darstellen; die Ersetzung sitzt
 * deshalb an genau einer Stelle in der ESC/POS-Bruecke und nicht hier — sonst
 * stuende auch auf dem Bildschirm „EUR".
 *
 * Bewusst **nicht** enthalten: Firmenlogo und Rasterbilder (brauchen
 * Bildverarbeitung, die im Browser anders aussieht als in Node), PDF-Erzeugung
 * und Druckeransteuerung.
 *
 * Die anbieterspezifischen Kartenzahlungsbloecke sind dagegen **alle**
 * enthalten (Hobex, GP Tom, SumUp, myPOS, Stripe). Bis 0.8.0 trug das Modell
 * nur den Hobex-Block, weil die Browser-Kasse nur das HPS-Terminal selbst
 * bedient und die uebrigen Anbieter „in ihren eigenen Apps drucken". Das
 * Argument gilt fuer die Frage, wer das TERMINAL bedient — nicht dafuer, was
 * auf dem BELEGDOKUMENT steht. Aus der einen Regel wurde die andere, und
 * derselbe Beleg trug im PDF weniger als auf dem Bon.
 */

// ------------------------------------------------------------------- Typen

/** Ausrichtung einer Zeile bzw. einer Spalte. */
export type LayoutAlign = 'left' | 'center' | 'right';

/** Eine Spalte einer Spaltenzeile; `width` ist ein Zwoelftel-Anteil (1..12). */
export interface LayoutColumn {
  text: string;
  width: number;
  align: LayoutAlign;
}

/** Eine Textzeile ueber die volle Breite. */
export interface LayoutTextLine {
  kind: 'text';
  text: string;
  align: LayoutAlign;
  bold: boolean;
  /** Doppelt breit und doppelt hoch, mittig (Nummer am Kuechenbon); nie auf einem Beleg. Steht nur im Bauplan, wenn `true`. */
  large?: boolean;
}

/** Eine Zeile aus mehreren Spalten; die Breiten ergeben zusammen 12. */
export interface LayoutColumnsLine {
  kind: 'columns';
  columns: LayoutColumn[];
  /**
   * Die ganze Zeile fett (z. B. „Bleibt in der Kassenlade“ auf dem Z-Bon).
   * Fehlt es, ist die Zeile normal; im Bauplan steht es nur, wenn `true`.
   */
  bold?: boolean;
}

/** Eine durchgehende Trennlinie aus [char]. */
export interface LayoutRuleLine {
  kind: 'rule';
  char: string;
}

/** Leerraum von [lines] Zeilen. */
export interface LayoutSpaceLine {
  kind: 'space';
  lines: number;
}

/** Der maschinenlesbare RKSV-Code. [data] ist die Nutzlast, unveraendert. */
export interface LayoutQrLine {
  kind: 'qr';
  data: string;
}

/**
 * Hervorgehobene Zeile (Belegart, Testhinweise): fett, zentriert, vom
 * Zeichner sichtbar abgesetzt (Rahmen, invers oder Groesse). Der Text ist
 * bereits fertig (RKSV § 11 Abs. 3: Trainings- und Stornobuchungen sind
 * ausdruecklich als solche zu bezeichnen).
 */
export interface LayoutBannerLine {
  kind: 'banner';
  text: string;
  /**
   * `warning` fuer Testkasse/Testsignatur (kein gueltiger Beleg), sonst
   * `receipt_type` (Belegart). Werte wie am `/v3`-Draht (Katalog `LAYOUT_TON`).
   */
  tone: LayoutBannerTone;
}

/** Ton einer hervorgehobenen Zeile, wie am `/v3`-Draht. */
export type LayoutBannerTone = 'receipt_type' | 'warning';

export type LayoutLine = LayoutTextLine | LayoutColumnsLine | LayoutRuleLine | LayoutSpaceLine | LayoutQrLine | LayoutBannerLine;

/**
 * Version des Layout-Regelwerks. Alte Belege werden mit ihrer gespeicherten
 * Version gesetzt.
 * - 1: Nullbeleg reduziert mit Summenzeile „Betrag: 0,00 €“.
 * - 2: Nullbeleg als Pruefbeleg mit Block „Prüfangaben“ (Barumsatz, Signatur,
 *   Signaturkarte, Zertifizierungsdienst, Registrierdaten); reduziert nur,
 *   wenn alle Betraege wirklich 0 sind. Vollbelege unveraendert.
 */
export type LayoutRuleset = 1 | 2;
export const CURRENT_LAYOUT_RULESET: LayoutRuleset = 2;

/** Der fertige Bauplan eines Belegs. */
export interface ReceiptLayout {
  lines: LayoutLine[];
  /** Papierbreite, nach der die Spaltenbreiten gewaehlt wurden. */
  paperSize: PosPaperSize;
  /** Regelwerk, nach dem gesetzt wurde. */
  ruleset: LayoutRuleset;
}

export interface BuildReceiptLayoutOptions {
  /**
   * Papierbreite; sie bestimmt — wie im Vorbild — allein die Spaltenbreiten
   * der USt-Tabelle. Vorgabe `mm58`.
   */
  paperSize?: PosPaperSize;
  /** Layout-Regelwerk (Vorgabe: aktuelles). Unbekannt -> Fehler, nie stumm anders setzen. */
  ruleset?: LayoutRuleset;
  /**
   * Beleg einer Testumgebung: Rahmen „TESTKASSE — kein gültiger Beleg“ oben
   * und unten. Aus einer Antwort: `ReceiptWithCompany.testCashregister`.
   */
  testCashregister?: boolean;
  /**
   * Produktionskonto hat mit einer Test-Signatureinheit signiert: Rahmen
   * „TESTSIGNATUR — kein gültiger Beleg“. Der Aufrufer entscheidet (er kennt
   * das Konto); [receiptSignatureIsTest] sagt nur, OB die Signatur eine
   * Testsignatur ist. Aus einer Antwort: `ReceiptWithCompany.testSignature`.
   */
  testSignature?: boolean;
  /**
   * Registrierdaten fuer den Block „Prüfangaben“ (nur Nullbelege, Regelwerk 2).
   * Kennt sie nur das Backend (FinanzOnline-Registrierung der Signaturkarte
   * und der Kasse); fehlen sie, entfallen die Zeilen. Datum als „YYYY-MM-DD“
   * oder ISO-Zeitstempel (Wiener Kalendertag). Aus einer Antwort:
   * `ReceiptWithCompany.registrationInfo`.
   */
  registrationInfo?: RegistrationInfo | null;
}

/** Die Optionen von [buildReceiptLayout]; jede andere wird abgewiesen. */
const LAYOUT_OPTIONEN: ReadonlySet<string> = new Set(['paperSize', 'ruleset', 'testCashregister', 'testSignature', 'registrationInfo']);

/** Namen bis 0.x -> Namen seit 1.0 (fuer eine Meldung, die den Weg nennt). */
const LAYOUT_OPTIONEN_ALT: Readonly<Record<string, string>> = {
  testKasse: 'testCashregister',
  testSignatur: 'testSignature',
  pruefangaben: 'registrationInfo',
  regelwerk: 'ruleset',
};

/**
 * Weist unbekannte Optionen ab. Eine alte deutsche Option (`testKasse`) darf
 * nie still verschwinden: der Rahmen „TESTKASSE — kein gültiger Beleg“ fehlte
 * sonst auf einem Testbeleg, und der saehe aus wie ein gueltiger. Das gilt
 * auch fuer Aufrufer ohne Typpruefung (JavaScript).
 */
function pruefeLayoutOptionen(options: BuildReceiptLayoutOptions): void {
  for (const name of Object.keys(options)) {
    if (LAYOUT_OPTIONEN.has(name)) continue;
    const neu = LAYOUT_OPTIONEN_ALT[name];
    throw new KasseneckValidationError(
      'buildReceiptLayout',
      neu !== undefined ? `Option "${name}" heisst seit 1.0 "${neu}"` : `Unbekannte Option "${name}"`,
      'request',
    );
  }
}

// -------------------------------------------------------------- Formatierung

/**
 * Cent-Betrag als Anzeigetext: `1234` -> `"12,34"`. Die **einzige** Stelle, an
 * der aus Cent eine Zeichenkette wird. Geld ist ganzzahlig; nur eine Menge mit
 * Nachkommastellen (0,5 x 0,35) ergibt einen Bruchteil, gerundet wie am signierten
 * Beleg: halbe Cent weg von der Null.
 */
export function formatCents(cents: number): string {
  return (ganzeCent(cents) / 100).toFixed(2).replace('.', ',');
}

/**
 * Belegzeit als `DD.MM.YYYY HH:mm:ss` in **Wiener** Zeit — Zwilling von
 * `KasseneckReceipt.readableTime`. Der Server liefert seine Zeitstempel
 * uneinheitlich; gedeutet wird deshalb ueber `parseServerTimeStamp` und nie
 * ueber `new Date(text)` (siehe ../vienna-time.ts).
 *
 * Ist der Zeitstempel unlesbar, wirft die Deutung ein gewoehnliches `Error`.
 * Das ist ein Antwortproblem und gehoert in die Fehler-Union dieses Pakets —
 * sonst faellt ein Aufrufer, der nach den Waechtern verzweigt, aus allen
 * heraus (dieselbe Umwandlung wie in client/receipts.ts bei
 * getFirstReceiptDate).
 */
function belegZeit(timeStamp: string): string {
  let t;
  try {
    t = toViennaWallClock(parseServerTimeStamp(timeStamp));
  } catch {
    // Der Zeitstempel selbst wandert NICHT in die Meldung: er kommt aus einer
    // fremden Antwort, und was dort steht, ist nicht unsere Zusage.
    throw new KasseneckValidationError('buildReceiptLayout', 'Beleg enthaelt keinen lesbaren Zeitstempel', 'response');
  }
  const zwei = (n: number): string => String(n).padStart(2, '0');
  return `${zwei(t.day)}.${zwei(t.month)}.${t.year} ${zwei(t.hour)}:${zwei(t.minute)}:${zwei(t.second)}`;
}

/**
 * Zahlungsart als Anzeigetext. Drei Faelle, und alle drei kommen vor:
 * bekannter Eintrag (Beschriftung), unbekannter Schluessel (roh — besser als
 * ein Beleg, der sich nicht anzeigen laesst), und **gar keiner**: Start- und
 * Nullbelege tragen keine Zahlungsart, das Backend sendet dann `null`. Da
 * `typeof null === 'object'` ist, ergab das beim Lesen von `.label` einen
 * nackten TypeError.
 */
/**
 * Die anbieterspezifischen Kartenzahlungsbloecke.
 *
 * WARUM DIESE BLOECKE HIER STEHEN
 *
 * Bis 0.8.0 trug dieses Modell nur den Hobex-Block, mit der Begruendung, die
 * uebrigen Anbieter druckten "in ihren eigenen Apps". Das Argument gilt fuer
 * die Frage, wer das TERMINAL bedient -- nicht dafuer, was auf dem
 * BELEGDOKUMENT steht. Aus der einen Regel wurde die andere, und damit
 * verschwanden vier Bloecke: Wer denselben Beleg als PDF oeffnete, sah "nur
 * Kartenzahlung", waehrend der Bon daneben Marke, letzte Ziffern, Betrag und
 * Referenz auswies. Vorher (backend `generateReceiptPdf`) hatte das PDF alle
 * sieben Anbieter.
 *
 * Gebaut werden die Zeilen deshalb hier, an genau EINER Stelle. Wer sie
 * anderswo noch einmal baut, oeffnet die Drift wieder.
 *
 * Vorbild ist `print_paper.dart` im Dart-Paket (`_gpTom`, `_hobexHps`,
 * `_sumup`, `_mypos`, `_stripe`); die Fixtures unter `fixtures/receipts/karte-*`
 * halten je Anbieter eine Zeile-fuer-Zeile-Probe fest.
 */

/** Ein Feld aus `cardPaymentData` als Text; fehlend/null wird leer. */
function kartenFeld(daten: Record<string, unknown>, schluessel: string): string {
  const v = daten[schluessel];
  return v == null ? '' : String(v);
}

/** Nicht-leere Teile mit Mittelpunkt verbinden. */
function verbunden(teile: string[]): string {
  return teile.filter(Boolean).join(' · ');
}

/**
 * Kartenzahlungsblock fuer Hobex (HPS am Geraet wie Cloud-API): die Felder
 * kommen aus `cardPaymentData` in der Form von [hobexReceiptToCardPaymentData]
 * (models/hobex-receipt.ts) — Datum, TID, Genehmigungsnummer, Karte, PAN,
 * Antwortcode. Bei CVM "1" verlangt die Karte eine Unterschrift; dafuer
 * bekommt der Bon eine Linie. Der PAN haengt beim HPS das Ablaufdatum mit
 * Unterstrich an ("…0021_2912") — gedruckt wird nur die maskierte Nummer.
 */
function hobexBlock(daten: Record<string, unknown>): LayoutLine[] {
  const feld = (k: string) => kartenFeld(daten, k);
  const zeilen: LayoutLine[] = [textZeile('Hobex Beleg', 'center', true)];
  const inhalt = [
    feld('date'),
    verbunden([feld('tid') && `TID ${feld('tid')}`, feld('no') && `Nr. ${feld('no')}`]),
    verbunden([feld('type'), feld('cardBrand')]),
    feld('cardNumber').split('_')[0] ?? '',
    feld('responseCode') && `RC ${feld('responseCode')}`,
  ];
  for (const zeile of inhalt) {
    if (zeile) zeilen.push(textZeile(zeile, 'center'));
  }
  if (feld('cvm') === '1') zeilen.push(...unterschriftsfeld());
  return zeilen;
}

/** Zwei Leerzeilen, Linie, Wort -- das Unterschriftsfeld auf dem Bon. */
function unterschriftsfeld(): LayoutLine[] {
  return [
    { kind: 'space', lines: 2 },
    textZeile('------------------', 'center'),
    textZeile('Unterschrift', 'center'),
  ];
}

/**
 * GP-Tom-`transactionType`: das Plugin-`toMap` schreibt den Schluessel mit
 * Tippfehler (`transacitonType`), aeltere Daten tragen ihn gar nicht. Beide
 * Schreibweisen werden gelesen -- ein Beleg von damals soll nicht anders
 * aussehen als einer von heute.
 */
function gpTomVorgangsart(daten: Record<string, unknown>): string {
  switch (daten.transactionType ?? daten.transacitonType) {
    case 1: return 'Sale';
    case 2: return 'Void';
    case 3: return 'Refund';
    case 4: return 'Close Batch';
    default: return '';
  }
}

/** GP-Tom-Betrag: ganze Zahl = Cent, sonst schon ein Eurobetrag. */
function gpTomBetrag(wert: unknown): string {
  if (typeof wert !== 'number') return '-';
  return Number.isInteger(wert) ? formatCents(wert) : wert.toFixed(2).replace('.', ',');
}

function gpTomBlock(daten: Record<string, unknown>): LayoutLine[] {
  const feld = (k: string) => kartenFeld(daten, k);
  const art = gpTomVorgangsart(daten);
  const zeilen: LayoutLine[] = [textZeile('GP Tom Beleg', 'center', true)];
  const inhalt = [
    `Batch: ${feld('batchNumber')}`,
    `Receipt: ${feld('externalTransactionID')}`,
    `TID: ${feld('terminalID')}`,
    feld('emvAid'),
    (daten.emvAppLable != null || daten.cardDataEntry != null)
      ? `${feld('emvAppLable')} ${feld('cardDataEntry')}`.trim() : '',
    feld('cardNumber'),
    `${art ? `${art} ` : ''}Amount ${feld('currencyCode')} ${gpTomBetrag(daten.amount)}`,
    daten.pinOk === true ? 'PIN OK' : 'PIN NOT OK',
    `Authorization Code ${feld('approvedCode')}`,
    `Sequence Number: ${feld('sequenceNumber')}`,
  ];
  for (const zeile of inhalt) {
    if (zeile) zeilen.push(textZeile(zeile, 'center'));
  }
  return zeilen;
}

/**
 * SumUp liefert `amount` in Euro (SDK-Antwort, so am Beleg gespeichert: 25, 14.09).
 * Auch eine ganze Zahl ist Euro, nie Cent. Zeichenkette mit Punkt wird gelesen,
 * alles andere ergibt einen Strich.
 */
function sumupBetrag(roh: unknown): string {
  const zahl = typeof roh === 'number' ? roh
    : (typeof roh === 'string' && /^-?\d+(\.\d+)?$/.test(roh.trim()) ? Number(roh.trim()) : NaN);
  return Number.isFinite(zahl) ? zahl.toFixed(2).replace('.', ',') : '-';
}

function sumupBlock(daten: Record<string, unknown>): LayoutLine[] {
  const feld = (k: string) => kartenFeld(daten, k);
  const betrag = sumupBetrag(daten.amount);
  if (daten.channel === 'cloud') {
    // Der Cloud-Weg (SumUp Solo) kennt nicht jeden Wert: was fehlt, entfaellt als Zeile, ein "n/a" waere falsch.
    // Ohne Transaktionscode und ohne Kartenziffern (Handbeleg einer ungeklaerten Zahlung, Rueckbuchungszeile am
    // Storno) gibt es nichts, was ein Kartenbeleg zeigen koennte: dann steht gar kein SumUp-Block da.
    if (feld('transactionCode') === '' && feld('cardLastDigits') === '') return [];
    const zeilen: LayoutLine[] = [textZeile('Sumup Beleg', 'center', true)];
    if (feld('cardType')) zeilen.push(paarZeile('Kartentyp:', feld('cardType')));
    if (feld('cardLastDigits')) zeilen.push(paarZeile('Kartennummer:', `**** **** **** ${feld('cardLastDigits')}`));
    if (feld('paymentType')) zeilen.push(paarZeile('Zahlungstyp:', feld('paymentType')));
    if (betrag !== '-') zeilen.push(paarZeile('Gesamtbetrag:', `${betrag} ${feld('currency')}`.trim()));
    if (feld('transactionCode')) zeilen.push(paarZeile('Transaktionscode:', feld('transactionCode')));
    if (feld('entryMode')) zeilen.push(paarZeile('Modus:', feld('entryMode').toUpperCase()));
    return zeilen;
  }
  return [
    textZeile('Sumup Beleg', 'center', true),
    paarZeile('Kartentyp:', feld('cardType') || 'n/a'),
    paarZeile('Kartennummer:', `**** **** **** ${feld('cardLastDigits')}`),
    paarZeile('Zahlungstyp:', feld('paymentType') || 'n/a'),
    paarZeile('Gesamtbetrag:', `${betrag} ${feld('currency')}`.trim()),
    paarZeile('Transaktionscode:', feld('transactionCode') || '-'),
    paarZeile('Modus:', feld('entryMode').toUpperCase()),
  ];
}

/**
 * myPOS liefert den Zeitpunkt als `YYMMDDhhmmss` ohne Trenner. Ein Wert, der
 * nicht so aussieht, wird UNVERAENDERT durchgereicht statt zerschnitten: eine
 * halb geratene Uhrzeit auf einem Beleg ist schlimmer als ein roher Wert.
 */
function myposZeitpunkt(wert: string): string {
  const t = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(wert);
  if (!t) return wert;
  return `${t[3]}.${t[2]}.20${t[1]} ${t[4]}:${t[5]}:${t[6]}`;
}

function myposBlock(daten: Record<string, unknown>): LayoutLine[] {
  const feld = (k: string) => kartenFeld(daten, k);
  const zeilen: LayoutLine[] = [
    textZeile('MyPos Beleg', 'center', true),
    paarZeile('TERMINAL ID:', feld('TID') || '-'),
    paarZeile('DATUM:', myposZeitpunkt(feld('date_time'))),
  ];
  if (feld('application_name')) zeilen.push(textZeile(feld('application_name'), 'center', true));
  zeilen.push(paarZeile('KARTE:', feld('pan') || '-'));
  if (daten.signature_required === true) zeilen.push(...unterschriftsfeld());
  zeilen.push(paarZeile('STAN:', feld('STAN') ? feld('STAN').padStart(6, '0') : '-'));
  zeilen.push(paarZeile('AUTH. CODE:', feld('authorization_code') || '-'));
  zeilen.push(paarZeile('RRN:', feld('reference_number') || '-'));
  zeilen.push(paarZeile('AID:', feld('AID') || '-'));
  return zeilen;
}

const STRIPE_KARTENART: Record<string, string> = {
  debit: 'Debitkarte',
  credit: 'Kreditkarte',
  prepaid: 'Prepaid-Karte',
};

const STRIPE_WALLET: Record<string, string> = {
  apple_pay: 'Apple Pay',
  google_pay: 'Google Pay',
};

/** EPS-Bank-Slug (`bank_austria`) -> Anzeigename (`Bank Austria`). */
function stripeEpsBank(slug: string): string {
  return slug.split('_').filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
}

function stripeMarkenZeile(daten: Record<string, unknown>): string {
  const teile: string[] = [];
  if (daten.cardBrand != null) teile.push(String(daten.cardBrand));
  const art = STRIPE_KARTENART[String(daten.cardFunding)];
  if (art) teile.push(art);
  let zeile = teile.join(' ');
  if (daten.wallet != null) {
    const wallet = STRIPE_WALLET[String(daten.wallet)] ?? String(daten.wallet);
    zeile = zeile ? `${zeile} (${wallet})` : `(${wallet})`;
  }
  return zeile;
}

/**
 * Stripe-Zahlzeitpunkt: Sekunden seit Epoche, gedruckt in **Wiener** Zeit.
 * Ueber `toViennaWallClock`, nicht ueber die lokale Zeitzone -- ein Beleg
 * traegt Ortszeit des Betriebs, nicht die des Geraets, das ihn oeffnet.
 */
function stripeZeitpunkt(sekunden: number): string {
  const t = toViennaWallClock(new Date(sekunden * 1000));
  const zwei = (n: number): string => String(n).padStart(2, '0');
  return `${zwei(t.day)}.${zwei(t.month)}.${t.year} ${zwei(t.hour)}:${zwei(t.minute)}`;
}

/** Zwilling von `stripeReceiptLines` (print_paper.dart). */
export function stripeReceiptLines(daten: Record<string, unknown>, cardPaymentId: string | null): string[] {
  const zeilen: string[] = [];
  const art = daten.paymentMethodType == null ? null : String(daten.paymentMethodType);

  if (art === 'card') {
    const marke = stripeMarkenZeile(daten);
    if (marke) zeilen.push(marke);
    if (daten.cardLastDigits != null) zeilen.push(`**** **** **** ${daten.cardLastDigits}`);
    if (daten.threeDSecure === 'authenticated') zeilen.push('3-D Secure: ja');
  } else if (art === 'eps') {
    if (daten.epsBank != null) zeilen.push(`EPS - ${stripeEpsBank(String(daten.epsBank))}`);
  } else if (art != null) {
    zeilen.push(art.toUpperCase());
  }

  if (typeof daten.amount === 'number' && Number.isInteger(daten.amount)) {
    const waehrung = daten.currency == null ? 'EUR' : String(daten.currency).toUpperCase();
    zeilen.push(`Gesamtbetrag ${formatCents(daten.amount)} ${waehrung}`);
  }
  if (typeof daten.paidAt === 'number' && Number.isInteger(daten.paidAt)) {
    zeilen.push(`Bezahlt: ${stripeZeitpunkt(daten.paidAt)}`);
  }
  if (daten.statementDescriptor != null) zeilen.push(`Abrechnung: ${daten.statementDescriptor}`);
  if (cardPaymentId != null) zeilen.push(`Referenz: ${cardPaymentId}`);
  return zeilen;
}

function stripeBlock(daten: Record<string, unknown>, cardPaymentId: string | null): LayoutLine[] {
  const zeilen: LayoutLine[] = [textZeile('Online-Zahlung (Stripe)', 'center', true)];
  for (const zeile of stripeReceiptLines(daten, cardPaymentId)) {
    zeilen.push(textZeile(zeile, 'center'));
  }
  return zeilen;
}

/**
 * Der Kartenzahlungsblock eines Anbieters -- fuer JEDEN Anbieter, den das
 * Backend kennt. Ein unbekannter Anbieter bekommt keinen Block, still und
 * ohne Fehler: ein Beleg muss sich immer zeigen lassen.
 */
function anbieterBlock(provider: unknown, daten: Record<string, unknown>, id: string | null): LayoutLine[] {
  const zeilen = ((): LayoutLine[] => {
    switch (provider) {
      case 'hobexHps':
      case 'hobexCloudApi':
        return hobexBlock(daten);
      case 'gpTomAndroid':
      case 'gpTomIos':
        return gpTomBlock(daten);
      case 'sumup':
        return sumupBlock(daten);
      case 'myposPro':
        return myposBlock(daten);
      case 'stripe':
        return stripeBlock(daten, id);
      default:
        return [];
    }
  })();
  if (zeilen.length === 0) return [];
  // Eine Leerzeile hinter JEDEM Block, nicht nur hinter manchen. Das Vorbild
  // ist hier uneinheitlich (nur `_sumup` setzt am Ende ein `addFeed()`), was
  // den Abstand zur Fusszeile vom Anbieter abhaengig machte. Die Leerzeile
  // gehoert aber zum Blatt, nicht zum Terminal.
  return [...zeilen, { kind: 'space', lines: 1 }];
}

/**
 * Die Kartenzahlungsbloecke des Belegs. Mit Zahlungsliste (`payments`) je
 * Zahlung mit Anbieter und Terminaldaten ein Block, in Zahlungsreihenfolge --
 * zwei Karten desselben Anbieters ergeben zwei Bloecke; die alten
 * Einzelfelder zaehlen dann nicht. Bei mehreren Zahlungen steht vor jedem
 * Block, nicht fett und zentriert, die Nummer der Zahlung aus der
 * Aufschluesselung („2. Kartenzahlung") -- so ist jeder Block seiner Zeile
 * zuzuordnen. Ohne (oder mit leerer) Liste der bisherige Weg ueber
 * `creditCardProvider`/`cardPaymentData`/`cardPaymentId` -- ebenso bei
 * hoechstens einer Zahlung ohne `providerData`, wenn die Altfelder gesetzt sind.
 */
function kartenblock(receipt: Receipt): LayoutLine[] {
  const zahlungen = receipt.payments;
  // Eine einzelne Zahlung ohne Terminaldaten neben gesetzten Altfeldern
  // (creditCardProvider + cardPaymentData): der bisherige Block, wie ohne Liste.
  const altfelderTragen = zahlungen != null && zahlungen.length <= 1
    && zahlungen.every((z) => z.providerData == null)
    && receipt.creditCardProvider != null && receipt.cardPaymentData != null;
  if (zahlungen != null && zahlungen.length > 0 && !altfelderTragen) {
    const zeilen: LayoutLine[] = [];
    zahlungen.forEach((zahlung, i) => {
      if (zahlung.provider == null || zahlung.providerData == null) return;
      const block = anbieterBlock(zahlung.provider, zahlung.providerData, zahlung.providerPaymentId ?? null);
      if (block.length === 0) return;
      if (zahlungen.length > 1) zeilen.push(textZeile(zahlungNummerText(zahlung, i), 'center'));
      zeilen.push(...block);
    });
    return zeilen;
  }
  const daten = receipt.cardPaymentData;
  if (daten == null) return [];
  return anbieterBlock(receipt.creditCardProvider, daten, receipt.cardPaymentId ?? null);
}

function zahlungsartText(wert: Receipt['paymentMethod'] | ReceiptPayment['method']): string {
  if (wert != null && typeof wert === 'object') {
    return wert.label;
  }
  return typeof wert === 'string' ? wert : '';
}

/** Barzahlarten -- Zwilling von `BAR_ZAHLARTEN` (functions/gemeinsam/tip-core.js). */
const BAR_ZAHLARTEN: readonly string[] = ['cash', 'uberCash', 'boltCash'];

function zahlartSchluessel(wert: ReceiptPayment['method']): string {
  if (wert != null && typeof wert === 'object') return wert.value;
  return typeof wert === 'string' ? wert : '';
}

/**
 * Nummerierter Text einer Zahlung („1. Kartenzahlung", „3. Barzahlung") --
 * in der Aufschluesselung und ueber ihrem Kartenblock dieselbe Nummer, in
 * Zahlungsreihenfolge ab 1.
 */
function zahlungNummerText(zahlung: ReceiptPayment, index: number): string {
  return `${index + 1}. ${zahlungsartText(zahlung.method)}`;
}

/** „davon Trinkgeld" eingerueckt unter einer Zahlung, die Trinkgeld traegt. */
function zahlungTrinkgeldZeilen(zahlung: ReceiptPayment): LayoutLine[] {
  if (typeof zahlung.tipCents !== 'number' || zahlung.tipCents <= 0) return [];
  return [paarZeile('  davon Trinkgeld', `${formatCents(zahlung.tipCents)} €`, 8, 4)];
}

/**
 * Gegeben/Rueckgeld unter einer Barzahlung mit `tenderedCents`. Fehlt
 * `changeCents` (der Server rechnet es sonst selbst), ergibt es sich aus
 * gegeben minus Betrag.
 */
function barZeilen(zahlung: ReceiptPayment): LayoutLine[] {
  if (!BAR_ZAHLARTEN.includes(zahlartSchluessel(zahlung.method)) || typeof zahlung.tenderedCents !== 'number') return [];
  const rueckgeld = typeof zahlung.changeCents === 'number' ? zahlung.changeCents : zahlung.tenderedCents - zahlung.amountCents;
  return [
    paarZeile('  Gegeben:', `${formatCents(zahlung.tenderedCents)} €`, 8, 4),
    paarZeile('  Rückgeld:', `${formatCents(rueckgeld)} €`, 8, 4),
  ];
}

/**
 * Die Zahlungszeilen unter „Gesamt:".
 *
 * - Ohne Zahlungsliste: „Zahlungsart: <Label>" aus `paymentMethod`, wie immer.
 * - Genau eine Zahlung: dieselbe Zeile, Label aus der Zahlung.
 * - Mehrere Zahlungen (auch zwei Karten, die `paymentMethod: creditCard`
 *   ergeben -- entschieden wird an der Laenge, nie an `mixed`): „Zahlungsarten:"
 *   und je Zahlung eine nummerierte Zeile mit Betrag, ohne Anbieter (der
 *   steht im Kartenblock mit derselben Nummer). Breite 8:4 -- auf 58 mm
 *   bleiben der Betragsspalte elf Zeichen, genug fuer „-9999,99 €".
 *
 * Unter jeder Zahlung in dieser Reihenfolge: „davon Trinkgeld" (bei
 * `tipCents`), dann bei einer Barzahlung mit gegebenem Betrag „Gegeben:" und
 * „Rückgeld:" -- alles, was zu einer Zahlung gehoert, zwei Zeichen eingerueckt,
 * die Zahlung selbst buendig.
 */
function zahlungsZeilen(receipt: Receipt): LayoutLine[] {
  const zahlungen = receipt.payments;
  // Reiner Leergutbeleg: die negative Barzahlung ist eine Auszahlung an den Kunden.
  if (istReinerLeergutBeleg(receipt)) {
    const bar = zahlungen != null && zahlungen.length > 0
      ? zahlungen.filter((z) => BAR_ZAHLARTEN.includes(zahlartSchluessel(z.method)) && z.amountCents < 0)
      : [];
    if (zahlungen == null || zahlungen.length === 0) {
      if (BAR_ZAHLARTEN.includes(zahlartSchluessel(receipt.paymentMethod as ReceiptPayment['method'])) && receiptSumCents(receipt) < 0) {
        return [paarZeile(LEERGUT_AUSZAHLUNG, `${formatCents(receiptSumCents(receipt))} €`, 8, 4)];
      }
    } else if (bar.length === zahlungen.length) {
      return bar.map((z) => paarZeile(LEERGUT_AUSZAHLUNG, `${formatCents(z.amountCents)} €`, 8, 4));
    }
  }
  // Trägt der Beleg eine Gutschein-Zahlungszeile, entfällt, was 0 Cent kostet
  // (§ 132a Abs. 3 BAO: die Zahlungsart ist kein Pflichtinhalt, der Betrag bleibt).
  const mitGutschein = receipt.vouchers.some((v) => v.action === VoucherAction.redeem && v.type !== VoucherType.promo);
  if (zahlungen == null || zahlungen.length === 0) {
    if (mitGutschein && receiptSumCents(receipt) === 0) return [];
    return [paarZeile('Zahlungsart:', zahlungsartText(receipt.paymentMethod))];
  }
  if (zahlungen.length === 1) {
    const zahlung = zahlungen[0]!;
    if (mitGutschein && zahlung.amountCents === 0) return [];
    return [paarZeile('Zahlungsart:', zahlungsartText(zahlung.method)), ...zahlungTrinkgeldZeilen(zahlung), ...barZeilen(zahlung)];
  }
  // Mehrere Zahlungen: mit Gutschein entfallen die mit 0 Cent (Nummer bleibt die des Kartenblocks).
  const alle = zahlungen.map((zahlung, i) => ({ zahlung, i }));
  const liste = mitGutschein ? alle.filter(({ zahlung }) => zahlung.amountCents !== 0) : alle;
  if (liste.length === 0) return [];
  const zeilen: LayoutLine[] = [textZeile('Zahlungsarten:')];
  for (const { zahlung, i } of liste) {
    zeilen.push(paarZeile(zahlungNummerText(zahlung, i), `${formatCents(zahlung.amountCents)} €`, 8, 4));
    zeilen.push(...zahlungTrinkgeldZeilen(zahlung));
    zeilen.push(...barZeilen(zahlung));
  }
  return zeilen;
}

/** Eintrag einer Rueckgabe als Gutschein: nur am Storno-Beleg, Mehrzweck (`value`), `redeem` mit `fromReturn`. */
function istRueckgabeGutschein(voucher: Voucher): boolean {
  return voucher.fromReturn === true && voucher.action === VoucherAction.redeem && voucher.type === VoucherType.value;
}

/**
 * Zahlwege einer Rueckgabe als Gutschein, je mit Betrag (8:4): zuerst jeder neue Gutschein
 * „Gutschein ····-XXXX“ | „-24,90 €“, dann jede Zahlung ausser 0 Cent (Mitarbeiter-Trinkgeld bar zurueck)
 * „Barzahlung“ | „-2,00 €“.
 */
function rueckgabeZahlungsZeilen(receipt: Receipt, rueckgaben: Voucher[]): LayoutLine[] {
  const zeilen: LayoutLine[] = rueckgaben.map((v) => {
    const endung = gutscheinEndung(v);
    return paarZeile(endung != null ? `Gutschein ····-${endung}` : 'Gutschein', `${formatCents(-(v.valueCents ?? 0))} €`, 8, 4);
  });
  for (const zahlung of receipt.payments ?? []) {
    if (zahlung.amountCents === 0) continue;
    zeilen.push(paarZeile(zahlungsartText(zahlung.method), `${formatCents(zahlung.amountCents)} €`, 8, 4));
  }
  return zeilen;
}

// -------------------------------------------------------- Kleinunternehmer

/**
 * Hinweis auf die Steuerbefreiung, den ein Kleinunternehmerbeleg tragen muss —
 * ohne ihn stuende in der USt-Tabelle „D 0 %" ohne jede Begruendung, und ab
 * 400 € greift § 11 UStG voll.
 *
 * Wortlaut **woertlich** aus dem Backend (`INVOICE_TAX_NOTE.smallBusiness` in
 * functions/index.js), damit auf Beleg und Rechnung derselbe Satz steht. Er
 * traegt einen Gedankenstrich (U+2013), kein Bindestrich; der Bondrucker
 * bekommt ihn ueber die Ersetzung der ESC/POS-Bruecke.
 *
 * Weder `print_paper.dart` noch das Beleg-PDF des Backends drucken den Hinweis
 * heute — hier liegt das Kennzeichen vor, also steht er hier.
 *
 * Der **Name** ist englisch wie die uebrige Oberflaeche (`DEFAULT_BASE_URL`,
 * `formatCents`, `buildReceiptLayout`); der **Wortlaut** ist selbstverstaendlich
 * deutsch — er steht so auf oesterreichischen Belegen.
 */
export const SMALL_BUSINESS_NOTICE = 'Umsatzsteuerbefreit – Kleinunternehmer gemäß § 6 Abs. 1 Z 27 UStG.';

// ------------------------------------------------------------------ Signatur

// Ob der Beleg ohne Signatureinheit ausgestellt wurde (`receiptSignatureFailed`), steht bei den
// Vermerken (vermerke.ts): der Vermerk „Sicherheitseinrichtung ausgefallen“ haengt daran.

/**
 * Traegt der Beleg eine **Test**-Signatur? Erkannt am ZDA-Kennzeichen `AT100`
 * im maschinenlesbaren Code (`_R1-AT100_...`) — der Testpfad der Testumgebungen.
 * Ob das ein Problem ist, weiss nur der Aufrufer (Testkonto: normal;
 * Produktionskonto: „TESTSIGNATUR“-Warnung).
 */
export function receiptSignatureIsTest(receipt: Pick<Receipt, 'qr'>): boolean {
  return /^_R1-AT100_/.test(receipt.qr ?? '');
}

// ------------------------------------------------------------- Steuersaetze

type SatzAngabe = Pick<ReceiptItem, 'vat' | 'vatCountry' | 'kind' | 'recipient'>;

interface Steuersatz {
  rate: number;
  /** RKSV-Kategoriebuchstabe (A/B/C/D/E/G) — `?`, wenn der Satz unbekannt ist. Mit Auslandszeile Land und Satz („DE 19%“). */
  category: string;
  /** Nur am Beleg mit Auslandszeile: Breiten von Text, Satz und Betrag; der Satz bekommt dort seine eigene Spalte. */
  spalten?: readonly [number, number, number];
  /** Nur am Beleg mit Auslandszeile: Trinkgeld des Personals. Es ist in keinem Land Umsatz, darum steht kein Land am Satz. */
  ohneLand?: true;
}

/**
 * Steuersatz einer Position. Ein roher Zahlenwert bedeutet: die Nutzlast
 * fuehrt einen Satz, den dieses Paket noch nicht kennt (siehe
 * models/receipt-item.ts). Der Beleg ist dann bereits ausgestellt und
 * signiert — er muss sich anzeigen lassen, also erhaelt der Satz seine Zahl
 * und einen Platzhalter als Kategorie.
 */
function steuersatz(vat: VatRate | number): Steuersatz {
  if (typeof vat === 'number') {
    return { rate: vat, category: '?' };
  }
  return { rate: vat.rate, category: vat.category };
}

/**
 * Beleg mit Auslandszeile: an jedem Satz steht das Land, auch am oesterreichischen. Ein Kategoriebuchstabe waere falsch,
 * er gehoert zu den oesterreichischen Saetzen (E ist der Sondersatz, nicht die 19 % in Deutschland). Auf 58 mm braucht die
 * Satzspalte sieben Zeichen („CH 8,1%“) und der Betrag elf; ein langer Name fliesst darunter weiter.
 * Trinkgeld des Personals ist kein Umsatz des Betriebs: dort steht nur „0%“, „AT 0%“ laese sich wie in Oesterreich versteuert.
 */
function satzMitLand(item: SatzAngabe, paperSize: PosPaperSize): Steuersatz {
  const { rate } = steuersatz(item.vat);
  const ohneLand = item.kind === 'tip' && item.recipient?.owner !== true;
  const land = ohneLand ? '' : `${item.vatCountry ?? 'AT'} `;
  return {
    rate, category: `${land}${formatVatRate(rate)}%`, spalten: paperSize === 'mm80' ? [7, 2, 3] : [5, 3, 4], ...(ohneLand ? { ohneLand } : {}),
  };
}

/** `20` -> `"20"`, `4.9` -> `"4,9"` (wie im Vorbild). */
function formatVatRate(rate: number): string {
  return String(rate).replace('.', ',');
}

interface Steuergruppe {
  satz: Steuersatz;
  bruttoCents: number;
}

/**
 * Netto in ganzen Cent aus einem Brutto-Betrag.
 *
 * Gerundet wird **von der Null weg** — nicht mit `Math.round`, das `.5` immer
 * Richtung +unendlich schiebt. Sonst spiegelt ein Stornobeleg seinen
 * Originalbeleg nicht: 99 Cent zu 20 % liegen mit 82,5 Cent Netto genau auf der
 * Rundungsgrenze, der Beleg zeigte „0,83 / 0,16", der Storno aber
 * „-0,82 / -0,17" — Beleg und Storno heben sich in der Netto- und
 * MwSt-Spalte nicht auf. Bei 20 % trifft das jeden sechsten Cent-Betrag.
 * (Dieselbe Regel gilt in printing/escpos.ts und in Darts `toStringAsFixed`.)
 */
function nettoAusBrutto(bruttoCents: number, rate: number): number {
  const betrag = Math.round((Math.abs(bruttoCents) * 100) / (100 + rate));
  return bruttoCents < 0 ? -betrag : betrag;
}

// -------------------------------------------------------------- Gutscheine

/**
 * Belegtext eines Gutscheins — Zwilling von `KeckVoucher.receiptText`:
 * Gutscheinart, Wert und Name, wobei ein Name, der die Gutscheinart schon
 * nennt, allein stehen bleibt.
 */
function gutscheinText(voucher: Voucher): string {
  // Fremdgutschein: die Nummer des fremden Systems voll, ohne Gutscheinart (die steht beim Verkauf in der Position).
  const fremd = fremdZeile(voucher);
  if (fremd != null) return fremd;
  let text = '';
  if (voucher.type === VoucherType.value) {
    text += 'Wertgutschein';
  } else if (voucher.type === VoucherType.promo) {
    text += 'Aktionsgutschein';
  }
  const name = voucher.name;
  // Alte Belege nennen den Aktionsgutschein noch „Promotionsgutschein": auch dieser Name steht allein.
  if (name != null && (name.toLowerCase().includes(text.toLowerCase())
    || (voucher.type === VoucherType.promo && name.toLowerCase().includes('promotionsgutschein')))) {
    return name;
  }
  // Der Betrag steht in derselben Zeile rechts in der Betragsspalte — ihn
  // auch ins Label zu schreiben war doppelt und brach auf 58 mm haesslich
  // um ("Wertgutschein 3 €" + Folgezeile "€"). Statt dessen der Code: er
  // identifiziert den Gutschein (Mehrzweck: der Kunde will wissen, WELCHER
  // eingeloest wurde).
  if (voucher.code != null && voucher.code !== '') {
    text += ` ${codeKurz(voucher)}`;
  }
  if (name != null && name.length > 0) {
    text += ` - ${name}`;
  }
  return text;
}

/*
 * Gutscheine der neuen Form (Spec 2026-10-14, „Bon und Beleg“). Der Dart-
 * Zwilling uebernimmt Texte und Spaltenbreiten (Zwoelftel) genau so:
 *
 *   Verkauf Einzweck/Leistung  Positionszeile 7:5 „1  x <Name> <Code>“ | „50,00 A“
 *   Verkauf Mehrzweck          dieselbe Zeile (Position im 0-%-Topf oder, vor dem
 *                              Stichtag, aus dem Eintrag) + Text „  USt bei Einlösung“
 *   Einloesung Einzweck/       8:4 „Gutschein ····-9DWT“ | „-30,50 A“, nach der letzten
 *   Leistung                   Zeile dieses Gutscheins Text „  Einzweck, versteuert mit
 *                              Beleg K1-ID-4711“ (bzw. „Leistung, …“, „…, befreit
 *                              verkauft (Kleinunternehmer)“, 47 Zeichen: passt auf
 *                              80 mm) und 8:4 „  Rest am Gutschein“ | „19,50 €“ bzw.
 *                              „2 Stück“
 *   Einloesung Mehrzweck       nach „Zwischensumme“ 8:4 „Gutschein ····-9DWT“ |
 *                              „-17,50 €“ und „  Rest am Gutschein“ | „32,50 €“
 *   Auszahlung                 8:4 „Auszahlung Gutschein ····-9DWT“ | „-12,00 D“,
 *                              Text „  Grund: <Grund>“
 *   Aktion                     Rabattzeile wie bisher (Aktionsgutschein)
 *
 *   Fremdgutschein            wie der eigene, nur mit „Gutschein Nr. <Nummer>“ statt der
 *   (`source: 'external'`)     Maske: Verkauf „Gutschein Nr. W-77 (Mehrzweckgutschein)“ bzw.
 *                              „(Einzweckgutschein 20 %)“ (Name der Position vom Server),
 *                              Einloesung Einzweck 8:4 „Gutschein Nr. FG-1234“ | „-20,00 A“ und
 *                              Text „  Einzweck, versteuert mit FG-1234-V“ (nur mit
 *                              `taxedWith`), Mehrzweck nach „Zwischensumme“ „Gutschein Nr.
 *                              W-77“ | „-3,00 €“, Auszahlung „Auszahlung Gutschein Nr. …“;
 *                              nie „Rest am Gutschein“ (den Saldo kennt nur das fremde System)
 *
 * Vermerke sind Textzeilen mit zwei fuehrenden Leerzeichen; das Raster bricht
 * sie mit demselben Einzug um (grid.ts, haengender Einzug), auf 58 mm etwa
 * „  Einzweck, versteuert mit“ / „  Beleg K1-ID-4711“.
 *
 * Die Zusatzzeilen kommen nur aus dem Eintrag: ein Beleg ohne Eintrag (aeltere
 * Belege, bei denen der Code schon an der Position steht) zeigt seine
 * Positionen wie jede andere Position. Ein Betrag zaehlt immer genau einmal:
 * Positionen in der Steuertabelle, Eintraege mit `zeroRateBucket` nie.
 */

/** Steht der Betrag des Eintrags als Position am Beleg (Einzweck, Leistung, 0-%-Topf)? */
function gutscheinStehtAlsPosition(voucher: Voucher): boolean {
  return voucher.type === VoucherType.single_purpose || voucher.type === VoucherType.service || voucher.zeroRateBucket === true;
}

/** Mehrzweckgutschein mit Code (Altart `value`, vom Server als `multi_purpose` gekennzeichnet). */
function istMehrzweckMitCode(voucher: Voucher): boolean {
  return voucher.type === VoucherType.value && voucher.voucherType === VoucherType.multi_purpose;
}

/**
 * Code fuer die Belegzeile: immer die kurze Maske `····-XXXX` aus dem Code-Ende
 * (auch wenn ein alter Beleg die lange `····-····-XXXX` im Eintrag traegt),
 * ohne den Platzhalter `no-code`, den der Server Alt-Eintraegen ohne Code
 * setzt (index.js checkVouchersIsValid). Leer, wenn es keinen gibt.
 */
function gutscheinCodeZusatz(voucher: Voucher): string {
  return typeof voucher.code === 'string' && voucher.code !== '' && voucher.code !== 'no-code' ? ` ${codeKurz(voucher)}` : '';
}

/**
 * Maskierte Codes (`····-····-XXXX` alt, `····-XXXX` neu) drucken immer kurz;
 * ein Alt-Code ohne Maske (z. B. `GS-1`) bleibt, wie er ist.
 */
function codeKurz(voucher: Voucher): string {
  const code = voucher.code ?? '';
  const endung = gutscheinEndung(voucher);
  return code.includes('····') && endung != null ? `····-${endung}` : code;
}

/** Die vier letzten Zeichen des Codes (`codeSuffix`, sonst aus der Maske), oder null. */
function gutscheinEndung(voucher: Voucher): string | null {
  if (typeof voucher.codeSuffix === 'string' && voucher.codeSuffix !== '') return voucher.codeSuffix;
  return typeof voucher.code === 'string' && voucher.code.length >= 4 && voucher.code !== 'no-code' ? voucher.code.slice(-4) : null;
}

const MEHRZWECK_UST_TEXT = '  USt bei Einlösung';

/** Zeile eines Fremdgutscheins `Gutschein Nr. <Nummer>`; null bei einem eigenen Gutschein oder ohne Nummer. */
function fremdZeile(voucher: Voucher): string | null {
  return isExternalVoucher(voucher) && typeof voucher.number === 'string' && voucher.number !== '' ? `Gutschein Nr. ${voucher.number}` : null;
}

/** Ein gelesener Eintrag mit Wert: beim Fremdgutschein ganze positive Cent, sonst wie [voucherIsValid]. */
function eintragGueltig(voucher: Voucher): boolean {
  if (!isExternalVoucher(voucher)) return voucherIsValid(voucher);
  return Number.isSafeInteger(voucher.valueCents) && (voucher.valueCents as number) > 0;
}

interface GutscheinPosition {
  voucher: Voucher;
  /** Letzte Position dieses Gutscheins (darunter stehen Vermerk und Rest). */
  letzte: boolean;
}

/**
 * Welche Gutscheinposition (`voucher`/`voucher_float`) gehoert zu welchem
 * Eintrag? Jede Position hoechstens einem Eintrag, Eintraege in ihrer
 * Reihenfolge (der Server haengt die Positionen in derselben Reihenfolge an).
 * Verkauf: erste freie Position der Art mit demselben Betrag und ohne Code im
 * Namen (wie die Zuordnung des Servers). Einloesung: freie Positionen
 * mit genau dem Namen `Gutschein ····-<Endung>`, Auszahlung: `Auszahlung
 * Gutschein ····-<Endung>` (gutschein-beleg.plane) -- der Reihe nach, bis
 * ihr Betrag den des Eintrags erreicht (ein Kleinunternehmer-Einzweck oder
 * eine Leistung ueber mehrere Saetze hat je Satz eine Position; zwei
 * Gutscheine mit derselben Endung teilen sich so nie eine Position). Ohne
 * Betrag am Eintrag genau eine Position.
 */
function gutscheinPositionen(receipt: Receipt): Map<number, GutscheinPosition> {
  const zuordnung = new Map<number, GutscheinPosition>();
  const istGutscheinzeile = (it: ReceiptItem): boolean => it.kind === 'voucher' || it.kind === 'voucher_float';
  for (const voucher of receipt.vouchers) {
    if (!gutscheinStehtAlsPosition(voucher)) continue;
    if (voucher.action === VoucherAction.sell) {
      const art = voucher.zeroRateBucket === true ? 'voucher_float' : 'voucher';
      const cents = Number.isInteger(voucher.amountCents) ? Math.abs(voucher.amountCents!) : Math.abs(voucher.valueCents ?? 0);
      const i = receipt.items.findIndex((it, k) => !zuordnung.has(k) && it.kind === art
        && Math.abs(receiptItemTotalCents(it)) === cents && !it.name.includes('····'));
      if (i >= 0) zuordnung.set(i, { voucher, letzte: true });
      continue;
    }
    const fremd = fremdZeile(voucher);
    const endung = gutscheinEndung(voucher);
    if ((fremd == null && endung == null) || (voucher.action !== VoucherAction.redeem && voucher.action !== VoucherAction.payout)) continue;
    const name = `${voucher.action === VoucherAction.payout ? 'Auszahlung ' : ''}${fremd ?? `Gutschein ····-${endung}`}`;
    const ziel = Number.isInteger(voucher.amountCents) ? Math.abs(voucher.amountCents!) : Math.abs(voucher.valueCents ?? 0);
    const genommen: number[] = [];
    let summe = 0;
    receipt.items.forEach((it, k) => {
      if (zuordnung.has(k) || !istGutscheinzeile(it) || it.name !== name) return;
      if (genommen.length > 0 && (ziel <= 0 || summe >= ziel)) return;
      genommen.push(k);
      summe += Math.abs(receiptItemTotalCents(it));
    });
    genommen.forEach((k, n) => zuordnung.set(k, { voucher, letzte: n === genommen.length - 1 }));
  }
  return zuordnung;
}

/**
 * Zeilen einer Gutscheinposition mit ihrem Eintrag. Verkauf als gewoehnliche
 * Positionszeile mit dem Code des Eintrags; Einloesung und Auszahlung ohne
 * Menge in der Breite der Rabattzeilen (8:4), damit „Gutschein ····-9DWT“ auch
 * auf 58 mm in einer Zeile steht.
 */
function gutscheinPositionsZeilen(item: ReceiptItem, satz: Steuersatz, zu: GutscheinPosition): LayoutLine[] {
  const v = zu.voucher;
  if (v.action === VoucherAction.sell) {
    const zeilen: LayoutLine[] = [positionsZeile({ ...item, name: `${item.name}${gutscheinCodeZusatz(v)}` }, satz)];
    if (v.type === VoucherType.value) zeilen.push(textZeile(MEHRZWECK_UST_TEXT));
    return zeilen;
  }
  const zeilen: LayoutLine[] = [satzZeile(item.name, receiptItemTotalCents(item), satz, [8, 4])];
  if (!zu.letzte) return zeilen;
  if (v.action === VoucherAction.payout) {
    const grund = typeof v.reason === 'string' ? v.reason.trim() : '';
    if (grund !== '') zeilen.push(textZeile(`  Grund: ${grund}`));
    return zeilen;
  }
  const art = v.type === VoucherType.service ? 'Leistung' : 'Einzweck';
  if (isExternalVoucher(v)) {
    // Fremdgutschein: Vermerk nur mit `taxedWith` (Beleg im fremden System, wie gesendet), kein Rest.
    if (typeof v.taxedWith === 'string' && v.taxedWith !== '') zeilen.push(textZeile(`  ${art}, versteuert mit ${v.taxedWith}`));
    return zeilen;
  }
  if (typeof v.taxedWith === 'string' && v.taxedWith !== '') {
    zeilen.push(textZeile(`  ${art}, versteuert mit Beleg ${v.taxedWith}`));
  } else if (v.exempt === true) {
    zeilen.push(textZeile(`  ${art}, befreit verkauft (Kleinunternehmer)`));
  }
  // Rest: Betrag mit „€“ wie beim Mehrzweckgutschein, Stueck rechtsbuendig.
  // Die Gesamtzahl kennt der Beleg nicht.
  if (v.type === VoucherType.service) {
    if (Number.isInteger(v.remainingQuantityAfter)) zeilen.push(paarZeile('  Rest am Gutschein', `${v.remainingQuantityAfter} Stück`, 8, 4));
  } else if (Number.isInteger(v.balanceAfterCents)) {
    zeilen.push(paarZeile('  Rest am Gutschein', `${formatCents(v.balanceAfterCents!)} €`, 8, 4));
  }
  return zeilen;
}

// ----------------------------------------------------------------- Bauteile

function textZeile(text: string, align: LayoutAlign = 'left', bold = false): LayoutTextLine {
  return { kind: 'text', text, align, bold };
}

/** Zwei Spalten: links beschriftet, rechts der Wert (Vorbild: `addDoubleText`). */
function paarZeile(links: string, rechts: string, linksBreite = 6, rechtsBreite = 6): LayoutColumnsLine {
  return {
    kind: 'columns',
    columns: [
      { text: links, width: linksBreite, align: 'left' },
      { text: rechts, width: rechtsBreite, align: 'right' },
    ],
  };
}

/** Betrag mit Satz: der Kategoriebuchstabe steht hinter dem Betrag, am Beleg mit Auslandszeile „DE 19%“ in eigener Spalte. */
function satzZeile(text: string, cents: number, satz: Steuersatz, breiten: readonly [number, number]): LayoutColumnsLine {
  if (satz.spalten) {
    const [links, mitte, rechts] = satz.spalten;
    return {
      kind: 'columns',
      columns: [
        { text, width: links, align: 'left' },
        { text: satz.category, width: mitte, align: 'left' },
        { text: formatCents(cents), width: rechts, align: 'right' },
      ],
    };
  }
  return {
    kind: 'columns',
    columns: [
      { text, width: breiten[0], align: 'left' },
      { text: `${formatCents(cents)} ${satz.category}`, width: breiten[1], align: 'right' },
    ],
  };
}

/** Vier Spalten der USt-Tabelle (Vorbild: `_addTable`). */
function tabellenZeile(werte: [string, string, string, string], paperSize: PosPaperSize): LayoutColumnsLine {
  const breit = paperSize === 'mm80';
  const breiten = [3, breit ? 4 : 3, 3, breit ? 2 : 3];
  return {
    kind: 'columns',
    columns: werte.map((text, i) => ({
      text,
      width: breiten[i] as number,
      align: i === 3 ? ('right' as const) : ('left' as const),
    })),
  };
}

/**
 * Trinkgeld auf dem Bon: keine Menge, kein Einzelpreis — Bezeichnung und
 * Summe. Eine Steuer-Kategorie steht hinter dem Betrag (D = Durchlaeufer,
 * sonst Inhaber-Trinkgeld als Umsatz); bei mehreren steht die Aufteilung in
 * einer zweiten, eingerueckten Zeile. Breite 8:4: „Trinkgeld Personal“ (18
 * Zeichen) muss auf 58 mm in die Zeile passen, rechts reichen zehn Zeichen
 * auch fuer „-123,45 D“.
 */
function trinkgeldZeilen(name: string, teile: Array<{ satz: Steuersatz; cents: number }>): LayoutLine[] {
  const summe = teile.reduce((s, t) => s + t.cents, 0);
  if (teile.length === 1) {
    return [satzZeile(name, summe, teile[0]!.satz, [8, 4])];
  }
  const sortiert = [...teile].sort((a, b) => a.satz.category.localeCompare(b.satz.category));
  return [
    // Stern statt Kategorie-Buchstabe: fluchtet mit den Warenbetraegen
    // (" B" ist zwei Zeichen, " *" auch) und verweist auf die
    // Aufteilungszeile darunter — klassische Fussnote.
    satzZeile(name, summe, { ...teile[0]!.satz, category: '*' }, [8, 4]),
    { kind: 'text', text: `* davon ${sortiert.map(davonText).join(', ')}`, align: 'left', bold: false },
  ];
}

/** „3,00 B“; mit Land mehrteilig („-2,00 CH 8,1%“) und darum mit geschuetzten Leerzeichen, sonst bricht die Zeile mitten im Satz. */
function davonText({ satz, cents }: { satz: Steuersatz; cents: number }): string {
  const text = `${formatCents(cents)} ${satz.category}`;
  return satz.spalten ? text.replaceAll(' ', '\u00a0') : text;
}

/**
 * Rabatt auf dem Bon: dieselbe Form wie Trinkgeld — Summenzeile, bei einem
 * Steuersatz mit Kategorie-Buchstaben, im Mischfall mit Stern und der
 * Aufteilung als Fussnote darunter (siehe trinkgeldZeilen).
 */
const rabattZeilen = trinkgeldZeilen;

/** Vorsatz einer Zusatzzeile (Zusatz-Kacheln, 1.27.0): eingerueckt unter der Hauptposition. */
const ZUSATZ_VORSATZ = '  + ';

/** Positionszeile: Menge, Bezeichnung, ab Menge 2 der Einzelpreis; ein Zusatz eingerueckt mit „+ “. */
function positionsZeile(item: ReceiptItem, satz: Steuersatz, zusatz = false): LayoutColumnsLine {
  const menge = String(item.quantity);
  // Vorbild: Menge auf zwei Zeichen auffuellen, danach ' x ' — bei drei- und
  // mehrstelligen Mengen faellt das Leerzeichen dahinter weg.
  const kopf = menge.padEnd(2) + (menge.length > 2 ? ' x' : ' x ');
  // "je" und Preis mit geschuetztem Leerzeichen: bricht die Zeile, bleibt "je 0,79" zusammen.
  const einzelpreis = item.quantity > 1 ? ` je\u00a0${formatCents(item.priceCents)}` : '';
  return satzZeile(`${zusatz ? ZUSATZ_VORSATZ : ''}${kopf}${item.name}${einzelpreis}`, receiptItemTotalCents(item), satz, [7, 5]);
}

// ------------------------------------------------------------ Pfand & Leergut

/** Ueberschrift eines reinen Leergutbelegs (nur Leergut-Positionen). */
const LEERGUT_UEBERSCHRIFT = 'Leergut-Rückgabe';
/** Zahlungszeile eines reinen Leergutbelegs: das Pfand geht bar zurueck an den Kunden. */
const LEERGUT_AUSZAHLUNG = 'Bar ausgezahlt';
/** Zusatz an der 0-%-Zeile, wenn Einwegpfand darauf liegt (kein Entgelt, nicht steuerbar). */
const PFAND_NICHT_STEUERBAR = 'Pfand, nicht steuerbar';
/** Vorsatz der Fusszeile mit der gemeinsamen Ruecknahmestelle. */
const LEERGUT_STELLE_VORSATZ = 'Leergut-Rückgabe: ';

/** Reiner Leergutbeleg: mindestens eine Leergut-Position, sonst nur Trinkgeld/Rabatt-freie Leergutzeilen. */
function istReinerLeergutBeleg(receipt: Receipt): boolean {
  return receipt.items.length > 0 && receipt.items.some(isDepositReturnItem) && receipt.items.every(isDepositReturnItem);
}

/**
 * Pfandzeilen, die unter ihrer Warenposition stehen (`depositFor` zeigt auf eine Ware, nicht auf Trinkgeld,
 * Rabatt, Pfand oder Leergut und nicht auf sich selbst). Alle anderen Pfandzeilen bleiben an ihrem Platz.
 */
function pfandZuPosition(items: readonly ReceiptItem[]): Map<number, number[]> {
  const zu = new Map<number, number[]>();
  items.forEach((it, i) => {
    if (!isDepositItem(it)) return;
    const ziel = it.depositFor;
    if (typeof ziel !== 'number' || !Number.isInteger(ziel) || ziel < 0 || ziel >= items.length || ziel === i) return;
    const hauptzeile = items[ziel]!;
    if (isTipItem(hauptzeile) || isDiscountItem(hauptzeile) || isDepositItem(hauptzeile) || isDepositReturnItem(hauptzeile)) return;
    zu.set(ziel, [...(zu.get(ziel) ?? []), i]);
  });
  return zu;
}

/**
 * Bon-Reihenfolge mit Pfand: Hauptposition, ihre Zusaetze (je mit eigener Pfandzeile direkt darunter), dann die
 * Pfandzeile der Hauptposition. Ohne Pfandverweise bleibt `reihe` unveraendert.
 */
function mitPfandReihenfolge(items: readonly ReceiptItem[], reihe: number[], zu: Map<number, number[]>): number[] {
  if (zu.size === 0) return reihe;
  const gebunden = new Set<number>();
  for (const liste of zu.values()) for (const i of liste) gebunden.add(i);
  const raus: number[] = [];
  let offen: number[] = [];
  for (const i of reihe) {
    if (gebunden.has(i)) continue;
    if (istGueltigerZusatz(items, i)) {
      raus.push(i, ...(zu.get(i) ?? []));
      continue;
    }
    raus.push(...offen);
    raus.push(i);
    offen = zu.get(i) ?? [];
  }
  raus.push(...offen);
  return raus;
}

/** Einwegpfand und -leergut auf dem 0-%-Satz in Cent (Pfandzeilen minus Leergut); `null`, wenn keins darauf liegt. */
function einwegPfandCents(receipt: Receipt): number | null {
  let summe = 0;
  let gefunden = false;
  for (const it of receipt.items) {
    if (!(isDepositItem(it) || isDepositReturnItem(it)) || it.depositKind !== 'single_use') continue;
    if (steuersatz(it.vat).rate !== 0) continue;
    summe += receiptItemTotalCents(it);
    gefunden = true;
  }
  return gefunden ? summe : null;
}

// ---------------------------------------------------------- Zahlung auf Rechnung

/** Steuerhinweise unter einer Zahlung auf Rechnung, je Wert (eingerueckt wie „  USt bei Einlösung“); am Bon deutsch. */
const STEUERHINWEIS_TEXTE: Record<InvoicePaymentTaxNote, string> = {
  incl_vat: '  inkl. USt',
  zero_percent: '  0 % USt',
  see_invoice: '  Steuerangaben siehe Rechnung',
};

/**
 * Zahlungsbeleg: jede Position ist eine Zahlung auf Rechnung (ein Beleg mit einer solchen Position
 * besteht nur aus solchen, das prueft der Server).
 */
function istNurRechnungszahlung(receipt: Receipt): boolean {
  return receipt.items.length > 0 && receipt.items.every(isInvoicePaymentItem);
}

/**
 * Bezug je Position „Zahlung auf Rechnung“: die n-te solche Position (Belegreihenfolge) gehoert zur
 * n-ten Rechnung in `invoicePayments`; der Server legt beide in derselben Reihenfolge an, eine Zeile
 * je Rechnung. Ohne Bezug bleibt die Position ohne Steuerhinweis.
 */
function rechnungszahlungBezuege(receipt: Receipt): Map<number, InvoicePaymentRef> {
  const bezuege = receipt.invoicePayments ?? [];
  const zu = new Map<number, InvoicePaymentRef>();
  let n = 0;
  receipt.items.forEach((it, i) => {
    if (!isInvoicePaymentItem(it)) return;
    const bezug = bezuege[n];
    n += 1;
    if (bezug !== undefined) zu.set(i, bezug);
  });
  return zu;
}

/**
 * Zeilen einer Zahlung auf Rechnung: Text der Position (er nennt die Rechnung) und Betrag, ohne Menge
 * und ohne Satzkennzeichen -- der Betrag zaehlt im RKSV-Feld „Null“, ist aber kein steuerfreier Umsatz,
 * kein Satz der Steuertabelle. Darunter der Steuerhinweis der Rechnung (Spec 2026-11-11, Abschnitt 16):
 * „inkl. USt“, „0 % USt“ (steuerfrei, nicht steuerbar) oder „Steuerangaben siehe Rechnung“ (Reverse Charge). Breite 8:4 wie die Gutscheinzeilen.
 */
function rechnungszahlungZeilen(item: ReceiptItem, bezug: InvoicePaymentRef | undefined): LayoutLine[] {
  const zeilen: LayoutLine[] = [{
    kind: 'columns',
    columns: [
      { text: item.name, width: 8, align: 'left' },
      // Zwei Fuellzeichen, wo bei den Warenzeilen " B" steht: die Betraege fluchten in einer Spalte.
      { text: `${formatCents(receiptItemTotalCents(item))}  `, width: 4, align: 'right' },
    ],
  }];
  if (bezug?.taxNote !== undefined) zeilen.push(textZeile(STEUERHINWEIS_TEXTE[bezug.taxNote]));
  return zeilen;
}

// ---------------------------------------------------------------- Belegart

function bannerZeile(text: string, tone: LayoutBannerTone = 'receipt_type'): LayoutBannerLine {
  return { kind: 'banner', text, tone };
}

/** Ein Vermerk am Bon: Titel als Banner, jede Zeile zentriert darunter. */
function vermerkZeilen(vermerk: ReceiptNote): LayoutLine[] {
  return [bannerZeile(vermerk.title), ...vermerk.lines.map((z) => textZeile(z, 'center'))];
}

/**
 * Geschaeftsname fuer den Kopf, oder '' -- auch wenn er (Gross/Klein und
 * Leerzeichen egal) dem Firmennamen gleicht: dann stuende derselbe Name zweimal.
 */
function kopfGeschaeftsname(company: ReceiptCompany): string {
  const name = (company.tradeName ?? '').trim();
  const norm = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return name && norm(name) !== norm(company.companyName) ? name : '';
}

/** Ist das ein Nullbeleg (Start-, Monats-, Jahres-, Schluss-, Pruefbeleg)? */
export function receiptIsZero(receipt: Receipt): boolean {
  const t = belegtyp(receipt);
  return t === 'zero' || t === 'start';
}

/**
 * Sind alle Betraege des Belegs wirklich 0? (Keine Positionen mit Wert, keine
 * Gutscheine.) Ein Nullbeleg, der das nicht erfuellt, ist ein Datenfehler --
 * Regelwerk 2 setzt ihn dann als normalen Beleg.
 */
export function receiptAmountsAreZero(receipt: Receipt): boolean {
  if (receipt.vouchers.length > 0) return false;
  return receiptSumCents(receipt) === 0 && receipt.items.every((it) => it.priceCents === 0 || it.quantity === 0);
}

/**
 * Zertifizierungsdienst aus der QR-Kennung `_R1-<ZDA>_` (RKSV-Detailspezifikation:
 * AT0 geschlossenes System, AT1 A-Trust, AT2 GlobalTrust, AT3 PrimeSign,
 * AT100 Testsignatur). Unbekannte Kennung: nur die Kennung.
 */
export function receiptZdaText(qr: string): string | null {
  const m = /^_R1-(AT\d+)_/.exec(qr ?? '');
  if (!m) return null;
  const kennung = m[1] as string;
  const namen: Record<string, string> = { AT0: 'geschlossenes System', AT1: 'A-Trust', AT2: 'GlobalTrust', AT3: 'PrimeSign', AT100: 'Testsignatur' };
  const name = namen[kennung];
  return name ? `${name} (${kennung})` : kennung;
}

/** „YYYY-MM-DD“ oder ISO -> „TT.MM.JJJJ“ (Wiener Kalendertag); Unlesbares -> null. */
function pruefDatum(wert: string | null | undefined): string | null {
  if (!wert) return null;
  const nurTag = /^(\d{4})-(\d{2})-(\d{2})$/.exec(wert);
  if (nurTag) return `${nurTag[3]}.${nurTag[2]}.${nurTag[1]}`;
  try {
    const t = toViennaWallClock(parseServerTimeStamp(wert));
    const zwei = (n: number): string => String(n).padStart(2, '0');
    return `${zwei(t.day)}.${zwei(t.month)}.${t.year}`;
  } catch {
    return null;
  }
}

/** Block „Prüfangaben“ des Nullbelegs (Regelwerk 2). Nichts Geheimes: alles steht auch im QR bzw. bei FinanzOnline. */
function pruefangabenBlock(receipt: Receipt, angaben: RegistrationInfo | null): LayoutLine[] {
  const out: LayoutLine[] = [];
  out.push({ kind: 'rule', char: '-' });
  out.push(textZeile('Prüfangaben', 'center', true));
  out.push(paarZeile('Barumsatz:', '0,00 €'));
  out.push(paarZeile('Signatur:', receiptSignatureFailed(receipt) ? 'ausgefallen' : 'signiert'));
  // Die Zertifikat-Seriennummer ist hexadezimal (RKSV-Detailspezifikation) --
  // mit 0x gekennzeichnet, damit niemand sie fuer eine Dezimalzahl haelt.
  if (receipt.certificateSerialNumber) out.push(paarZeile('Signaturkarte:', `0x${receipt.certificateSerialNumber}`));
  const zda = receiptZdaText(receipt.qr);
  if (zda) out.push(paarZeile('Zertifizierungsdienst:', zda, 7, 5));
  const karte = pruefDatum(angaben?.cardRegisteredAt);
  if (karte) out.push(paarZeile('Karte registriert:', karte));
  const kasse = pruefDatum(angaben?.cashregisterRegisteredAt);
  if (kasse) out.push(paarZeile('Kasse registriert:', kasse));
  out.push({ kind: 'rule', char: '-' });
  return out;
}

/** Ab diesem Tag gilt ein Monatsbeleg dem eigenen Monat, davor dem Vormonat. */
const MONATSENDE_AB_TAG = 25;

/**
 * Zeitraum, den ein Monats- oder Jahresbeleg abschliesst -- nicht der Tag der
 * Ausstellung (BMF-FAQ zur RKSV, Frage 74: „Monatsbeleg 01/2015“). Der Server
 * schliesst einen Monat kurz nach Mitternacht am 1. des Folgemonats, der Beleg
 * traegt also schon das naechste Datum. Wer selbst am Monatsletzten oder ein
 * paar Tage davor abschliesst, bekommt den eigenen Monat. Ein Jahresbeleg aus
 * dem Jaenner gilt dem Vorjahr, sonst dem eigenen Jahr (Saisonende, 31.12.);
 * der Ersatz-Jahresbeleg entsteht immer im Folgejahr.
 */
function abgeschlossenerZeitraum(timeStamp: string, zeroKind: Receipt['zeroKind']): { monat: string; jahr: string } {
  try {
    const t = toViennaWallClock(parseServerTimeStamp(timeStamp));
    if (zeroKind === 'annual_replacement') return { monat: '12', jahr: String(t.year - 1) };
    if (zeroKind === 'annual') return { monat: '12', jahr: String(t.month === 1 ? t.year - 1 : t.year) };
    const vormonat = t.day < MONATSENDE_AB_TAG;
    const monat = vormonat ? (t.month === 1 ? 12 : t.month - 1) : t.month;
    return { monat: String(monat).padStart(2, '0'), jahr: String(vormonat && t.month === 1 ? t.year - 1 : t.year) };
  } catch {
    return { monat: '??', jahr: '????' };
  }
}

/**
 * Kleinunternehmer (§ 6 Abs. 1 Z 27 UStG, unechte Befreiung): auf dem Beleg
 * darf keine USt stehen -- jede Position 0 %. Sagt, ob der Beleg dazu passt;
 * das Backend weist Widersprueche beim Ausstellen ab, hier ist es die Probe.
 * Die Befreiung gilt in Oesterreich; eine Auslandszeile traegt den Satz ihres Landes.
 */
export function receiptIsSmallBusinessConsistent(receipt: Receipt): boolean {
  return receipt.items.every((it) => isForeignTaxItem(it) || Number(steuersatz(it.vat).rate) === 0);
}

/**
 * Block „NACHERFASSUNG“ (manualReceipt) unter dem Kopf, aus dem Baustein
 * [nacherfassungTeile]: Titel, Anlass, Leerzeile, Handbeleg, dann der Hinweis,
 * dass der Beleg fuer die USt ein Duplikat ist. Der Zeitstempel des Belegs
 * bleibt der der Nacherfassung und steht wie immer unter „Datum:“.
 * Kleinunternehmer (keine USt am Beleg) bekommen den USt-Hinweis nicht, ebenso
 * ein Zahlungsbeleg (seine Umsatzsteuer steht auf der Rechnung). Eine Auslandszeile
 * traegt auch beim Kleinunternehmer Umsatzsteuer.
 */
function nacherfassungBlock(receipt: Receipt, company: ReceiptCompany): LayoutLine[] {
  const teile = nacherfassungTeile(receipt);
  if (!teile) return [];
  const ust = (!company.isSmallBusiness || receipt.items.some(isForeignTaxItem)) && !istNurRechnungszahlung(receipt);
  return [
    bannerZeile(teile.title),
    ...teile.anlass.map((z) => textZeile(z, 'center')),
    { kind: 'space', lines: 1 },
    ...teile.handbeleg.map((z) => textZeile(z, 'center')),
    ...(ust ? [textZeile(teile.ustHinweis, 'center')] : []),
  ];
}

/**
 * Belegart-Block unter dem Betriebskopf: Titel als Banner, Untertitel als
 * zentrierte Textzeilen. Verkaufsbelege bekommen keinen Block.
 */
function belegartBlock(receipt: Receipt): LayoutLine[] {
  const t = belegtyp(receipt);
  const aus: LayoutLine[] = [];
  const vermerk = stornoVermerk(receipt) ?? trainingVermerk(receipt);
  if (vermerk) {
    aus.push(...vermerkZeilen(vermerk));
  } else if (istReinerLeergutBeleg(receipt)) {
    aus.push(textZeile(LEERGUT_UEBERSCHRIFT, 'center', true));
  } else if (t === 'start') {
    aus.push(bannerZeile('STARTBELEG'));
    aus.push(textZeile('Nullbeleg zur Inbetriebnahme', 'center'));
  } else if (t === 'zero') {
    const { monat, jahr } = abgeschlossenerZeitraum(receipt.timeStamp, receipt.zeroKind);
    switch (receipt.zeroKind) {
      case 'monthly':
        aus.push(bannerZeile('MONATSBELEG'), textZeile(`Nullbeleg ${monat}/${jahr}`, 'center'));
        break;
      case 'annual':
        aus.push(bannerZeile('JAHRESBELEG'), textZeile(`Nullbeleg ${jahr}`, 'center'));
        // Der Jahresbeleg ist zugleich der Monatsbeleg fuer Dezember (Erlass BMF-AV 175/2026, 4.5.7).
        aus.push(textZeile(`zugleich Monatsbeleg ${monat}/${jahr}`, 'center'));
        break;
      case 'annual_replacement':
        aus.push(bannerZeile('JAHRESBELEG'), textZeile(`Nullbeleg ${jahr} (Ersatzbeleg)`, 'center'));
        break;
      case 'final':
        aus.push(bannerZeile('SCHLUSSBELEG'), textZeile('Nullbeleg zur Außerbetriebnahme', 'center'));
        break;
      case 'outage_end':
        aus.push(bannerZeile('NULLBELEG'), textZeile('Prüfbeleg nach Signaturausfall', 'center'));
        break;
      default:
        aus.push(bannerZeile('NULLBELEG'), textZeile('Prüfbeleg', 'center'));
    }
  }
  return aus;
}

// ------------------------------------------------------------------- Aufbau

/**
 * Baut das Layout eines Belegs. Reihenfolge und Spaltenbreiten folgen
 * `print_paper.dart` (`setKeckReceipt`).
 */
export function buildReceiptLayout(
  receipt: Receipt,
  company: ReceiptCompany,
  options: BuildReceiptLayoutOptions = {},
): ReceiptLayout {
  pruefeLayoutOptionen(options);
  const paperSize = options.paperSize ?? 'mm58';
  const ruleset = options.ruleset ?? CURRENT_LAYOUT_RULESET;
  if (ruleset !== 1 && ruleset !== 2) {
    throw new KasseneckValidationError('buildReceiptLayout', `Unbekanntes Layout-Regelwerk (ruleset ${String(ruleset)}), bitte Paket aktualisieren`, 'request');
  }
  const lines: LayoutLine[] = [];
  // Regelwerk 2: ein „Nullbeleg“ mit echten Betraegen wird nicht reduziert --
  // die Zahlen stehen drauf, statt hinter einer Null zu verschwinden.
  const nullbeleg = receiptIsZero(receipt) && (ruleset === 1 || receiptAmountsAreZero(receipt));
  const warnungen: LayoutBannerLine[] = [];
  if (options.testCashregister) warnungen.push(bannerZeile(testkasseVermerk().title, 'warning'));
  if (options.testSignature) warnungen.push(bannerZeile(testsignaturVermerk().title, 'warning'));

  // --- Warnrahmen oben (Testkasse/Testsignatur): ueber dem Kopf, damit ihn niemand uebersieht.
  lines.push(...warnungen);

  // --- Belegkopf: Firma, Anschrift, Steuerangabe, Telefon. Ein Geschaeftsname
  //     steht fett darueber, der rechtliche Name dann normal (Registrierkassen-
  //     erlass Abschnitt 4.6.1: Name und Adresse bleiben). Nullbelege nie.
  const geschaeftsname = receiptIsZero(receipt) ? '' : kopfGeschaeftsname(company);
  if (geschaeftsname) lines.push(textZeile(geschaeftsname, 'center', true));
  lines.push(textZeile(company.companyName, 'center', !geschaeftsname));
  lines.push(textZeile(company.street, 'center'));
  lines.push(textZeile(`${company.zip} ${company.city}`, 'center'));
  lines.push(textZeile(receiptCompanyTaxInfo(company), 'center'));
  lines.push(textZeile(company.phone, 'center'));

  // --- Belegart (Storno, Training, Nullbeleg-Arten) direkt unter dem Kopf
  const belegart = belegartBlock(receipt);
  if (belegart.length > 0) {
    lines.push({ kind: 'space', lines: 1 });
    lines.push(...belegart);
  }

  // --- Nacherfassung eines Handbelegs unter dem Kopf, vor den Pflichtangaben
  const nacherfassung = nullbeleg ? [] : nacherfassungBlock(receipt, company);
  if (nacherfassung.length > 0) {
    lines.push({ kind: 'space', lines: 1 });
    lines.push(...nacherfassung);
  }

  // --- Nullbeleg: reduziert (§ 132a Abs. 3 BAO / RKSV § 11 Abs. 1 -- Pflichtangaben
  //     ja, Positionen/MwSt-Tabelle/Zahlungsart/Fusszeilen nein).
  if (nullbeleg) {
    lines.push({ kind: 'space', lines: 1 });
    lines.push(paarZeile('Datum:', belegZeit(receipt.timeStamp), 4, 8));
    lines.push(paarZeile('Kassen-ID:', receipt.cashregisterId));
    lines.push(paarZeile('Beleg-ID:', receipt.receiptId));
    lines.push({ kind: 'space', lines: 1 });
    if (ruleset === 1) {
      lines.push(textZeile('Betrag: 0,00 €', 'center', true));
    } else {
      lines.push(...pruefangabenBlock(receipt, options.registrationInfo ?? null));
    }
    lines.push({ kind: 'space', lines: 1 });
    // Sammelbeleg nach Signaturausfall: Beginn und Ende des Ausfalls muessen aus
    // dem Beleg hervorgehen (Registrierkassenerlass 3.6.1); der Server legt sie als
    // legalMessage ab. Andere Nullbelege nennen ihren Anlass schon im Titel.
    if (receipt.zeroKind === 'outage_end' && receipt.legalMessage.length > 0) {
      for (const zeile of receipt.legalMessage) lines.push(textZeile(zeile, 'center'));
      lines.push({ kind: 'space', lines: 1 });
    }
    const ausfall = signaturausfallVermerk(receipt);
    if (ausfall) {
      lines.push(textZeile(ausfall.title, 'center'));
      lines.push({ kind: 'space', lines: 1 });
    }
    lines.push({ kind: 'qr', data: receipt.qr });
    lines.push({ kind: 'space', lines: 1 });
    lines.push(...warnungen);
    return { lines, paperSize, ruleset };
  }

  // --- Kundendaten
  if (receipt.customerDetails.length > 0) {
    lines.push({ kind: 'space', lines: 1 });
    receipt.customerDetails.forEach((zeile, i) => {
      lines.push(i === 0 ? paarZeile('Kunde:', zeile, 5, 7) : paarZeile('', zeile, 1, 11));
    });
  }

  // --- Belegkennung
  lines.push({ kind: 'space', lines: 1 });
  lines.push(paarZeile('Datum:', belegZeit(receipt.timeStamp), 4, 8));
  lines.push(paarZeile('Kassen-ID:', receipt.cashregisterId));
  lines.push(paarZeile('Beleg-ID:', receipt.receiptId));
  lines.push({ kind: 'space', lines: 1 });

  // --- Positionen; dabei die Steuergruppen aufsammeln (Reihenfolge des
  //     ersten Auftretens, wie im Vorbild).
  const gruppen = new Map<SteuerSchluessel, Steuergruppe>();
  const gruppeVon = (schluessel: SteuerSchluessel, satz: Steuersatz): Steuergruppe => {
    const vorhanden = gruppen.get(schluessel);
    if (vorhanden !== undefined) {
      // Neben dem Trinkgeld des Personals liegt auch oesterreichischer Umsatz zu 0 %: dann gehoert das Land an die Zeile.
      if (vorhanden.satz.ohneLand && !satz.ohneLand) vorhanden.satz = satz;
      return vorhanden;
    }
    const neu: Steuergruppe = { satz, bruttoCents: 0 };
    gruppen.set(schluessel, neu);
    return neu;
  };
  const mitLand = receipt.items.some(isForeignTaxItem);
  const satzFuer = (item: SatzAngabe): Steuersatz => (mitLand ? satzMitLand(item, paperSize) : steuersatz(item.vat));

  // Trinkgeld-Positionen gleichen Namens werden auf dem Bon zu EINER Zeile
  // mit der Summe zusammengefasst (die Aufteilung des Inhaber-Trinkgelds auf
  // mehrere Steuersaetze bzw. mehrere Empfaenger ist fiskalisch notwendig,
  // fuer den Gast aber nur Rauschen); bei mehr als einer Steuer-Kategorie
  // steht die Aufteilung darunter. USt-Tabelle und DEP bleiben positionsgenau.
  // Rabatt-Positionen gleichen Namens werden wie Trinkgeld zu EINER Zeile mit
  // der Summe zusammengefasst (die Aufteilung je Steuersatz ist fiskalisch
  // notwendig, fuer den Gast aber Rauschen); vor dem ERSTEN Rabatt-Block steht
  // einmalig die Zwischensumme der Waren — der Gast sieht vorher/nachher.
  // USt-Tabelle und DEP bleiben positionsgenau.
  const warenSummeCents = receipt.items
    .filter((it) => !isTipItem(it) && !isDiscountItem(it))
    .reduce((summe, it) => summe + receiptItemTotalCents(it), 0);
  let zwischensummeGezeigt = false;
  const gutscheinZuordnung = gutscheinPositionen(receipt);
  // Zusatz-Kacheln: Zusaetze direkt unter ihrer Hauptposition (stabil); ohne
  // Verweise ist die Reihenfolge die des Belegs (byte-gleich).
  const pfandZu = pfandZuPosition(receipt.items);
  const gebundenesPfand = new Set<number>();
  for (const liste of pfandZu.values()) for (const k of liste) gebundenesPfand.add(k);
  const reihe = mitPfandReihenfolge(receipt.items, addOnDisplayOrder(receipt.items), pfandZu);
  const an = (k: number): ReceiptItem => receipt.items[reihe[k]!]!;
  const rzBezuege = rechnungszahlungBezuege(receipt);
  let i = 0;
  while (i < reihe.length) {
    const item = an(i);
    // Zahlung auf Rechnung: eigene Zeilen, nicht in der Steuertabelle (die Umsatzsteuer steht auf der Rechnung).
    if (isInvoicePaymentItem(item)) {
      lines.push(...rechnungszahlungZeilen(item, rzBezuege.get(reihe[i]!)));
      i += 1;
      continue;
    }
    if (!isTipItem(item) && !isDiscountItem(item)) {
      const satz = satzFuer(item);
      gruppeVon(steuerSchluessel(item), satz);
      const gutschein = gutscheinZuordnung.get(reihe[i]!);
      lines.push(...(gutschein ? gutscheinPositionsZeilen(item, satz, gutschein) : [positionsZeile(item, satz, istGueltigerZusatz(receipt.items, reihe[i]!) || gebundenesPfand.has(reihe[i]!))]));
      i += 1;
      continue;
    }
    const artVon = (it: ReceiptItem): 'tip' | 'discount' => (isTipItem(it) ? 'tip' : 'discount');
    const art = artVon(item);
    const gruppe: ReceiptItem[] = [];
    while (i < reihe.length && artVon(an(i)) === art && !(!isTipItem(an(i)) && !isDiscountItem(an(i))) && an(i).name === item.name) {
      gruppe.push(an(i));
      i += 1;
    }
    const teile: Array<{ satz: Steuersatz; cents: number }> = [];
    for (const teil of gruppe) {
      const satz = satzFuer(teil);
      gruppeVon(steuerSchluessel(teil), satz);
      const vorhanden = teile.find((t) => t.satz.category === satz.category);
      if (vorhanden) vorhanden.cents += receiptItemTotalCents(teil);
      else teile.push({ satz, cents: receiptItemTotalCents(teil) });
    }
    if (art === 'discount' && !zwischensummeGezeigt) {
      // Trennlinie vor dem Rabatt-Block: die Warenzeilen enden sichtbar,
      // darunter beginnt die Verrechnung (Zwischensumme, Rabatt).
      lines.push({ kind: 'rule', char: '-' });
      // Zwei Fuellzeichen, wo bei den Warenzeilen " B" steht — so fluchten
      // ALLE Betraege (Waren, Zwischensumme, Rabatt, Trinkgeld) in einer
      // Spalte; die letzten zwei Zeichen sind die Kategorie-/Stern-Spalte. Am
      // Beleg mit Auslandszeile steht der Satz davor, der Betrag ganz rechts.
      lines.push(paarZeile('Zwischensumme', `${formatCents(warenSummeCents)}${mitLand ? '' : '  '}`, 8, 4));
      zwischensummeGezeigt = true;
    }
    lines.push(...(art === 'discount' ? rabattZeilen(item.name, teile) : trinkgeldZeilen(item.name, teile)));
  }

  // --- Gutscheine: verkaufte Wertgutscheine sind Umsatz zu 0 %, eingeloeste
  //     Aktionsgutscheine mindern die Steuergruppen anteilig.
  //     Am Storno-Beleg zaehlen Wertgutscheine mit umgekehrtem Vorzeichen
  //     (receiptValueVoucherSign): der verkaufte wird zurueckgezahlt.
  //     Eintraege mit `zeroRateBucket` stehen schon als Position (0-%-Topf).
  const wgVz = receiptValueVoucherSign(receipt);
  const rabatt = rabattwirkung(receipt.items, receipt.vouchers, wgVz === -1);
  for (const voucher of receipt.vouchers) {
    // Betrag steht als Position (Einzweck, Leistung, 0-%-Topf): weder Zeile noch 0-%-Zeile aus dem Eintrag.
    if (gutscheinStehtAlsPosition(voucher)) continue;
    const wert = voucher.valueCents ?? 0;
    const vz = voucher.type === VoucherType.value ? wgVz : 1;
    if (eintragGueltig(voucher) && voucher.action === VoucherAction.sell) {
      gruppeVon(VatRate.vat0.rate, satzFuer({ vat: VatRate.vat0 })).bruttoCents += vz * wert;
    }
    if (voucher.action === VoucherAction.sell && voucher.type === VoucherType.value) {
      // Mehrzweck mit Code (vor dem Stichtag nur als Eintrag): wie die Position im 0-%-Topf.
      const mehrzweck = istMehrzweckMitCode(voucher);
      const code = gutscheinCodeZusatz(voucher);
      const fremd = fremdZeile(voucher);
      const text = fremd != null ? `${fremd} (Mehrzweckgutschein)` : mehrzweck ? `Mehrzweckgutschein${code}` : gutscheinText(voucher);
      lines.push(satzZeile(`1  x ${text}`, vz * wert, satzFuer({ vat: VatRate.vat0 }), [7, 5]));
      if (mehrzweck) lines.push(textZeile(MEHRZWECK_UST_TEXT));
    }
    if (voucher.action === VoucherAction.redeem && voucher.type === VoucherType.promo) {
      // Am Storno-Beleg steht der Aktionsgutschein nur als Bezug: den Rabatt
      // nimmt dort die Position „Gutschein-Ausgleich“ zurueck (receiptSubSumCents).
      lines.push({
        kind: 'columns',
        columns: [
          { text: gutscheinText(voucher), width: 7, align: 'left' },
          { text: wgVz === 1 ? `-${formatCents(rabatt.jeGutschein.get(voucher) ?? 0)} €` : '', width: 5, align: 'right' },
        ],
      });
    }
  }

  // Rechnungszahlungen stehen nicht in der Steuertabelle; die Gruppen tragen bis hierher nur verkaufte Wertgutscheine.
  const satzCents = centsJeSatz(receipt.items.filter((it) => !isInvoicePaymentItem(it)), receipt.vouchers);
  for (const [satz, gruppe] of gruppen) gruppe.bruttoCents += (satzCents.get(satz) ?? 0) - (rabatt.jeSatz.get(satz) ?? 0);

  // --- USt-Aufteilung; ein Zahlungsbeleg hat keine (seine Umsatzsteuer steht auf der Rechnung).
  const nurRechnungszahlung = istNurRechnungszahlung(receipt);
  if (!(nurRechnungszahlung && gruppen.size === 0)) {
    lines.push({ kind: 'space', lines: 1 });
    lines.push(tabellenZeile(['MwSt%', 'MwSt', 'Netto', 'Brutto'], paperSize));
  }
  for (const gruppe of gruppen.values()) {
    // Netto aus dem Brutto in ganzen Cent, MwSt als Rest: so ergeben Netto und
    // MwSt zusammen immer wieder exakt den Brutto-Betrag der Zeile. (Das
    // Vorbild rundet beide Werte einzeln aus einer Gleitkommazahl und kann
    // dabei um einen Cent auseinanderlaufen.)
    const bruttoCents = gruppe.bruttoCents;
    const nettoCents = nettoAusBrutto(bruttoCents, gruppe.satz.rate);
    lines.push(
      tabellenZeile(
        [
          mitLand ? gruppe.satz.category : `${gruppe.satz.category} ${formatVatRate(gruppe.satz.rate)}%`,
          formatCents(bruttoCents - nettoCents),
          formatCents(nettoCents),
          formatCents(bruttoCents),
        ],
        paperSize,
      ),
    );
  }
  // Einwegpfand liegt auf dem 0-%-Satz, ist aber kein Entgelt: die Zeile sagt es dem Leser der Tabelle.
  const einwegCents = einwegPfandCents(receipt);
  if (einwegCents !== null) lines.push(paarZeile(PFAND_NICHT_STEUERBAR, formatCents(einwegCents), 9, 3));
  // Mitarbeiter-Trinkgeld ist als Null-%-Umsatz erfasst (Erlass 2.4.2.1), aber
  // kein Umsatz des Betriebs — die Klarstellung steht direkt unter der
  // 0-%-Zeile, damit der Beleg (auch als Rechnung) nicht nach steuerfreiem
  // Umsatz aussieht. Inhaber-Trinkgeld ist Umsatz und bekommt keine Zeile.
  const durchlaufendesTrinkgeldCents = receipt.items
    .filter((it) => isTipItem(it) && it.recipient?.owner !== true)
    .reduce((summe, it) => summe + receiptItemTotalCents(it), 0);
  // Nur wenn die 0-%-Gruppe MEHR enthaelt als das Trinkgeld (Wertgutschein-
  // Verkauf ist ebenfalls Kategorie D, beim Kleinunternehmer ist alles 0 %):
  // dann trennt diese Zeile den Durchlaeufer vom uebrigen Null-Prozent-Betrag.
  // Besteht die 0-%-Gruppe ohnehin nur aus dem Trinkgeld, sagt die Position
  // "Trinkgeld Personal" schon alles — die Wiederholung waere Rauschen.
  const nullGruppeCents = gruppen.get(VatRate.vat0.rate)?.bruttoCents ?? 0;
  if (durchlaufendesTrinkgeldCents !== 0 && nullGruppeCents !== durchlaufendesTrinkgeldCents) {
    // Breite 9:3 — auf 58 mm (32 Zeichen) passt die Beschriftung so in eine
    // Zeile; der Betrag braucht rechts hoechstens acht Zeichen.
    lines.push(paarZeile('Trinkgeld, kein Umsatz:', formatCents(durchlaufendesTrinkgeldCents), 9, 3));
  }
  lines.push({ kind: 'rule', char: '-' });

  // --- Summen
  // Rueckgabe als Gutschein (Storno, `fromReturn`): der neue Gutschein ist der Zahlweg der Rueckgabe, keine
  // Einloesung. „Gesamt“ zeigt wie beim Bar-Storno den Betrag der Waren, darunter „Gutschein ····-XXXX“ mit
  // dem Minus statt „Barzahlung“ (Spec 2026-11-02, A.5).
  const rueckgaben = receipt.vouchers.filter(istRueckgabeGutschein);
  const rueckgabeCents = rueckgaben.reduce((summe, v) => summe + (v.valueCents ?? 0), 0);
  const summeCents = receiptSumCents(receipt) - rueckgabeCents;
  const zwischensummeCents = receiptSubSumCents(receipt);
  if (summeCents !== zwischensummeCents) {
    lines.push(paarZeile('Zwischensumme', `${formatCents(zwischensummeCents)} €`));
    for (const voucher of receipt.vouchers) {
      if (voucher.type !== VoucherType.value || voucher.zeroRateBucket === true || istRueckgabeGutschein(voucher)) continue;
      if (voucher.action !== VoucherAction.redeem && voucher.action !== VoucherAction.payout) continue;
      // Breite 8:4 — "Wertgutschein GS-1" (Label + Code) passt so auf 58 mm
      // in die Zeile, statt den Code in eine Folgezeile fliessen zu lassen.
      // Am Storno-Beleg geht der Wert auf den Gutschein zurueck: ohne Minus.
      // Mehrzweck mit Code: „Gutschein ····-9DWT“ und darunter der Rest
      // (Zahlungszeile laut Spec); eine Auszahlung ohne `zeroRateBucket`
      // (schreibt der Server nicht) zaehlt wie in receiptSumCents.
      const wert = voucher.valueCents ?? 0;
      // Fremdgutschein: „Gutschein Nr. <Nummer>“, nie ein Rest (den Saldo kennt nur das fremde System).
      const fremd = fremdZeile(voucher);
      const endung = fremd == null && istMehrzweckMitCode(voucher) ? gutscheinEndung(voucher) : null;
      const text = fremd ?? (endung != null ? `Gutschein ····-${endung}` : gutscheinText(voucher));
      lines.push(paarZeile(voucher.action === VoucherAction.payout ? `Auszahlung ${text}` : text, wgVz === 1 ? `-${formatCents(wert)} €` : `${formatCents(wert)} €`, 8, 4));
      if (endung != null && wgVz === 1 && Number.isInteger(voucher.balanceAfterCents)) {
        lines.push(paarZeile('  Rest am Gutschein', `${formatCents(voucher.balanceAfterCents!)} €`, 8, 4));
      }
    }
    lines.push({ kind: 'rule', char: '-' });
  }
  lines.push(paarZeile('Gesamt:', `${formatCents(summeCents)} €`));
  lines.push(...(rueckgaben.length > 0 ? rueckgabeZahlungsZeilen(receipt, rueckgaben) : zahlungsZeilen(receipt)));
  lines.push({ kind: 'space', lines: 1 });

  // --- Rechtshinweise und Ausfallhinweis. Der Kleinunternehmer-Hinweis erklaert die 0-%-Zeilen der
  //     Steuertabelle; ein Zahlungsbeleg hat keine, den Hinweis traegt seine Rechnung.
  //     Traegt der Beleg nur Auslandszeilen, erklaert er nichts. Die Hinweise zu den anderen Laendern stehen danach.
  const nurAusland = mitLand && receipt.items.every(isForeignTaxItem);
  const hinweise = [
    ...(company.isSmallBusiness && !nurRechnungszahlung && !nurAusland ? [SMALL_BUSINESS_NOTICE] : []),
    ...foreignTaxNotices(receipt),
    ...receipt.legalMessage,
  ];
  if (hinweise.length > 0) {
    for (const zeile of hinweise) {
      lines.push(textZeile(zeile, 'center'));
    }
    lines.push({ kind: 'space', lines: 1 });
  }
  const ausfall = signaturausfallVermerk(receipt);
  if (ausfall) {
    lines.push(textZeile(ausfall.title, 'center'));
    lines.push({ kind: 'space', lines: 1 });
  }

  // --- RKSV-QR-Code
  lines.push({ kind: 'qr', data: receipt.qr });
  lines.push({ kind: 'space', lines: 1 });

  // --- Kartenzahlungsblock (Hobex) — wie im Vorbild UNTER dem QR-Code.
  lines.push(...kartenblock(receipt));

  // --- Dankestext und Fusszeilen
  if (company.thanksMessage.length > 0) {
    lines.push({ kind: 'space', lines: 1 });
    for (const zeile of company.thanksMessage) {
      lines.push(textZeile(zeile, 'center'));
    }
  }
  for (const fuss of [company.footer1, company.footer2, company.footer3, company.footer4]) {
    // Leere Fusszeilen werden ausgelassen: sie truegen nichts und erzeugten
    // auf dem Bildschirm eine sichtbare Luecke.
    if (fuss != null && fuss.length > 0) {
      lines.push(textZeile(fuss, 'center'));
    }
  }
  // Gemeinsame Ruecknahmestelle fuer Leergut (nur, wenn der Server sie gestempelt hat).
  const stelle = receipt.sharedReturnPoint;
  if (stelle != null) {
    const angabe = [stelle.name, stelle.address].filter((t) => t !== '').join(', ');
    if (angabe !== '') lines.push(textZeile(`${LEERGUT_STELLE_VORSATZ}${angabe}`, 'center'));
  }

  // --- Warnrahmen unten (Testkasse/Testsignatur)
  if (warnungen.length > 0) {
    lines.push({ kind: 'space', lines: 1 });
    lines.push(...warnungen);
  }

  return { lines, paperSize, ruleset };
}
