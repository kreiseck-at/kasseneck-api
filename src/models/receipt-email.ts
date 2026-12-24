import { KasseneckApiError } from '../client/errors.js';
import { bekannterCode, feldfehlerVon } from '../client/fehlercodes.js';

/** Die Codes des Versands selbst (`errorCodes.receiptEmail`); jeder hat einen Satz im Textkatalog. */
export const RECEIPT_EMAIL_SEND_ERROR_CODES = Object.freeze([
  'invalid_address',   // Empfaengeradresse unbrauchbar (Pruefung im Backend)
  'receipt_not_found', // Beleg gibt es nicht ODER er gehoert einer anderen Kasse
  'too_many_requests', // Schleuse: 5 Mails je Beleg (24 h), 30 je Kasse und Stunde
  'send_failed',       // die Mail selbst ging nicht hinaus
  // Noch nicht freigeschaltetes Konto (Test-Umgebung), seit 1.60.0:
  'own_address_only',            // nur an die eigene Adresse
  'email_confirmation_required', // eigene Adresse noch nicht bestaetigt
  'trial_quota_reached',         // Tageskontingent aufgebraucht
] as const);
export type ReceiptEmailSendErrorCode = (typeof RECEIPT_EMAIL_SEND_ERROR_CODES)[number];

/**
 * Fehlercodes von `sendReceiptEmail` unter `/v3`: die Versandcodes
 * ([RECEIPT_EMAIL_SEND_ERROR_CODES]) und dahinter (ab 1.0) die Codes, die
 * Anmeldung und Rand auf diesem Endpunkt erzeugen koennen: `errorCodes.auth`
 * ohne die sieben des Partner-Zugangs und `errorCodes.edge` (`not_found`,
 * `dialect_mismatch`, `response_translation_failed` ...). Das Paket reicht sie
 * als [KasseneckApiError.code] durch; ein Code ausserhalb bleibt dort lesbar.
 * Zuletzt `route_missing` (Code des Pakets).
 */
export const RECEIPT_EMAIL_ERROR_CODES = Object.freeze([
  ...RECEIPT_EMAIL_SEND_ERROR_CODES,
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
  'validation',
  // Code des Pakets (CLIENT_ERROR_CODES; response_unreadable nur an signierenden Aufrufen)
  'route_missing',
] as const);

export type ReceiptEmailErrorCode = (typeof RECEIPT_EMAIL_ERROR_CODES)[number];

export function isReceiptEmailErrorCode(value: unknown): value is ReceiptEmailErrorCode {
  return typeof value === 'string' && (RECEIPT_EMAIL_ERROR_CODES as readonly string[]).includes(value);
}

const RECEIPTEMAIL_BEKANNT: ReadonlySet<string> = new Set(RECEIPT_EMAIL_ERROR_CODES);

/** Der Code eines geworfenen Fehlers, wenn er in [RECEIPT_EMAIL_ERROR_CODES] steht; sonst `undefined`. */
export function receiptEmailErrorCode(error: unknown): ReceiptEmailErrorCode | undefined {
  return bekannterCode<ReceiptEmailErrorCode>(error, RECEIPTEMAIL_BEKANNT);
}

/**
 * Kurzform fuer `catch (e) { if (isReceiptEmailError(e, 'too_many_requests')) … }`.
 * Ohne `code`: traegt der Fehler ueberhaupt einen Code aus [RECEIPT_EMAIL_ERROR_CODES]?
 */
export function isReceiptEmailError(error: unknown, code?: ReceiptEmailErrorCode): error is KasseneckApiError {
  const gefunden = receiptEmailErrorCode(error);
  return gefunden !== undefined && (code === undefined || gefunden === code);
}

/**
 * Versandweg der Belegmail (Katalog `MAILWEG`): Postfach des Betriebs,
 * Plattform, oder Plattform als Rueckfall, weil das eigene Postfach scheiterte.
 */
export const RECEIPT_EMAIL_VIAS = Object.freeze(['own', 'platform', 'platform_fallback'] as const);

export type ReceiptEmailVia = (typeof RECEIPT_EMAIL_VIAS)[number];

/** Ein Feldfehler aus `data.errors[]` einer `validation`-Antwort von `sendReceiptEmail`. */
export interface ReceiptEmailFieldError {
  field: string;
  message: string;
}

/** Die Feldfehler einer `validation`-Antwort; leer, wenn es keine sind. */
export function receiptEmailFieldErrors(error: unknown): ReceiptEmailFieldError[] {
  return feldfehlerVon(error);
}
