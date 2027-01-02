import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createReceipt,
  sellReceipt,
  sellReceiptWithCompany,
  zeroReceipt,
  getReceipt,
  getReceiptWithCompany,
  cancelReceipt,
  sendReceiptEmail,
  listMyReceipts,
  paymentsExpectedCents,
  cardRefundReference,
  receiptLayoutFromResult,
  type ReceiptWithCompany,
  type SellReceiptOptions,
  type TipOptions,
} from '../src/client/receipts.js';
import { buildReceiptLayout, escPosLayoutBytes, type ReceiptLayout } from '../src/receipt/index.js';
import { CLIENT_ERROR_CODES, KasseneckApiError, isKasseneckApiError, isKasseneckValidationError, isOutcomeUnknown } from '../src/client/errors.js';
import { createTransport, DEFAULT_BASE_URL, POS_BASE_URL, type FetchLike, type HttpRequestInit, type HttpResponseLike } from '../src/client/transport.js';
import { apiKeyAuth, registerUserAuth } from '../src/client/auth.js';
import {
  fromReceiptItemPayload,
  type ManualReceipt,
  MANUAL_RECEIPT_ERROR_CODES,
  MANUAL_RECEIPT_REASONS,
  isManualReceiptErrorCode,
  fromVoucherPayload,
  isNewFormVoucher,
  CANCELLATION_ERROR_CODES,
  CANCELLATION_REASONS,
  CANCELLATION_STATUSES,
  RETURN_DISPOSITIONS,
  PAYMENT_ERROR_CODES,
  RECEIPT_EMAIL_ERROR_CODES,
  RECEIPT_EMAIL_SEND_ERROR_CODES,
  RECEIPT_EMAIL_VIAS,
  RECEIPT_ERROR_CODES,
  isCancellationErrorCode,
  isPaymentErrorCode,
  isReceiptErrorCode,
  isReceiptError,
  receiptErrorCode,
  receiptFieldErrors,
  isCancellationError,
  cancellationErrorCode,
  isPaymentError,
  paymentErrorCode,
  isReceiptEmailError,
  receiptEmailErrorCode,
  cancellationFieldErrors,
  paymentFieldErrors,
  receiptEmailFieldErrors,
  type ReceiptPaymentInput,
  type VoucherPayload,
} from '../src/models/index.js';
import { KeckPaymentMethod } from '../src/enums/index.js';
import { receiptDueCents, type ReceiptDueOptions, type VoucherDueArticle, type VoucherDueInfo, type VoucherDueType } from '../src/receipt/due.js';
import { getReportV2 } from '../src/client/reports.js';
import * as wurzel from '../src/index.js';
import { randUndAnmeldung } from './kassenweg-codes.js';

/*
 * Belege, Storno, Belegmail und Zahlungen am englischen Draht `/v3`, gegen
 * den Vertrags-Export des Backends (fixtures/v3/antworten). Je Fall: was das
 * Paket aus denselben Eingaben sendet, ist der Fall (Parameter), und was es
 * aus der Antwort liest, traegt die englischen Namen. Anbieterdaten der
 * Zahlungen bekommt seit Backend 30.10.2026 der Betrieb selbst in beiden
 * Kanaelen (API-Schluessel unter api.kasseneck.at/v3, Kassen-Anmeldung unter
 * kasse.kasseneck.at/api/v3), ein Partner-Zugang nie. Der Vertrag entsteht
 * mit dem Schluessel des Betriebs; die Partner-Sicht bildet [partnerSicht]
 * nach (dieselbe Regel wie das Backend: Felder heraus, sonst nichts).
 */

type Json = Record<string, any>;
interface Fall {
  name: string;
  endpoint: string;
  path: string;
  channel?: string;
  params: Json;
  httpStatus: number;
  headers: Record<string, string>;
  response: Json;
}

const lies = (datei: string): Json => JSON.parse(readFileSync(fileURLToPath(new URL(`../../fixtures/v3/${datei}`, import.meta.url)), 'utf8')) as Json;
const BELEGE = lies('antworten/belege.json').cases as Fall[];
const KASSE_BELEGE = lies('antworten/kasse-belege.json').cases as Fall[];
const STORNO = lies('antworten/storno.json').cases as Fall[];
const BELEGMAIL = lies('antworten/belegmail.json').cases as Fall[];
const KASSE = lies('antworten/kasse.json').endpoints as Record<string, { cases: Fall[] }>;
const VOKABULAR = lies('v3-vokabular.json');

const API_KEY = 'kr_test_GEHEIMERAPIKEY';
const KASSEN_TOKEN = 'cb_test_GEHEIMESKASSENTOKEN';

interface Mitschrift {
  url: string;
  params: Json;
}

function antwortAus(fall: Fall): HttpResponseLike {
  const rumpf = JSON.stringify(fall.response);
  const kopf: Record<string, string> = { 'content-type': 'application/json' };
  for (const [k, v] of Object.entries(fall.headers)) kopf[k.toLowerCase()] = v;
  return {
    status: fall.httpStatus,
    headers: { get: (name: string) => kopf[name.toLowerCase()] ?? null },
    text: async () => rumpf,
    arrayBuffer: async () => new TextEncoder().encode(rumpf).buffer,
  };
}

/** Transport, der auf jeden Aufruf mit der Antwort des Falls antwortet; Kanal nach `fall.path`. */
/** Ein Vertragsfall, wie ihn ein Partner-Zugang saehe: Belege ohne Anbieterdaten der Zahlungen. */
function partnerSicht(fall: Fall): Fall {
  const ohne = (b: Json): Json => {
    const { cardPaymentId: _i, cardPaymentData: _d, ...rest } = b;
    if (Array.isArray(rest.payments)) rest.payments = rest.payments.map(({ providerData: _p, providerPaymentId: _q, ...z }: Json) => z);
    return rest;
  };
  const kopie = JSON.parse(JSON.stringify(fall)) as Fall;
  const daten = kopie.response.data;
  if (daten?.receipt) daten.receipt = ohne(daten.receipt);
  if (Array.isArray(daten?.receipts)) daten.receipts = daten.receipts.map(ohne);
  return kopie;
}

function wegFuer(fall: Fall, cashregisterId = 'KECK-1') {
  const aufrufe: Mitschrift[] = [];
  const holen: FetchLike = async (url: string, init: HttpRequestInit) => {
    aufrufe.push({ url, params: (JSON.parse(init.body) as { params: Json }).params });
    return antwortAus(fall);
  };
  const kasse = fall.path.startsWith('/api/v3/');
  const rufen = createTransport({
    auth: kasse
      ? registerUserAuth({ getIdToken: () => 'eyJ-ID', getSessionId: () => 'sess-1', cashregisterId })
      : apiKeyAuth({ apiKey: API_KEY, cashregisterToken: KASSEN_TOKEN }),
    fetch: holen,
  });
  return { rufen, aufrufe, kasse };
}

/** Der eine gesendete Aufruf: Adresse des Kanals und Parameter ohne die Kassenbindung der Anmeldung. */
function gesendet(aufrufe: Mitschrift[], fall: Fall, kasse: boolean): Json {
  assert.equal(aufrufe.length, 1, `${fall.name}: genau ein Aufruf, nie ein zweiter`);
  assert.equal(aufrufe[0]!.url, `${kasse ? POS_BASE_URL : DEFAULT_BASE_URL}/${fall.endpoint}`);
  const params = { ...aufrufe[0]!.params };
  if (kasse && !('cashregisterId' in fall.params)) delete params.cashregisterId;
  return params;
}

/** Positionen in beiden Draht-Formen (v1 amount/priceOneCents/vat, v2 quantity/unitPriceCents/vatRate) auf eine. */
function kanonisch(params: Json): Json {
  const raus: Json = { ...params };
  if (Array.isArray(params.items)) {
    raus.items = params.items.map((p: Json) => ({
      name: p.name,
      quantity: p.quantity ?? p.amount,
      unitPriceCents: p.unitPriceCents ?? p.priceOneCents,
      vatRate: p.vatRate ?? p.vat,
    }));
  }
  return raus;
}

