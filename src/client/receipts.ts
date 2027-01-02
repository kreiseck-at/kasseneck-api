import {
  ReceiptType,
  type ReceiptTypeKey,
  KeckPaymentMethod,
  type KeckPaymentMethodKey,
  CreditCardProvider,
  VoucherAction,
  VoucherType,
} from '../enums/index.js';
import { istWertVerkauf, type IssuedVoucher, type ReturnIssuedVoucher } from '../models/voucher.js';
import type { ManualReceipt } from '../models/manual-receipt.js';
import { _externalInvoicePayments, type ExternalInvoicePaymentInput } from '../models/invoice-payment-ref.js';
import type { RidePlatform } from '../models/ride-platform.js';
import { type ReceiptNotice, readReceiptNotices } from '../models/foreign-tax.js';
import {
  type Receipt,
  type ReceiptCompany,
  type ReceiptCompanyPayload,
  type ReceiptPayloadRead,
  type ReceiptItem,
  type Voucher,
  fromReceiptCompanyPayload,
  fromReceiptPayload,
  toReceiptItemPayload,
  isDepositReturnItem,
  receiptItemTotalCents,
  toVoucherPayload,
  receiptItemIsValid,
  voucherIsValid,
  isNewFormVoucher,
  voucherServerFields,
  fromReceiptSummaryPayload,
  type ReceiptSummary,
  type ReceiptSummaryPayload,
  type ReportMonth,
  type CancellationAmountItem,
  type CancellationItem,
  type CancellationOf,
  type CancellationReason,
  isCancellationReason,
  isReturnDisposition,
  RETURN_DISPOSITIONS,
  isTipRefundSource,
  TIP_REFUND_SOURCES,
  type TipRefundSource,
  type ReturnDisposition,
  type ReceiptPaymentInput,
  type RegistrationInfo,
  type ReceiptEmailVia,
  RECEIPT_EMAIL_VIAS,
  readRegistrationInfo,
} from '../models/index.js';
import {
  RECEIPT_OUTPUT_ENTRIES_MAX,
  RECEIPT_OUTPUT_KINDS,
  RECEIPT_OUTPUT_RESULTS,
  receiptOutputsFromWire,
  type ReceiptOutput,
  type ReceiptOutputEntryErrorCode,
  type ReceiptOutputLogKind,
  type ReceiptOutputResult,
} from '../models/receipt-output.js';
import { VoucherCode } from '@kreiseck/validator';
import { parseServerTimeStamp, toViennaWallClock } from '../vienna-time.js';
import { euroToCents } from '../money.js';
import { KasseneckApiError, KasseneckValidationError, isKasseneckApiError, signiertGelesen } from './errors.js';
import type { InternerTransport } from './aufrufe.js';
import { buildReceiptLayout, type ReceiptLayout } from '../receipt/layout.js';
import type { PosPaperSize } from '../printing/escpos.js';
import type { SheetLogoSize } from '../receipt/blatt.js';

/**
 * Beleg-Endpunkte — Zwilling der Beleg-Aufrufe in
 * kasseneck_api/lib/kasseneck_api.dart.
 *
 * **Draht `/v3`, englisch.** Verkauf und Nullbeleg laufen ueber den
 * Endpunkt `createReceipt`; `sellReceipt` und `zeroReceipt` legen den
 * Belegtyp fest und reichen den Rest durch. Bezahlt wird immer ueber
 * `payments[]` (Pflicht unter `/v3`); `paymentMethod` und die Kartenfelder am
 * Beleg gibt es nicht mehr, die Kartenangaben stehen in der einzelnen
 * Zahlung. Den Zahlbetrag rechnet `receiptDueCents` vorher aus.
 * **[cancelReceipt] geht an den eigenen Endpunkt `cancelReceipt`**: der
 * Server negiert die Positionen des Originals, prueft Restmengen und Rechte
 * und verkettet beide Belege. Einen Storno ueber `createReceipt` gibt es
 * nicht mehr.
 *
 * **Kein Wiederholen fehlgeschlagener Aufrufe** (siehe transport.ts): ein
 * Beleg ist nicht folgenlos wiederholbar. Bei `outcome: 'unknown'`
 * (`receipt_outcome_unknown`, `cancellation_outcome_unknown`, Netz- oder
 * Serverfehler nach dem Senden) erst nachlesen, und bei
 * `payments_sum_mismatch` nennt [paymentsExpectedCents] den Betrag des
 * Servers; auch dann wiederholt das Paket nie selbst. Ausnahme fuer den
 * Aufrufer: ein Verkauf mit `idempotencyKey` darf nach einem unklaren Ausgang
 * unveraendert mit **demselben** Schluessel erneut hinaus (siehe
 * [ReceiptCommonOptions.idempotencyKey]).
 *
 * **Kassen-Benutzer-Weg (`registerUserAuth`, Browser-Kasse):** Von den
 * Endpunkten dieser Datei setzen [listMyReceipts], [getReceipt],
 * [createReceipt] und [generateFullReceiptId] ein `allowRegisterUser` — der
 * Browser-Kasse steht hier also alles offen ausser [getFirstReceiptDate];
 * siehe den Hinweis dort. Dieses Paket bildet das **nicht** nach — wer darf,
 * entscheidet allein das Backend. Der Hinweis steht hier, damit ein Leser
 * nicht raten muss.
 */

/** Gemeinsame Zusatzangaben aller Belegarten (Nutzlast von `createReceipt`). */
export interface ReceiptCommonOptions {
  /** Kundendaten fuer den Belegkopf; gehen als `\n`-verbundene Zeichenkette raus. */
  customerDetails?: string[];
  /**
   * Gewaehlter Kunde (`searchMyCustomers`, `searchCustomers`): der Server liest ihn, friert ihn am Beleg ein
   * (`receipt.customer`) und druckt, was die Rechnung braucht. Nur bei `standard` und `training`, nie zusammen mit
   * [customerDetails]. Gibt es ihn nicht mehr: `customer_not_found`, keine Belegnummer verbraucht.
   */
  customerId?: string;
  /** Steht der Kunde auf dem Beleg? Ohne Angabe die am Kunden gemerkte Wahl. Nur zusammen mit [customerId]. */
  printCustomer?: boolean;
  /** Rechtshinweise (z. B. Reverse Charge); gehen als `\n`-verbundene Zeichenkette raus. */
  legalMessage?: string[];
  /** Freier Bezeichner des Aufrufers (Projekt, Auftrag, Schicht). */
  customProjectId?: string;
  /**
   * Nacherfassung eines Handbelegs (siehe [ManualReceipt]); nur bei
   * `standard`. Geprueft wird am Server, die Eingabe geht unveraendert hinaus.
   */
  manualReceipt?: ManualReceipt;
  /**
   * Trinkgeld in Cent — als Zahl (an den angemeldeten Kassen-Benutzer, Zahlart
   * des Belegs) oder als [TipOptions]. Das Backend bucht daraus signierte
   * Positionen `kind:'tip'` (Mitarbeiter 0 % als Durchlaeufer, Inhaber
   * anteilig je Steuersatz). Nur auf `standard` und `training`.
   */
  tip?: number | TipOptions;
  /**
   * Lade, in deren Kassenstand der Beleg zaehlt (Schichtbetrieb, Geraete-
   * Einstellung `drawerId`). Ohne Angabe gilt die Lade des Geraets bzw. die
   * Hauptlade der Kasse. Leer oder kein Text: wirft vor dem Senden.
   */
  drawerId?: string;
  /**
   * Pfand & Leergut: nur mit `true` leitet der Server die Pfandzeilen aus den Artikeln (`deposits`) selbst ab und
   * rechnet den Betrag. Ohne Angabe (Vorgabe) und mit `false` leitet er keine ab; ausdrueckliche Zeilen `deposit` ohne
   * `articleId` und `deposit_return` bleiben in jedem Fall erlaubt.
   */
  autoDeposits?: boolean;
  /**
   * Pfand & Leergut: der Verkauf wird vor Ort verzehrt (`true`) oder mitgenommen (`false`). Ohne Angabe gilt die
   * Vorgabe der Kasse (`CashRegisterDeposit.onPremisesDefault`). Nur ein Wahrheitswert; anderes wirft vor dem Senden.
   */
  onPremises?: boolean;
  /**
   * Schutz vor einem zweiten Beleg, wenn die Antwort verloren geht (Netzabbruch,
   * Zeitablauf, `outcome: 'unknown'`). Gilt je Kasse: dieselbe Anfrage mit
   * demselben Schluessel liefert den schon signierten Beleg zurueck, ohne neuen
   * Beleg, ohne Zaehlerschritt (beim `…WithCompany`-Aufruf mit `replayed: true`;
   * Klartext-Codes neu verkaufter Gutscheine nur beim ersten Mal). Derselbe
   * Schluessel mit anderem Inhalt wird mit `idempotency_conflict` abgewiesen,
   * geschrieben wird dann nichts.
   *
   * Empfohlen ist eine eigene, stabile Kennung des Vorgangs (Bestellnummer,
   * Nummer des Ersatzbelegs), nie eine je Versuch neu erzeugte: nach einem
   * unklaren Ausgang geht dieselbe Anfrage mit **demselben** Schluessel erneut
   * hinaus; ein neuer Schluessel waere ein zweiter Beleg. Bei der Nacherfassung
   * ([manualReceipt]) sperrt der Server dieselbe Handbeleg-Nummer am selben Tag
   * zusaetzlich mit `manual_receipt_duplicate`.
   *
   * Text mit 1 bis 120 Zeichen (Laenge wie `String.length`), geht unveraendert
   * hinaus. Leer, nur Leerraum, laenger oder kein Text: wirft vor dem Senden,
   * nie gekuerzt. Ohne Angabe (oder `null`) bleibt der Aufruf wie bisher.
   */
  idempotencyKey?: string;
}

/** Trinkgeld mit eigener Zahlart und/oder Empfaengern (Kassen-Benutzer-IDs, Summe = cents). */
export interface TipOptions {
  cents: number;
  /** Zahlart des Trinkgelds; bei mehreren Zahlarten Pflicht (`tip_payment_method_required`). */
  paymentMethod?: KeckPaymentMethod | KeckPaymentMethodKey;
  /** Empfaenger; ohne Angabe der angemeldete Kassen-Benutzer. Summe der cents = cents. */
  recipients?: TipRecipientShare[];
  /**
   * Hat der Empfaenger das Geld schon? `true` = ja (Bargeld mitgenommen,
   * Kartentrinkgeld sofort aus der Lade ausgezahlt), `false` = der Betrieb
   * behaelt es und schuldet es.
   *
   * Entscheidend ist NICHT die Zahlart, sondern der Besitz -- § 2j Abs 2 AVRAG
   * kennt beide Faelle. Ohne Angabe gilt die Voreinstellung des Betriebs (bar:
   * schon erhalten, bargeldlos: einbehalten); diese Angabe braucht es nur fuer
   * die Ausnahme.
   *
   * NUR mit dem Recht `tipAssign` bei persoenlicher Anmeldung: das Merkmal
   * entscheidet, ob der Betrieb Geld schuldet, und gewoehnliches Personal soll
   * das nicht am Geraet umstellen koennen. Ueber einen Geraete-API-Schluessel
   * (ohne angemeldeten Kassen-Benutzer) gilt die Einschraenkung nicht.
   */
  receivedImmediately?: boolean;
  /**
   * Bar-Trinkgeld „gleich behalten“: die Mitarbeiterin steckt das Trinkgeld
   * beim Verkauf gleich ein. Der Beleg bleibt, wie er ist (signiert, im DEP);
   * nur im Kassenstand zaehlt der Betrag nicht ins Bar-Soll und gilt sofort als
   * „genommen“. Nur `true` geht hinaus. Der Server nimmt es nur bei
   * Mitarbeiter-Trinkgeld, bar und sofort erhalten; sonst faellt es still weg.
   * Vorbelegung des Schalters: [posTipKeptByDefault] der Kassen-Einstellungen.
   */
  keptByEmployee?: boolean;
}

export interface TipRecipientShare {
  registerUserId: string;
  cents: number;
}

/** Belegtyp und Inhalt, die vollstaendige Eingabe von [createReceipt]. */
export interface CreateReceiptOptions extends ReceiptCommonOptions {
  receiptType: ReceiptType | ReceiptTypeKey;
  /**
   * Zahlungen (siehe [ReceiptPaymentInput]); bei `standard` und `training`
   * Pflicht, auch leer, wenn der Zahlbetrag 0 ist. Null- und Startbeleg
   * nehmen keine (`payments_not_allowed`). Die Summe muss
   * [receiptDueCents] treffen.
   */
  payments?: ReceiptPaymentInput[];
  items?: ReceiptItem[];
  vouchers?: Voucher[];
  /**
   * Zahlung auf Rechnungen aus fremder Software, statt `items` (Server 2026-12; nur ueber `https://api.kasseneck.at/v3`
   * und nur bei `standard` und `training`). Die Positionen schreibt der Server. Nicht zusammen mit `items`, `vouchers`,
   * `tip`, `payments[].tipCents` oder `autoDeposits`; die Summe der Zahlungen ist die Summe der `amountCents`.
   */
  invoicePayments?: ExternalInvoicePaymentInput[];
  /**
   * Fahrt ueber eine Plattform: `uber`, `bolt` oder `freenow` ([RIDE_PLATFORMS]; Server 2027-01). Bezahlt wird daneben wie
   * immer ueber `payments`, bar oder mit Karte. Ohne Angabe eine direkte Fahrt. Nur bei `standard` und `training`, nicht mit
   * `online`, `invoicePayments` oder den alten Zahlungsarten `uberApp` bis `boltCard`; das prueft der Server
   * (`invalid_platform`, `platform_not_allowed`, `platform_payment_method_conflict`). Der Storno uebernimmt sie von selbst.
   */
  platform?: RidePlatform | (string & {});
}

