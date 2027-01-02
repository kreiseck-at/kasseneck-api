import { KasseneckApiError } from '../client/errors.js';
import { bekannterCode, feldfehlerVon } from '../client/fehlercodes.js';
import type { Receipt } from './receipt.js';
import type { ReceiptPaymentInput } from './receipt-payment.js';
import { isDepositItem, isTipItem, type ReceiptItem } from './receipt-item.js';
import { steuerSchluessel, type SteuerSchluessel } from './rabattgutschein.js';

/**
 * Storno-Metadaten — Zwilling von `functions/storno-core.js`.
 *
 * Ein Storno ist ein eigener, signierter Beleg vom Typ `cancellation` mit
 * negativen Betraegen. Was NICHT signiert ist und hier als Metadaten laeuft:
 * der Bezug zum Original (`cancellationOf`, `cancellationReason` am
 * Storno-Beleg) und die Liste der Stornos am Original (`cancellations`), aus
 * der sich die Restmengen ergeben.
 */

/**
 * Grund-Katalog: Codes wie unter `/v3` (Katalog `STORNO_GRUND` des
 * Backends), Anzeigetext fuer Bon und Bedienung. Der Anzeigetext bleibt
 * deutsch, er steht so am Beleg.
 */
export const CANCELLATION_REASONS = Object.freeze({
  input_error: 'Fehleingabe',
  customer_cancelled: 'Kunde hat storniert',
  wrong_payment_method: 'Falsche Zahlart',
  duplicate: 'Doppelt erfasst',
  other: 'Sonstiges',
} as const);

export type CancellationReason = keyof typeof CANCELLATION_REASONS;

export function isCancellationReason(value: unknown): value is CancellationReason {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CANCELLATION_REASONS, value);
}

/**
 * Rueckgabe-Wahl beim Storno und bei der Gutschrift (Lager-Kern Stufe 2,
 * Katalog `RUECKGABE` des Backends): `restock` zurueck ins Lager (Vorgabe des
 * Servers), `defective` als defekt ins Lager, `disposed` entsorgt. Wirkt nur
 * an Positionen mit `articleId`; alle anderen bucht der Server nie und meldet
 * dafuer auch keinen Fehler.
 */
export const RETURN_DISPOSITIONS = Object.freeze(['restock', 'defective', 'disposed'] as const);

export type ReturnDisposition = (typeof RETURN_DISPOSITIONS)[number];

export function isReturnDisposition(value: unknown): value is ReturnDisposition {
  return typeof value === 'string' && (RETURN_DISPOSITIONS as readonly string[]).includes(value);
}

/**
 * Stabile Fehlercodes von `cancelReceipt` unter `/v3` (Vokabular
 * `errorCodes.cancellation`, gleiche Reihenfolge). Das Backend legt sie bei
 * jedem fachlichen Fehler als `code` neben die Meldung; das Paket reicht sie
 * als [KasseneckApiError.code] durch. **Entscheide am Code, nie am Text:**
 * die deutsche Meldung darf sich aendern, der Code nicht.
 *
 * Formfehler an `payments` selbst melden die Codes aus
 * [PAYMENT_ERROR_CODES]. `cancellation_outcome_unknown` heisst: der Storno
 * ist moeglicherweise gebucht (`outcome: 'unknown'`). Nie wiederholen,
 * sondern das Original nachlesen (`getReceipt`, `cancellations[]`).
 *
 * Dahinter (ab 1.0) die Codes, die Anmeldung und Rand auf diesem Endpunkt
 * erzeugen koennen: `errorCodes.auth` ohne die sieben des Partner-Zugangs und
 * `errorCodes.edge` (`not_found`, `dialect_mismatch`, `response_translation_failed`
 * ...), zuletzt die Codes des Pakets (`route_missing`, `response_unreadable`).
 * Die Zahlungscodes (`payment_method_not_supported` ...) stehen in
 * [PAYMENT_ERROR_CODES]. Ein Code ausserhalb bleibt ueber
 * `KasseneckApiError.code` lesbar.
 */