/** Aus den Parametern eines Falls die Eingabe, die ein Aufrufer an sellReceipt gibt. */
function verkaufAus(params: Json): SellReceiptOptions {
  return {
    items: (params.items ?? []).map((p: Json) => fromReceiptItemPayload(p)),
    ...(params.vouchers ? { vouchers: params.vouchers.map((v: Json) => fromVoucherPayload(v as VoucherPayload)) } : {}),
    payments: params.payments as ReceiptPaymentInput[],
    ...(params.tip ? { tip: params.tip as TipOptions } : {}),
    ...(params.manualReceipt ? { manualReceipt: params.manualReceipt as ManualReceipt } : {}),
    ...(params.customerId ? { customerId: params.customerId as string } : {}),
    ...(params.platform ? { platform: params.platform as string } : {}),
    ...(typeof params.printCustomer === 'boolean' ? { printCustomer: params.printCustomer } : {}),
  };
}

async function fehlerVon(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (fehler) {
    return fehler;
  }
  assert.fail('Fehler erwartet');
}

/**
 * Eine gefilterte Fallliste ist nie leer: benennt ein neuer Export
 * `response.status` um oder streicht die Faelle eines Endpunkts, fielen die
 * Schleifen sonst still durch und prueften nichts.
 */
function nichtLeer<T>(liste: T[], was: string): T[] {
  assert.ok(liste.length > 0, `${was}: keine Faelle im Vertrag`);
  return liste;
}

const umsatzFaelle = (liste: Fall[]) =>
  nichtLeer(liste.filter((f) => f.endpoint === 'createReceipt' && f.response.status === 'success'), 'createReceipt (Erfolg)');

// --- createReceipt ------------------------------------------------------------

for (const [kanal, liste] of [['api', BELEGE], ['app', KASSE_BELEGE]] as const) {
  for (const fall of umsatzFaelle(liste)) {
    test(`createReceipt ${kanal}/${fall.name}: gesendet wird genau der Fall, gelesen die englischen Namen`, async () => {
      const { rufen, aufrufe, kasse } = wegFuer(fall);
      const typ = fall.params.receiptType as string;
      const ergebnis =
        typ === 'standard'
          ? await sellReceiptWithCompany(rufen, verkaufAus(fall.params))
          : typ === 'zero'
            ? { receipt: await zeroReceipt(rufen) }
            : { receipt: await createReceipt(rufen, { receiptType: typ as 'start' }) };
      assert.deepEqual(kanonisch(gesendet(aufrufe, fall, kasse)), kanonisch(fall.params));

      const daten = fall.response.data;
      const beleg = ergebnis.receipt;
      assert.equal(beleg.receiptId, daten.receipt.receiptId);
      assert.equal(beleg.headerVersionId, daten.receipt.headerVersionId);
      assert.equal(beleg.layoutRuleset, daten.receipt.layoutRuleset);
      // Zahlungen: dieselben Felder wie am Draht, Anbieterdaten eingeschlossen (beide Kanaele, Schluessel des Betriebs).
      const zahlungen = (beleg.payments ?? []).map((z) => ({ ...z, method: typeof z.method === 'object' ? z.method.value : z.method }));
      assert.deepEqual(zahlungen, daten.receipt.payments);
      if ('company' in ergebnis) {
        const { company, headerVersionId, registrationInfo, testCashregister, testSignature, logoScale } = ergebnis;
        assert.equal(company.taxNumber, daten.taxNumber);
        assert.equal(company.vatId, daten.vatId);
        assert.equal(headerVersionId, daten.headerVersionId);
        assert.deepEqual(registrationInfo, daten.registrationInfo);
        assert.equal(testCashregister, daten.testCashregister);
        assert.equal(testSignature, daten.testSignature);
        assert.equal(logoScale, daten.logo_scale);
      }
    });
  }
}

/**
 * Was die Kasse vor dem Senden ueber die Gutscheine eines Falls weiss: je
 * Einloesung/Auszahlung die Pruefung (checkVoucher), zurueckgerechnet aus dem
 * gelesenen Eintrag (Saldo davor = Saldo danach + Betrag), dazu fuer Verkaeufe
 * die Sorte (Art und Satz, wie getKasseSettings `vouchers.types[]`) und den
 * Artikel (Leistung).
 */
function gutscheinWelt(fall: Fall): ReceiptDueOptions {
  const wuensche = (fall.params.vouchers ?? []) as Json[];
  const gelesen = (fall.response.data?.receipt?.vouchers ?? []) as Json[];
  const voucherInfo: VoucherDueInfo[] = [];
  const voucherArticles: VoucherDueArticle[] = [];
  const voucherTypes: VoucherDueType[] = [];
  wuensche.forEach((w, i) => {
    const g = gelesen[i];
    if (g == null || g.voucherType == null) return;
    if (w.action === 'sell') {
      if (g.voucherType === 'single_purpose' || g.voucherType === 'multi_purpose') {
        voucherTypes.push({ id: w.typeId, kind: g.voucherType, vatRateBp: g.voucherType === 'single_purpose' ? g.vatRateBp : null, amount: { mode: 'free' } });
      }
      if (g.voucherType === 'service') voucherArticles.push({ id: g.article.id, priceCents: g.article.priceCents, vatRateBp: g.article.vatRateBp });
      return;
    }
    const check: Json = { type: g.voucherType, status: 'active', codeSuffix: g.codeSuffix };
    const betrag = g.valueCents ?? g.amountCents;
    if (g.balanceAfterCents != null) check.balanceCents = g.balanceAfterCents + betrag;
    if (g.vatRateBp != null) check.vatRateBp = g.vatRateBp;
    if (g.voucherType === 'service') {
      check.remainingQuantity = g.remainingQuantityAfter + g.quantity;
      check.article = { id: g.articleId, name: 'Artikel', vatRateBp: g.vatRateBp, priceCents: 1 };
    }
    if (g.voucherType === 'promotion') check.discountCents = g.valueCents;
    voucherInfo.push({ code: w.code, check: check as VoucherDueInfo['check'] });
  });
  return { voucherInfo, voucherArticles, voucherTypes };
}

test('Zahlbetrag-Zwilling: jede angenommene Zahlungsliste ist genau receiptDueCents', () => {
  const mitNeuerForm = new Set<string>();
  for (const fall of [...umsatzFaelle(BELEGE), ...umsatzFaelle(KASSE_BELEGE)]) {
    if (fall.params.receiptType !== 'standard') continue;
    const o = verkaufAus(fall.params);
    const summe = o.payments.reduce((s, z) => s + z.amountCents, 0);
    const tip = o.tip == null ? undefined : typeof o.tip === 'number' ? o.tip : o.tip.cents;
    if ((o.vouchers ?? []).some(isNewFormVoucher)) mitNeuerForm.add(fall.name);
    // Die Vertragswelt verkauft ueber einen Geraete-Schluessel: Personal-Trinkgeld.
    assert.equal(
      receiptDueCents(o.items ?? [], o.vouchers ?? [], 'standard', { tip, payments: o.payments, tipRecipient: 'staff', ...gutscheinWelt(fall) }),
      summe,
      fall.name,
    );
  }
  // Alle Arten der neuen Form sind dabei, auch die Auszahlung (negativer Zahlbetrag).
  for (const n of ['sale_single_purpose_voucher', 'sale_multi_purpose_voucher', 'sale_service_voucher', 'redeem_multi_purpose_voucher',
    'redeem_single_purpose_voucher', 'redeem_service_voucher', 'redeem_promotion_voucher', 'payout_multi_purpose_voucher']) {
    assert.ok(mitNeuerForm.has(n), n);
  }
});