/**
 * Verkauf: Positionen, Gutscheine, Trinkgeld und die Zahlungen. Die
 * Kartenangaben (`provider`, `providerPaymentId`, `providerData`) stehen in
 * der einzelnen Zahlung; die Summe der Zahlungen ist [receiptDueCents].
 */
export interface SellReceiptOptions extends ReceiptCommonOptions {
  payments: ReceiptPaymentInput[];
  items?: ReceiptItem[];
  vouchers?: Voucher[];
  /**
   * Zahlung auf Rechnungen aus fremder Software, statt `items` (Server 2026-12; nur ueber `https://api.kasseneck.at/v3`
   * und nur bei `standard` und `training`). Die Positionen schreibt der Server. Nicht zusammen mit `items`, `vouchers`,
   * `tip`, `payments[].tipCents` oder `autoDeposits`; die Summe der Zahlungen ist die Summe der `amountCents`.
   */
  invoicePayments?: ExternalInvoicePaymentInput[];
  /**
   * Fahrt ueber eine Plattform: `uber`, `bolt` oder `freenow` ([RIDE_PLATFORMS]; Server 2027-01). Bezahlt wird daneben wie
   * immer ueber `payments`, bar oder mit Karte. Ohne Angabe eine direkte Fahrt. Nur bei `standard` und `training`, nicht mit
   * `online`, `invoicePayments` oder den alten Zahlungsarten `uberApp` bis `boltCard`; das prueft der Server
   * (`invalid_platform`, `platform_not_allowed`, `platform_payment_method_conflict`). Der Storno uebernimmt sie von selbst.
   */
  platform?: RidePlatform | (string & {});
}

/**
 * Storno ueber den Endpunkt `cancelReceipt` (Backend: storno-endpoints.js).
 * Der Server negiert die Positionen, prueft Restmengen und Rechte, verkettet
 * Original und Storno-Beleg. Bezug entweder als Beleg-Objekt (`receipt`) oder
 * als Kasse + Beleg-ID.
 */
export type CancelReceiptOptions = {
  /** Grund aus dem Katalog — Pflicht, nur der Anzeigetext landet am Bon. */
  reason: CancellationReason;
  /**
   * Teilstorno: Positionen (Index im Original) mit einer Menge (`quantity`) oder einem freien Betrag
   * (`amountCents`, ganze Cent brutto; Server 2026-12). Verschiedene Positionen duerfen beides mischen, eine
   * Position nie. Ein Betrag braucht [idempotencyKey]: anders als eine Menge ginge er bei einer Wiederholung
   * sonst ein zweites Mal durch. Fehlt = Vollstorno der Restmengen.
   */
  items?: (CancellationItem | CancellationAmountItem)[];
  /**
   * `true`: die Rabattzeilen des Belegs gehen anteilig mit der stornierten Ware zurueck (Server 2026-12). 3 x 10,00 mit 6,00
   * Rabatt: ein Stueck bringt 8,00 statt 10,00. Rabattzeilen in `items` zaehlen dann nicht. Wer [payments] selbst nennt,
   * rechnet den Anteil mit [proratedDiscountCents]. Ohne das Feld gilt genau, was in `items` steht; ginge damit mehr
   * zurueck als bezahlt, lehnt der Server ab (`cancellation_refund_exceeds_payment`).
   */
  prorateDiscount?: boolean;
  /**
   * Storno, der waehrend eines Ausfalls auf Papier geschrieben wurde (Server 2026-12): der Zettel des Stornos mit
   * eigener Nummer, immer einzeln (ohne `numberTo` und `count`), nicht zusammen mit [refundAs]. Zuerst den Verkauf
   * nacherfassen, dann seinen Storno. Die Regeln prueft der Server ([MANUAL_RECEIPT_ERROR_CODES]).
   */
  manualReceipt?: ManualReceipt;
  /** Interne Anmerkung (≤ 200 Zeichen), wird gespeichert, nie gedruckt. */
  note?: string;
  /**
   * Wohin die Ware der stornierten Artikelzeilen geht (Lager-Kern Stufe 2):
   * Vorgabe fuer alle Positionen, je Position abweichend ueber
   * `items[].returnDisposition`. Fehlt beides, bucht der Server `restock`.
   * Zeilen ohne `articleId` bucht er nie. Ein falscher Wert geht nicht hinaus;
   * der Server meldete ihn als `invalid_return_disposition`.
   */
  returnDisposition?: ReturnDisposition;
  /**
   * Rueckzahlung je Zahlung (Betraege negativ, `refundOf` = `id` der
   * Originalzahlung). Ohne Angabe spiegelt der Server die Restbetraege jeder
   * Originalzahlung (Ausnahme Storno einer Gutschein-Auszahlung: genau eine
   * positive Barzahlung ohne `refundOf`); ein Teilstorno eines Belegs mit
   * mehreren Zahlungen braucht sie (`cancellation_payments_required`).
   *
   * **Karten-Storno:** `provider`, `providerPaymentId` und `providerData`
   * beschreiben die ERSTATTUNG am Terminal, nie die Originalzahlung. Die
   * Kennung der Originalzahlung (fuer die Rueckbuchung am Terminal) steht in
   * `payments[].providerPaymentId` des Originals; die liefert nur der
   * Kassenweg (Kanal `app`, `registerUserAuth`).
   */
  payments?: ReceiptPaymentInput[];
  /** Lade, in deren Kassenstand der Storno zaehlt; wie bei [ReceiptCommonOptions.drawerId]. */
  drawerId?: string;
  /**
   * Antwort auf „Trinkgeld auch zurueckgeben?“ (Schichten-Spec, Nachtrag 5). `false`: ohne das
   * Mitarbeiter-Trinkgeld (ohne `items` = alle Restmengen ausser dem Trinkgeld); `true` mit `items`:
   * das noch offene Trinkgeld kommt dazu. Fehlt = wie bisher (ein Vollstorno nimmt es mit). Die
   * Positionen dazu rechnet [cancellationItemsForTip]. An einem Beleg mit Wertgutschein gibt es
   * `false` nicht (`tip_keep_not_possible_with_voucher`, siehe [asksRefundTip]).
   */
  refundTip?: boolean;
  /**
   * Antwort auf „Woher kommt das Trinkgeld zurueck?“, nur bei Barrueckgabe ([asksTipRefundSource]):
   * `drawer` aus der Lade, `employee` gibt die Mitarbeiterin direkt. Nicht zusammen mit
   * `refundTip: false`. Der Server weist eine Quelle ohne Bargeld-Deckung ab
   * (`tip_refund_source_requires_cash`). `refundTip: true` ohne Quelle heisst bei Barrueckgabe:
   * aus der Lade (kein „gibt die Mitarbeiterin direkt“).
   */
  tipRefundSource?: TipRefundSource;
  /**
   * Rueckgabe als Gutschein (Server 2026-11): `voucher` -- statt Geld bekommt der Kunde einen neuen
   * Mehrzweck-Gutschein der Rueckgabe-Sorte (`vouchers.returnType` aus `getKasseSettings` bzw.
   * `listVoucherTypes`). Ueber den Kassenweg mit einem Kassen-Benutzer, der Gutscheine verkaufen darf,
   * und seit dem Server vom Dezember 2026 auch mit dem API-Schluessel des Betriebs. Nur ohne `payments`
   * (der Server baut die Rueckzahlung selbst; ein Mitarbeiter-Trinkgeld geht bar zurueck). Braucht
   * [idempotencyKey]. Den Klartext-Code liefert [CancelReceiptResult.issuedVouchers] genau einmal; ist die
   * Antwort verloren, gibt dieselbe Anfrage mit demselben Schluessel den Beleg ohne Code zurueck, der Code
   * kommt dann ueber `reprintVoucherLabel`.
   */
  refundAs?: 'voucher';
  /**
   * Schluessel der Wiederholung (1 bis 120 Zeichen), Pflicht mit [refundAs] und mit einem Betrag in [items]: die Kasse erzeugt ihn beim
   * Oeffnen der Bestaetigung und schickt ihn bei jedem erneuten Senden mit. Gleicher Schluessel, gleicher
   * Inhalt = derselbe Beleg (`replayed`), nie ein zweiter Gutschein; anderer Inhalt = `idempotency_conflict`.
   */
  idempotencyKey?: string;
} & ({ receipt: Receipt; cashregisterId?: string; originalReceiptId?: string } | { receipt?: undefined; cashregisterId: string; originalReceiptId: string });

/** Antwort von [cancelReceipt]: Storno-Beleg, Bezug, Restmengen des Originals danach. */
export interface CancelReceiptResult {
  receipt: Receipt;
  cancellationOf: CancellationOf;
  remaining: number[];
  /** Nur, wenn am Original schon ein Betrag erstattet wurde: was je Position noch erstattbar ist, in Cent. */
  remainingCents?: number[];
  /** Nur mit `refundAs: 'voucher'`: der ausgegebene Gutschein (Klartext-Code nur beim ersten Mal). */
  issuedVouchers?: ReturnIssuedVoucher[];
  /** Nur bei einer Wiederholung mit demselben `idempotencyKey`: `true`, es entstand kein neuer Beleg. */
  replayed?: true;
}

/**
 * Beleg **und** die Firmen-/Druckdaten derselben Antwort — das Ergebnis der
 * `…WithCompany`-Varianten. Das Backend liefert beides in einem Aufruf
 * (functions/index.js); wer den Beleg drucken oder anzeigen will, braucht
 * beides und soll dafuer keinen zweiten Aufruf machen muessen.
 */
export interface ReceiptWithCompany {
  receipt: Receipt;
  /** Kopf/Fuss, wie sie fuer DIESEN Beleg gelten (eingefrorene Version des Backends). */
  company: ReceiptCompany;
  /** Beleg einer Testumgebung (Aufdruck TESTKASSE). */
  testCashregister: boolean;
  /** Produktionskonto mit Test-Signatureinheit (Aufdruck TESTSIGNATUR). */
  testSignature: boolean;
  /** Kennung der Kopf-Version; null bei Altbeleg ohne Zuordnung. */
  headerVersionId: string | null;
  /**
   * Vom Backend gebautes Zeilenmodell (`data.layout`, Regelwerk des Belegs,
   * 80 mm); null, wenn nicht mitgeliefert. Es geht unveraendert an
   * `escPosLayoutBytes`, `eposPrintXml`, `receiptSheet` und die React-Ansichten.
   * Drucken und anzeigen ueber [receiptLayoutFromResult].
   */
  layout: ReceiptLayout | null;
  /**
   * Registrierdaten fuer den Block „Prüfangaben“ (Nullbelege, Regelwerk 2),
   * fuer Clients, die das Layout selbst bauen; null bei anderen Belegen.
   */
  registrationInfo: RegistrationInfo | null;
  /**
   * Groesse des Firmenlogos am Beleg (`logo_scale`). Bildschirm, Bon und PDF
   * setzen das Logo in genau dieser Stufe; fehlt der Wert, gilt `M`.
   */
  logoScale: SheetLogoSize;
  /**
   * Ausgaben des Belegs (`data.outputs`, nur `getReceipt` unter `/v3`): die
   * neuesten 20, neueste zuerst. Fehlt, wenn die Antwort keine Liste traegt
   * (Verkauf, `/api`). Gelesen nach [ReceiptOutput]; ein kaputter Eintrag
   * faellt weg, der Beleg bleibt lesbar.
   */
  outputs?: ReceiptOutput[];
  /**
   * Nur nach einem Verkauf mit `idempotencyKey`: `true`, wenn der Server den
   * schon signierten Beleg zu diesem Schluessel zurueckgab (Wiederholung, kein
   * neuer Beleg). Fehlt sonst, auch beim ersten Verkauf mit Schluessel.
   */
  replayed?: true;
  /**
   * Nur nach einem Verkauf (`createReceipt`), der Gutscheine ausgibt: je verkauftem Gutschein ein Eintrag mit
   * dem Klartext-Code fuer das Etikett. Der Code kommt **nur in dieser Antwort**: nicht speichern, nicht
   * protokollieren, nach dem Druck verwerfen; am Beleg steht er nie. Eine Wiederholung mit demselben
   * `idempotencyKey` (`replayed`) traegt keine Codes; dann `voucherId` am Beleg und `reprintVoucherLabel`.
   * Ein unlesbarer Eintrag (ohne `id` oder ohne `code`) faellt weg, der Beleg bleibt. Fehlt das Feld in der
   * Antwort, fehlt es auch hier.
   */
  issuedVouchers?: IssuedVoucher[];
  /**
   * Nur nach einem Verkauf auf einem veralteten Weg (Server 2026-11: Wertgutschein der Altform mit frei getipptem
   * Code, `type: 'value'`): der Hinweis des Servers (englisch). Der Beleg gilt; kuenftig den Gutschein als
   * Fremdgutschein (`source: 'external'`) bzw. als eigenen ueber eine Sorte senden. Fehlt sonst.
   */
  deprecation?: string;
  /**
   * Nur nach einem Verkauf und nur in der ersten Antwort: Hinweise zum ausgestellten Beleg ([RECEIPT_NOTICE_CODES]), etwa
   * dass ein Firmenkunde eine Rechnung braucht. Der Beleg gilt. Fehlt ohne Hinweis.
   */
  notices?: ReceiptNotice[];
}

