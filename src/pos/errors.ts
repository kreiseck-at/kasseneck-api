import { KasseneckApiError } from '../client/errors.js';

/**
 * Fehler der Kassen-Aufrufe um den Verkauf herum (Einstellungen, Logo,
 * Artikel, Drucker, Trinkgeld-Empfaenger, Kunden, Lager, Inventur zaehlen, Wareneingang, Kartenleser, Schicht,
 * Kassenstand, Lade-Protokoll und Kasseninfo fuer die Pruefung) auswerten:
 * am `code`, nie am Text.
 * Belege, Storno und Belegmail haben eigene Listen (`RECEIPT_ERROR_CODES`,
 * `CANCELLATION_ERROR_CODES`, `RECEIPT_EMAIL_ERROR_CODES`), die Anmeldung
 * `REGISTER_ERROR_CODES` im Unterpfad `./register`.
 *
 * Abgeleitet aus dem Vertrags-Export (Fehlerfaelle dieser Endpunkte, auch der Kartenleser (SumUp Solo) in
 * `fixtures/v3/antworten/kasse.json` und ihre Handler-Codes); ein Test haelt
 * die Liste deckungsgleich. `validation` traegt `data.errors[]` mit dem
 * aeusseren Feldpfad (`business.theme`, `device.shortcuts.splitPayment`).
 * Dazu kommen die Codes, die der Rand auf jedem Kassen-Endpunkt erzeugen kann:
 * die Anmelde- und Pruefcodes (`errorCodes.auth` ohne die sieben des
 * Partner-Zugangs, z. B. `register_user_not_found`, wenn der Chef einen
 * angemeldeten Benutzer loescht) und die des Rands selbst (`errorCodes.edge`:
 * `validation`, `not_found`, `internal_translation_error`, `dialect_mismatch`,
 * `response_translation_failed`). Ein Code, der in keiner Liste steht, bleibt
 * ueber `KasseneckApiError.code` lesbar; die Kasse braucht dafuer einen
 * Rueckfallzweig.
 */