export const CANCELLATION_ERROR_CODES = Object.freeze([
  'receipt_not_found',                      // Original fehlt oder gehoert nicht zu dieser Kasse
  'receipt_type_not_cancellable',           // Original ist selbst Storno-, Null- oder Startbeleg
  'training_receipt',                       // Trainingsbelege werden nicht storniert
  'already_cancelled',                      // keine Restmenge mehr
  'invalid_line',                           // Index unbekannt oder doppelt
  'quantity_exceeds_remaining',             // Menge nicht ganzzahlig >= 1 oder groesser als der Rest
  'unknown_reason',                         // reason fehlt oder nicht im Katalog
  'note_too_long',                          // note laenger als 200 Zeichen
  'invalid_items',                          // items ist keine Liste
  'cashregister_not_assigned',              // Kassen-Benutzer darf diese Kasse nicht
  'not_permitted',                          // Kassen-Benutzer ohne Storno-Recht
  'own_receipts_only',                      // Recht "eigene", fremder Beleg
  'cashregister_incomplete',                // api_key/token fehlen am Konto bzw. an der Kasse
  'cancellation_failed',                    // der Storno-Beleg selbst wurde abgelehnt (z. B. Signatur)
  'cancellation_payments_required',         // Teilstorno eines Belegs mit mehreren Zahlungen ohne payments
  'cancellation_refund_exceeds_payment',    // Rueckzahlungen auf eine Zahlung uebersteigen deren Rest
  'cancellation_refund_reference_required', // Karten-Rueckzahlung ohne refundOf einer Kartenzahlung
  'cancellation_refund_reference_unknown',  // refundOf nennt keine Zahlung des Originals
  'cancellation_outcome_unknown',           // Ausgang unklar: nachlesen, nie wiederholen
  'invalid_return_disposition',             // Rueckgabe-Wahl nicht restock, defective oder disposed (Lager)
  // Trinkgeld beim Storno (refundTip/tipRefundSource, Schichten-Spec Nachtrag 5)
  'tip_refund_conflict',                    // Wahl passt nicht zum Storno (Trinkgeld trotz Nein, Quelle ohne Trinkgeld)
  'invalid_tip_refund_source',              // tipRefundSource nicht drawer oder employee
  'tip_refund_source_requires_cash',        // eine Quelle nur, wenn das Bargeld des Stornos das Trinkgeld deckt
  'tip_keep_not_possible_with_voucher',     // refundTip false an einem Beleg mit Wertgutschein (das Trinkgeld geht mit)
  // Rueckgabe als Gutschein (refundAs voucher, Server 2026-11)
  'refund_as_invalid',                      // refundAs ist nicht voucher
  'refund_as_conflict',                     // refundAs zusammen mit payments
  'refund_as_voucher_not_available',        // Gutscheinverkauf im Betrieb aus (seit Server 2026-12 nicht mehr: ohne Kassen-Benutzer)
  'refund_as_voucher_reason',               // Grund passt nicht (nur customer_cancelled, other)
  'refund_as_voucher_with_voucher',         // am Original haengt ein Gutschein mit Code
  'refund_as_voucher_no_type',              // keine passende Rueckgabe-Sorte eingestellt
  'refund_as_voucher_amount',               // Betrag ohne Trinkgeld ausserhalb 1,00 bis 10.000,00 Euro
  'idempotency_key_required',               // refundAs ohne idempotencyKey
  // Zahlung auf Rechnung (Server 2026-11): nur bei der Rechnung im Kundenbereich; bei einer Rechnung aus fremder
  // Software (Server 2026-12) nur ueber https://api.kasseneck.at/v3, nie an der Kasse
  'invoice_payment_not_cancellable',        // Original ist ein Zahlungsbeleg (Positionen invoice_payment)
  // Teilerstattung ueber einen Betrag (items[].amountCents, Server 2026-12)
  'invalid_refund_amount',                  // kein ganzer Betrag ab 1 Cent, oder zusammen mit Menge bzw. Rueckgabe-Wahl
  'amount_exceeds_remaining',               // mehr, als noch offen ist (details.remainingCents je Position)
  'amount_not_allowed',                     // Trinkgeld, Rabatt, Pfand, Beleg mit Gutschein, Position ohne Preis
  // Rechnung aus fremder Software (Server 2026-12)
  'refund_as_voucher_invoice_payment',      // refundAs an einem Zahlungsbeleg: das Geld geht zurueck, wie es kam
  // Anmeldung und Rand (errorCodes.auth ohne Partner-Zugang, errorCodes.edge)
  'account_not_found',
  'action_confirmation_required',
  'admin_required',
  'api_not_approved',
  'app_check_invalid',
  'app_check_missing',
  'cashregister_not_found',
  'cashregister_token_invalid',
  'cashregister_token_missing',
  'dialect_mismatch',
  'internal_translation_error',
  'live_not_enabled',
  'method_not_allowed',
  'mfa_required',
  'not_found',
  'password_change_required',
  'register_user_no_business',
  'register_user_not_allowed',
  'register_user_not_found',
  'response_translation_failed',
  'second_factor_required',
  'session_expired',
  'session_other_cashregister',
  'terms_acceptance_required',
  'unauthorized',
  'user_disabled',
  'user_verification_failed',
  'validation',
  // Codes des Pakets (CLIENT_ERROR_CODES)
  'route_missing',
  'response_unreadable',
] as const);

export type CancellationErrorCode = (typeof CANCELLATION_ERROR_CODES)[number];

export function isCancellationErrorCode(value: unknown): value is CancellationErrorCode {
  return typeof value === 'string' && (CANCELLATION_ERROR_CODES as readonly string[]).includes(value);
}