/**
 * Das Zeilenmodell zum Drucken und Anzeigen eines Belegs aus einer Antwort.
 *
 * **Ein Server-Layout gewinnt immer.** Liefert der Server `data.layout`, gilt
 * genau dieses, in seiner Breite (80 mm): im oeffentlichen Kanal traegt nur
 * es den Kartenblock (der Beleg selbst kommt dort ohne Anbieterdaten), und
 * Bildschirm, Bon und PDF zeigen so denselben Beleg. Fehlt es, wird das
 * Layout hier gebaut, mit den Angaben derselben Antwort (`testCashregister`,
 * `testSignature`, `registrationInfo`) und in `fallbackPaperSize` (Vorgabe
 * `mm58` wie in 0.x). Die Druckbreite waehlt allein der Druckweg
 * (`paperSize` bei `escPosLayoutBytes`, `charsPerLine` bei ePOS und Blatt), nie
 * dieser Helfer.
 */
export function receiptLayoutFromResult(result: ReceiptWithCompany, options: { fallbackPaperSize?: PosPaperSize } = {}): ReceiptLayout {
  for (const name of Object.keys(options)) {
    if (name !== 'fallbackPaperSize') {
      throw new KasseneckValidationError('receiptLayoutFromResult', `Unbekannte Option "${name}" (die Druckbreite waehlt der Druckweg)`, 'request');
    }
  }
  if (result.layout != null) return result.layout;
  return buildReceiptLayout(result.receipt, result.company, {
    paperSize: options.fallbackPaperSize ?? 'mm58',
    testCashregister: result.testCashregister,
    testSignature: result.testSignature,
    registrationInfo: result.registrationInfo,
  });
}

/**
 * Gemeinsame Umsetzung aller Belegarten (Zwilling von `_createReceipt`).
 * Bewusst **nicht** Teil der Paketoberflaeche: der Belegtyp gehoert nicht in
 * die Hand des Aufrufers, sondern zu einem der benannten Aufrufe darunter.
 */
export async function createReceipt(rufen: InternerTransport, options: CreateReceiptOptions): Promise<Receipt> {
  const daten = await createReceiptRufen(rufen, options);
  return signiertGelesen('createReceipt', () => belegAusHuelle(daten, 'createReceipt'));
}

/** Wie [createReceipt], liest aus derselben Antwort zusaetzlich die Firmendaten. */
async function createReceiptWithCompany(
  rufen: InternerTransport,
  options: CreateReceiptOptions,
): Promise<ReceiptWithCompany> {
  const daten = await createReceiptRufen(rufen, options);
  const ergebnis = signiertGelesen('createReceipt', () => belegMitFirmaAusHuelle(daten, 'createReceipt'));
  const gutscheine = ausgegebeneGutscheine(daten);
  return gutscheine !== undefined ? { ...ergebnis, issuedVouchers: gutscheine } : ergebnis;
}

/**
 * `issuedVouchers` einer Verkaufsantwort, nur was dasteht: keine Liste, kein Feld. Ein Eintrag ohne
 * `id` oder ohne `code` als Text faellt weg; nie ein Wurf (der Beleg ist schon signiert). Der Code
 * steht in keiner Meldung dieses Lesers.
 */
function ausgegebeneGutscheine(daten: unknown): IssuedVoucher[] | undefined {
  const liste = daten !== null && typeof daten === 'object' ? (daten as { issuedVouchers?: unknown }).issuedVouchers : undefined;
  if (!Array.isArray(liste)) return undefined;
  return liste.filter((v): v is IssuedVoucher => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const o = v as { id?: unknown; code?: unknown };
    return typeof o.id === 'string' && o.id !== '' && typeof o.code === 'string' && o.code.trim() !== '';
  });
}

/**
 * Sendet `createReceipt`; die Gutschein-Codes der Nutzlast gelten als Geheimnis
 * (normiert und formatiert): der Transport siebt Ursachen und Details, ein
 * Servertext, der den Code wiederholt, wird hier geschwaerzt.
 */
async function createReceiptRufen(rufen: InternerTransport, options: CreateReceiptOptions): Promise<unknown> {
  // Der Code geht so hinaus, wie er getippt wurde: die getippte Schreibweise (auch ungueltig,
  // etwa mit falscher Pruefziffer) zaehlt ebenso als Geheimnis wie normiert und formatiert.
  // Kurze Reste (Endung mit vier Zeichen) werden nie eingetragen.
  const geheim = [...new Set((options.vouchers ?? []).flatMap((v) => {
    if (typeof v.code !== 'string') return [];
    const roh = v.code.trim();
    const geprueft = VoucherCode.validate(v.code);
    const liste = geprueft.ok ? [geprueft.normalized, VoucherCode.format(geprueft.normalized)] : [];
    if (roh.length >= 8) liste.push(roh);
    return liste;
  }))].sort((a, b) => b.length - a.length);
  try {
    return await rufen('createReceipt', createReceiptParams(options), undefined, geheim);
  } catch (fehler) {
    if (fehler instanceof KasseneckApiError && geheim.some((g) => fehler.serverMessage.includes(g))) {
      const text = geheim.reduce((t, g) => t.split(g).join('****'), fehler.serverMessage);
      throw new KasseneckApiError('createReceipt', text, fehler.details, fehler.code);
    }
    throw fehler;
  }
}

/**
 * Baut die Nutzlast von `createReceipt` und prueft die Eingabe. Wirft, bevor
 * irgendetwas rausgeht — ein Beleg ist nicht folgenlos wiederholbar.
 */
export function createReceiptParams(options: CreateReceiptOptions): Record<string, unknown> {
  const typ = belegtyp(options.receiptType);
  const { items, vouchers } = options;

  // Unter /v3 weist der Server diese Felder ab (payment_method_not_supported);
  // ein Aufrufer ohne Typen erfaehrt es hier, bevor etwas hinausgeht.
  const altfeld = ALTE_ZAHLFELDER.find((feld) => (options as unknown as Record<string, unknown>)[feld] != null);
  if (altfeld != null) {
    throw eingabefehler(`${altfeld} gibt es unter /v3 nicht mehr: Zahlungen und Kartenangaben gehen als payments hinaus.`);
  }
  if (typ.value === ReceiptType.cancellation.value) {
    throw eingabefehler('Ein Storno geht nur ueber cancelReceipt (Bezug, Grund, Restmengen).');
  }

  // Gutschein-Positionen setzt nur der Server; vor jeder anderen Positionspruefung.
  if (items?.some((item) => item.kind === 'voucher' || item.kind === 'voucher_float') ?? false) {
    throw eingabefehler('voucher_invalid: Gutschein-Positionen (kind voucher, voucher_float) setzt nur der Server.');
  }

  // Pfandzeilen setzt der Server aus den Artikeln: eine Zeile `deposit` mit `articleId` waere doppelt gemeint.
  if (items?.some((item) => item.kind === 'deposit' && item.articleId != null && item.articleId !== '') ?? false) {
    throw eingabefehler('invalid_deposit: Eine Pfandzeile (kind deposit) traegt keine articleId; der Server setzt sie aus dem Artikel (autoDeposits).');
  }
  for (const feld of ['autoDeposits', 'onPremises'] as const) {
    const wert = options[feld];
    if (wert !== undefined && typeof wert !== 'boolean') {
      throw eingabefehler(`${feld} muss true oder false sein (oder weglassen).`);
    }
  }

  const rechnungen = options.invoicePayments == null ? undefined : gepruefteRechnungen(options, typ.value);

  if (typ.needsItems && rechnungen === undefined) {
    // Ein reiner Gutscheinverkauf ist ein Umsatz ohne Positionen, deshalb
    // zaehlt er hier wie eine Position (wie im Flutter-Vorbild).
    // (Eine Auszahlung der neuen Form braucht ebenfalls keine Positionen.)
    const hatVerkaufsgutschein = vouchers?.some((v) => v.action === VoucherAction.sell || v.action === VoucherAction.payout) ?? false;
    if ((items == null || items.length === 0) && !hatVerkaufsgutschein) {
      throw eingabefehler(`Positionen sind Pflicht bei receiptType "${typ.value}" und duerfen nicht leer sein.`);
    }
    if (items?.some((item) => !receiptItemIsValid(item)) ?? false) {
      throw eingabefehler('Ungueltige Position uebergeben.');
    }
  }

  const params: Record<string, unknown> = { receiptType: typ.value };
  if (rechnungen !== undefined) params['invoicePayments'] = rechnungen;

  if (vouchers != null && vouchers.length > 0) {
    if (!typ.allowsVouchers) {
      throw eingabefehler(`Gutscheine sind nicht erlaubt bei receiptType "${typ.value}".`);
    }
    const serverfeld = vouchers.flatMap(voucherServerFields)[0];
    if (serverfeld != null) {
      throw eingabefehler(`voucher_invalid: Das Feld ${serverfeld} setzt nur der Server.`);
    }
    if (typ.value === ReceiptType.training.value && vouchers.some(isNewFormVoucher)) {
      throw eingabefehler('Gutscheine der neuen Form gibt es nicht auf Schulungsbelegen (receiptType training).');
    }
    // Gutscheine Stufe 4b: ein Wertgutschein nur ueber eine Sorte, die Sorte nur an einem solchen Verkauf.
    if (vouchers.some((voucher) => istWertVerkauf(voucher) && voucher.typeId == null)) {
      throw eingabefehler('voucher_type_required: Ein Mehrzweck- oder Einzweckgutschein wird nur ueber eine Gutschein-Sorte verkauft (typeId aus getKasseSettings vouchers.types).');
    }
    if (vouchers.some((voucher) => voucher.typeId != null && !istWertVerkauf(voucher))) {
      throw eingabefehler('voucher_invalid: typeId gehoert nur an den Verkauf eines Mehrzweck- oder Einzweckgutscheins.');
    }
    if (vouchers.some((voucher) => !voucherIsValid(voucher))) {
      throw eingabefehler('Ungueltiger Gutschein uebergeben.');
    }
    const kombinationsfehler = checkVoucherCombinationError(vouchers, items ?? []);
    if (kombinationsfehler != null) {
      throw eingabefehler(kombinationsfehler);
    }
    params['vouchers'] = alsNutzlast(vouchers, toVoucherPayload);
  }

  if (items != null && items.length > 0) {
    params['items'] = alsNutzlast(items, toReceiptItemPayload);
  } else if (items != null && (vouchers?.some(isNewFormVoucher) ?? false)) {
    // Verkauf/Auszahlung der neuen Form ohne Positionen: die leere Liste geht
    // mit, wie der Vertrag es zeigt (Altform ohne Positionen bleibt byte-gleich).
    params['items'] = [];
  }

  const umsatz = typ.value === ReceiptType.standard.value || typ.value === ReceiptType.training.value;
  if (umsatz) {
    // Pflicht unter /v3 (payments_required); eine leere Liste ist erlaubt,
    // wenn nichts zu zahlen ist (Rabatt deckt alles).
    if (options.payments == null) {
      throw eingabefehler('payments fehlt: unter /v3 ist die Zahlungsliste Pflicht (Summe = receiptDueCents).');
    }
    // Beleg nur aus Gutschein-Auszahlungen (Server gutschein-beleg.istNurAuszahlung):
    // genau eine Barzahlung ueber den negativen Zahlbetrag.
    // Wie der Server erst nach dem Anhaengen des Trinkgelds: eine Trinkgeldzeile ist keine Gutscheinzeile.
    const nurAuszahlung = (vouchers?.length ?? 0) > 0 && vouchers!.every((v) => v.action === VoucherAction.payout)
      && (items?.length ?? 0) === 0 && options.tip == null;
    // Leergut-Auszahlung (Server pfand-core istLeergutAuszahlung): Leergut auf dem Beleg und eine negative Zahlung.
    const leergut = (items ?? []).filter(isDepositReturnItem);
    const leergutAuszahlung = leergut.length > 0 && Array.isArray(options.payments)
      && options.payments.some((z) => typeof z?.amountCents === 'number' && z.amountCents < 0);
    const leergutSummeCents = leergutAuszahlung
      ? leergut.reduce((summe, p) => summe + Math.abs(receiptItemTotalCents(p)), 0)
      : undefined;
    params['payments'] = gepruefteZahlungen(options.payments, false, 'createReceipt', nurAuszahlung || leergutAuszahlung, false, leergutSummeCents);
  } else if (options.payments != null) {
    throw eingabefehler(`payments sind bei receiptType "${typ.value}" nicht erlaubt.`);
  }

  if (options.tip != null) {
    if (!umsatz) {
      throw eingabefehler(`Trinkgeld ist nur bei receiptType standard oder training moeglich, nicht bei "${typ.value}".`);
    }
    params['tip'] = gepruefterTip(options.tip);
  }

  if (options.platform != null) {
    if (typeof options.platform !== 'string' || options.platform.trim() === '') {
      throw eingabefehler('platform muss eine Plattform nennen, zum Beispiel uber (oder weglassen).');
    }
    params['platform'] = options.platform;
  }
  if (options.customProjectId != null) {
    params['customProjectId'] = options.customProjectId;
  }
  if (options.manualReceipt != null) {
    if (typ !== ReceiptType.standard) {
      throw eingabefehler(`manualReceipt ist nur bei receiptType standard moeglich, nicht bei "${typ.value}".`);
    }
    params['manualReceipt'] = options.manualReceipt;
  }
  if (options.customerDetails != null) {
    params['customerDetails'] = options.customerDetails.join('\n');
  }
  if (options.customerId !== undefined) {
    if (!umsatz) throw eingabefehler(`customerId ist nur bei receiptType standard oder training moeglich, nicht bei "${typ.value}".`);
    if (typeof options.customerId !== 'string' || options.customerId.trim() === '') throw eingabefehler('customerId muss eine Kennung sein (oder weglassen).');
    if (options.customerDetails != null) throw eingabefehler('customerId und customerDetails schliessen einander aus.');
    params['customerId'] = options.customerId;
  }
  if (options.printCustomer !== undefined) {
    if (options.customerId === undefined) throw eingabefehler('printCustomer gehoert nur zu customerId.');
    if (typeof options.printCustomer !== 'boolean') throw eingabefehler('printCustomer muss ein Wahrheitswert sein (oder weglassen).');
    params['printCustomer'] = options.printCustomer;
  }
  if (options.legalMessage != null) {
    params['legalMessage'] = options.legalMessage.join('\n');
  }
  if (options.drawerId !== undefined) {
    params['drawerId'] = ladeKennung('createReceipt', options.drawerId);
  }
  if (options.idempotencyKey != null) {
    params['idempotencyKey'] = belegSchluessel(options.idempotencyKey);
  }
  if (options.autoDeposits !== undefined) params['autoDeposits'] = options.autoDeposits;
  if (options.onPremises !== undefined) params['onPremises'] = options.onPremises;

  return params;
}