test('Trinkgeld: receivedImmediately geht hinaus und kommt an der Position zurueck', async () => {
  const fall = BELEGE.find((f) => f.name === 'sale_card_with_tip')!;
  const { rufen, aufrufe, kasse } = wegFuer(fall);
  const beleg = await sellReceipt(rufen, verkaufAus(fall.params));
  assert.deepEqual(gesendet(aufrufe, fall, kasse).tip, { cents: 100, receivedImmediately: false });
  const tip = beleg.items.find((p) => p.kind === 'tip')!;
  assert.equal(tip.receivedImmediately, false);
  assert.equal(beleg.tipCents, 100);
});

test('Trinkgeld: der deutsche Schluessel sofortErhalten geht nicht mehr hinaus', async () => {
  const fall = BELEGE.find((f) => f.name === 'sale_card_with_tip')!;
  const { rufen, aufrufe } = wegFuer(fall);
  const fehler = await fehlerVon(sellReceipt(rufen, { ...verkaufAus(fall.params), tip: { cents: 100, sofortErhalten: false } as unknown as TipOptions }));
  assert.ok(isKasseneckValidationError(fehler));
  assert.equal(aufrufe.length, 0);
});

// --- Pflicht payments[], kein paymentMethod-Weg -------------------------------

test('payments_required und payment_method_not_supported: das Paket sendet so etwas gar nicht erst', async () => {
  for (const name of ['error_payments_required', 'error_payment_method_not_supported']) {
    const fall = BELEGE.find((f) => f.name === name)!;
    const { rufen, aufrufe } = wegFuer(fall);
    const roh = { items: verkaufAus({ ...fall.params, payments: [] }).items, ...(fall.params.paymentMethod ? { paymentMethod: fall.params.paymentMethod } : {}) };
    const fehler = await fehlerVon(sellReceipt(rufen, roh as unknown as SellReceiptOptions));
    assert.ok(isKasseneckValidationError(fehler), name);
    // Der Grund, nicht nur die Fehlerart: payments fehlt bzw. paymentMethod gibt es nicht mehr.
    assert.match(fehler.reason, name === 'error_payments_required' ? /^payments fehlt/ : /^paymentMethod gibt es unter \/v3 nicht mehr/, name);
    assert.equal(aufrufe.length, 0, name);
  }
});

test('Kartenfelder am Beleg (creditCardProvider, cardPaymentId, cardPaymentData) gehen nicht hinaus', async () => {
  const fall = BELEGE.find((f) => f.name === 'sale_cash_tendered')!;
  for (const feld of ['paymentMethod', 'creditCardProvider', 'cardPaymentId', 'cardPaymentData'] as const) {
    const { rufen, aufrufe } = wegFuer(fall);
    const wert = feld === 'cardPaymentData' ? {} : feld === 'paymentMethod' ? 'cash' : 'x';
    const fehler = await fehlerVon(sellReceipt(rufen, { ...verkaufAus(fall.params), [feld]: wert } as unknown as SellReceiptOptions));
    assert.ok(isKasseneckValidationError(fehler), feld);
    assert.equal(aufrufe.length, 0, feld);
  }
});

test('Storno ueber createReceipt gibt es nicht mehr, createCancelReceipt ist entfernt', async () => {
  const fall = BELEGE.find((f) => f.name === 'sale_cash_tendered')!;
  const { rufen, aufrufe } = wegFuer(fall);
  const fehler = await fehlerVon(createReceipt(rufen, { ...verkaufAus(fall.params), receiptType: 'cancellation' }));
  assert.ok(isKasseneckValidationError(fehler));
  assert.equal(aufrufe.length, 0);
  assert.equal((wurzel as Json).createCancelReceipt, undefined);
});

test('unbekannter Belegtyp (error_receipt_type_invalid) faellt vor dem Senden', async () => {
  const fall = BELEGE.find((f) => f.name === 'error_receipt_type_invalid')!;
  const { rufen, aufrufe } = wegFuer(fall);
  const fehler = await fehlerVon(createReceipt(rufen, { ...verkaufAus(fall.params), receiptType: 'rechnung' as 'standard' }));
  assert.ok(isKasseneckValidationError(fehler));
  assert.equal(aufrufe.length, 0);
});

test('payments_sum_mismatch: expectedCents liegt offen, nie ein zweiter Versuch', async () => {
  for (const liste of [BELEGE, KASSE_BELEGE]) {
    const fall = liste.find((f) => f.name === 'error_payments_sum_mismatch')!;
    const { rufen, aufrufe, kasse } = wegFuer(fall);
    const fehler = await fehlerVon(sellReceipt(rufen, verkaufAus(fall.params)));
    assert.ok(isKasseneckApiError(fehler));
    assert.equal(fehler.code, 'payments_sum_mismatch');
    assert.equal(fehler.outcome, 'rejected');
    assert.equal(fehler.serverMessage, fall.response.message);
    assert.equal(paymentsExpectedCents(fehler), 600);
    assert.equal(paymentsExpectedCents(fehler), fall.response.data.expectedCents);
    assert.deepEqual(kanonisch(gesendet(aufrufe, fall, kasse)), kanonisch(fall.params));
  }
  assert.equal(paymentsExpectedCents(new Error('x')), undefined);
});

test('Erfolg gemeldet, Antwort unlesbar: createReceipt/cancelReceipt werfen response_unreadable mit Ausgang unklar', async () => {
  const verkauf = BELEGE.find((f) => f.name === 'sale_cash_tendered')!;
  const storno = (rufen: any) => cancelReceipt(rufen, { cashregisterId: 'KECK-1', originalReceiptId: 'KECK-1-ID-2', reason: 'input_error' });
  const beleg = { receiptId: 'KECK-1-ID-3', items: [], payments: [] };
  const faelle: Array<[string, string, unknown, (rufen: any) => Promise<unknown>]> = [
    ['createReceipt', 'ohne receipt', {}, (rufen) => sellReceipt(rufen, verkaufAus(verkauf.params))],
    ['createReceipt', 'data null', null, (rufen) => sellReceipt(rufen, verkaufAus(verkauf.params))],
    ['createReceipt', 'receipt ist Text', { receipt: 'x' }, (rufen) => sellReceiptWithCompany(rufen, verkaufAus(verkauf.params))],
    ['createReceipt', 'items kein Array', { receipt: { ...beleg, items: 'x' } }, (rufen) => sellReceipt(rufen, verkaufAus(verkauf.params))],
    ['createReceipt', 'Nullbeleg ohne receipt', {}, (rufen) => zeroReceipt(rufen)],
    ['cancelReceipt', 'ohne receipt', { cancellationOf: { receiptId: 'KECK-1-ID-2' }, remaining: [0] }, storno],
    ['cancelReceipt', 'ohne cancellationOf', { receipt: beleg, remaining: [0] }, storno],
    ['cancelReceipt', 'ohne remaining', { receipt: beleg, cancellationOf: { receiptId: 'KECK-1-ID-2' } }, storno],
    ['cancelReceipt', 'remaining mit Bruch', { receipt: beleg, cancellationOf: { receiptId: 'KECK-1-ID-2' }, remaining: [0.5] }, storno],
  ];
  for (const [endpoint, name, data, aufruf] of faelle) {
    const fall: Fall = {
      name,
      endpoint,
      path: `/v3/${endpoint}`,
      params: {},
      httpStatus: 200,
      headers: { 'Kasseneck-Api-Version': 'v3' },
      response: { status: 'success', message: '', data },
    };
    const { rufen, aufrufe } = wegFuer(fall);
    const fehler = await fehlerVon(aufruf(rufen));
    assert.ok(isKasseneckApiError(fehler), `${endpoint} ${name}: ${String(fehler)}`);
    assert.equal(fehler.code, 'response_unreadable', `${endpoint} ${name}`);
    assert.equal(fehler.outcome, 'unknown', `${endpoint} ${name}`);
    assert.ok(isOutcomeUnknown(fehler));
    assert.equal(fehler.functionName, endpoint);
    assert.match(fehler.message, /nicht wiederholen, sondern nachlesen/);
    assert.ok(isReceiptErrorCode('response_unreadable') || isCancellationErrorCode('response_unreadable'));
    assert.equal(aufrufe.length, 1, `${endpoint} ${name}: nie wiederholt`);
  }
});