const CANCELLATION_BEKANNT: ReadonlySet<string> = new Set(CANCELLATION_ERROR_CODES);

/** Der Code eines geworfenen Fehlers, wenn er in [CANCELLATION_ERROR_CODES] steht; sonst `undefined`. */
export function cancellationErrorCode(error: unknown): CancellationErrorCode | undefined {
  return bekannterCode<CancellationErrorCode>(error, CANCELLATION_BEKANNT);
}

/**
 * Kurzform fuer `catch (e) { if (isCancellationError(e, 'already_cancelled')) … }`.
 * Ohne `code`: traegt der Fehler ueberhaupt einen Code aus [CANCELLATION_ERROR_CODES]?
 */
export function isCancellationError(error: unknown, code?: CancellationErrorCode): error is KasseneckApiError {
  const gefunden = cancellationErrorCode(error);
  return gefunden !== undefined && (code === undefined || gefunden === code);
}

/** Stornostand eines Belegs in der Belegliste (Katalog `STORNO_STAND`). */
export const CANCELLATION_STATUSES = Object.freeze(['none', 'partial', 'full'] as const);

export type CancellationStatus = (typeof CANCELLATION_STATUSES)[number];

/** Bezug eines Storno-Belegs auf sein Original. */
export interface CancellationOf {
  receiptId: string;
  fullReceiptId: string | null;
  /**
   * Zeitstempel des Originals (Server-Format, Wiener Wanduhr) — das Layout
   * nennt ihn im Kopfblock des Storno-Bons („vom 11.08.2026, 09:02 Uhr").
   * Fehlt bei Altbelegen; dann bleibt die Zeile weg.
   */
  timeStamp?: string;
}

/** Eine stornierte Position: Index im Original und Menge, an Artikelzeilen die Rueckgabe-Wahl. */
export interface CancellationItem {
  index: number;
  quantity: number;
  /** Wohin die Ware dieser Position geht; fehlt = Vorgabe des Aufrufs bzw. `restock`. */
  returnDisposition?: ReturnDisposition;
}

/**
 * Eine Position, von der ein freier Betrag statt einer Menge zurueckgeht (`cancelReceipt`, Server 2026-12): ganze
 * Cent brutto, hoechstens, was von der Position noch offen ist. Bewegt keine Ware, darum ohne Rueckgabe-Wahl.
 */
export interface CancellationAmountItem {
  index: number;
  amountCents: number;
  quantity?: undefined;
  returnDisposition?: undefined;
}

/**
 * Position in einem Eintrag von `cancellations[]`. Nach einer Teilerstattung ist `quantity` 0 und `amountCents` der
 * erstattete Betrag. Nimmt ein spaeterer Storno den Rest der Position, nennt `alreadyRefundedCents`, was er deshalb
 * weniger zurueckgab. An einer Rabattzeile nennt `discountCents` den zurueckgenommenen Anteil (`prorateDiscount`); fehlt
 * er, folgt der Betrag aus `quantity`.
 */
export interface CancellationEntryItem extends CancellationItem {
  amountCents?: number;
  alreadyRefundedCents?: number;
  discountCents?: number;
}

/**
 * Eintrag in `cancellations[]` am Original. `pending` = Reservierung, die
 * das Backend vor der Buchung setzt und danach ersetzt; sie zaehlt fuer die
 * Restmengen nur, solange sie frisch ist (siehe [remainingQuantities]).
 */
export interface Cancellation {
  receiptId?: string;
  pending?: boolean;
  at: number;
  by: string | null;
  note: string | null;
  items: CancellationEntryItem[];
  /**
   * Rabattgutschein-Ausgleich, den DIESER Storno gewaehrt hat — Cent je
   * Steuertopf des Backends (`amountRateStandard`, `amountRateReduced1`, …).
   * Ein Rabattgutschein ist am Original schon in den Umsatz eingerechnet;
   * jeder Storno nimmt ihn anteilig der stornierten Menge zurueck (bei 3 Stueck
   * a 10 EUR mit 6 EUR Rabatt: 2,00 je Stueck). Fehlt das Feld, hat der Eintrag
   * nichts gewaehrt (Altbestand vor dieser Regel) — der naechste Storno holt nach.
   */
  promoAdjustmentCents?: Record<string, number>;
  /**
   * Rueckzahlung je Zahlung, die DIESER Storno-Eintrag auf eine Zahlung des
   * Originals verbucht hat (`refundOf`) -- Zahlungs-ID auf positive Cent,
   * Zwilling von `functions/gemeinsam/storno-core.js` `refundedByPayment`.
   * Ueber alle Eintraege darf je Zahlung nie mehr zurueck, als bezahlt wurde
   * (siehe dort `restJeZahlung`). Ein Eintrag ohne das Feld (vor dieser Regel
   * oder ohne Zahlungsmodell gebucht) zaehlt dabei 0 je Zahlung. Auch am
   * `pending`-Eintrag vorhanden, sobald reserviert wird.
   */
  refundedByPayment?: Record<string, number>;
  /** Schluessel der Wiederholung, mit dem dieser Storno gesendet wurde; fehlt ohne Schluessel. */
  idempotencyKey?: string;
}

