/**
 * Fahrtplattform am Beleg (Server 2027-01, Backend-Spec 2027-01-01-fahrtplattformen): `platform` nennt, woher die Fahrt
 * kam, `payments` wie bezahlt wurde. Welche Werte und Zahlarten erlaubt sind, entscheidet allein der Server.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createReceiptParams, sellReceipt } from '../src/client/receipts.js';
import { fromReceiptPayload, toReceiptPayload } from '../src/models/index.js';
import { RECEIPT_ERROR_CODES, RIDE_PLATFORMS, VatRate, isKasseneckValidationError, isReceiptErrorCode, type ReceiptPayloadRead } from '../src/index.js';

interface Fall { name: string; endpoint: string; params: Record<string, unknown>; response: { status: string; code?: string; data: { receipt: ReceiptPayloadRead } } }
const faelle = (datei: string): Fall[] => (JSON.parse(readFileSync(new URL(`../../fixtures/v3/antworten/${datei}.json`, import.meta.url), 'utf8')) as { cases: Fall[] }).cases;
const verkauf = faelle('belege').find((f) => f.name === 'sale_with_platform')!;

const FAHRT = { name: 'Fahrt', quantity: 1, priceCents: 1840, vat: VatRate.vat10 };
const BAR = [{ method: 'cash' as const, amountCents: 1840 }];
const params = (extra: Record<string, unknown> = {}) => createReceiptParams({ receiptType: 'standard', items: [FAHRT], payments: BAR, ...extra } as never);

test('createReceipt: platform geht neben der Zahlung hinaus, wie der Vertragsfall es zeigt', () => {
  const p = params({ platform: 'uber' });
  assert.equal(p['platform'], 'uber');
  assert.deepEqual(p['payments'], verkauf.params['payments']);
  assert.equal(p['platform'], verkauf.params['platform']);
});

test('createReceipt: ohne platform ist der Rumpf wie bisher, der Schluessel fehlt', () => {
  const ohne = params();
  assert.equal(Object.hasOwn(ohne, 'platform'), false);
  for (const platform of [undefined, null]) assert.deepEqual(params({ platform }), ohne);
  const { platform, ...rest } = params({ platform: 'bolt' });
  assert.equal(platform, 'bolt');
  assert.deepEqual(rest, ohne);
});

test('createReceipt: nur leerer oder kein Text wirft; einen unbekannten Wert prueft der Server', () => {
  for (const platform of ['', '  ', 7, {}]) {
    assert.throws(() => params({ platform }), (e: unknown) => isKasseneckValidationError(e) && (e as Error).message.includes('platform'));
  }
  assert.equal(params({ platform: 'neue_plattform' })['platform'], 'neue_plattform');
});

test('sellReceipt reicht platform durch', async () => {
  let gesendet: Record<string, unknown> | undefined;
  const rufen = async (_name: string, p: Record<string, unknown>) => { gesendet = p; return verkauf.response.data; };
  const beleg = await sellReceipt(rufen as never, { items: [FAHRT], payments: BAR, platform: 'uber' });
  assert.equal(gesendet?.['platform'], 'uber');
  assert.equal(beleg.platform, 'uber');
});

test('Lesen: Verkauf und Storno aus dem Vertrag tragen die Plattform', () => {
  const mit = (['belege', 'kasse-belege', 'storno'] as const)
    .flatMap((datei) => faelle(datei).map((f) => ({ datei, f })))
    .filter(({ f }) => f.response.status === 'success' && f.response.data?.receipt?.platform !== undefined);
  assert.deepEqual(new Set(mit.map(({ datei }) => datei)), new Set(['belege', 'kasse-belege', 'storno']));
  for (const { f } of mit) assert.equal(fromReceiptPayload(f.response.data.receipt).platform, f.response.data.receipt.platform, f.name);
});

test('Lesen: unbekannter Wert bleibt lesbar; leer, null oder kein Text ist keine Angabe', () => {
  const roh = verkauf.response.data.receipt;
  assert.equal(fromReceiptPayload({ ...roh, platform: 'neue_plattform' }).platform, 'neue_plattform');
  for (const platform of ['', null, undefined, 7]) {
    assert.equal(Object.hasOwn(fromReceiptPayload({ ...roh, platform } as never), 'platform'), false);
  }
});

test('Speichern und wieder lesen: die Plattform bleibt, ohne Plattform fehlt der Schluessel', () => {
  const roh = verkauf.response.data.receipt;
  const gespeichert = toReceiptPayload(fromReceiptPayload(roh));
  assert.equal(gespeichert.platform, 'uber');
  assert.equal(fromReceiptPayload(JSON.parse(JSON.stringify(gespeichert))).platform, 'uber');
  const { platform: _p, ...ohne } = roh;
  assert.equal(Object.hasOwn(toReceiptPayload(fromReceiptPayload(ohne)), 'platform'), false);
});

test('Werte und Codes', () => {
  assert.deepEqual([...RIDE_PLATFORMS], ['uber', 'bolt', 'freenow']);
  assert.ok(Object.isFrozen(RIDE_PLATFORMS));
  for (const code of ['invalid_platform', 'platform_not_allowed', 'platform_payment_method_conflict']) {
    assert.ok(isReceiptErrorCode(code) && RECEIPT_ERROR_CODES.includes(code), code);
  }
});