/**
 * `invoicePayments` (Zahlung auf Rechnungen aus fremder Software): nichts anderes auf dem Beleg, Eintraege wie am Server.
 * Leere Beigaben, die manche Programme immer mitgeben, zaehlen nicht.
 */
function gepruefteRechnungen(options: CreateReceiptOptions, typ: string): ExternalInvoicePaymentInput[] {
  if (typ !== ReceiptType.standard.value && typ !== ReceiptType.training.value) {
    throw eingabefehler(`invoicePayments ist nur bei receiptType standard oder training moeglich, nicht bei "${typ}".`);
  }
  const trinkgeld = typeof options.tip === 'number' ? options.tip : options.tip?.cents ?? 0;
  if ((options.items?.length ?? 0) > 0 || (options.vouchers?.length ?? 0) > 0 || trinkgeld !== 0 || options.autoDeposits === true
    || (Array.isArray(options.payments) && options.payments.some((z) => (z?.tipCents ?? 0) !== 0))) {
    throw eingabefehler('invoice_payment_mixed: Eine Zahlung auf Rechnung steht allein auf dem Beleg, ohne items, vouchers, Trinkgeld und autoDeposits.');
  }
  const geprueft = _externalInvoicePayments(options.invoicePayments);
  if ('fehler' in geprueft) throw eingabefehler(`invalid_invoice_payment: ${geprueft.fehler}`);
  return geprueft.payload;
}

/** Hoechstlaenge des `idempotencyKey` am Beleg, wie am Server (beleg-idempotenz-core `SCHLUESSEL_MAX`). */
const BELEG_SCHLUESSEL_MAX = 120;

/**
 * Der Idempotenz-Schluessel eines Belegs: dieselbe Regel wie am Server (Text,
 * nicht nur Leerraum, hoechstens 120 Zeichen). Er geht unveraendert hinaus:
 * der Server erkennt die Wiederholung am Schluessel, wie er ankommt, ein
 * gekuerzter oder getrimmter waere ein anderer.
 */
function belegSchluessel(wert: unknown): string {
  if (typeof wert !== 'string' || wert.trim() === '' || wert.length > BELEG_SCHLUESSEL_MAX) {
    throw eingabefehler(`idempotencyKey muss ein Text mit 1 bis ${BELEG_SCHLUESSEL_MAX} Zeichen sein (oder weglassen); er wird nie gekuerzt.`);
  }
  return wert;
}

/** Die Lade eines Belegs: ein nicht leerer Text, sonst wirft der Aufruf vor dem Senden. */
function ladeKennung(name: 'createReceipt' | 'cancelReceipt', wert: unknown): string {
  if (typeof wert !== 'string' || wert.trim() === '') {
    throw new KasseneckValidationError(name, 'drawerId muss eine Kennung sein (oder weglassen)', 'request');
  }
  return wert;
}

/** Felder des alten Einzel-Zahlungswegs; unter /v3 abgewiesen. */
const ALTE_ZAHLFELDER = ['paymentMethod', 'paymentMethodFromServer', 'creditCardProvider', 'cardPaymentId', 'cardPaymentData'] as const;

/** Normalbeleg (Verkauf) nach RKSV. */
export function sellReceipt(transport: InternerTransport, options: SellReceiptOptions): Promise<Receipt> {
  return createReceipt(transport, { ...options, receiptType: ReceiptType.standard });
}

/**
 * Normalbeleg wie [sellReceipt], liefert zusaetzlich die Firmen-/Druckdaten
 * aus derselben Antwort — alles, was ein Belegdruck braucht, in einem Aufruf.
 */
export function sellReceiptWithCompany(
  transport: InternerTransport,
  options: SellReceiptOptions,
): Promise<ReceiptWithCompany> {
  return createReceiptWithCompany(transport, { ...options, receiptType: ReceiptType.standard });
}

const NOTE_MAX = 200;

/** Prueft eine Rueckgabe-Wahl (Vorgabe oder Position); `pfad` nennt das Feld in der Meldung. */
function pruefeRueckgabeWahl(wert: unknown, pfad: string): void {
  if (wert !== undefined && !isReturnDisposition(wert)) {
    throw new KasseneckValidationError('cancelReceipt', `${pfad}: erlaubt sind ${RETURN_DISPOSITIONS.join(', ')}`, 'request');
  }
}

/** Nennt die Storno-Position einen Betrag (Teilerstattung) statt einer Menge? */
const istBetragsPosition = (pos: CancellationItem | CancellationAmountItem): pos is CancellationAmountItem =>
  (pos as { amountCents?: unknown } | null)?.amountCents != null;

/** Form einer Betrags-Position; wie viel noch offen ist, weiss nur der Server. */
function pruefeBetragsPosition(pos: CancellationAmountItem, i: number): void {
  if (!Number.isInteger(pos.index) || pos.index < 0 || !Number.isSafeInteger(pos.amountCents) || pos.amountCents < 1) {
    throw new KasseneckValidationError('cancelReceipt', `items[${i}].amountCents muss eine ganze Zahl ab 1 Cent sein`, 'request');
  }
  if (pos.quantity != null || pos.returnDisposition != null) {
    throw new KasseneckValidationError('cancelReceipt', `items[${i}]: entweder amountCents oder quantity; returnDisposition nur mit einer Menge`, 'request');
  }
}

/**
 * Storno einer Gutschein-Auszahlung: genau eine positive Barzahlung ohne `refundOf`
 * (das Geld kommt in die Lade zurueck). Alles andere bleibt Rueckzahlung mit negativem Betrag;
 * ob der Beleg eine Auszahlung war, entscheidet der Server.
 */
function istStornoAuszahlung(payments: unknown, original?: Receipt): boolean {
  if (!Array.isArray(payments) || payments.length !== 1) return false;
  // Kennt der Aufrufer das Original und es hat keine Auszahlung, bleibt es bei negativen Rueckzahlungen.
  if (original != null && !(original.vouchers ?? []).some((v) => v.action === VoucherAction.payout)) return false;
  const z = payments[0] as Record<string, unknown> | null;
  if (z == null || typeof z !== 'object') return false;
  const m = z['method'];
  const art = typeof m === 'object' && m !== null ? (m as { value?: unknown }).value : m;
  return art === 'cash' && typeof z['amountCents'] === 'number' && z['amountCents'] > 0 && z['refundOf'] === undefined;
}

/**
 * Storno-Beleg zu einem bestehenden Beleg — voll oder in Teilen. Prueft die
 * Eingabe, bevor etwas hinausgeht; der Server haelt die Restmengen und die
 * Reichweite des Rechts (eigene/alle) und antwortet mit dem fertigen,
 * signierten Storno-Beleg. Gutscheine des Originals wandern nicht mit.
 */
export async function cancelReceipt(transport: InternerTransport, options: CancelReceiptOptions): Promise<CancelReceiptResult> {
  const cashregisterId = options.receipt?.cashregisterId ?? options.cashregisterId;
  const originalReceiptId = options.receipt?.receiptId ?? options.originalReceiptId;
  if (typeof cashregisterId !== 'string' || cashregisterId.trim() === '') {
    throw new KasseneckValidationError('cancelReceipt', 'cashregisterId fehlt', 'request');
  }
  if (typeof originalReceiptId !== 'string' || originalReceiptId.trim() === '') {
    throw new KasseneckValidationError('cancelReceipt', 'originalReceiptId fehlt', 'request');
  }
  if (!isCancellationReason(options.reason)) {
    throw new KasseneckValidationError('cancelReceipt', 'Storno-Grund fehlt oder ist unbekannt', 'request');
  }
  pruefeRueckgabeWahl(options.returnDisposition, 'returnDisposition');
  if (options.items !== undefined) {
    if (!Array.isArray(options.items) || options.items.length === 0) {
      throw new KasseneckValidationError('cancelReceipt', 'items muss eine nicht leere Liste sein', 'request');
    }
    for (const [i, pos] of options.items.entries()) {
      if (istBetragsPosition(pos)) {
        pruefeBetragsPosition(pos, i);
        continue;
      }
      if (!Number.isInteger(pos.index) || pos.index < 0 || !Number.isInteger(pos.quantity) || pos.quantity < 1) {
        throw new KasseneckValidationError('cancelReceipt', 'Storno-Menge muss eine ganze Zahl >= 1 sein', 'request');
      }
      pruefeRueckgabeWahl(pos.returnDisposition, `items[${i}].returnDisposition`);
    }
  }
  if (options.note !== undefined && options.note.length > NOTE_MAX) {
    throw new KasseneckValidationError('cancelReceipt', `Anmerkung ist zu lang (hoechstens ${NOTE_MAX} Zeichen)`, 'request');
  }
  if (options.refundTip !== undefined && typeof options.refundTip !== 'boolean') {
    throw new KasseneckValidationError('cancelReceipt', 'refundTip muss true oder false sein (oder weglassen)', 'request');
  }
  if (options.prorateDiscount !== undefined && typeof options.prorateDiscount !== 'boolean') {
    throw new KasseneckValidationError('cancelReceipt', 'prorateDiscount muss true oder false sein (oder weglassen)', 'request');
  }
  if (options.tipRefundSource !== undefined && !isTipRefundSource(options.tipRefundSource)) {
    throw new KasseneckValidationError('cancelReceipt', `tipRefundSource: erlaubt sind ${TIP_REFUND_SOURCES.join(', ')}`, 'request');
  }
  if (options.tipRefundSource !== undefined && options.refundTip === false) {
    throw new KasseneckValidationError('cancelReceipt', 'tipRefundSource nur, wenn das Trinkgeld zurueckgeht (refundTip nicht false)', 'request');
  }
  if (options.refundAs !== undefined) {
    if (options.refundAs !== 'voucher') throw new KasseneckValidationError('cancelReceipt', 'refundAs: erlaubt ist nur voucher (oder weglassen)', 'request');
    if (options.payments != null) throw new KasseneckValidationError('cancelReceipt', 'refundAs und payments gehen nicht zusammen: die Rueckzahlung baut der Server', 'request');
  }
  if (options.refundAs !== undefined || options.idempotencyKey !== undefined || options.items?.some(istBetragsPosition)) {
    const k = options.idempotencyKey;
    if (typeof k !== 'string' || k.trim() === '' || k.length > BELEG_SCHLUESSEL_MAX) {
      throw new KasseneckValidationError('cancelReceipt', `idempotencyKey muss ein Text mit 1 bis ${BELEG_SCHLUESSEL_MAX} Zeichen sein (Pflicht mit refundAs und mit amountCents)`, 'request');
    }
  }
  const altfeld = ALTE_ZAHLFELDER.find((feld) => (options as unknown as Record<string, unknown>)[feld] != null);
  if (altfeld != null) {
    throw new KasseneckValidationError('cancelReceipt', `${altfeld} gibt es unter /v3 nicht mehr: Rueckzahlungen gehen als payments hinaus.`, 'request');
  }
  // `payments: null` gilt wie im Backend als nicht angegeben.
  const zahlungen = options.payments != null ? gepruefteZahlungen(options.payments, true, 'cancelReceipt', false, istStornoAuszahlung(options.payments, options.receipt)) : undefined;
  if (zahlungen !== undefined) pruefeKartenRueckbuchung(zahlungen, options.receipt);
  const params: Record<string, unknown> = { cashregisterId, originalReceiptId, reason: options.reason };
  if (options.items !== undefined) {
    params.items = options.items.map((p) => (istBetragsPosition(p) ? { index: p.index, amountCents: p.amountCents } : {
      index: p.index,
      quantity: p.quantity,
      ...(p.returnDisposition !== undefined ? { returnDisposition: p.returnDisposition } : {}),
    }));
  }
  if (options.returnDisposition !== undefined) params.returnDisposition = options.returnDisposition;
  if (options.note !== undefined && options.note !== '') params.note = options.note;
  if (zahlungen !== undefined) params.payments = zahlungen;
  if (options.drawerId !== undefined) params.drawerId = ladeKennung('cancelReceipt', options.drawerId);
  if (options.refundTip !== undefined) params.refundTip = options.refundTip;
  if (options.prorateDiscount !== undefined) params.prorateDiscount = options.prorateDiscount;
  if (options.tipRefundSource !== undefined) params.tipRefundSource = options.tipRefundSource;
  if (options.refundAs !== undefined) params.refundAs = options.refundAs;
  if (options.idempotencyKey !== undefined) params.idempotencyKey = options.idempotencyKey;
  if (options.manualReceipt != null) params.manualReceipt = options.manualReceipt;

  const daten = await transport('cancelReceipt', params);
  return signiertGelesen('cancelReceipt', () => stornoAusHuelle(daten));
}