/** Ab wann eine liegengebliebene Reservierung nicht mehr zaehlt (wie im Backend). */
export const CANCELLATION_RESERVATION_MS = 120_000;

/** Storno-Eintraege, die zaehlen: abgeschlossene immer, Reservierungen nur solange sie frisch sind. */
const gueltigeEintraege = (receipt: Receipt, nowMs: number): Cancellation[] => (receipt.cancellations ?? [])
  .filter((e) => e.pending !== true || e.at >= nowMs - CANCELLATION_RESERVATION_MS);

const summe = (zahlen: Iterable<number>): number => [...zahlen].reduce((s, z) => s + z, 0);

/** Halbe Cent weg von der Null, entschieden am Dezimalwert (wie `centAusEuro`, Rundung `dezimal`, im Backend). */
const ganzeCent = (cent: number): number => Math.sign(cent) * Math.round(Math.abs(cent) + 1e-6);

/** Der ganze Beleg oder eine Steuergruppe: der oesterreichische Satz, im Ausland Land, Satz und Befreiung. */
type Topf = SteuerSchluessel | 'beleg';

/**
 * Woraus die Erstattung einer Position kommt: aus dem ganzen Beleg und aus ihrer Steuergruppe; ein Rabatt mindert beide.
 * 10 % in Oesterreich und 10 % in Italien erstatten nie fuereinander (Zwilling: `steuertopf` in storno-teilbetrag.js).
 * Pfand wird nie rabattiert und zaehlt nur zum Beleg, Trinkgeld ist kein Teil des Preises.
 */
const toepfeVon = (z: ReceiptItem): Topf[] => (z.kind === 'tip' ? [] : isDepositItem(z) ? ['beleg'] : ['beleg', steuerSchluessel(z)]);

/** Ganze Cent je Topf aus dem Wert je Position; wie am Beleg rundet jede Steuergruppe einmal. */
function jeTopf(zeilen: readonly ReceiptItem[], wert: readonly number[]): Map<Topf, number> {
  const jeSatz = new Map<Topf, Map<SteuerSchluessel, number>>();
  zeilen.forEach((z, i) => {
    for (const t of toepfeVon(z)) {
      if (!jeSatz.has(t)) jeSatz.set(t, new Map());
      const gruppe = steuerSchluessel(z);
      jeSatz.get(t)!.set(gruppe, (jeSatz.get(t)!.get(gruppe) ?? 0) + wert[i]!);
    }
  });
  return new Map([...jeSatz].map(([t, saetze]) => [t, summe([...saetze.values()].map(ganzeCent))]));
}

/**
 * Was am Beleg noch offen ist: Menge und Wert je Position (bei gebrochenen Mengen mit Nachkommastellen) und ganze Cent je
 * Topf. Zwilling von `stand` und `ohneErstattete` in functions/gemeinsam/storno-teilbetrag.js.
 */
function offenes(receipt: Receipt, nowMs: number): { rest: number[]; wert: number[]; toepfe: Map<Topf, number>; mitBetrag: Set<number> } {
  const zeilen = receipt.items;
  const rest = zeilen.map((z) => z.quantity);
  const wert = zeilen.map((z) => z.quantity * z.priceCents);
  const toepfe = jeTopf(zeilen, wert);
  const mitBetrag = new Set<number>();
  for (const eintrag of gueltigeEintraege(receipt, nowMs)) {
    const zurueck = zeilen.map(() => 0);
    for (const p of eintrag.items) {
      const zeile = zeilen[p.index];
      if (zeile === undefined) continue;
      rest[p.index] = Math.max(0, rest[p.index]! - p.quantity);
      zurueck[p.index]! += p.discountCents !== undefined ? -p.discountCents : p.quantity * zeile.priceCents + (p.amountCents ?? 0) - (p.alreadyRefundedCents ?? 0);
      if ((p.amountCents ?? 0) > 0) mitBetrag.add(p.index);
    }
    zurueck.forEach((cents, i) => { wert[i]! -= cents; });
    for (const [t, cents] of jeTopf(zeilen, zurueck)) toepfe.set(t, toepfe.get(t)! - cents);
  }
  // Was ueber Betraege ganz erstattet ist, zaehlt als storniert: die Position selbst und jeder Topf, aus dem sie kam.
  const leer = new Set([...mitBetrag].flatMap((i) => toepfeVon(zeilen[i]!)).filter((t) => toepfe.get(t)! <= 0));
  zeilen.forEach((z, i) => {
    if ((mitBetrag.has(i) && Math.round(wert[i]!) <= 0) || toepfeVon(z).some((t) => leer.has(t))) rest[i] = 0;
  });
  return { rest, wert, toepfe, mitBetrag };
}

