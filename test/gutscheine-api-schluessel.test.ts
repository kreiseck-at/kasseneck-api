import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { VoucherCode } from '@kreiseck/validator';
import { createKasseneckApi } from '../src/client/api.js';
import { apiKeyAuth, registerUserAuth } from '../src/client/auth.js';
import { ALL_CALLS, CALLS_WITHOUT_EFFECT, POS_CALLS, PUBLIC_CALLS, isPosCall, isPosOnlyCall, isUnknownOutcomeCall } from '../src/client/aufrufe.js';
import { KasseneckApiError, isKasseneckValidationError } from '../src/client/errors.js';
import { createTransport, DEFAULT_BASE_URL, POS_BASE_URL, type FetchLike, type HttpRequestInit, type HttpResponseLike } from '../src/client/transport.js';
import { fromReceiptItemPayload, fromVoucherPayload, type ReceiptPaymentInput, type VoucherPayload } from '../src/models/index.js';
import { checkVoucher, posVoucherSettingsFromWire, reprintVoucherLabel } from '../src/pos/gutschein.js';
import type { SellReceiptOptions } from '../src/client/receipts.js';

/*
 * Gutscheine mit API-Schluessel (1.55.0): eine eigene Kasse mit dem Schluessel
 * des Betriebs liest die Sorten (`listVoucherTypes`), prueft einen Gutschein
 * (`checkVoucher`), holt den Code fuer ein neues Etikett (`reprintVoucherLabel`)
 * und bekommt nach dem Verkauf die Codes (`issuedVouchers`). Pruefen und
 * Nachdruck sind derselbe Kern wie am Kassenweg, nur der Transport ist ein
 * anderer. Antworten aus dem Vertrags-Export `fixtures/v3`, Namen erfunden.
 */

type Json = Record<string, any>;

const lies = (datei: string): Json => JSON.parse(readFileSync(new URL(`../../fixtures/v3/${datei}`, import.meta.url), 'utf8')) as Json;
const KASSE = lies('antworten/kasse.json').endpoints as Record<string, { cases: Json[] }>;
const BELEGE = lies('antworten/belege.json').cases as Json[];
const VOKABULAR = lies('v3-vokabular.json');

const API_KEY = 'kr_test_Beispielschluessel0123456789';
const KASSEN_TOKEN = 'cb_test_EXAMPLE00000000';
const KOPF: Record<string, string> = { 'content-type': 'application/json', 'kasseneck-api-version': 'v3' };

const kasseFall = (endpunkt: string, name: string): Json => {
  const f = KASSE[endpunkt]?.cases.find((c) => c.case === name);
  assert.ok(f, `Vertragsfall ${endpunkt}/${name} fehlt`);
  return f;
};
const belegFall = (name: string): Json => {
  const f = BELEGE.find((c) => c.name === name);
  assert.ok(f && f.response.status === 'success', `Vertragsfall belege/${name} fehlt`);
  return f;
};

function antwort(rumpf: Json): HttpResponseLike {
  const text = JSON.stringify(rumpf);
  return {
    status: 200,
    headers: { get: (name: string) => KOPF[name.toLowerCase()] ?? null },
    text: async () => text,
    arrayBuffer: async () => new TextEncoder().encode(text).buffer,
  };
}

interface Mitschrift { url: string; params: Json }

/** Attrappe, die auf jeden Aufruf mit `rumpf` antwortet und mitschreibt, wohin er ging. */
function attrappe(rumpf: Json) {
  const aufrufe: Mitschrift[] = [];
  const holen: FetchLike = async (url: string, init: HttpRequestInit) => {
    aufrufe.push({ url, params: (JSON.parse(init.body) as { params: Json }).params });
    return antwort(rumpf);
  };
  return { holen, aufrufe };
}

const mitSchluessel = (rumpf: Json) => {
  const { holen, aufrufe } = attrappe(rumpf);
  return { api: createKasseneckApi({ auth: apiKeyAuth({ apiKey: API_KEY, cashregisterToken: KASSEN_TOKEN }), fetch: holen, timeoutMs: 50 }), aufrufe };
};
const nurSchluessel = (rumpf: Json) => {
  const { holen, aufrufe } = attrappe(rumpf);
  return { api: createKasseneckApi({ auth: apiKeyAuth({ apiKey: API_KEY }), fetch: holen, timeoutMs: 50 }), aufrufe };
};
const ok = (data: Json): Json => ({ status: 'success', message: '', data });