export const POS_ERROR_CODES = Object.freeze([
  'account_not_found',
  'action_confirmation_required',
  'admin_required',
  'after_count_not_permitted',
  'api_not_approved',
  'app_check_invalid',
  'app_check_missing',
  'article_not_found',
  'article_not_in_scope',
  'article_not_tracked',
  'card_account_connect_unavailable',
  'card_account_expired',
  'card_account_not_connected',
  'card_payment_amount_invalid',
  'card_payment_not_found',
  'card_payment_reference_conflict',
  'card_provider_unavailable',
  'card_reader_busy',
  'card_reader_choice_needed',
  'card_reader_code_invalid',
  'card_reader_not_found',
  'card_reader_not_waiting',
  'card_refund_amount_invalid',
  'card_refund_not_enabled',
  'card_refund_not_possible',
  'card_sdk_token_limit',
  'card_sdk_token_unavailable',
  'cash_movement_exceeds_balance',
  'cashregister_not_assigned',
  'cashregister_not_found',
  'cashregister_token_invalid',
  'cashregister_token_missing',
  'code_taken',
  'comment_required',
  'count_already_booked',
  'count_already_voided',
  'count_not_found',
  'customer_not_found',
  'customers_disabled',
  'deposit_follows_item',
  'deposit_not_enabled',
  'deposit_return_not_offered',
  'deposit_set_by_server',
  'deposit_type_in_use',
  'deposit_type_not_found',
  'deposit_type_not_issued',
  'device_not_found',
  'dialect_mismatch',
  'drawer_inactive',
  'drawer_not_found',
  'filler_role_required',
  'idempotency_conflict',
  'idempotency_key_required',
  'inbound_delivery_closed',
  'inbound_delivery_closing',
  'inbound_delivery_not_found',
  'internal_translation_error',
  'invalid_amount',
  'invalid_code',
  'invalid_cursor',
  'invalid_denominations',
  'invalid_deposit',
  'invalid_deposit_quantity',
  'invalid_discount_preset',
  'invalid_item_kind',
  'invalid_movement_type',
  'invalid_quantity',
  'invalid_serial',
  'invoice_missing',
  'live_not_enabled',
  'location_inactive',
  'location_not_found',
  'logo_invalid',
  'logo_invalid_type',
  'logo_too_large',
  'method_not_allowed',
  'mfa_required',
  'module_inactive',
  'not_a_person_login',
  'not_found',
  'not_permitted',
  'note_not_found',
  'note_required',
  'parked_cart_done',
  'parked_cart_in_use',
  'parked_cart_not_found',
  'parked_carts_disabled',
  'parked_carts_limit',
  'password_change_required',
  'platform_order_already_decided',
  'platform_order_expired',
  'platform_order_not_found',
  'platform_step_not_allowed',
  'platform_time_invalid',
  'platform_unavailable',
  'position_not_found',
  'print_job_not_found',
  'print_layout_failed',
  'printer_not_found',
  'recount_exhausted',
  'register_user_no_business',
  'register_user_not_allowed',
  'register_user_not_found',
  'response_translation_failed',
  'second_factor_required',
  'serial_already_counted',
  'serial_articles_not_supported',
  'serial_not_allowed',
  'serial_required',
  'server_error',
  'session_expired',
  'session_other_cashregister',
  'shift_already_open',
  'shift_closed',
  'shift_mode_off',
  'shift_not_open',
  'stocktake_closed',
  'stocktake_closing',
  'stocktake_not_found',
  'stocktake_not_open',
  'sumup_merchant_already_bound',
  'terms_acceptance_required',
  'tip_payout_exceeds_claim',
  'too_many_card_readers',
  'too_many_codes',
  'too_many_counts',
  'too_many_deposit_types',
  'transfer_same_drawer',
  'unauthorized',
  'user_disabled',
  'user_verification_failed',
  'validation',
  'vat_lookup_limit',
  // Code des Pakets (CLIENT_ERROR_CODES): HTML statt Backend, der Aufruf kam nie an
  'route_missing',
] as const);
export type PosErrorCode = typeof POS_ERROR_CODES[number];

const BEKANNT: ReadonlySet<string> = new Set(POS_ERROR_CODES);

export function isPosErrorCode(value: unknown): value is PosErrorCode {
  return typeof value === 'string' && BEKANNT.has(value);
}

/** Der Code eines geworfenen Fehlers, wenn er in [POS_ERROR_CODES] steht; sonst `undefined`. */
export function posErrorCode(error: unknown): PosErrorCode | undefined {
  if (!(error instanceof KasseneckApiError)) return undefined;
  return isPosErrorCode(error.code) ? error.code : undefined;
}

/** Kurzform fuer `catch (e) { if (isPosError(e, 'logo_too_large')) … }`. */
export function isPosError(error: unknown, code?: PosErrorCode): error is KasseneckApiError {
  const gefunden = posErrorCode(error);
  return gefunden !== undefined && (code === undefined || gefunden === code);
}

/** Ein Feldfehler aus `data.errors[]` einer `validation`-Antwort. */
export interface PosFieldError {
  /** Aeusserer Feldpfad, z. B. `business.vatRates` oder `device.shortcuts.cash`. */
  field: string;
  message: string;
}

/** Die Feldfehler einer `validation`-Antwort; leer, wenn es keine sind. */
export function posFieldErrors(error: unknown): PosFieldError[] {
  if (!(error instanceof KasseneckApiError)) return [];
  const roh = error.details['errors'];
  if (!Array.isArray(roh)) return [];
  const raus: PosFieldError[] = [];
  for (const eintrag of roh) {
    if (eintrag === null || typeof eintrag !== 'object') continue;
    const { field, message } = eintrag as { field?: unknown; message?: unknown };
    if (typeof field === 'string' && typeof message === 'string') raus.push({ field, message });
  }
  return raus;
}