/**
 * Restmenge je Position eines Belegs — Belegmenge minus alles, was storniert
 * oder frisch reserviert ist; nie unter null. Fuer den Storno-Dialog der Kasse
 * (Reste anzeigen, bevor der Server gefragt wird). Die Wahrheit hat der Server.
 *
 * Eine Teilerstattung ueber einen Betrag nimmt keine Menge; was ueber Betraege ganz erstattet ist, hat die Restmenge 0.
 */
export function remainingQuantities(receipt: Receipt, nowMs: number = Date.now()): number[] {
  return offenes(receipt, nowMs).rest;
}

/** Zeilen, fuer die es keinen Betrag gibt (der Server antwortet `amount_not_allowed`), dazu Pfand. */
const NIE_MIT_BETRAG: readonly (string | undefined)[] = ['tip', 'discount', 'voucher', 'voucher_float', 'invoice_payment'];

/**
 * Wie viel je Position noch als Betrag erstattet werden kann (`items[].amountCents` an `cancelReceipt`), in Cent: ihr
 * offener Wert, hoechstens was von ihrem Steuersatz und vom ganzen Beleg offen ist (ein Rabatt mindert beides). 0, wo es
 * keinen Betrag gibt: Trinkgeld, Rabatt, Pfand, Gutschein, Zahlung auf Rechnung und jeder Beleg mit Gutschein.
 *
 * Dieselben Zahlen wie `remainingCents` in der Antwort, nur vor dem ersten Aufruf. Mehrere Betraege zusammen duerfen den
 * Steuersatz und den Beleg trotzdem nicht ueberziehen; das prueft der Server (`amount_exceeds_remaining`).
 */
export function refundableAmountsCents(receipt: Receipt, nowMs: number = Date.now()): number[] {
  if ((receipt.vouchers ?? []).length > 0) return receipt.items.map(() => 0);
  const { wert, toepfe } = offenes(receipt, nowMs);
  return receipt.items.map((z, i) => (NIE_MIT_BETRAG.includes(z.kind) || isDepositItem(z) || z.priceCents <= 0 || z.quantity <= 0
    ? 0
    : Math.max(0, Math.min(Math.round(wert[i]!), ...toepfeVon(z).map((t) => toepfe.get(t)!)))));
}

type StornoWunsch = readonly (CancellationItem | CancellationAmountItem)[];
const gewuenscht = (items: StornoWunsch | undefined, index: number, feld: 'quantity' | 'amountCents'): number => summe(
  (items ?? []).filter((p) => p.index === index).map((p) => (p as { quantity?: number; amountCents?: number })[feld] ?? 0),
);

/**
 * Was `cancelReceipt` mit `prorateDiscount: true` an den Rabattzeilen zuruecknimmt: je Position Cent, positiv, an jeder
 * anderen Zeile 0. Der offene Rabatt verteilt sich je Steuersatz (im Ausland je Land und Satz) nach Wert auf die offene Ware,
 * die letzte Ware nimmt den Rest; ist in einem Satz mehr Rabatt offen als Ware, traegt ihn die ganze Ware des Belegs. Trinkgeld und Pfand zaehlen nicht.
 *
 * Fuer die Kasse: sie zeigt den Betrag und bucht eine Karte zurueck, bevor der Storno-Beleg entsteht, und braucht darum
 * denselben Betrag wie der Server. Zwilling von `functions/gemeinsam/storno-rabatt.js`, gemeinsame Faelle:
 * fixtures/cancellation-discount-cases.json. `items` wie an `cancelReceipt`, fehlt = alles, was offen ist; eine dort
 * genannte Rabattzeile zaehlt nicht.
 */