/** Der Block `vouchers` des Vertragsfalls mit einer Sorte, wie ihn auch listVoucherTypes sendet. */
const BLOCK = kasseFall('getKasseSettings', 'owner_with_voucher_type').response.data.vouchers as Json;
const MIT_RUECKGABE: Json = { ...BLOCK, returnType: { typeId: BLOCK.types[0].id, typeName: BLOCK.types[0].name } };

// ---------------------------------------------------------------- listVoucherTypes

test('listVoucherTypes: /v3 ohne Parameter, ohne Kassen-Token, an die oeffentliche Basis', async () => {
  const { api, aufrufe } = nurSchluessel(ok({ vouchers: BLOCK }));
  await api.listVoucherTypes();
  assert.equal(aufrufe.length, 1);
  assert.equal(aufrufe[0]!.url, `${DEFAULT_BASE_URL}/listVoucherTypes`);
  assert.deepEqual(aufrufe[0]!.params, {});
});

test('listVoucherTypes: liest den Block mit demselben Leser wie die Kassen-Einstellungen', async () => {
  for (const block of [BLOCK, MIT_RUECKGABE]) {
    const { api } = nurSchluessel(ok({ vouchers: block }));
    assert.deepEqual(await api.listVoucherTypes(), posVoucherSettingsFromWire(block));
  }
  const { api } = nurSchluessel(ok({ vouchers: MIT_RUECKGABE }));
  const sorten = await api.listVoucherTypes();
  assert.equal(sorten.types?.length, 1);
  assert.equal(sorten.types?.[0]?.id, BLOCK.types[0].id);
  assert.deepEqual(sorten.returnType, { typeId: BLOCK.types[0].id, typeName: BLOCK.types[0].name });
});

test('listVoucherTypes: nichts zu verkaufen ist kein Fehler', async () => {
  const leer = { ...BLOCK, typeSale: false, types: [] };
  const { api } = nurSchluessel(ok({ vouchers: leer }));
  const sorten = await api.listVoucherTypes();
  assert.equal(sorten.typeSale, false);
  assert.deepEqual(sorten.types, []);
  assert.equal(sorten.returnType, undefined);
});

for (const vouchers of [null, 'an', 7, true, []]) {
  test(`listVoucherTypes: vouchers ${JSON.stringify(vouchers)} -> KasseneckValidationError (response), nie still leer`, async () => {
    const { api } = nurSchluessel(ok({ vouchers }));
    await assert.rejects(api.listVoucherTypes(), (e: unknown) => isKasseneckValidationError(e) && e.scope === 'response');
  });
}

test('listVoucherTypes: data ohne vouchers -> KasseneckValidationError (response)', async () => {
  const { api } = nurSchluessel(ok({}));
  await assert.rejects(api.listVoucherTypes(), (e: unknown) => isKasseneckValidationError(e) && e.scope === 'response');
});

test('listVoucherTypes: ein Serverfehler kommt mit seinem Code', async () => {
  const { api } = nurSchluessel({ status: 'error', message: 'Interner Fehler.', code: 'server_error', data: { code: 'server_error' } });
  await assert.rejects(api.listVoucherTypes(), (e: unknown) => e instanceof KasseneckApiError && e.code === 'server_error');
});

// ---------------------------------------------------------------- checkVoucher, reprintVoucherLabel

test('checkVoucher mit API-Schluessel: /v3 an die oeffentliche Basis, Code ohne Striche, Modell wie am Kassenweg', async () => {
  const f = kasseFall('checkVoucher', 'success_device');
  assert.equal(f.caller, 'device_api_key');
  const { api, aufrufe } = mitSchluessel(f.response);
  const code = VoucherCode.format(String(f.params.code));
  const gelesen = await api.checkVoucher(code.toLowerCase());
  assert.equal(aufrufe.length, 1);
  assert.equal(aufrufe[0]!.url, `${DEFAULT_BASE_URL}/checkVoucher`);
  assert.equal(aufrufe[0]!.params.code, String(f.params.code).replace(/-/g, ''));
  assert.deepEqual(gelesen, await checkVoucher(createTransport({ auth: apiKeyAuth({ apiKey: API_KEY, cashregisterToken: KASSEN_TOKEN }), fetch: attrappe(f.response).holen }), code));
  assert.equal(gelesen.balanceCents, f.response.data.balanceCents);
  assert.equal(gelesen.codeSuffix, f.response.data.codeSuffix);
});