test('Lesender Aufruf mit unlesbarer Erfolgsantwort bleibt Formfehler (getReceipt): nichts ist offen', async () => {
  const fall: Fall = {
    name: 'getReceipt_ohne_receipt',
    endpoint: 'getReceipt',
    path: '/v3/getReceipt',
    params: {},
    httpStatus: 200,
    headers: { 'Kasseneck-Api-Version': 'v3' },
    response: { status: 'success', message: '', data: {} },
  };
  const { rufen } = wegFuer(fall);
  const fehler = await fehlerVon(getReceipt(rufen, 'KECK-1-ID-2'));
  assert.ok(isKasseneckValidationError(fehler));
  assert.equal(fehler.scope, 'response');
  assert.equal(isOutcomeUnknown(fehler), false);
});

test('receipt_outcome_unknown und cancellation_outcome_unknown: Ausgang unklar, genau ein Aufruf', async () => {
  const faelle: Array<[string, string, (rufen: any) => Promise<unknown>]> = [
    ['createReceipt', 'receipt_outcome_unknown', (rufen) => sellReceipt(rufen, verkaufAus(BELEGE.find((f) => f.name === 'sale_cash_tendered')!.params))],
    ['cancelReceipt', 'cancellation_outcome_unknown', (rufen) => cancelReceipt(rufen, { cashregisterId: 'KECK-1', originalReceiptId: 'KECK-1-ID-2', reason: 'input_error' })],
  ];
  for (const [endpoint, code, aufruf] of faelle) {
    const fall: Fall = {
      name: code,
      endpoint,
      path: `/v3/${endpoint}`,
      params: {},
      httpStatus: 200,
      headers: { 'Kasseneck-Api-Version': 'v3' },
      response: { status: 'error', message: 'Ergebnis unklar.', data: { code }, code },
    };
    const { rufen, aufrufe } = wegFuer(fall);
    const fehler = await fehlerVon(aufruf(rufen));
    assert.ok(isKasseneckApiError(fehler));
    assert.equal(fehler.code, code);
    assert.equal(fehler.outcome, 'unknown');
    assert.ok(isOutcomeUnknown(fehler));
    assert.equal(aufrufe.length, 1, `${code}: nie wiederholt`);
  }
});

for (const [kanal, liste] of [['api', BELEGE], ['app', KASSE_BELEGE]] as const) {
  for (const fall of nichtLeer(liste.filter((f) => f.response.status === 'error' && ['error_payments_sum_mismatch', 'error_receipt_not_found'].includes(f.name)), `${kanal}: Fehlerfaelle`)) {
    test(`Fehler ${kanal}/${fall.name}: Code klein, Meldung deutsch unveraendert`, async () => {
      const { rufen } = wegFuer(fall);
      const fehler = await fehlerVon(
        fall.endpoint === 'getReceipt' ? getReceipt(rufen, fall.params.receiptId) : sellReceipt(rufen, verkaufAus(fall.params)),
      );
      assert.ok(isKasseneckApiError(fehler));
      assert.equal(fehler.code, fall.response.code);
      assert.equal(fehler.serverMessage, fall.response.message);
      assert.ok(isReceiptErrorCode(fehler.code) || isPaymentErrorCode(fehler.code));
    });
  }
}

// --- getReceipt ---------------------------------------------------------------

for (const [kanal, liste] of [['api', BELEGE], ['app', KASSE_BELEGE]] as const) {
  for (const fall of nichtLeer(liste.filter((f) => f.endpoint === 'getReceipt' && f.response.status === 'success'), `${kanal}: getReceipt (Erfolg)`)) {
    test(`getReceipt ${kanal}/${fall.name}: englische Felder, Anbieterdaten fuer den Betrieb`, async () => {
      const { rufen, aufrufe, kasse } = wegFuer(fall);
      const { receipt, company, headerVersionId, registrationInfo } = await getReceiptWithCompany(rufen, fall.params.receiptId);
      assert.deepEqual(gesendet(aufrufe, fall, kasse), fall.params);
      const roh = fall.response.data.receipt;
      assert.equal(receipt.headerVersionId, roh.headerVersionId);
      assert.equal(receipt.layoutRuleset, roh.layoutRuleset);
      assert.deepEqual(receipt.registrationInfo ?? null, roh.registrationInfo ?? null);
      assert.deepEqual(registrationInfo, fall.response.data.registrationInfo);
      assert.equal(headerVersionId, fall.response.data.headerVersionId);
      assert.equal(company.taxNumber, fall.response.data.taxNumber);
      assert.equal(receipt.cancellationReason, roh.cancellationReason ?? undefined);
      if (roh.cancellationOf) assert.deepEqual(receipt.cancellationOf, roh.cancellationOf);
      if (roh.cancellations) assert.deepEqual(receipt.cancellations, roh.cancellations);
      for (const z of receipt.payments ?? []) {
        assert.equal(z.providerPaymentId !== undefined, z.method === KeckPaymentMethod.creditCard, `${kanal}/${fall.name}: ${JSON.stringify(z)}`);
      }
    });
  }
}

test('Karten-Storno: die Kennung der Originalzahlung liest der Betrieb in beiden Kanaelen, der Storno geht mit refundOf hinaus', async () => {
  const lesen = (liste: Fall[]) => liste.find((f) => f.name === 'get_card_receipt_with_cancellation')!;
  const partner = await getReceipt(wegFuer(partnerSicht(lesen(BELEGE))).rufen, 'KECK-1-ID-2');
  assert.equal(partner.payments![0]!.providerPaymentId, undefined);
  assert.equal(partner.payments![0]!.providerData, undefined);
  const oeffentlich = await getReceipt(wegFuer(lesen(BELEGE)).rufen, 'KECK-1-ID-2');
  assert.equal(oeffentlich.payments!.find((z) => z.method === KeckPaymentMethod.creditCard)!.providerPaymentId, 'tx-4711');

  const kasse = wegFuer(lesen(KASSE_BELEGE));
  const original = await getReceipt(kasse.rufen, 'KECK-1-ID-2');
  const karte = original.payments!.find((z) => z.method === KeckPaymentMethod.creditCard)!;
  assert.equal(karte.providerPaymentId, 'tx-4711');
  assert.deepEqual(karte.providerData, { cardLast4: '4242', terminal: 'T1' });
  assert.deepEqual(original.cancellations![0]!.refundedByPayment, { p1: 700 });

  // Mit der Kennung erstattet das Terminal; die Rueckbuchung bekommt ihre eigene.
  const storno = STORNO.find((f) => f.channel === 'app' && f.name === 'cancel_full_card_refund')!;
  const weg = wegFuer(storno);
  const ergebnis = await cancelReceipt(weg.rufen, {
    receipt: original,
    reason: 'input_error',
    payments: [{
      method: karte.method as KeckPaymentMethod,
      amountCents: -karte.amountCents,
      refundOf: karte.id!,
      provider: karte.provider as 'sumup',
      providerPaymentId: 'rf-1',
      providerData: { refund: 'ok' },
    }],
  });
  assert.deepEqual(gesendet(weg.aufrufe, storno, weg.kasse), storno.params);
  assert.equal(ergebnis.receipt.payments![0]!.providerPaymentId, 'rf-1');
});

// --- cancelReceipt ------------------------------------------------------------