export function proratedDiscountCents(
  receipt: Receipt,
  items?: StornoWunsch,
  nowMs: number = Date.now(),
): number[] {
  const zeilen = receipt.items;
  const raus = zeilen.map(() => 0);
  const alle = zeilen.map((_, i) => i);
  const rabatte = alle.filter((i) => zeilen[i]!.kind === 'discount' && zeilen[i]!.priceCents < 0 && zeilen[i]!.quantity > 0);
  if (rabatte.length === 0) return raus;
  const ware = alle.filter((i) => !['tip', 'deposit', 'deposit_return'].includes(zeilen[i]!.kind ?? '') && zeilen[i]!.priceCents > 0 && zeilen[i]!.quantity > 0);

  const { rest, wert: offen } = offenes(receipt, nowMs);
  const wunsch = (i: number, feld: 'quantity' | 'amountCents'): number => gewuenscht(items, i, feld);
  const offenerRabatt = alle.map((i) => (rabatte.includes(i) && rest[i]! > 0 ? Math.max(0, Math.round(-offen[i]!)) : 0));
  const offeneWare = alle.map((i) => (ware.includes(i) && rest[i]! > 0 ? Math.max(0, offen[i]! - wunsch(i, 'amountCents')) : 0));
  const jetzt = alle.map((i) => (offeneWare[i]! > 0 ? (offeneWare[i]! * (items === undefined ? rest[i]! : wunsch(i, 'quantity'))) / rest[i]! : 0));

  const werte = (liste: readonly number[], w: readonly number[]): number => summe(liste.map((i) => w[i]!));
  /** Anteil einer Gruppe; auf ihre Zeilen nach dem offenen Betrag verteilt, in Summe genau. */
  const verteile = (liste: readonly number[], offeneCents: number, zurueckCents: number): number => {
    const gesamt = werte(liste, offenerRabatt);
    const cents = offeneCents > 0 ? Math.min(Math.round((gesamt * zurueckCents) / offeneCents), Math.floor(zurueckCents)) : 0;
    let bisher = 0; let vergeben = 0;
    for (const i of liste) {
      bisher += offenerRabatt[i]!;
      raus[i] = (gesamt > 0 ? Math.round((cents * bisher) / gesamt) : 0) - vergeben;
      vergeben += raus[i]!;
    }
    return cents;
  };
  const uebrig: number[] = []; let gedeckterRabatt = 0; let vergeben = 0;
  for (const satz of new Set(rabatte.map((i) => steuerSchluessel(zeilen[i]!)))) {
    const imSatz = (liste: readonly number[]): number[] => liste.filter((i) => steuerSchluessel(zeilen[i]!) === satz);
    const rabattCents = werte(imSatz(rabatte), offenerRabatt); const wareCents = werte(imSatz(ware), offeneWare);
    if (rabattCents > wareCents) { uebrig.push(...imSatz(rabatte)); continue; }
    gedeckterRabatt += rabattCents;
    vergeben += verteile(imSatz(rabatte), wareCents, werte(imSatz(ware), jetzt));
  }
  verteile(uebrig, werte(ware, offeneWare) - gedeckterRabatt, werte(ware, jetzt) - vergeben);
  return raus;
}

/** Was ein Storno zurueckzahlt, in Cent: je Position (ein Rabattanteil negativ) und zusammen. */
export interface CancellationRefund {
  lineCents: number[];
  totalCents: number;
}

/**
 * Was `cancelReceipt` mit `prorateDiscount: true` zurueckzahlt. Fuer die Kasse: sie zeigt den Betrag und bucht eine Karte
 * zurueck, bevor der Storno-Beleg entsteht. `items` wie an `cancelReceipt`, fehlt = alles, was offen ist. Nach einer
 * Teilerstattung bringt eine Menge nur noch ihren Anteil am offenen Wert.
 *
 * Nicht enthalten sind Gutscheine: ein Wertgutschein fliesst beim Vollstorno zurueck, den Ausgleich eines
 * Rabattgutscheins rechnet nur der Server. Bei gebrochenen Mengen rundet jeder Steuersatz einmal, die Summe der
 * Positionen kann dann um Cent von `totalCents` abweichen.
 */
export function cancellationRefund(receipt: Receipt, items?: StornoWunsch, nowMs: number = Date.now()): CancellationRefund {
  const zeilen = receipt.items;
  const { rest, wert, toepfe, mitBetrag } = offenes(receipt, nowMs);
  const rabatt = proratedDiscountCents(receipt, items, nowMs);
  const roh = zeilen.map((z, i) => {
    if (z.kind === 'discount' && z.priceCents < 0) return -rabatt[i]!;
    const menge = items === undefined ? rest[i]! : gewuenscht(items, i, 'quantity');
    const voll = menge * z.priceCents;
    const schonErstattet = menge > 0 && mitBetrag.has(i) ? Math.round(voll) - Math.round(menge >= rest[i]! ? wert[i]! : (wert[i]! * menge) / rest[i]!) : 0;
    return voll - schonErstattet + gewuenscht(items, i, 'amountCents');
  });
  const saetze = new Map<SteuerSchluessel, number>();
  zeilen.forEach((z, i) => { saetze.set(steuerSchluessel(z), (saetze.get(steuerSchluessel(z)) ?? 0) + roh[i]!); });
  let totalCents = summe([...saetze.values()].map(ganzeCent));
  if (mitBetrag.size > 0 || (items ?? []).some((p) => 'amountCents' in p)) {
    // Mit Betraegen nie mehr, als offen ist: bei gebrochenen Mengen ginge allein das Runden um Cent darueber hinaus.
    const ueber = (zurueck: number, t: Topf): number => Math.max(0, zurueck - Math.max(0, toepfe.get(t) ?? 0));
    const zurueck = jeTopf(zeilen, roh);
    const jeSatz = summe([...zurueck].filter(([t]) => t !== 'beleg').map(([t, cents]) => ueber(cents, t)));
    totalCents -= jeSatz + ueber((zurueck.get('beleg') ?? 0) - jeSatz, 'beleg');
  }
  return { lineCents: roh.map(ganzeCent), totalCents };
}