test('checkVoucher mit API-Schluessel: ein Tippfehler geht nie ueber das Netz', async () => {
  const { api, aufrufe } = mitSchluessel(kasseFall('checkVoucher', 'success_device').response);
  await assert.rejects(api.checkVoucher('B1KK5EQ57DH0'), (e: unknown) => isKasseneckValidationError(e) && e.scope === 'request');
  assert.equal(aufrufe.length, 0);
});

test('checkVoucher mit API-Schluessel: der Code steht in keinem Fehlertext, auch wenn der Server ihn wiederholt', async () => {
  const code = VoucherCode.format(String(kasseFall('checkVoucher', 'success_device').params.code));
  const { api } = mitSchluessel({ status: 'error', message: `Gutschein ${code} gibt es nicht.`, code: 'voucher_not_found', data: { code: 'voucher_not_found' } });
  let fehler: unknown;
  try {
    await api.checkVoucher(code);
  } catch (e) {
    fehler = e;
  }
  assert.ok(fehler instanceof KasseneckApiError && fehler.code === 'voucher_not_found', String(fehler));
  const text = `${(fehler as Error).message} ${JSON.stringify(fehler)}`;
  assert.ok(!text.includes(code) && !text.includes(code.replace(/-/g, '')), text);
});

test('reprintVoucherLabel mit API-Schluessel: /v3 an die oeffentliche Basis, Antwort ist der Code', async () => {
  const f = kasseFall('reprintVoucherLabel', 'success_device');
  assert.equal(f.caller, 'device_api_key');
  const { api, aufrufe } = mitSchluessel(f.response);
  const r = await api.reprintVoucherLabel(String(f.params.id));
  assert.equal(aufrufe[0]!.url, `${DEFAULT_BASE_URL}/reprintVoucherLabel`);
  assert.equal(aufrufe[0]!.params.id, f.params.id);
  assert.deepEqual(r, { code: f.response.data.code });
});

test('reprintVoucherLabel mit API-Schluessel: ohne id wirft vor dem Senden; aufgebraucht oder storniert mit dem Code des Servers', async () => {
  const { api, aufrufe } = mitSchluessel(kasseFall('reprintVoucherLabel', 'success_device').response);
  await assert.rejects(api.reprintVoucherLabel(' '), (e: unknown) => isKasseneckValidationError(e) && e.scope === 'request');
  assert.equal(aufrufe.length, 0);
  const storniert = kasseFall('reprintVoucherLabel', 'cancelled');
  await assert.rejects(mitSchluessel(storniert.response).api.reprintVoucherLabel('gmz1'), (e: unknown) => e instanceof KasseneckApiError && e.code === 'voucher_cancelled');
});

test('Kassenweg unveraendert: mit Kassen-Benutzer gehen Pruefen und Nachdruck weiter an die Kassen-Basis', async () => {
  const pruefen = attrappe(kasseFall('checkVoucher', 'success_cashier').response);
  const kasse = (holen: FetchLike) => createTransport({ auth: registerUserAuth({ getIdToken: () => 'eyJ-ID', getSessionId: () => 'sess-1', cashregisterId: 'KASSE1' }), fetch: holen, timeoutMs: 50 });
  await checkVoucher(kasse(pruefen.holen), VoucherCode.format(String(kasseFall('checkVoucher', 'success_cashier').params.code)));
  assert.equal(pruefen.aufrufe[0]!.url, `${POS_BASE_URL}/checkVoucher`);
  const nachdruck = attrappe(kasseFall('reprintVoucherLabel', 'success_manager').response);
  await reprintVoucherLabel(kasse(nachdruck.holen), 'gmz1');
  assert.equal(nachdruck.aufrufe[0]!.url, `${POS_BASE_URL}/reprintVoucherLabel`);
});

test('Eigene Basis: mit API-Schluessel gehen Pruefen und Nachdruck an die eigene oeffentliche Basis', async () => {
  const { holen, aufrufe } = attrappe(kasseFall('reprintVoucherLabel', 'success_device').response);
  const api = createKasseneckApi({ auth: apiKeyAuth({ apiKey: API_KEY, cashregisterToken: KASSEN_TOKEN }), fetch: holen, baseUrl: 'https://beispiel.invalid/v3', timeoutMs: 50 });
  await api.reprintVoucherLabel('gmz1');
  assert.equal(aufrufe[0]!.url, 'https://beispiel.invalid/v3/reprintVoucherLabel');
});