for (const fall of nichtLeer(STORNO, 'cancelReceipt')) {
  test(`cancelReceipt ${fall.channel}/${fall.name}`, async () => {
    const { rufen, aufrufe, kasse } = wegFuer(fall);
    const p = fall.params;
    const aufruf = cancelReceipt(rufen, {
      cashregisterId: p.cashregisterId,
      originalReceiptId: p.originalReceiptId,
      reason: p.reason,
      ...(p.items ? { items: p.items } : {}),
      ...(p.payments ? { payments: p.payments } : {}),
      ...(p.idempotencyKey ? { idempotencyKey: p.idempotencyKey } : {}),
      ...(p.prorateDiscount !== undefined ? { prorateDiscount: p.prorateDiscount } : {}),
    });
    if (fall.name === 'error_amount_without_idempotency_key') {
      // Ein Betrag ohne Schluessel geht nicht hinaus (der Server antwortet idempotency_key_required).
      assert.ok(isKasseneckValidationError(await fehlerVon(aufruf)));
      assert.equal(aufrufe.length, 0);
      assert.ok(isCancellationErrorCode(fall.response.code), fall.response.code);
      return;
    }
    if (fall.name === 'error_german_reason' || fall.name === 'error_unknown_reason') {
      // Ein Grund ausserhalb des Katalogs (auch der alte deutsche) geht nicht hinaus.
      assert.ok(isKasseneckValidationError(await fehlerVon(aufruf)));
      assert.equal(aufrufe.length, 0);
      return;
    }
    if (fall.response.status === 'error') {
      const fehler = await fehlerVon(aufruf);
      assert.ok(isKasseneckApiError(fehler));
      assert.equal(fehler.code, fall.response.code);
      assert.ok(isCancellationErrorCode(fehler.code), fehler.code);
      assert.equal(fehler.outcome, 'rejected');
      assert.deepEqual(gesendet(aufrufe, fall, kasse), p);
      return;
    }
    const ergebnis = await aufruf;
    assert.deepEqual(gesendet(aufrufe, fall, kasse), p);
    assert.deepEqual(ergebnis.cancellationOf, fall.response.data.cancellationOf);
    assert.deepEqual(ergebnis.remaining, fall.response.data.remaining);
    assert.deepEqual(ergebnis.remainingCents, fall.response.data.remainingCents);
    assert.equal(ergebnis.replayed, fall.response.data.replayed);
    assert.equal(ergebnis.receipt.cancellationReason, p.reason);
    const zahlungen = (ergebnis.receipt.payments ?? []).map((z) => ({ ...z, method: typeof z.method === 'object' ? z.method.value : z.method }));
    assert.deepEqual(zahlungen, fall.response.data.receipt.payments);
  });
}

test('cancelReceipt: paymentMethod und Kartenfelder am Storno gehen nicht hinaus', async () => {
  const fall = STORNO.find((f) => f.name === 'error_already_cancelled')!;
  for (const feld of ['paymentMethod', 'creditCardProvider', 'cardPaymentId', 'cardPaymentData']) {
    const { rufen, aufrufe } = wegFuer(fall);
    const fehler = await fehlerVon(cancelReceipt(rufen, { ...fall.params, [feld]: feld === 'cardPaymentData' ? {} : 'cash' } as never));
    assert.ok(isKasseneckValidationError(fehler), feld);
    assert.equal(aufrufe.length, 0, feld);
  }
});

test('cancelReceipt: nur die eine positive Barzahlung (Storno einer Auszahlung) darf positiv sein', async () => {
  const fall = STORNO.find((f) => f.name === 'cancel_payout_voucher')!;
  const bar = { method: 'cash', amountCents: 3000 };
  for (const zahlungen of [[{ method: 'creditCard', amountCents: 3000 }], [bar, bar], [{ ...bar, refundOf: 'p1' }]]) {
    const { rufen, aufrufe } = wegFuer(fall);
    const fehler = await fehlerVon(cancelReceipt(rufen, { ...fall.params, payments: zahlungen } as never));
    assert.ok(isKasseneckValidationError(fehler), JSON.stringify(zahlungen));
    assert.equal(aufrufe.length, 0);
  }
});

test('cancelReceipt: eine negative Barrueckzahlung ohne refundOf geht unveraendert hinaus', async () => {
  const fall = STORNO.find((f) => f.name === 'cancel_payout_voucher')!;
  const { rufen, aufrufe } = wegFuer(fall);
  await cancelReceipt(rufen, { ...fall.params, payments: [{ method: 'cash', amountCents: -100 }] } as never).catch(() => undefined);
  assert.equal(aufrufe.length, 1);
  assert.deepEqual(aufrufe[0]!.params.payments, [{ method: 'cash', amountCents: -100 }]);
});

test('cancelReceipt: mit Original ohne Auszahlung wird die positive Barzahlung vor dem Senden abgewiesen, mit Auszahlung geht sie hinaus', async () => {
  const fall = STORNO.find((f) => f.name === 'cancel_payout_voucher')!;
  const mitOriginal = (vouchers: unknown[]) => ({ ...fall.params, receipt: { cashregisterId: 'KECK-1', receiptId: 'KECK-1-ID-9', vouchers } });
  const a = wegFuer(fall);
  const fehler = await fehlerVon(cancelReceipt(a.rufen, mitOriginal([]) as never));
  assert.ok(isKasseneckValidationError(fehler));
  assert.equal(a.aufrufe.length, 0);
  const b = wegFuer(fall);
  await cancelReceipt(b.rufen, mitOriginal([{ action: 'payout' }]) as never).catch(() => undefined);
  assert.equal(b.aufrufe.length, 1);
});

// --- sendReceiptEmail ---------------------------------------------------------

for (const fall of nichtLeer(BELEGMAIL, 'sendReceiptEmail')) {
  test(`sendReceiptEmail ${fall.name}`, async () => {
    const { rufen, aufrufe, kasse } = wegFuer(fall);
    const p = fall.params;
    if (fall.name === 'error_german_parameter') {
      // `sprache` ist kein Feld mehr: ein Aufrufer ohne Typen bekommt einen Fehler, nichts geht hinaus.
      const fehler = await fehlerVon(sendReceiptEmail(rufen, { fullReceiptId: p.fullReceiptId, to: p.to, sprache: 'de' } as never));
      assert.ok(isKasseneckValidationError(fehler));
      assert.match(fehler.reason, /sprache/);
      assert.equal(aufrufe.length, 0);
      return;
    }
    const aufruf = sendReceiptEmail(rufen, { fullReceiptId: p.fullReceiptId, to: p.to, ...(p.language ? { language: p.language } : {}) });
    if (fall.response.status === 'error') {
      const fehler = await fehlerVon(aufruf);
      assert.ok(isKasseneckApiError(fehler));
      assert.equal(fehler.code, fall.response.code);
      assert.ok((RECEIPT_EMAIL_ERROR_CODES as readonly string[]).includes(fehler.code!));
    } else {
      const ergebnis = await aufruf;
      assert.deepEqual(ergebnis, fall.response.data);
      assert.ok((RECEIPT_EMAIL_VIAS as readonly string[]).includes(ergebnis.via!));
    }
    assert.deepEqual(gesendet(aufrufe, fall, kasse), p);
  });
}

// --- listMyReceipts (Kassenweg) -----------------------------------------------

test('listMyReceipts: Parameter cashregisterId, cancellationStatus und revenue englisch', async () => {
  // Die Auswertung bekommt nur, wer sie sehen darf (Chef); ein Kassier bekommt sie nicht.
  const fall = { ...KASSE.listMyReceipts!.cases.find((f) => (f as unknown as { case: string }).case === 'success_manager')!, endpoint: 'listMyReceipts', path: '/api/v3/listMyReceipts' };
  const { rufen, aufrufe, kasse } = wegFuer(fall, 'KASSE1');
  const liste = await listMyReceipts(rufen, { cashregisterId: 'KASSE1', limit: fall.params.limit });
  assert.deepEqual(gesendet(aufrufe, fall, kasse), fall.params);
  const erster = fall.response.data.receipts[0];
  assert.equal(liste.receipts[0]!.receiptId, erster.receiptId);
  assert.equal(liste.receipts[0]!.cancellationStatus, erster.cancellationStatus);
  assert.equal(liste.stats.today.revenueCents, Math.round(fall.response.data.stats.today.revenue * 100));
  assert.deepEqual(liste.stats.days.map((t) => t.revenueCents), fall.response.data.stats.days.map((t: Json) => Math.round(t.revenue * 100)));
});