/** Liest die Storno-Antwort `{ receipt, cancellationOf, remaining }`. */
function stornoAusHuelle(daten: unknown): CancelReceiptResult {
  const receipt = belegAusHuelle(daten, 'cancelReceipt');
  const huelle = daten as { cancellationOf?: unknown; remaining?: unknown; remainingCents?: unknown };
  const bezug = huelle.cancellationOf as { receiptId?: unknown; fullReceiptId?: unknown; timeStamp?: unknown } | undefined;
  if (bezug == null || typeof bezug.receiptId !== 'string') {
    throw antwortfehler('cancelReceipt', 'Antwort enthaelt keinen Bezug (data.cancellationOf fehlt)');
  }
  if (!Array.isArray(huelle.remaining) || !huelle.remaining.every((n) => Number.isInteger(n))) {
    throw antwortfehler('cancelReceipt', 'Antwort enthaelt keine Restmengen (data.remaining fehlt)');
  }
  return {
    receipt,
    cancellationOf: {
      receiptId: bezug.receiptId,
      fullReceiptId: typeof bezug.fullReceiptId === 'string' ? bezug.fullReceiptId : null,
      ...(typeof bezug.timeStamp === 'string' && bezug.timeStamp !== '' ? { timeStamp: bezug.timeStamp } : {}),
    },
    remaining: huelle.remaining as number[],
    ...(Array.isArray(huelle.remainingCents) && huelle.remainingCents.every((n) => Number.isInteger(n))
      ? { remainingCents: huelle.remainingCents as number[] } : {}),
    ...rueckgabeGutscheine(daten),
  };
}

/** Nullbeleg (RKSV-Pruefbeleg) — ohne Positionen und ohne Zahlungsart. */
export function zeroReceipt(transport: InternerTransport): Promise<Receipt> {
  return createReceipt(transport, { receiptType: ReceiptType.zero });
}

/** Belegliste einer Kasse samt der Kennzahlen, die dieselbe Antwort mitliefert. */
export interface ReceiptList {
  /** Letzte Belege, neueste zuerst (Backend: nach `counter` absteigend). */
  receipts: ReceiptSummary[];
  stats: ReceiptListStats;
}

/**
 * Kennzahlen zur Kasse, die `listMyReceipts` neben der Liste liefert. Sie
 * kommen aus den Tages-Aggregaten des Backends, nicht aus den gelisteten
 * Belegen — die Reihe umfasst sieben Tage, die Liste nur die letzten `limit`
 * Belege.
 */
export interface ReceiptListStats {
  /** Heutiger Umsatz in Cent und Belegzahl (Wiener Kalendertag). */
  today: { revenueCents: number; count: number };
  /** Veraenderung gegenueber gestern in Prozent; `null`, wenn gestern 0 war. */
  trendPercent: number | null;
  /** Sieben Tage, aeltester zuerst; `date` als `YYYY-MM-DD` (Wiener Kalender). */
  days: Array<{ date: string; revenueCents: number }>;
}

export interface ListMyReceiptsOptions {
  /** Kasse, deren Belege gelistet werden (Parameter `cashregisterId`). */
  cashregisterId: string;
  /**
   * Anzahl Belege; ohne Angabe nimmt das Backend 50. Es begrenzt den Wert
   * selbst auf 1 bis 200 — ein groesserer Wunsch wird still gekappt.
   */
  limit?: number;
  /** Zeitfenster (Wiener Wanduhr, `YYYY-MM-DD` oder voller Zeitstempel); der Server deckelt auf 90 Tage. */
  from?: string;
  to?: string;
}

/**
 * Belege einer Kasse auflisten — die Grundlage jeder Belegliste in der
 * Browser-Kasse (Nachdruck, Storno, Tagesuebersicht).
 *
 * Die Eintraege sind **Zusammenfassungen**, keine vollstaendigen Belege (siehe
 * [ReceiptSummary]); fuer Nachdruck oder Storno gehoert der Beleg ueber
 * [getReceipt] bzw. [getReceiptWithCompany] einzeln geholt.
 *
 * **Anmeldeweg:** Der Endpunkt laeuft im Backend unter
 * `checkRequest(req, 'customer', …, {allowRegisterUser: true})`, der Bearer
 * muss also ein ID-Token des Anmeldediensts sein — mit `apiKeyAuth` ist er nicht
 * erreichbar. Ausserdem prueft das Backend die Kassenzuweisung hier im Rumpf
 * (der Endpunkt laeuft mit `checkCashRegister: false`), ein Kassen-Benutzer
 * bekommt also nur die ihm zugewiesenen Kassen.
 */
export async function listMyReceipts(transport: InternerTransport, options: ListMyReceiptsOptions): Promise<ReceiptList> {
  if (typeof options.cashregisterId !== 'string' || options.cashregisterId.trim() === '') {
    throw new KasseneckValidationError('listMyReceipts', 'cashregisterId fehlt', 'request');
  }
  if (options.limit !== undefined && (!Number.isInteger(options.limit) || options.limit < 1)) {
    throw new KasseneckValidationError(
      'listMyReceipts',
      `limit muss eine ganze Zahl ab 1 sein, war "${options.limit}"`,
      'request',
    );
  }
  for (const feld of ['from', 'to'] as const) {
    const wert = options[feld];
    if (wert !== undefined && !/^\d{4}-\d{2}-\d{2}/.test(wert)) {
      throw new KasseneckValidationError('listMyReceipts', `${feld} muss mit YYYY-MM-DD beginnen, war "${wert}"`, 'request');
    }
  }
  const daten = await transport<{ receipts?: unknown; stats?: unknown }>('listMyReceipts', {
    cashregisterId: options.cashregisterId,
    limit: options.limit,
    ...(options.from !== undefined ? { from: options.from } : {}),
    ...(options.to !== undefined ? { to: options.to } : {}),
  });
  const liste = daten?.receipts;
  if (!Array.isArray(liste)) {
    throw antwortfehler('listMyReceipts', 'Antwort enthaelt keine Belegliste (data.receipts fehlt)');
  }
  return {
    receipts: liste.map((eintrag) =>
      fromReceiptSummaryPayload((typeof eintrag === 'object' && eintrag !== null ? eintrag : {}) as ReceiptSummaryPayload),
    ),
    stats: kennzahlen(daten?.stats),
  };
}

/**
 * Kennzahlen aus der Antwort. Sie duerfen Luecken haben, ohne die Belegliste
 * unbrauchbar zu machen — eine fehlende Wochenreihe ist kein Grund, dem
 * Kassier die Belege vorzuenthalten.
 */
function kennzahlen(roh: unknown): ReceiptListStats {
  const quelle = (typeof roh === 'object' && roh !== null ? roh : {}) as {
    today?: { revenue?: unknown; count?: unknown } | null;
    trendPct?: unknown;
    days?: unknown;
  };
  const tage = Array.isArray(quelle.days) ? quelle.days : [];
  return {
    today: {
      revenueCents: euroToCents(quelle.today?.revenue),
      count: typeof quelle.today?.count === 'number' ? quelle.today.count : 0,
    },
    trendPercent: typeof quelle.trendPct === 'number' ? quelle.trendPct : null,
    days: tage.map((tag: unknown) => {
      const eintrag = (typeof tag === 'object' && tag !== null ? tag : {}) as { date?: unknown; revenue?: unknown };
      return {
        date: typeof eintrag.date === 'string' ? eintrag.date : '',
        revenueCents: euroToCents(eintrag.revenue),
      };
    }),
  };
}

/** Einzelnen Beleg der angemeldeten Kasse holen. */
export async function getReceipt(transport: InternerTransport, receiptId: string): Promise<Receipt> {
  return belegAusHuelle(await transport('getReceipt', { receiptId }), 'getReceipt');
}

/**
 * Wie [getReceipt], liefert zusaetzlich die Firmen-/Druckdaten aus derselben
 * Antwort (Firma, Anschrift, Steuernummer, UID, Fusszeilen, Logo-Adresse,
 * Kleinunternehmer-Kennzeichen) — die Angaben, die ein Beleg im Kopf und Fuss
 * traegt (siehe models/receipt-company.ts).
 */
export async function getReceiptWithCompany(
  transport: InternerTransport,
  receiptId: string,
): Promise<ReceiptWithCompany> {
  return belegMitFirmaAusHuelle(await transport('getReceipt', { receiptId }), 'getReceipt');
}

/**
 * Verschluesselte Volltext-Belegnummer erzeugen — der Bezeichner, unter dem der
 * Beleg oeffentlich abrufbar ist (Beleg-Download, Pruefportal).
 */
export async function generateFullReceiptId(transport: InternerTransport, receiptId: string): Promise<string> {
  const daten = await transport<{ fullReceiptId?: unknown }>('generateFullReceiptId', { receiptId });
  const id = daten?.fullReceiptId;
  if (typeof id !== 'string') {
    throw antwortfehler('generateFullReceiptId', 'Antwort enthaelt keine fullReceiptId');
  }
  return id;
}

/**
 * Berichtsmonat des allerersten Belegs dieser Kasse — die untere Grenze aller
 * Monatsberichte.
 *
 * **Nicht fuer den Kassen-Benutzer-Weg (`registerUserAuth`):** dieser Endpunkt
 * fuehrt kein `allowRegisterUser`, das Backend weist die Browser-Kasse hier ab
 * (siehe Modulkommentar oben). Mit `apiKeyAuth` ist er offen.
 */
export async function getFirstReceiptDate(transport: InternerTransport): Promise<ReportMonth> {
  const roh = await transport<unknown>('getFirstReceiptDate');
  if (typeof roh !== 'string') {
    throw antwortfehler('getFirstReceiptDate', 'Antwort enthaelt keinen Zeitstempel');
  }
  // Ueber die Wiener Wanduhrzeit statt ueber getMonth(): der erste Beleg eines
  // Monats liegt gern kurz nach Mitternacht, und der eingebaute Monat waere der
  // des ausfuehrenden Rechners (siehe vienna-time.ts).
  //
  // Die Deutung wirft ein gewoehnliches Error, wenn der Zeitstempel unlesbar
  // ist. Das ist hier ein Antwortproblem und gehoert in die Fehler-Union, die
  // dieser Endpunkt zusagt — sonst faellt der Aufrufer aus allen Waechtern.
  try {
    const wanduhr = toViennaWallClock(parseServerTimeStamp(roh));
    return { month: wanduhr.month, year: wanduhr.year };
  } catch {
    // Der Zeitstempel selbst wandert NICHT in die Meldung: er kommt aus einer
    // fremden Antwort, und was dort steht, ist nicht unsere Zusage.
    throw antwortfehler('getFirstReceiptDate', 'Antwort enthaelt keinen lesbaren Zeitstempel');
  }
}


/**
 * Beleg per E-Mail an den Endkunden — die Eingabe von [sendReceiptEmail].
 *
 * `cashregisterId` steht hier bewusst **nicht**: der Geraeteweg bindet die
 * Kasse ueber die Kopfzeile `cashregister-token`, der Kassen-Benutzer-Weg
 * ueber den Parameter, den `registerUserAuth` ohnehin schon setzt. Eine
 * dritte Stelle waere nur eine Gelegenheit, eine andere Kasse zu behaupten,
 * als die, an der man angemeldet ist — und das Backend nimmt den Belegpfad aus
 * der angemeldeten Kasse, nicht aus der Nutzlast.
 */
export interface SendReceiptEmailOptions {
  /** Verschluesselte Volltext-Belegnummer (siehe [generateFullReceiptId]). */
  fullReceiptId: string;
  /** Empfaengeradresse, wie der Gast sie am Tresen nennt. */
  to: string;
  /**
   * Sprache der Mail. Heute wertet das Backend genau `'de'` aus; der Parameter
   * steht im Vertrag, damit eine zweite Sprache spaeter kein neuer Vertrag ist.
   * Ohne Angabe geht das Feld gar nicht erst hinaus.
   */
  language?: string;
}

/** Was der Versand bestaetigt (Backend: beleg-mail-endpoints.js). */
export interface SendReceiptEmailResult {
  /**
   * Adresse in der Form, in der das Backend sie protokolliert hat (getrimmt,
   * klein). Nennt die Antwort keine, die gesendete (getrimmte) Adresse.
   */
  to: string;
  /**
   * Zeitpunkt des Versands, ISO mit Wiener Zonenoffset
   * (`2026-09-11T14:05:00+02:00`). `null`, wenn die Antwort keinen nennt: der
   * Versand ist trotzdem bestaetigt.
   */
  at: string | null;
  /**
   * Versandweg: `own` (Postfach des Betriebs), `platform` oder
   * `platform_fallback` ([RECEIPT_EMAIL_VIAS]). `null`, wenn die Antwort ihn
   * nicht oder mit einem unbekannten Wert nennt: das ist eine Auskunft ueber
   * den Weg, keine ueber den Erfolg, und darf den bestaetigten Versand nicht
   * zu einem Fehler machen.
   */
  via: ReceiptEmailVia | null;
}