/** Ein Feldfehler aus `data.errors[]` einer `validation`-Antwort von `cancelReceipt`. */
export interface CancellationFieldError {
  field: string;
  message: string;
}

/** Die Feldfehler einer `validation`-Antwort; leer, wenn es keine sind. */
export function cancellationFieldErrors(error: unknown): CancellationFieldError[] {
  return feldfehlerVon(error);
}

// --- Trinkgeld beim Storno (Schichten-Spec, Nachtrag 5, R56–R58) --------------------------------
//
// Enthaelt ein Beleg noch nicht storniertes Mitarbeiter-Trinkgeld, fragt die Kasse „Trinkgeld auch
// zurueckgeben?“ (`refundTip`) und bei Barrueckgabe „Woher kommt das Trinkgeld zurueck?“
// (`tipRefundSource`). Die Regeln stehen hier, damit Web-Kasse und Kassen-App dasselbe fragen;
// Zwilling von functions/gemeinsam/storno-core.js (wunschMitTrinkgeld, trinkgeldQuelleAnwenden).
// Faelle mit dem Dart-Zwilling: fixtures/cancellation-tip-cases.json.

/**
 * Woher das Trinkgeld beim Storno zurueckkommt: `drawer` – die Lade zahlt es aus („offen“ sinkt,
 * kann negativ werden); `employee` – die Mitarbeiterin gibt es selbst („verdient“ und „schon
 * genommen“ sinken, die Lade bleibt unberuehrt). Nur bei Barrueckgabe.
 */
export const TIP_REFUND_SOURCES = Object.freeze(['drawer', 'employee'] as const);

export type TipRefundSource = (typeof TIP_REFUND_SOURCES)[number];

export function isTipRefundSource(value: unknown): value is TipRefundSource {
  return typeof value === 'string' && (TIP_REFUND_SOURCES as readonly string[]).includes(value);
}

/** Barzahlarten -- Zwilling von `BAR_ZAHLARTEN` (functions/gemeinsam/tip-core.js). */
const BAR_ZAHLARTEN: readonly string[] = ['cash', 'uberCash', 'boltCash'];

/** Zahlart als Nutzlast-Schluessel (Enum-Objekt oder Text). */
function zahlartWert(m: unknown): string {
  if (m !== null && typeof m === 'object' && typeof (m as { value?: unknown }).value === 'string') return (m as { value: string }).value;
  return typeof m === 'string' ? m : '';
}

const istMitarbeiterTrinkgeld = (item: ReceiptItem): boolean => isTipItem(item) && item.recipient?.owner !== true;

/**
 * Hatte die Mitarbeiterin dieses Trinkgeld schon in der Hand (sofort erhalten, mit Empfaenger)?
 * Ohne Merkmal (Altbestand) gilt wie im Backend: bar = erhalten, sonst nicht.
 */
function hatteSie(item: ReceiptItem, receipt: Receipt): boolean {
  if (!item.recipient?.registerUserId) return false;
  if (typeof item.receivedImmediately === 'boolean') return item.receivedImmediately;
  return BAR_ZAHLARTEN.includes(zahlartWert(item.paymentMethod ?? receipt.paymentMethod));
}

/** Indizes des noch nicht stornierten Mitarbeiter-Trinkgelds mit ihrem Rest. */
function offenesTrinkgeld(receipt: Receipt, nowMs: number): Array<{ index: number; quantity: number }> {
  const rest = remainingQuantities(receipt, nowMs);
  return receipt.items
    .map((item, index) => ({ item, index, quantity: rest[index] ?? 0 }))
    .filter(({ item, quantity }) => quantity > 0 && istMitarbeiterTrinkgeld(item))
    .map(({ index, quantity }) => ({ index, quantity }));
}

/**
 * Noch nicht storniertes Mitarbeiter-Trinkgeld in Cent. Groesser 0 heisst: das Storno fragt
 * „Trinkgeld auch zurueckgeben?“ (auch beim Teilstorno). Inhaber-Trinkgeld ist Umsatz und folgt
 * der Ware -- dafuer gibt es keine Frage.
 */
export function openStaffTipCents(receipt: Receipt, nowMs: number = Date.now()): number {
  return offenesTrinkgeld(receipt, nowMs).reduce((s, { index, quantity }) => s + quantity * (receipt.items[index]?.priceCents ?? 0), 0);
}

/** Traegt der Beleg einen Wertgutschein (verkauft oder eingeloest)? Zwilling von storno-core.hatWertgutschein. */
function hatWertgutschein(receipt: Receipt): boolean {
  return (receipt.vouchers ?? []).some((v) => v != null && zahlartWert(v.type) === 'value');
}