// --- Kataloge: genau das Vokabular des Servers -----------------------------------

test('Kataloge und Codes sind die des /v3-Vokabulars', () => {
  const codes = VOKABULAR.errorCodes;
  // Jede Liste: die Codes des Endpunkts, dahinter (sortiert, ohne Doppel) die
  // der Anmeldung und des Rands: errorCodes.auth ohne die sieben des
  // Partner-Zugangs und errorCodes.edge (test/kassenweg-codes.ts).
  // Zuletzt die Codes des Pakets: route_missing ueberall, response_unreadable
  // nur an den signierenden Aufrufen (createReceipt, cancelReceipt).
  const rand = randUndAnmeldung();
  const mitRand = (eigen: string[], paket: readonly string[]) => [...eigen, ...rand.filter((c) => !eigen.includes(c)), ...paket];
  const signierend = ['route_missing', 'response_unreadable'];
  assert.deepEqual([...CLIENT_ERROR_CODES], signierend);
  assert.deepEqual([...CANCELLATION_ERROR_CODES], mitRand(codes.cancellation, signierend));
  assert.deepEqual([...PAYMENT_ERROR_CODES], mitRand(codes.payments, ['route_missing']));
  assert.deepEqual([...RECEIPT_EMAIL_ERROR_CODES], mitRand(codes.receiptEmail, ['route_missing']));
  assert.deepEqual([...RECEIPT_EMAIL_SEND_ERROR_CODES], codes.receiptEmail);
  // Pfandzeilen (Pfand & Leergut): die Codes dieser Zeilen kennt createReceipt als Handler-Codes der Kasse
  // (errorCodes.registerHandlersByEndpoint), nicht als Belegmeldung; die Liste hier nennt sie ausdruecklich.
  const pfandCodes = [
    'deposit_not_enabled', 'deposit_return_not_offered', 'deposit_set_by_server', 'deposit_type_not_found',
    'deposit_type_not_issued', 'invalid_deposit', 'invalid_deposit_quantity', 'invalid_item_kind',
  ];
  // Kunde am Beleg (1.53.0): ebenso Handler-Codes von createReceipt.
  const kundenCodes = codes.receiptCustomer as string[];
  assert.equal(kundenCodes.length, 3);
  // Fahrtplattform (1.65.0): ebenso, ohne eigene Gruppe im Vertrag.
  const plattformCodes = ['invalid_platform', 'platform_not_allowed', 'platform_payment_method_conflict'];
  // Fahrt ueber die Grenze (1.66.0): ebenso, ohne eigene Gruppe im Vertrag.
  const auslandsCodes = ['foreign_vat_customer_liable', 'foreign_vat_kind_not_supported', 'vat_country_not_registered', 'vat_country_not_supported',
    'vat_exemption_not_available', 'vat_exemption_unknown', 'vat_rate_date_not_covered', 'vat_rate_not_in_country'];
  for (const c of [...pfandCodes, ...kundenCodes, ...plattformCodes, ...auslandsCodes]) assert.ok(codes.registerHandlersByEndpoint.createReceipt!.includes(c), c);
  const beleg = [...new Set([...codes.receiptMessagesByEndpoint.createReceipt, ...codes.receiptMessagesByEndpoint.getReceipt, ...pfandCodes, ...kundenCodes, ...plattformCodes, ...auslandsCodes])].sort();
  assert.deepEqual([...RECEIPT_ERROR_CODES], mitRand(beleg, signierend));
  for (const c of ['register_user_not_found', 'session_expired', 'dialect_mismatch', 'response_translation_failed', 'not_found', 'route_missing']) {
    for (const liste of [CANCELLATION_ERROR_CODES, PAYMENT_ERROR_CODES, RECEIPT_EMAIL_ERROR_CODES, RECEIPT_ERROR_CODES]) {
      assert.ok((liste as readonly string[]).includes(c), c);
    }
  }
  // Jeder Fehlercode, den ein Fall der Belegwelt im Vertrag zeigt, steht in einer Liste seines Endpunkts.
  const listen: Record<string, readonly string[]> = {
    createReceipt: [...RECEIPT_ERROR_CODES, ...PAYMENT_ERROR_CODES, ...MANUAL_RECEIPT_ERROR_CODES],
    getReceipt: RECEIPT_ERROR_CODES,
    cancelReceipt: [...CANCELLATION_ERROR_CODES, ...PAYMENT_ERROR_CODES, ...MANUAL_RECEIPT_ERROR_CODES],
    sendReceiptEmail: RECEIPT_EMAIL_ERROR_CODES,
  };
  for (const fall of [...BELEGE, ...KASSE_BELEGE, ...STORNO, ...BELEGMAIL]) {
    if (fall.response.status !== 'error' || !listen[fall.endpoint]) continue;
    assert.ok(listen[fall.endpoint]!.includes(fall.response.code), `${fall.endpoint}/${fall.name}: ${fall.response.code}`);
  }
  assert.ok(RECEIPT_ERROR_CODES.includes('receipt_outcome_unknown'));
  assert.ok(CANCELLATION_ERROR_CODES.includes('cancellation_outcome_unknown'));
  assert.deepEqual(Object.keys(CANCELLATION_REASONS), Object.values(VOKABULAR.catalogs.STORNO_GRUND));
  assert.deepEqual([...CANCELLATION_STATUSES], Object.values(VOKABULAR.catalogs.STORNO_STAND));
  assert.deepEqual([...RETURN_DISPOSITIONS], Object.values(VOKABULAR.catalogs.RUECKGABE));
  assert.deepEqual([...RECEIPT_EMAIL_VIAS], Object.values(VOKABULAR.catalogs.MAILWEG));
  // Nacherfassung eines Handbelegs: Gruende und Codes wie im Vertrag (errorCodes.manualReceipt).
  assert.deepEqual([...MANUAL_RECEIPT_REASONS], Object.values(VOKABULAR.catalogs.HANDBELEG_GRUND));
  assert.deepEqual([...MANUAL_RECEIPT_ERROR_CODES], codes.manualReceipt);
  assert.equal(isManualReceiptErrorCode('manual_receipt_duplicate'), true);
  assert.equal(isManualReceiptErrorCode('handbeleg_doppelt'), false);
  // Jeder Code ist ein /v3-Code (klein, kein alter deutscher oder grosser)
  // oder einer, den das Paket selbst vergibt.
  for (const code of [...CANCELLATION_ERROR_CODES, ...PAYMENT_ERROR_CODES, ...RECEIPT_EMAIL_ERROR_CODES, ...RECEIPT_ERROR_CODES, ...MANUAL_RECEIPT_ERROR_CODES]) {
    assert.ok(codes.all.includes(code) || (CLIENT_ERROR_CODES as readonly string[]).includes(code), code);
  }
  assert.equal(isPaymentErrorCode('PAYMENTS_SUM_MISMATCH'), false);
  assert.equal(isCancellationErrorCode('bereits_storniert'), false);
});

test('jeder Code in den Antworten ist in einem Katalog des Pakets', () => {
  const alle = new Set<string>([...CANCELLATION_ERROR_CODES, ...PAYMENT_ERROR_CODES, ...RECEIPT_EMAIL_ERROR_CODES, ...RECEIPT_ERROR_CODES, ...MANUAL_RECEIPT_ERROR_CODES]);
  for (const fall of [...BELEGE, ...KASSE_BELEGE, ...STORNO, ...BELEGMAIL]) {
    const code = fall.response.code;
    if (code != null && code !== 'validation') assert.ok(alle.has(code), `${fall.name}: ${code}`);
  }
});

// --- Server-Layout (englische Form, nur durchgereicht) -------------------------------