/** Felder von [SendReceiptEmailOptions]; jedes andere wirft vor dem Senden. */
const MAIL_FELDER: readonly string[] = ['fullReceiptId', 'to', 'language'];

/**
 * Schickt einen bereits ausgestellten Beleg als **Link auf die oeffentliche
 * Belegseite** an eine Adresse (Endpunkt `sendReceiptEmail`, Backend
 * beleg-mail-endpoints.js). Kein PDF im Anhang: die Belegseite fuehrt dasselbe
 * Zeilenmodell wie Bildschirm und Bon und liefert dort auf Wunsch ein PDF.
 *
 * **Der Beleg bleibt unberuehrt** (BAO §131/RKSV): das Versandprotokoll fuehrt
 * das Backend in einer Unter-Sammlung neben dem Beleg.
 *
 * **Am Code entscheiden, nie am Text:** fachliche Fehler kommen als
 * [KasseneckApiError] mit `code` aus [RECEIPT_EMAIL_ERROR_CODES] heraus:
 * `invalid_address`, `receipt_not_found` (auch fuer einen Beleg einer
 * fremden Kasse: das Backend gibt darueber bewusst keine Auskunft),
 * `too_many_requests` (5 Mails je Beleg in 24 Stunden, 30 je Kasse und
 * Stunde) und `send_failed`. Dieses Paket reicht sie unveraendert durch und
 * legt keine eigenen Codes an.
 *
 * **Kein Wiederholen ohne Zutun des Bedieners:** ein zweiter Versuch schickt
 * eine zweite Mail und zaehlt auf die Schleuse.
 */
export async function sendReceiptEmail(
  transport: InternerTransport,
  options: SendReceiptEmailOptions,
): Promise<SendReceiptEmailResult> {
  // Ein unbekanntes Feld (etwa das alte `sprache`) ginge sonst still verloren,
  // und die Mail kaeme in der falschen Sprache.
  const fremd = Object.keys(options ?? {}).find((k) => !MAIL_FELDER.includes(k));
  if (fremd != null) {
    throw new KasseneckValidationError('sendReceiptEmail', `unbekanntes Feld "${fremd}"`, 'request');
  }
  // Getrimmt, weil beides von Hand oder per Scanner ins Feld kommt und ein
  // angehaengtes Leerzeichen sonst als ungueltige Adresse zurueckkaeme --
  // nach einem Aufruf, der schon eine Zeile im Protokoll gekostet hat.
  const fullReceiptId = typeof options.fullReceiptId === 'string' ? options.fullReceiptId.trim() : '';
  const to = typeof options.to === 'string' ? options.to.trim() : '';
  if (fullReceiptId === '') {
    throw new KasseneckValidationError('sendReceiptEmail', 'fullReceiptId fehlt', 'request');
  }
  if (to === '') {
    throw new KasseneckValidationError('sendReceiptEmail', 'to fehlt (Empfaengeradresse)', 'request');
  }
  // Die Adresse selbst wird hier NICHT geprueft: das Backend prueft sie mit
  // kreiseck_validator und antwortet mit `invalid_address`. Eine zweite,
  // eigene Regel im Paket koennte strenger sein als die des Backends und eine
  // gueltige Adresse abweisen, ohne dass jemand die Abweichung bemerkt.
  const params: Record<string, unknown> = { fullReceiptId, to };
  if (options.language !== undefined && options.language !== '') params.language = options.language;

  const daten = await transport<{ to?: unknown; at?: unknown; via?: unknown }>('sendReceiptEmail', params);
  // Nachsichtig gelesen (wie der Dart-Zwilling): eine Erfolgsantwort heisst,
  // die Mail ist schon verschickt. Ein Fehler wegen eines fehlenden
  // Antwortfelds luede zum zweiten Versand ein; also zurueck, was da ist.
  const gemeldet = daten?.to;
  const zeit = daten?.at;
  const via = (RECEIPT_EMAIL_VIAS as readonly unknown[]).includes(daten?.via) ? (daten!.via as ReceiptEmailVia) : null;
  return {
    to: typeof gemeldet === 'string' && gemeldet.trim() !== '' ? gemeldet : to,
    at: typeof zeit === 'string' && zeit !== '' ? zeit : null,
    via,
  };
}

/**
 * Eine Ausgabe, wie die Kasse sie puffert und meldet: ein Druck oder ein
 * Teilen des Belegs. Siehe [logReceiptOutputs].
 */
export interface ReceiptOutputEntry {
  /**
   * Idempotenzschluessel des Eintrags, am Geraet beim Puffern vergeben und
   * beim Nachsenden unveraendert: ein zweites Melden legt keinen zweiten
   * Eintrag an. 8–64 Zeichen `[A-Za-z0-9_-]` (Regel des Servers); ein anderer
   * Schluessel wirft vor dem Senden.
   */
  key: string;
  /** Beleg in der Kasse der Anmeldung; ein Beleg einer anderen Kasse ist `receipt_not_found`. */
  receiptId: string;
  /** `print` (Erstdruck), `reprint` (Duplikat, gedruckt mit `markAsDuplicate`), `link_shared`, `pdf_shared`. */
  kind: ReceiptOutputLogKind;
  /**
   * Zeitpunkt am Geraet: Millisekunden seit 1970 oder ISO 8601 **mit Zone**
   * (`new Date().toISOString()`); Text ohne Zone wirft vor dem Senden. Eine
   * falsch gehende Geraeteuhr lehnt der Server nicht ab: er klemmt die Zeit auf
   * Belegzeit bis Eingang.
   */
  at: number | string;
  /**
   * Ergebnis eines Drucks: `ok`, `failed` (sicher nicht gedruckt) oder
   * `unclear` (Ausgang offen). Pflicht bei `print` und `reprint` (sonst lehnt
   * der Server den Eintrag mit `validation` ab); beim Teilen ohne Angabe `ok`.
   */
  result?: ReceiptOutputResult;
}

/** Eingabe von [logReceiptOutputs]. Die Kasse bindet die Anmeldung (wie bei [sendReceiptEmail]). */
export interface LogReceiptOutputsOptions {
  /** 1–50 Eintraege ([RECEIPT_OUTPUT_ENTRIES_MAX]); ein groesserer Puffer geht in mehreren Aufrufen hinaus. */
  entries: ReceiptOutputEntry[];
}

/** Ein abgelehnter Eintrag: dauerhaft, aus dem Puffer nehmen und nicht noch einmal senden. */
export interface RejectedReceiptOutput {
  key: string;
  /** Aus [RECEIPT_OUTPUT_ENTRY_ERROR_CODES]; ein Code, den das Paket nicht kennt, bleibt lesbar. */
  code: ReceiptOutputEntryErrorCode | (string & {});
}

/** Antwort von [logReceiptOutputs]. */
export interface LogReceiptOutputsResult {
  /** Angenommene Eintraege, auch die schon frueher gemeldeten (gleicher Schluessel). */
  accepted: number;
  rejected: RejectedReceiptOutput[];
}

const AUSGABEN_FELDER: readonly string[] = ['entries'];
const AUSGABE_FELDER: readonly string[] = ['key', 'receiptId', 'kind', 'at', 'result'];
/** Idempotenzschluessel eines Eintrags, wie der Server ihn annimmt. */
const AUSGABE_SCHLUESSEL = /^[A-Za-z0-9_-]{8,64}$/;
/** Zeitpunkt als Text: RFC 3339 mit Zone, bis zu sechs Nachkommastellen (wie der Server). */
const AUSGABE_ZEIT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Meldet Drucke und das Teilen eines Belegs an das Protokoll „Ausgaben“
 * (Endpunkt `logReceiptOutputs`, nur ueber den Kassenweg `/api/v3`; mit
 * `registerUserAuth` und mit `apiKeyAuth`). Registrierkassen-Erlass
 * BMF-AV Nr. 2/2026, Abschnitt 4.2: die Belegerteilung ist zu dokumentieren.
 * Der Beleg selbst bleibt unberuehrt; das Protokoll steht nie im DEP.
 *
 * **Ein Eintrag scheitert nie die anderen.** Der Server nimmt jeden Eintrag
 * einzeln an oder lehnt ihn mit Code ab (`rejected`, Codes
 * [RECEIPT_OUTPUT_ENTRY_ERROR_CODES]); nach einer Erfolgsantwort ist jeder
 * gesendete Eintrag erledigt. Die Kasse puffert die Eintraege (offline,
 * Neustart) und sendet sie spaeter; der Puffer blockiert nie Druck oder Teilen.
 *
 * **Wiederholen ist gefahrlos:** jeder Eintrag traegt seinen Schluessel. Bei
 * unklarem Ausgang (`outcome: 'unknown'`) dieselben Eintraege mit denselben
 * Schluesseln noch einmal senden.
 *
 * **Vor dem Senden abgewiesen** wird nur, was die ganze Anfrage scheitern
 * liesse oder ohne Netz sicher falsch ist: keine oder mehr als 50 Eintraege,
 * ein unbekanntes Feld (oben oder im Eintrag), ein fehlender Beleg, ein
 * Schluessel ausserhalb der Regel des Servers, eine Art oder ein Ergebnis
 * ausserhalb des Katalogs, eine Zeit, die weder ganze Millisekunden noch
 * ISO 8601 mit Zone ist. `email` und `opened` gehen hinaus und kommen als
 * `invalid_output_kind` zurueck: so verwirft der Puffer genau diesen Eintrag.
 * Fehler der ganzen Anfrage: [RECEIPT_OUTPUT_ERROR_CODES].
 */
export async function logReceiptOutputs(
  transport: InternerTransport,
  options: LogReceiptOutputsOptions,
): Promise<LogReceiptOutputsResult> {
  const name = 'logReceiptOutputs';
  const anfrage = (grund: string) => new KasseneckValidationError(name, grund, 'request');
  if (options === null || typeof options !== 'object' || Array.isArray(options)) throw anfrage('Anfrage muss ein Objekt sein');
  // Ein unbekanntes Feld (etwa eine zweite cashregisterId) ginge sonst still verloren.
  const fremd = Object.keys(options).find((k) => !AUSGABEN_FELDER.includes(k));
  if (fremd != null) throw anfrage(`unbekanntes Feld "${fremd}"`);
  const roh: unknown = options.entries;
  if (!Array.isArray(roh) || roh.length === 0 || roh.length > RECEIPT_OUTPUT_ENTRIES_MAX) {
    throw anfrage(`entries muss 1–${RECEIPT_OUTPUT_ENTRIES_MAX} Eintraege haben`);
  }
  const entries = roh.map((e: unknown, i) => {
    const wo = `entries[${i}]`;
    if (e === null || typeof e !== 'object' || Array.isArray(e)) throw anfrage(`${wo} muss ein Objekt sein`);
    const eintrag: Record<string, unknown> = {};
    for (const [feld, w] of Object.entries(e as Record<string, unknown>)) {
      if (!AUSGABE_FELDER.includes(feld)) throw anfrage(`${wo}: unbekanntes Feld "${feld}"`);
      if (w !== undefined) eintrag[feld] = w;
    }
    // Schluessel und Beleg nie getrimmt: ein veraenderter Schluessel waere ein anderer.
    for (const feld of ['key', 'receiptId']) {
      const w = eintrag[feld];
      if (typeof w !== 'string' || w.trim() === '') throw anfrage(`${wo}.${feld} fehlt`);
    }
    // Dieselbe Regel wie der Server: so traegt jede Antwort (`rejected[].key`)
    // genau den Schluessel, unter dem die Kasse den Eintrag puffert.
    if (!AUSGABE_SCHLUESSEL.test(eintrag.key as string)) throw anfrage(`${wo}.key muss 8–64 Zeichen [A-Za-z0-9_-] haben`);
    // Ein Wert ausserhalb des Katalogs liesse den Rand die ganze Anfrage abweisen.
    if (!(RECEIPT_OUTPUT_KINDS as readonly unknown[]).includes(eintrag.kind)) {
      throw anfrage(`${wo}.kind muss ${RECEIPT_OUTPUT_KINDS.join(', ')} sein`);
    }
    if (eintrag.result !== undefined && !(RECEIPT_OUTPUT_RESULTS as readonly unknown[]).includes(eintrag.result)) {
      throw anfrage(`${wo}.result muss ${RECEIPT_OUTPUT_RESULTS.join(', ')} sein`);
    }
    const at = eintrag.at;
    // Text nur als ISO 8601 mit Zone (Regel des Servers): ohne Zone waere die
    // Zeit je nach Geraet eine andere; das ist ein Fehler der Kasse, kein Fall
    // fuer den Puffer.
    const zeitOk = (typeof at === 'number' && Number.isSafeInteger(at) && at >= 0) || (typeof at === 'string' && AUSGABE_ZEIT.test(at));
    if (!zeitOk) throw anfrage(`${wo}.at muss Millisekunden seit 1970 oder ISO 8601 mit Zone sein`);
    return eintrag;
  });

  return ausgabenGemeldet(name, await transport<unknown>(name, { entries }));
}