test('Geaenderter Weg seit 1.55.0: ./pos mit apiKeyAuth geht an die oeffentliche Basis, posBaseUrl gilt dafuer nicht mehr', async () => {
  const mit = (holen: FetchLike) => createTransport({ auth: apiKeyAuth({ apiKey: API_KEY, cashregisterToken: KASSEN_TOKEN }), fetch: holen, posBaseUrl: 'https://kasse.beispiel.invalid/api/v3', timeoutMs: 50 });
  const f = kasseFall('checkVoucher', 'success_device');
  const pruefen = attrappe(f.response);
  await checkVoucher(mit(pruefen.holen), VoucherCode.format(String(f.params.code)));
  const nachdruck = attrappe(kasseFall('reprintVoucherLabel', 'success_device').response);
  await reprintVoucherLabel(mit(nachdruck.holen), 'gmz1');
  assert.deepEqual([...pruefen.aufrufe, ...nachdruck.aufrufe].map((a) => a.url), [`${DEFAULT_BASE_URL}/checkVoucher`, `${DEFAULT_BASE_URL}/reprintVoucherLabel`]);
});

// ---------------------------------------------------------------- Verkauf: issuedVouchers

function verkaufAus(params: Json): SellReceiptOptions {
  return {
    items: (params.items ?? []).map((p: Json) => fromReceiptItemPayload(p)),
    ...(params.vouchers ? { vouchers: params.vouchers.map((v: Json) => fromVoucherPayload(v as VoucherPayload)) } : {}),
    payments: params.payments as ReceiptPaymentInput[],
  };
}

test('sellReceiptWithCompany: die Codes der verkauften Gutscheine stehen in issuedVouchers, nie am Beleg', async () => {
  for (const name of ['sale_multi_purpose_voucher', 'sale_single_purpose_voucher', 'sale_service_voucher']) {
    const f = belegFall(name);
    const { api } = mitSchluessel(f.response);
    const r = await api.sellReceiptWithCompany(verkaufAus(f.params));
    assert.deepEqual(r.issuedVouchers, f.response.data.issuedVouchers, name);
    for (const g of f.response.data.issuedVouchers as Json[]) {
      assert.ok(!JSON.stringify(r.receipt).includes(g.code), `${name}: Code am Beleg`);
    }
  }
});

test('sellReceiptWithCompany: ohne issuedVouchers in der Antwort fehlt das Feld (Form wie bisher)', async () => {
  const f = belegFall('sale_cash_tendered');
  assert.ok(!('issuedVouchers' in f.response.data));
  const r = await mitSchluessel(f.response).api.sellReceiptWithCompany(verkaufAus(f.params));
  assert.ok(!('issuedVouchers' in r));
});

test('sellReceiptWithCompany: Wiederholung mit demselben Schluessel ohne Codes; replayed bleibt', async () => {
  const f = belegFall('sale_multi_purpose_voucher');
  const daten = { ...f.response.data, replayed: true };
  delete daten.issuedVouchers;
  const r = await mitSchluessel({ ...f.response, data: daten }).api.sellReceiptWithCompany({ ...verkaufAus(f.params), idempotencyKey: 'verkauf-4711' });
  assert.equal(r.replayed, true);
  assert.ok(!('issuedVouchers' in r));
});

test('sellReceiptWithCompany: ein unlesbarer Eintrag faellt weg und kostet nie den Beleg', async () => {
  const f = belegFall('sale_multi_purpose_voucher');
  const gut = f.response.data.issuedVouchers[0] as Json;
  const kaputt = [null, 7, 'x', [], { id: 'v2' }, { id: 'v3', code: '' }, { id: 'v4', code: 12 }, { code: 'NNNN-NNNN-NNNY' }];
  const r = await mitSchluessel({ ...f.response, data: { ...f.response.data, issuedVouchers: [...kaputt, gut] } }).api.sellReceiptWithCompany(verkaufAus(f.params));
  assert.deepEqual(r.issuedVouchers, [gut]);
  assert.deepEqual(r.receipt, (await mitSchluessel(f.response).api.sellReceiptWithCompany(verkaufAus(f.params))).receipt);
  const keineListe = await mitSchluessel({ ...f.response, data: { ...f.response.data, issuedVouchers: 'x' } }).api.sellReceiptWithCompany(verkaufAus(f.params));
  assert.ok(!('issuedVouchers' in keineListe));
});