test('ReceiptWithCompany.layout traegt die /v3-Form: ruleset und tone', async () => {
  const fall = BELEGE.find((f) => f.name === 'sale_card_with_tip')!;
  const { rufen } = wegFuer(fall);
  const { layout } = await sellReceiptWithCompany(rufen, verkaufAus(fall.params));
  assert.ok(layout != null);
  assert.equal(layout.ruleset, fall.response.data.layout.ruleset);
  assert.equal('regelwerk' in layout, false);
  const banner = layout.lines.find((z) => z.kind === 'banner');
  assert.ok(banner != null && banner.kind === 'banner');
  assert.equal(banner.tone, 'warning');
  assert.deepEqual(layout, fall.response.data.layout);
  const toene = Object.values(VOKABULAR.catalogs.LAYOUT_TON);
  for (const z of layout.lines) if (z.kind === 'banner') assert.ok(toene.includes(z.tone), z.tone);
});

/** Alle Faelle mit `data.layout`, die das Paket als ReceiptWithCompany liest (Verkauf, Beleg lesen). */
async function mitLayout(liste: Fall[]): Promise<{ fall: Fall; ergebnis: ReceiptWithCompany }[]> {
  const aus: { fall: Fall; ergebnis: ReceiptWithCompany }[] = [];
  for (const fall of liste) {
    if (fall.response.data?.layout == null) continue;
    const { rufen } = wegFuer(fall);
    if (fall.endpoint === 'getReceipt') aus.push({ fall, ergebnis: await getReceiptWithCompany(rufen, fall.params.receiptId) });
    else if (fall.params.receiptType === 'standard') aus.push({ fall, ergebnis: await sellReceiptWithCompany(rufen, verkaufAus(fall.params)) });
  }
  return aus;
}

test('Server-Layout ist ein ReceiptLayout: druckbar ohne Umweg, identisch mit der Antwort', async () => {
  const faelle = await mitLayout([...BELEGE, ...KASSE_BELEGE]);
  assert.ok(faelle.length >= 14, `nur ${faelle.length} Faelle`);
  for (const { fall, ergebnis } of faelle) {
    const layout: ReceiptLayout | null = ergebnis.layout;
    assert.deepEqual(layout, fall.response.data.layout, fall.name);
    assert.equal(receiptLayoutFromResult(ergebnis), ergebnis.layout, fall.name);
    // Zeichnen und drucken nehmen es direkt.
    assert.ok(escPosLayoutBytes(layout!).length > 0);
  }
});

/**
 * Wer das Layout selbst baut (Antwort ohne `data.layout`), setzt es mit den
 * englischen Optionen aus derselben Antwort und bekommt im Kanal `app` Zeile
 * fuer Zeile, was der Server baut: Testrahmen, Pruefangaben, Kartenblock.
 */
test('Kanal app: selbst gebautes Layout mit den englischen Optionen ist das Server-Layout', async () => {
  const faelle = await mitLayout(KASSE_BELEGE);
  assert.ok(faelle.length >= 7);
  let mitPruefangaben = 0;
  for (const { fall, ergebnis } of faelle) {
    const { receipt, company, testCashregister, testSignature, registrationInfo } = ergebnis;
    const selbst = buildReceiptLayout(receipt, company, { paperSize: 'mm80', testCashregister, testSignature, registrationInfo });
    assert.deepEqual(selbst, fall.response.data.layout, fall.name);
    // Ohne Server-Layout baut der Helfer genau das.
    assert.deepEqual(receiptLayoutFromResult({ ...ergebnis, layout: null }, { fallbackPaperSize: 'mm80' }), selbst, fall.name);
    if (registrationInfo != null) mitPruefangaben += 1;
  }
  assert.ok(mitPruefangaben >= 1, 'kein Nullbeleg mit Registrierdaten dabei');
});

test('receiptLayoutFromResult: Server-Layout gewinnt, fallbackPaperSize gilt nur ohne, Vorgabe mm58 wie 0.x', async () => {
  const { ergebnis } = (await mitLayout(KASSE_BELEGE))[0]!;
  assert.equal(ergebnis.layout!.paperSize, 'mm80');
  // Mit Server-Layout: dessen Breite, auch wenn eine andere Rueckfallbreite genannt ist.
  assert.equal(receiptLayoutFromResult(ergebnis, { fallbackPaperSize: 'mm58' }), ergebnis.layout);
  // Ohne: Vorgabe mm58, sonst die genannte Breite.
  const ohne = { ...ergebnis, layout: null };
  assert.equal(receiptLayoutFromResult(ohne).paperSize, 'mm58');
  assert.equal(receiptLayoutFromResult(ohne, { fallbackPaperSize: 'mm80' }).paperSize, 'mm80');
  const { receipt, company, testCashregister, testSignature, registrationInfo } = ergebnis;
  assert.deepEqual(receiptLayoutFromResult(ohne), buildReceiptLayout(receipt, company, { paperSize: 'mm58', testCashregister, testSignature, registrationInfo }));
  // Die alte Form `paperSize` klingt nach Druckbreite und wird darum abgewiesen, nie still uebergangen.
  assert.throws(() => receiptLayoutFromResult(ergebnis, { paperSize: 'mm58' } as never), (e: unknown) => isKasseneckValidationError(e) && /paperSize/.test(e.message));
});

test('Partner-Sicht: das Server-Layout traegt den Kartenblock, den der Beleg ohne Anbieterdaten nicht hat', async () => {
  const fall = partnerSicht(BELEGE.find((f) => f.name === 'sale_card_with_tip')!);
  const ergebnis = await sellReceiptWithCompany(wegFuer(fall).rufen, verkaufAus(fall.params));
  const text = (l: ReceiptLayout) => JSON.stringify(l.lines);
  assert.ok(text(receiptLayoutFromResult(ergebnis)).includes('Sumup Beleg'));
  const { receipt, company, testCashregister, testSignature, registrationInfo } = ergebnis;
  assert.ok(!text(buildReceiptLayout(receipt, company, { paperSize: 'mm80', testCashregister, testSignature, registrationInfo })).includes('Sumup Beleg'));
});

// --- Karten-Storno: Kennung der Originalzahlung ---------------------------------------

test('cardRefundReference: der Betrieb bekommt die Kennung in beiden Kanaelen, ohne Anbieterdaten wirft es', async () => {
  const lesen = (liste: Fall[]) => liste.find((f) => f.name === 'get_card_receipt_with_cancellation')!;
  for (const liste of [KASSE_BELEGE, BELEGE]) {
    assert.equal(cardRefundReference(await getReceipt(wegFuer(lesen(liste)).rufen, 'KECK-1-ID-2'), 'p1'), 'tx-4711');
  }
  const ohne = await getReceipt(wegFuer(partnerSicht(lesen(BELEGE))).rufen, 'KECK-1-ID-2');
  assert.throws(() => cardRefundReference(ohne, 'p1'), (e: unknown) => isKasseneckValidationError(e) && /ohne Anbieterdaten/.test(e.reason));
  assert.throws(() => cardRefundReference(ohne, 'p9'), (e: unknown) => isKasseneckValidationError(e) && /p9/.test(e.reason));
});