/** Antwort von `logReceiptOutputs`, streng: `accepted` ganze Zahl ab 0, `rejected` Liste aus Schluessel und Code. */
function ausgabenGemeldet(name: string, daten: unknown): LogReceiptOutputsResult {
  if (daten === null || typeof daten !== 'object' || Array.isArray(daten)) throw antwortfehler(name, 'Antwort ist kein Objekt');
  const { accepted, rejected } = daten as { accepted?: unknown; rejected?: unknown };
  if (typeof accepted !== 'number' || !Number.isSafeInteger(accepted) || accepted < 0) {
    throw antwortfehler(name, 'Antwort enthaelt keine Zahl accepted');
  }
  if (!Array.isArray(rejected)) throw antwortfehler(name, 'Antwort enthaelt keine Liste rejected');
  return {
    accepted,
    rejected: rejected.map((r: unknown, i) => {
      const { key, code } = (r ?? {}) as { key?: unknown; code?: unknown };
      if (typeof key !== 'string' || typeof code !== 'string' || code === '') {
        throw antwortfehler(name, `rejected[${i}] ohne Schluessel oder Code`);
      }
      return { key, code };
    }),
  };
}

/**
 * Prueft die Gutschein-Kombination eines Belegs und liefert den ersten
 * Regelverstoss als Text (oder `null`) — Zwilling von
 * `checkVoucherCombinationError`. Bewusst als Rueckgabewert statt als Fehler:
 * eine Kassenoberflaeche will das pruefen, **bevor** sie den Beleg abschickt.
 */
export function checkVoucherCombinationError(vouchers: Voucher[], items: ReceiptItem[]): string | null {
  let einloesenWert = 0;
  let verkaufenWert = 0;
  let einloesenPromo = 0;
  let verkaufenPromo = 0;

  for (const voucher of vouchers) {
    if (voucher.type === VoucherType.value && voucher.action === VoucherAction.redeem) {
      einloesenWert++;
    } else if (voucher.type === VoucherType.value && voucher.action === VoucherAction.sell) {
      verkaufenWert++;
    } else if (voucher.type === VoucherType.promo && voucher.action === VoucherAction.redeem) {
      einloesenPromo++;
    } else if (voucher.type === VoucherType.promo && voucher.action === VoucherAction.sell) {
      verkaufenPromo++;
    }
  }

  // Neue Form, Regeln wie gutschein-beleg.plane des Servers:
  // - Verkauf und Einloesung nie zusammen, sobald einer davon die neue Form
  //   hat (auch gegen die Altform); eine Auszahlung zaehlt hier nicht.
  // - der Aktionsgutschein (promotion) steht allein.
  // - eine Auszahlung nie mit einem Altform-Rabatt (promo).
  // Die Altform-Zaehler unten zaehlen die neue Form bewusst nicht mit.
  const neu = vouchers.filter((v) => isNewFormVoucher(v));
  const verkaufEinloesung = vouchers.filter((v) => v.action === VoucherAction.sell || v.action === VoucherAction.redeem);
  if (verkaufEinloesung.some((v) => v.action === VoucherAction.sell)
    && verkaufEinloesung.some((v) => v.action === VoucherAction.redeem)
    && verkaufEinloesung.some((v) => isNewFormVoucher(v))) {
    return 'Ungueltige Daten: Ein Beleg kann Gutscheine der neuen Form nicht zugleich verkaufen und einloesen';
  }
  if (neu.some((v) => v.type === VoucherType.promotion) && vouchers.length > 1) {
    return 'Ungueltige Daten: Ein Aktionsgutschein (type promotion) darf nicht mit anderen Gutscheinen kombiniert werden';
  }
  if (neu.some((v) => v.action === VoucherAction.payout) && vouchers.some((v) => !isNewFormVoucher(v) && v.type === VoucherType.promo)) {
    return 'Ungueltige Daten: Eine Auszahlung (action payout) darf nicht mit einem Gutschein mit type promo kombiniert werden';
  }
  const einloesenNeu = neu.filter((v) => v.action === VoucherAction.redeem).length;

  const einloesenGesamt = einloesenWert + einloesenPromo;
  const verkaufenGesamt = verkaufenWert + verkaufenPromo;

  if (verkaufenPromo > 0) {
    return 'Ungueltige Daten: Gutscheine mit type promo duerfen nicht verkauft werden';
  }
  if (einloesenPromo > 1) {
    return 'Ungueltige Daten: Es darf nur ein Gutschein mit type promo eingeloest werden';
  }
  if (einloesenPromo > 0 && einloesenGesamt > 1) {
    return 'Ungueltige Daten: Ein Gutschein mit type promo darf nicht mit anderen Gutscheinen kombiniert werden';
  }
  if (einloesenPromo > 0 && verkaufenGesamt > 0) {
    return 'Ungueltige Daten: Mit einem Gutschein mit type promo duerfen nicht andere Gutscheine verkauft werden';
  }
  if ((einloesenGesamt > 0 || einloesenNeu > 0) && items.length === 0) {
    return 'Ungueltige Daten: Gutscheine mit action redeem benoetigen mindestens ein item';
  }
  return null;
}

/**
 * Belegtyp aufloesen. Anders als bei der Zahlungsart bleibt es hier streng:
 * den Belegtyp setzt kein Aufrufer aus Serverdaten, er kommt aus einem der
 * benannten Aufrufe — ein unbekannter Wert waere ein Programmierfehler.
 */
function belegtyp(wert: ReceiptType | ReceiptTypeKey | string): ReceiptType {
  if (typeof wert === 'object') {
    return wert;
  }
  if (!Object.prototype.hasOwnProperty.call(ReceiptType, wert)) {
    throw eingabefehler(`Belegtyp: unbekannter Schluessel "${wert}"`);
  }
  return ReceiptType[wert as ReceiptTypeKey];
}

/**
 * Wandelt Positionen/Gutscheine in ihre Nutzlast und faengt dabei die strengen
 * Schreibpfad-Pruefungen der Modelle ab (unbekannter Steuersatz, unbekannte
 * Gutschein-Aktion). Die Modelle werfen dort ein nacktes `Error`; hier soll
 * nur die Fehler-Union des Pakets herauskommen, damit ein Verbraucher, der
 * nach den Waechtern verzweigt, nicht im "unbekannt"-Zweig landet.
 */
function alsNutzlast<T, P>(werte: T[], wandeln: (wert: T) => P): P[] {
  try {
    return werte.map(wandeln);
  } catch (ursache) {
    // Die Meldungen der Modelle sind vom Paket formuliert und geheimnisfrei
    // (sie nennen den unbekannten Steuersatz bzw. Schluessel, sonst nichts).
    throw eingabefehler(ursache instanceof Error ? ursache.message : 'Ungueltige Nutzlast uebergeben.');
  }
}

/** Positive ganze Cent? */
function istCentBetrag(wert: unknown): wert is number {
  return typeof wert === 'number' && Number.isInteger(wert) && wert > 0;
}

/**
 * Trinkgeld pruefen und in die Nutzlast-Form bringen (Zahl bleibt Zahl; das
 * Objekt geht mit geprueftem Zahlart-Wert und Empfaengern hinaus). Dieselben
 * Regeln wie das Backend (tip-core.normalizeTip) — nur frueher.
 */
function gepruefterTip(tip: number | TipOptions): number | Record<string, unknown> {
  if (typeof tip === 'number') {
    if (!istCentBetrag(tip)) throw eingabefehler('Trinkgeld: Betrag muss eine ganze Zahl in Cent > 0 sein.');
    return tip;
  }
  if (tip == null || typeof tip !== 'object' || !istCentBetrag(tip.cents)) {
    throw eingabefehler('Trinkgeld: Betrag muss eine ganze Zahl in Cent > 0 sein.');
  }
  // Ein unbekannter Schluessel (etwa das alte `sofortErhalten`) weist der
  // Server unter /v3 ab; hier faellt er vor dem Senden.
  const fremd = Object.keys(tip).find((k) => !TIP_FELDER.includes(k));
  if (fremd != null) throw eingabefehler(`Trinkgeld: unbekanntes Feld "${fremd}".`);
  const nutzlast: Record<string, unknown> = { cents: tip.cents };
  if (tip.paymentMethod != null) nutzlast['paymentMethod'] = gepruefteZahlungsart(tip.paymentMethod);
  // Nur mitschicken, wenn gesetzt: fehlt das Feld, entscheidet die
  // Voreinstellung des Betriebs. Ein `false` waere dort eine Aussage, kein
  // Weglassen. Der Wortlaut des Fehlers ist der des Backends
  // (tip-core.normalizeTip) -- wer ihn hier sieht, sieht denselben Satz.
  if (tip.receivedImmediately != null) {
    if (typeof tip.receivedImmediately !== 'boolean') {
      throw eingabefehler('Trinkgeld: receivedImmediately muss true oder false sein.');
    }
    nutzlast['receivedImmediately'] = tip.receivedImmediately;
  }
  if (tip.keptByEmployee != null) {
    if (typeof tip.keptByEmployee !== 'boolean') {
      throw eingabefehler('Trinkgeld: keptByEmployee muss true oder false sein.');
    }
    // `false` ist dasselbe wie weglassen: die Nutzlast bleibt wie bisher.
    if (tip.keptByEmployee) nutzlast['keptByEmployee'] = true;
  }
  if (tip.recipients != null) {
    if (!Array.isArray(tip.recipients) || tip.recipients.length === 0) {
      throw eingabefehler('Trinkgeld: recipients darf nicht leer sein.');
    }
    let summe = 0;
    const gesehen = new Set<string>();
    for (const r of tip.recipients) {
      if (r == null || typeof r.registerUserId !== 'string' || r.registerUserId === '') {
        throw eingabefehler('Trinkgeld: recipients[].registerUserId fehlt.');
      }
      if (!istCentBetrag(r.cents)) throw eingabefehler('Trinkgeld: recipients[].cents muss eine ganze Zahl > 0 sein.');
      if (gesehen.has(r.registerUserId)) throw eingabefehler(`Trinkgeld: Kassen-Benutzer ${r.registerUserId} doppelt.`);
      gesehen.add(r.registerUserId);
      summe += r.cents;
    }
    if (summe !== tip.cents) {
      throw eingabefehler(`Trinkgeld: Summe der Empfaenger (${summe}) entspricht nicht dem Betrag (${tip.cents}).`);
    }
    nutzlast['recipients'] = tip.recipients.map((r) => ({ registerUserId: r.registerUserId, cents: r.cents }));
  }
  return nutzlast;
}

const TIP_FELDER: readonly string[] = ['cents', 'paymentMethod', 'recipients', 'receivedImmediately', 'keptByEmployee'];

/**
 * Zahlungsart des Aufrufers pruefen — unbekannt wirft, bevor etwas rausgeht.
 * `mixed` wirft ebenfalls: den Wert vergibt nur der Server (Beleg mit
 * mehreren Zahlarten); gesendet wird stattdessen die Zahlungsliste.
 */
function gepruefteZahlungsart(wert: KeckPaymentMethod | KeckPaymentMethodKey): string {
  let zahlungsart: string;
  if (typeof wert === 'object' && wert !== null) {
    zahlungsart = wert.value;
  } else {
    if (typeof wert !== 'string' || !Object.prototype.hasOwnProperty.call(KeckPaymentMethod, wert)) {
      throw eingabefehler(`Zahlungsart: unbekannter Schluessel "${String(wert)}"`);
    }
    zahlungsart = KeckPaymentMethod[wert as KeckPaymentMethodKey].value;
  }
  if (zahlungsart === KeckPaymentMethod.mixed.value) {
    throw eingabefehler('Zahlungsart "mixed" vergibt nur der Server – mehrere Zahlarten gehen als payments hinaus.');
  }
  return zahlungsart;
}

/** Hoechstzahl der Zahlungen je Beleg (Backend: MAX_ZAHLUNGEN). */
const MAX_ZAHLUNGEN = 20;

/**
 * Zahlungsliste pruefen und in Nutzlast-Form bringen — Formpruefung wie
 * `pruefeZahlungen` im Backend, soweit sie ohne Beleg und Zahlbetrag geht
 * (Summe, Anbieter-Pflicht und Trinkgeld prueft der Server). Wirft, bevor
 * etwas hinausgeht.
 */