test('sellReceiptWithCompany: Beleg unlesbar, Codes in der Antwort -> response_unreadable, der Code steht in keinem Fehlertext', async () => {
  const f = belegFall('sale_multi_purpose_voucher');
  const code = String(f.response.data.issuedVouchers[0].code);
  let fehler: unknown;
  try {
    await mitSchluessel({ status: 'success', message: '', data: { issuedVouchers: f.response.data.issuedVouchers } }).api.sellReceiptWithCompany(verkaufAus(f.params));
  } catch (e) {
    fehler = e;
  }
  assert.ok(fehler instanceof KasseneckApiError && fehler.code === 'response_unreadable', String(fehler));
  const text = `${(fehler as Error).message} ${JSON.stringify(fehler)} ${String((fehler as Error).stack)}`;
  assert.ok(!text.includes(code) && !text.includes(code.replace(/-/g, '')), text);
});

test('sellReceipt: Rueckgabetyp und Verhalten unveraendert (nur der Beleg)', async () => {
  const f = belegFall('sale_multi_purpose_voucher');
  const r = await mitSchluessel(f.response).api.sellReceipt(verkaufAus(f.params));
  assert.ok(!('issuedVouchers' in r));
  assert.ok(!JSON.stringify(r).includes(f.response.data.issuedVouchers[0].code));
});

// ---------------------------------------------------------------- Storno als Gutschein mit API-Schluessel

test('cancelReceipt mit refundAs voucher und API-Schluessel: /v3 an die oeffentliche Basis, Schluessel geht mit', async () => {
  const f = belegFall('sale_cash_tendered');
  const { api, aufrufe } = mitSchluessel({ status: 'error', message: 'Für die Rückgabe als Gutschein ist keine Sorte eingestellt.', code: 'refund_as_voucher_no_type', data: { code: 'refund_as_voucher_no_type' } });
  const original = (await mitSchluessel(f.response).api.sellReceipt(verkaufAus(f.params)));
  await assert.rejects(
    api.cancelReceipt({ receipt: original, reason: 'customer_cancelled', refundAs: 'voucher', idempotencyKey: 'storno-4711' }),
    (e: unknown) => e instanceof KasseneckApiError && e.code === 'refund_as_voucher_no_type',
  );
  assert.equal(aufrufe.length, 1);
  assert.equal(aufrufe[0]!.url, `${DEFAULT_BASE_URL}/cancelReceipt`);
  assert.equal(aufrufe[0]!.params.refundAs, 'voucher');
  assert.equal(aufrufe[0]!.params.idempotencyKey, 'storno-4711');
});

// ---------------------------------------------------------------- Einordnung und Vertrag

test('Einordnung: die drei Aufrufe sind oeffentlich unter /v3, am Ende der Liste wie im Vertrag', () => {
  const drei = ['listVoucherTypes', 'checkVoucher', 'reprintVoucherLabel'];
  assert.deepEqual(PUBLIC_CALLS.slice(-3), drei);
  assert.deepEqual((VOKABULAR.endpoints.public as string[]).slice(-3), drei);
  for (const n of drei) {
    assert.ok((ALL_CALLS as readonly string[]).includes(n), n);
    assert.equal(isPosOnlyCall(n), false, n);
    assert.equal(isUnknownOutcomeCall(n), false, n);
  }
  assert.equal(CALLS_WITHOUT_EFFECT['listVoucherTypes'], 'read');
  assert.equal(CALLS_WITHOUT_EFFECT['checkVoucher'], 'read');
  assert.equal(CALLS_WITHOUT_EFFECT['reprintVoucherLabel'], 'repeatable');
  // Pruefen und Nachdruck bleiben am Kassenweg; die Sorten liest die Kasse dort aus getKasseSettings.
  assert.ok(isPosCall('checkVoucher') && isPosCall('reprintVoucherLabel'));
  assert.equal(isPosCall('listVoucherTypes'), false);
  assert.ok(!(POS_CALLS as readonly string[]).includes('listVoucherTypes'));
  assert.ok(VOKABULAR.schemas['listVoucherTypes'], 'listVoucherTypes: kein Schema im Vertrag');
});

test('Vertrag: surface.json fuehrt die drei Aufrufe als oeffentlich', () => {
  const surface = JSON.parse(readFileSync(new URL('../../fixtures/surface.json', import.meta.url), 'utf8')) as Json;
  for (const n of ['listVoucherTypes', 'checkVoucher', 'reprintVoucherLabel']) assert.ok(surface.calls.public.includes(n), n);
});