/**
 * Fragt das Storno „Trinkgeld auch zurueckgeben?“ – nur bei noch offenem Mitarbeiter-Trinkgeld und
 * ohne Wertgutschein am Beleg. Einen Wertgutschein spiegelt nur ein Storno, der alles nimmt; darum
 * geht das Trinkgeld dort immer mit (der Server weist `refundTip: false` mit
 * `tip_keep_not_possible_with_voucher` ab), die Kasse zeigt stattdessen
 * `cancellation.tip_refunded_with_voucher` und sendet `refundTip: true`. Die Frage nach der Quelle
 * bleibt ([asksTipRefundSource]).
 */
export function asksRefundTip(receipt: Receipt, nowMs: number = Date.now()): boolean {
  return openStaffTipCents(receipt, nowMs) > 0 && !hatWertgutschein(receipt);
}

/**
 * Die Positionen, die nach der Antwort auf „Trinkgeld auch zurueckgeben?“ hinausgehen -- dieselbe
 * Regel wie im Backend. `items` fehlt = ganzer Beleg.
 * - Ja: zum Teilstorno kommt das offene Trinkgeld dazu; der ganze Beleg bleibt `undefined`.
 * - Nein: ohne das Mitarbeiter-Trinkgeld; der ganze Beleg wird zur Liste aller Restmengen ausser dem
 *   Trinkgeld (leer = nichts mehr zu stornieren). Ist kein Mitarbeiter-Trinkgeld mehr offen (keines
 *   oder schon storniert), bleibt der Wunsch, wie er ist – „Nein“ wirkt dann wie keine Wahl.
 */
export function cancellationItemsForTip(
  receipt: Receipt,
  items: readonly CancellationItem[] | undefined,
  refundTip: boolean,
  nowMs: number = Date.now(),
): CancellationItem[] | undefined {
  const trinkgeld = new Set(receipt.items.map((item, i) => (istMitarbeiterTrinkgeld(item) ? i : -1)).filter((i) => i >= 0));
  if (trinkgeld.size === 0) return items === undefined ? undefined : [...items];
  if (refundTip) {
    if (items === undefined) return undefined;
    const genannt = new Set(items.map((x) => x.index));
    return [...items, ...offenesTrinkgeld(receipt, nowMs).filter((x) => !genannt.has(x.index))];
  }
  if (items !== undefined) return items.filter((x) => !trinkgeld.has(x.index));
  if (offenesTrinkgeld(receipt, nowMs).length === 0) return undefined;
  const rest = remainingQuantities(receipt, nowMs);
  return rest.map((quantity, index) => ({ index, quantity })).filter((x) => x.quantity > 0 && !trinkgeld.has(x.index));
}

/**
 * Was dieses Storno bar zurueckgibt (positiv, Cent): mit Rueckzahlungen deren Barteil; ohne
 * (der Server spiegelt die eine Zahlung des Originals) alles, wenn das Original bar bezahlt war.
 * Bei mehr als einer Zahlung ohne Angabe 0: welcher Teil bar zurueckgeht, ist dann offen (ein
 * Teilstorno verlangt ohnehin `payments`). Beide Kassen schicken bei mehr als einer Zahlung darum
 * immer die Rueckzahlungen mit und rechnen hier mit ihnen.
 */
export function cancellationCashRefundCents(
  receipt: Receipt,
  payments: readonly ReceiptPaymentInput[] | undefined,
  dueCents: number,
): number {
  if (payments !== undefined) {
    return payments.reduce((s, z) => (zahlartWert(z.method) === 'cash' ? s - z.amountCents : s), 0);
  }
  const zahlungen = receipt.payments ?? [];
  if (zahlungen.length > 1) return 0;
  const methode = zahlungen.length === 1 ? zahlartWert(zahlungen[0]!.method) : zahlartWert(receipt.paymentMethod);
  return methode === 'cash' ? dueCents : 0;
}

/**
 * Fragt das Storno nach „Ja“ auch „Woher kommt das Trinkgeld zurueck?“ – nur, wenn das Bargeld des
 * Stornos (`cashRefundCents`, siehe [cancellationCashRefundCents]) das offene Mitarbeiter-Trinkgeld
 * deckt und die Mitarbeiterin wenigstens eines davon schon hatte. Bei Kartenrueckgabe geht es auf
 * die Karte zurueck; ueber Lohn behaltenes Trinkgeld kommt immer aus der Lade.
 */
export function asksTipRefundSource(receipt: Receipt, cashRefundCents: number, nowMs: number = Date.now()): boolean {
  // Ohne diese Frage (Karte) und mit `refundTip: true` gilt beim Server: aus der Lade, kein `direkt`.
  const offen = offenesTrinkgeld(receipt, nowMs);
  if (offen.length === 0) return false;
  if (!offen.some(({ index }) => hatteSie(receipt.items[index]!, receipt))) return false;
  return cashRefundCents >= openStaffTipCents(receipt, nowMs);
}