function gepruefteZahlungen(roh: unknown, storno: boolean, functionName: string, auszahlung = false, stornoAuszahlung = false, leergutSummeCents?: number): Record<string, unknown>[] {
  const fehler = (grund: string) => new KasseneckValidationError(functionName, grund, 'request');
  if (!Array.isArray(roh)) throw fehler('payments muss eine Liste sein.');
  if (roh.length > MAX_ZAHLUNGEN) throw fehler(`payments: es sind hoechstens ${MAX_ZAHLUNGEN} Eintraege erlaubt.`);
  // Auszahlung eines Gutscheins: der Betrag geht bar hinaus, ohne gegeben und ohne Trinkgeld (Server pruefeZahlungen).
  // Storno einer Auszahlung: der Kunde gibt das Geld zurueck, die eine Barzahlung ist positiv (zahlungen-core stornoAuszahlung).
  const negativ = (storno && !stornoAuszahlung) || auszahlung;
  if (auszahlung) {
    const e = roh[0] as Record<string, unknown> | undefined;
    if (roh.length !== 1) throw fehler('Auszahlung: genau eine Barzahlung angeben.');
    if (e != null && typeof e === 'object') {
      const m = e['method'];
      if ((typeof m === 'object' && m !== null ? (m as { value?: unknown }).value : m) !== 'cash') throw fehler('Auszahlung: nur in bar moeglich.');
      if (e['tenderedCents'] !== undefined) throw fehler('Auszahlung: tenderedCents ist nicht moeglich.');
      if (e['tipCents'] !== undefined) throw fehler('Auszahlung: tipCents ist nicht moeglich.');
      // Leergut-Auszahlung: Ware zahlt nie aus, hoechstens die Leergutsumme (der Server prueft ebenso).
      const b = e['amountCents'];
      if (leergutSummeCents !== undefined && typeof b === 'number' && -b > leergutSummeCents) {
        throw fehler('Auszahlung: der Betrag ist hoeher als die Leergutsumme des Belegs.');
      }
    }
  }
  return roh.map((eintrag: unknown, i) => {
    const nr = i + 1;
    if (eintrag == null || typeof eintrag !== 'object' || Array.isArray(eintrag)) {
      throw fehler(`Zahlung ${nr}: kein gueltiges Objekt.`);
    }
    const z = eintrag as Record<string, unknown>;
    const method = gepruefteZahlungsart(z['method'] as KeckPaymentMethod | KeckPaymentMethodKey);
    const betrag = z['amountCents'];
    if (typeof betrag !== 'number' || !Number.isInteger(betrag) || (negativ ? betrag >= 0 : betrag <= 0)) {
      throw fehler(`Zahlung ${nr}: amountCents muss eine ganze Zahl ${negativ ? 'kleiner' : 'groesser'} als 0 sein.`);
    }
    const aus: Record<string, unknown> = { method, amountCents: betrag };
    if (z['tenderedCents'] !== undefined) {
      const gegeben = z['tenderedCents'];
      if (storno || typeof gegeben !== 'number' || !Number.isInteger(gegeben) || gegeben < betrag) {
        throw fehler(`Zahlung ${nr}: tenderedCents muss eine ganze Zahl von mindestens amountCents sein (nur am Verkauf).`);
      }
      aus['tenderedCents'] = gegeben;
    }
    if (z['tipCents'] !== undefined) {
      const trinkgeld = z['tipCents'];
      if (typeof trinkgeld !== 'number' || !Number.isInteger(trinkgeld) || trinkgeld <= 0) {
        throw fehler(`Zahlung ${nr}: tipCents muss eine ganze Zahl groesser als 0 sein.`);
      }
      aus['tipCents'] = trinkgeld;
    }
    if (z['provider'] !== undefined) {
      aus['provider'] = kartenanbieter(String(z['provider']));
    }
    if (z['providerPaymentId'] !== undefined) {
      if (typeof z['providerPaymentId'] !== 'string' || z['providerPaymentId'] === '') {
        throw fehler(`Zahlung ${nr}: providerPaymentId muss ein nicht-leerer Text sein.`);
      }
      aus['providerPaymentId'] = z['providerPaymentId'];
    }
    if (z['providerData'] !== undefined) {
      const daten = z['providerData'];
      if (daten === null || typeof daten !== 'object' || Array.isArray(daten)) {
        throw fehler(`Zahlung ${nr}: providerData muss ein Objekt sein.`);
      }
      aus['providerData'] = daten;
    }
    if (z['refundOf'] !== undefined) {
      if (!storno || typeof z['refundOf'] !== 'string' || z['refundOf'] === '') {
        throw fehler(`Zahlung ${nr}: refundOf gibt es nur am Storno, als id der Originalzahlung.`);
      }
      aus['refundOf'] = z['refundOf'];
    }
    return aus;
  });
}

/** Zahlarten mit Kartenterminal (Backend: KARTEN_ZAHLARTEN). */
const KARTEN_ZAHLARTEN = new Set(['creditCard', 'uberCard', 'boltCard']);

/**
 * Kennung der Originalzahlung fuer die Rueckbuchung am Terminal (Hobex
 * `originalTransactionId`, SumUp-Transaktion, ...): `providerPaymentId` der
 * Zahlung `paymentId` des Originals. Die liefert nur der Kassenweg (Kanal
 * `app`, `registerUserAuth`); am oeffentlichen Weg fehlt sie, und dann wirft
 * dieser Aufruf, statt `undefined` an ein Terminal weiterzugeben.
 */
export function cardRefundReference(receipt: Receipt, paymentId: string): string {
  const zahlung = receipt.payments?.find((z) => z.id === paymentId);
  if (zahlung == null) {
    throw new KasseneckValidationError('cancelReceipt', `Zahlung "${paymentId}" gibt es am Beleg nicht`, 'request');
  }
  const methode = typeof zahlung.method === 'object' ? zahlung.method.value : zahlung.method;
  if (!KARTEN_ZAHLARTEN.has(methode)) {
    throw new KasseneckValidationError('cancelReceipt', `Zahlung "${paymentId}" ist keine Kartenzahlung`, 'request');
  }
  if (typeof zahlung.providerPaymentId !== 'string' || zahlung.providerPaymentId === '') {
    throw new KasseneckValidationError(
      'cancelReceipt',
      `Kennung der Kartenzahlung "${paymentId}" fehlt: der Beleg kam ohne Anbieterdaten (sie bekommt nur der Betrieb selbst, mit API-Schluessel oder Kassen-Anmeldung, nie ein Partner-Zugang)`,
      'request',
    );
  }
  return zahlung.providerPaymentId;
}

/**
 * Karten-Rueckbuchung am Storno, geprueft vor dem Senden:
 * - Sie nennt ihren Anbieter (`provider`; `custom` fuer eine Erstattung
 *   ohne angebundenes Terminal). Ganz ohne Anbieterfelder faellt sie.
 * - Ueber einen Anbieter (nicht `custom`) braucht sie einen Bezug: ihre eigene
 *   Terminal-Kennung (`providerPaymentId` der Erstattung) oder, liegt das
 *   Original vor, die Kennung der erstatteten Kartenzahlung dort. Erst wenn
 *   beides fehlt, wirft sie.
 */
function pruefeKartenRueckbuchung(zahlungen: Record<string, unknown>[], original: Receipt | undefined): void {
  zahlungen.forEach((z, i) => {
    if (!KARTEN_ZAHLARTEN.has(String(z['method']))) return;
    const anbieter = z['provider'];
    if (anbieter == null && z['providerPaymentId'] == null) {
      throw new KasseneckValidationError(
        'cancelReceipt',
        `Zahlung ${i + 1}: Karten-Rueckbuchung ohne Anbieter und ohne Kennung (provider angeben, custom fuer eine Erstattung ohne angebundenes Terminal)`,
        'request',
      );
    }
    if (anbieter === CreditCardProvider.custom || z['providerPaymentId'] != null) return;
    const orig = original != null && typeof z['refundOf'] === 'string' ? original.payments?.find((o) => o.id === z['refundOf']) : undefined;
    if (typeof orig?.providerPaymentId === 'string' && orig.providerPaymentId !== '') return;
    throw new KasseneckValidationError(
      'cancelReceipt',
      `Zahlung ${i + 1}: Karten-Rueckbuchung ohne Bezug: providerPaymentId der Erstattung am Terminal angeben (oder das Original mit Anbieterdaten lesen: API-Schluessel des Betriebs oder Kassen-Anmeldung, dort traegt es die Kennung der Kartenzahlung)`,
      'request',
    );
  });
}

/** Kartenanbieter pruefen — er stammt vom Aufrufer, nicht aus Serverdaten. */
function kartenanbieter(wert: string): string {
  if (!Object.prototype.hasOwnProperty.call(CreditCardProvider, wert)) {
    throw eingabefehler(`Kartenanbieter: unbekannter Schluessel "${wert}"`);
  }
  return wert;
}

/** Fehler in der Eingabe des Aufrufers — es geht keine Anfrage raus. */
function eingabefehler(grund: string): KasseneckValidationError {
  return new KasseneckValidationError('createReceipt', grund, 'request');
}

/** Die Antwort meldete Erfolg, trug aber nicht, was der Aufruf zusagt. */
function antwortfehler(functionName: string, grund: string): KasseneckValidationError {
  return new KasseneckValidationError(functionName, grund, 'response');
}

/**
 * `createReceipt` und `getReceipt` liefern den Beleg unter `data.receipt`,
 * daneben die Firmen-/Druckdaten (Firma, Anschrift, Fusszeilen). Diese Lesart
 * nimmt nur den Beleg: die Druckdaten gehoeren nicht zum RKSV-Kernbeleg (siehe
 * models/receipt.ts), und die bestehenden Aufrufe sollen ihre Zusage behalten.
 * Wer beides braucht, nimmt [belegMitFirmaAusHuelle] ueber die
 * `…WithCompany`-Varianten.
 *
 * Paketintern exportiert, damit `./stored` gespeicherte Belege mit demselben
 * Leser liest; nicht Teil der Paketoberflaeche.
 */
export function belegAusHuelle(daten: unknown, functionName: string): Receipt {
  const huelle = daten as { receipt?: unknown } | null | undefined;
  if (huelle == null || typeof huelle !== 'object' || huelle.receipt == null) {
    throw antwortfehler(functionName, 'Antwort enthaelt keinen Beleg (data.receipt fehlt)');
  }
  const beleg = huelle.receipt;
  if (typeof beleg !== 'object' || Array.isArray(beleg)) {
    throw antwortfehler(functionName, 'Antwort enthaelt keinen Beleg (data.receipt ist kein Objekt)');
  }
  // Positionen und Gutscheine werden gleich mit `.map` gelesen. Eine Antwort,
  // die dort etwas anderes als eine Liste fuehrt, ergab bis hierher einen
  // nackten TypeError ("… .map is not a function") und fiel damit aus der
  // Fehler-Union. Fehlend und `null` bleiben erlaubt: Nullbelege haben keine
  // Positionen.
  const roh = beleg as { items?: unknown; vouchers?: unknown };
  for (const feld of ['items', 'vouchers'] as const) {
    const wert = roh[feld];
    if (wert != null && !Array.isArray(wert)) {
      throw antwortfehler(functionName, `Antwort enthaelt einen Beleg mit unbrauchbarem Feld "${feld}"`);
    }
  }
  return fromReceiptPayload(beleg as ReceiptPayloadRead);
}

/**
 * Beleg **und** Firmendaten aus derselben Huelle. Der Beleg entscheidet:
 * fehlt er, ist die Antwort unbrauchbar. Die Firmendaten duerfen dagegen
 * luecken haben — ein Kundendokument ohne gepflegte Fusszeile ist kein Grund,
 * einen ausgestellten Beleg nicht anzuzeigen (siehe models/receipt-company.ts).
 * Paketintern exportiert wie [belegAusHuelle].
 */
export function belegMitFirmaAusHuelle(daten: unknown, functionName: string): ReceiptWithCompany {
  const receipt = belegAusHuelle(daten, functionName);
  const d = (daten ?? {}) as {
    testCashregister?: unknown;
    testSignature?: unknown;
    headerVersionId?: unknown;
    layout?: unknown;
    registrationInfo?: unknown;
    logo_scale?: unknown;
    outputs?: unknown;
    replayed?: unknown;
    deprecation?: unknown;
    notices?: unknown;
  };
  const outputs = receiptOutputsFromWire(d.outputs);
  const notices = readReceiptNotices(d.notices);
  const layout = d.layout && typeof d.layout === 'object' && Array.isArray((d.layout as { lines?: unknown }).lines) ? (d.layout as ReceiptLayout) : null;
  const angaben = d.registrationInfo && typeof d.registrationInfo === 'object' ? readRegistrationInfo(d.registrationInfo as Record<string, unknown>) : null;
  return {
    receipt,
    company: fromReceiptCompanyPayload(daten as ReceiptCompanyPayload),
    testCashregister: d.testCashregister === true,
    testSignature: d.testSignature === true,
    headerVersionId: typeof d.headerVersionId === 'string' && d.headerVersionId !== '' ? d.headerVersionId : null,
    layout,
    registrationInfo: angaben,
    logoScale: d.logo_scale === 'S' || d.logo_scale === 'M' || d.logo_scale === 'L' || d.logo_scale === 'XL' ? d.logo_scale : 'M',
    ...(outputs !== undefined ? { outputs } : {}),
    // Nur genau true: ohne Wiederholung bleibt die Form des Ergebnisses wie bisher.
    ...(d.replayed === true ? { replayed: true as const } : {}),
    ...(typeof d.deprecation === 'string' && d.deprecation !== '' ? { deprecation: d.deprecation } : {}),
    ...(notices !== undefined ? { notices } : {}),
  };
}

/**
 * Zahlbetrag des Servers aus einem `payments_sum_mismatch`
 * (`details.expectedCents`), sonst `undefined`. Das Paket wiederholt nie
 * selbst mit diesem Betrag: eine Kartenzahlung ist schon belastet. Die Kasse
 * entscheidet (Differenz nachkassieren oder erstatten) und schickt dann einen
 * neuen Verkauf.
 */
export function paymentsExpectedCents(error: unknown): number | undefined {
  if (!isKasseneckApiError(error) || error.code !== 'payments_sum_mismatch') return undefined;
  const wert = error.details['expectedCents'];
  return Number.isSafeInteger(wert) ? (wert as number) : undefined;
}

/** `issuedVouchers` und `replayed` einer Storno-Antwort; nur was dasteht (ohne refundAs: nichts). */
function rueckgabeGutscheine(daten: unknown): Pick<CancelReceiptResult, 'issuedVouchers' | 'replayed'> {
  const d = daten as { issuedVouchers?: unknown; replayed?: unknown };
  const liste = Array.isArray(d.issuedVouchers)
    ? d.issuedVouchers.filter((v): v is ReturnIssuedVoucher => v !== null && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string')
    : null;
  return {
    ...(liste !== null ? { issuedVouchers: liste } : {}),
    ...(d.replayed === true ? { replayed: true as const } : {}),
  };
}
