import { KasseneckApiError } from '../client/errors.js';
import { bekannterCode, feldfehlerVon } from '../client/fehlercodes.js';

/**
 * Fehlercodes von `createReceipt` und `getReceipt` unter `/v3` (Vokabular
 * `errorCodes.receiptMessagesByEndpoint`); dazu kommen die Zahlungscodes aus
 * [PAYMENT_ERROR_CODES] und die des Rands (`validation`, `dialect_mismatch`, …).
 *
 * `receipt_outcome_unknown` heisst: der Beleg ist moeglicherweise signiert
 * (`outcome: 'unknown'`). Ohne `idempotencyKey` nie wiederholen, sondern die
 * Belegliste nachlesen; mit Schluessel dieselbe Anfrage mit demselben
 * Schluessel erneut senden.
 *
 * Dahinter (ab 1.0) die Codes, die Anmeldung und Rand auf diesem Endpunkt
 * erzeugen koennen: `errorCodes.auth` ohne die sieben des Partner-Zugangs und
 * `errorCodes.edge` (`not_found`, `dialect_mismatch`, `response_translation_failed`
 * ...). Zuletzt die Codes des Pakets selbst: `route_missing` und
 * `response_unreadable` (Erfolg gemeldet, Antwort unlesbar, Ausgang unklar).
 * Die Zahlungscodes (`payments_sum_mismatch`, `payment_method_not_supported`
 * ...) stehen in [PAYMENT_ERROR_CODES]. Ein Code ausserhalb bleibt ueber
 * `KasseneckApiError.code` lesbar.
 */
export const RECEIPT_ERROR_CODES = Object.freeze([
  'cancellation_reference_unavailable',
  'cashregister_closed',
  'cashregister_decommissioned',
  // Seit Pfand & Leergut Teil 2: Pfandzeilen an createReceipt (Antworten des Servers, errorCodes.registerHandlersByEndpoint).
  // Seit 1.53.0 (Kunden an der Kasse): customerId und customerDetails zusammen, Kunde an einem Nullbeleg, Kunde geloescht.
  'customer_details_conflict',
  'customer_not_allowed',
  'customer_not_found',
  'deposit_not_enabled',
  'deposit_return_not_offered',
  'deposit_set_by_server',
  'deposit_type_not_found',
  'deposit_type_not_issued',
  'final_receipt_expired',
  'final_receipt_not_allowed',
  // Seit 1.66.0 (Fahrt ueber die Grenze): `vatCountry` und `vatExemption` an einer Position; die Codes mit `vat_` stehen weiter unten.
  // Der Kunde schuldet die Steuer im anderen Land selbst: dafuer braucht es eine Rechnung.
  'foreign_vat_customer_liable',
  // Nur `kind: 'passenger_transport'` und ein Nachlass zu einer Fahrt mit demselben Land und Satz.
  'foreign_vat_kind_not_supported',
  // Seit 1.15.0 (Vertrag): derselbe idempotencyKey mit anderem Inhalt, nichts geschrieben. Seit 1.22.0 sendet
  // dieses Paket den Schluessel, wenn der Aufrufer ihn angibt (`idempotencyKey` an sellReceipt/createReceipt).
  'idempotency_conflict',
  // Seit 1.27.0 (Zusatz-Kacheln): addOnOf zeigt nicht nach vorne auf eine Warenposition, die selbst kein Zusatz ist.
  'invalid_add_on_reference',
  'invalid_deposit',
  'invalid_deposit_quantity',
  'invalid_item_kind',
  // Seit 1.65.0 (Fahrtplattform): unbekannte Plattform; `platform` mit `online`, an einem Nullbeleg oder mit `invoicePayments`;
  // `platform` zusammen mit einer der alten Zahlungsarten (`uberApp` ... `boltCard`).
  'invalid_platform',
  'module_inactive',
  'not_permitted',
  'platform_not_allowed',
  'platform_payment_method_conflict',
  'receipt_limit_exceeded',
  'receipt_not_found',
  'receipt_outcome_unknown',
  'receipt_type_invalid',
  'server_error',
  'signature_incomplete',
  'signature_missing',
  'signing_failed',
  'small_business_vat_not_allowed',
  'tip_invalid',
  'tip_not_allowed',
  'tip_recipient_unknown',
  'validation',
  'vat_country_not_registered',
  // `data.supported` nennt die Laender, die gehen; leer heisst: Umsatzsteuer anderer Laender ist am Beleg nicht freigeschaltet.
  'vat_country_not_supported',
  'vat_exemption_not_available',
  'vat_exemption_unknown',
  'vat_rate_date_not_covered',
  'vat_rate_not_in_country',
  'voucher_balance_changed',
  // Anmeldung und Rand (errorCodes.auth ohne Partner-Zugang, errorCodes.edge)
  'account_not_found',
  'action_confirmation_required',
  'admin_required',
  'api_not_approved',
  'app_check_invalid',
  'app_check_missing',
  'cashregister_not_assigned',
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
  // Codes des Pakets (CLIENT_ERROR_CODES)
  'route_missing',
  'response_unreadable',
] as const);

export type ReceiptErrorCode = (typeof RECEIPT_ERROR_CODES)[number];

export function isReceiptErrorCode(value: unknown): value is ReceiptErrorCode {
  return typeof value === 'string' && (RECEIPT_ERROR_CODES as readonly string[]).includes(value);
}

const RECEIPT_BEKANNT: ReadonlySet<string> = new Set(RECEIPT_ERROR_CODES);

/** Der Code eines geworfenen Fehlers, wenn er in [RECEIPT_ERROR_CODES] steht; sonst `undefined`. */
export function receiptErrorCode(error: unknown): ReceiptErrorCode | undefined {
  return bekannterCode<ReceiptErrorCode>(error, RECEIPT_BEKANNT);
}

/**
 * Kurzform fuer `catch (e) { if (isReceiptError(e, 'signing_failed')) … }`.
 * Ohne `code`: traegt der Fehler ueberhaupt einen Code aus [RECEIPT_ERROR_CODES]?
 */
export function isReceiptError(error: unknown, code?: ReceiptErrorCode): error is KasseneckApiError {
  const gefunden = receiptErrorCode(error);
  return gefunden !== undefined && (code === undefined || gefunden === code);
}

/** Ein Feldfehler aus `data.errors[]` einer `validation`-Antwort der Belegwelt. */
export interface ReceiptFieldError {
  /** Feldpfad in der gesendeten Anfrage, z. B. `items.0.vatRate` oder `payments.1.amountCents`. */
  field: string;
  message: string;
}

/**
 * Die Feldfehler einer `validation`-Antwort von `createReceipt`,
 * `cancelReceipt` oder `sendReceiptEmail`; leer, wenn es keine sind.
 */
export function receiptFieldErrors(error: unknown): ReceiptFieldError[] {
  return feldfehlerVon(error);
}