test('Karten-Storno: Bezug aus der Erstattung oder dem Original, erst ohne beides ein Fehler vor dem Senden', async () => {
  const storno = (kanal: string) => STORNO.find((f) => f.channel === kanal && f.name === 'cancel_full_card_refund')!;
  const original = async (liste: Fall[], partner = false) => {
    const fall = liste.find((f) => f.name === 'get_card_receipt_with_cancellation')!;
    return getReceipt(wegFuer(partner ? partnerSicht(fall) : fall).rufen, 'KECK-1-ID-2');
  };
  const zahlung = { method: KeckPaymentMethod.creditCard, amountCents: -700, refundOf: 'p1', provider: 'sumup' as const, providerPaymentId: 'rf-1', providerData: { refund: 'ok' } };
  const ohneKennung = { method: KeckPaymentMethod.creditCard, amountCents: -700, refundOf: 'p1', provider: 'sumup' as const };

  // Eigene Kennung der Erstattung: geht hinaus, auch mit dem Original vom oeffentlichen Weg.
  for (const [kanal, liste] of [['api', BELEGE], ['app', KASSE_BELEGE]] as const) {
    const weg = wegFuer(storno(kanal));
    await cancelReceipt(weg.rufen, { receipt: await original(liste), reason: 'input_error', payments: [zahlung] });
    assert.deepEqual(gesendet(weg.aufrufe, storno(kanal), weg.kasse), storno(kanal).params, kanal);
  }

  // Ohne eigene Kennung: das Original mit Anbieterdaten (beide Kanaele) traegt tx-4711 und liefert den Bezug.
  for (const [kanal, liste] of [['app', KASSE_BELEGE], ['api', BELEGE]] as const) {
    const weg = wegFuer(storno(kanal));
    await cancelReceipt(weg.rufen, { receipt: await original(liste), reason: 'input_error', payments: [ohneKennung] });
    assert.equal(weg.aufrufe.length, 1, kanal);
  }

  // Ohne eigene Kennung und mit dem Original ohne Anbieterdaten (Partner) oder ganz ohne Original: kein Bezug.
  for (const mitOriginal of [true, false]) {
    const weg = wegFuer(storno('api'));
    const bezug = mitOriginal ? { receipt: await original(BELEGE, true) } : { cashregisterId: 'KECK-1', originalReceiptId: 'KECK-1-ID-2' };
    const fehler = await fehlerVon(cancelReceipt(weg.rufen, { ...bezug, reason: 'input_error', payments: [ohneKennung] }));
    assert.ok(isKasseneckValidationError(fehler));
    assert.match(fehler.reason, /ohne Bezug: providerPaymentId der Erstattung/);
    assert.equal(weg.aufrufe.length, 0, 'fetch darf nicht aufgerufen werden');
  }

  // Ganz ohne Anbieterfelder (N1): Fehler, kein fetch; mit custom (ohne Terminal) geht sie hinaus.
  const leer = wegFuer(storno('api'));
  const fehler = await fehlerVon(cancelReceipt(leer.rufen, { cashregisterId: 'KECK-1', originalReceiptId: 'KECK-1-ID-2', reason: 'input_error', payments: [{ method: KeckPaymentMethod.creditCard, amountCents: -700, refundOf: 'p1' }] }));
  assert.ok(isKasseneckValidationError(fehler));
  assert.match(fehler.reason, /ohne Anbieter und ohne Kennung/);
  assert.equal(leer.aufrufe.length, 0, 'fetch darf nicht aufgerufen werden');
  const eigen = wegFuer(storno('api'));
  await cancelReceipt(eigen.rufen, { cashregisterId: 'KECK-1', originalReceiptId: 'KECK-1-ID-2', reason: 'input_error', payments: [{ method: KeckPaymentMethod.creditCard, amountCents: -700, refundOf: 'p1', provider: 'custom' }] });
  assert.equal(eigen.aufrufe.length, 1);
});

// --- getReportV2 --------------------------------------------------------------------

test('getReportV2: Zeitraum hinaus, Belege und Firmendaten englisch zurueck', async () => {
  const fall = BELEGE.find((f) => f.name === 'report')!;
  const { rufen, aufrufe, kasse } = wegFuer(fall);
  const bericht = await getReportV2(rufen, { start: fall.params.start, end: fall.params.end });
  assert.deepEqual(gesendet(aufrufe, fall, kasse), fall.params);
  const daten = fall.response.data;
  assert.equal(bericht.receipts.length, daten.receipts.length);
  bericht.receipts.forEach((b, i) => {
    const roh = daten.receipts[i];
    assert.equal(b.receiptId, roh.receiptId);
    assert.equal(b.headerVersionId, roh.headerVersionId);
    assert.equal(b.layoutRuleset, roh.layoutRuleset);
    assert.deepEqual(b.registrationInfo ?? null, roh.registrationInfo ?? null);
    assert.equal(b.cancellationReason, roh.cancellationReason ?? undefined);
    if (roh.cancellationReason != null) assert.ok(Object.values(VOKABULAR.catalogs.STORNO_GRUND).includes(roh.cancellationReason));
    roh.items.forEach((p: Json, j: number) => assert.equal(b.items[j]!.receivedImmediately, p.kind === 'tip' ? p.receivedImmediately : undefined));
  });
  const m = daten.metadata;
  assert.equal(bericht.metadata.label, m.label);
  assert.equal(bericht.metadata.taxNumber, m.taxNumber);
  assert.equal(bericht.metadata.vatId, m.vatId);
  assert.equal(bericht.metadata.companyName, m.company);
  // Das Vokabular benennt genau diese Felder um; kein deutscher Name bleibt.
  const umbenannt = Object.keys(VOKABULAR.schemas.getReportV2.data.metadata).filter((k) => k !== '__');
  assert.deepEqual(umbenannt.sort(), ['taxNumber', 'vatId']);
  for (const k of umbenannt) assert.ok(k in m, k);
  assert.ok(bericht.receipts.some((b) => b.items.some((p) => p.receivedImmediately !== undefined)));
});

test('getReportV2: unbrauchbarer Zeitraum geht nicht hinaus, unbrauchbare Antwort ist ein Antwortfehler', async () => {
  const fall = BELEGE.find((f) => f.name === 'report')!;
  for (const o of [{ start: 'gestern', end: '2026-09-30' }, { start: '2026-09-30', end: '2026-09-01' }]) {
    const { rufen, aufrufe } = wegFuer(fall);
    assert.ok(isKasseneckValidationError(await fehlerVon(getReportV2(rufen, o))));
    assert.equal(aufrufe.length, 0);
  }
  const kaputt: Fall = { ...fall, response: { status: 'success', message: '', data: { receipts: [] } } };
  const fehler = await fehlerVon(getReportV2(wegFuer(kaputt).rufen, { start: '2026-09-01', end: '2026-09-30' }));
  assert.ok(isKasseneckValidationError(fehler));
  assert.equal(fehler.scope, 'response');
});

test('Fehlerhelfer der Belegwelt: dieselbe Form wie Kasse, Anmeldung, Rechnung und Partner', () => {
  const faelle: Array<[string, (e: unknown, c?: any) => boolean, (e: unknown) => string | undefined, readonly string[]]> = [
    ['signing_failed', isReceiptError, receiptErrorCode, RECEIPT_ERROR_CODES],
    ['already_cancelled', isCancellationError, cancellationErrorCode, CANCELLATION_ERROR_CODES],
    ['payments_sum_mismatch', isPaymentError, paymentErrorCode, PAYMENT_ERROR_CODES],
    ['too_many_requests', isReceiptEmailError, receiptEmailErrorCode, RECEIPT_EMAIL_ERROR_CODES],
  ];
  for (const [code, istFehler, codeVon, liste] of faelle) {
    assert.ok(liste.length > 0);
    const e = new KasseneckApiError('createReceipt', 'x', {}, code);
    assert.equal(codeVon(e), code);
    assert.ok(istFehler(e), code);
    assert.ok(istFehler(e, code), code);
    assert.equal(istFehler(e, 'validation'), false, code);
    // route_missing steht in jeder Liste; ein unbekannter Code in keiner.
    assert.ok(istFehler(new KasseneckApiError('createReceipt', 'x', {}, 'route_missing'), 'route_missing'), code);
    const fremd = new KasseneckApiError('createReceipt', 'x', {}, 'brand_new_code_2027');
    assert.equal(codeVon(fremd), undefined);
    assert.equal(istFehler(fremd), false);
    assert.equal(istFehler(new Error('x')), false);
  }
  const feld = new KasseneckApiError('createReceipt', 'x', { errors: [{ field: 'payments.0.amountCents', message: 'm' }, { field: 1 }] }, 'validation');
  for (const felder of [receiptFieldErrors, cancellationFieldErrors, paymentFieldErrors, receiptEmailFieldErrors]) {
    assert.deepEqual(felder(feld), [{ field: 'payments.0.amountCents', message: 'm' }]);
    assert.deepEqual(felder(new Error('x')), []);
  }
});
