import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sellReceipt, createReceipt } from '../src/client/receipts.js';
import { fromReceiptItemPayload, fromReceiptPayload, RECEIPT_ERROR_CODES, isReceiptError, type Receipt } from '../src/models/index.js';
import { ReceiptType } from '../src/enums/index.js';
import { createTransport, type HttpRequestInit } from '../src/client/transport.js';
import { apiKeyAuth } from '../src/client/auth.js';
import { isKasseneckValidationError } from '../src/client/errors.js';
import { fromStoredReceipt } from '../src/stored/index.js';

/*
 * Kunde am Beleg (Backend-Spec 2026-12-12-kasse-kunden): `customerId` und `printCustomer` an createReceipt, das
 * eingefrorene `customer` am gelesenen Beleg (Vertrag und gespeichertes Dokument), die neuen Fehlercodes.
 */

type Json = Record<string, any>;
interface Fall { name: string; endpoint: string; params: Json; httpStatus: number; headers: Record<string, string>; response: Json }
const lies = (datei: string): Json => JSON.parse(readFileSync(new URL(`../../fixtures/v3/${datei}`, import.meta.url), 'utf8')) as Json;
const BELEGE = lies('antworten/belege.json').cases as Fall[];
const STORNO = lies('antworten/storno.json').cases as Fall[];
const fall = (liste: Fall[], name: string): Fall => {
  const f = liste.find((c) => c.name === name);
  if (!f) throw new Error(`kein Fall ${name}`);
  return f;
};

function weg(f: Fall) {
  const gesendet: Json[] = [];
  const rufen = createTransport({
    auth: apiKeyAuth({ apiKey: 'kr_test_GEHEIM', cashregisterToken: 'cb_test_GEHEIM' }),
    fetch: async (_url: string, init: HttpRequestInit) => {
      gesendet.push((JSON.parse(init.body) as { params: Json }).params);
      const rumpf = JSON.stringify(f.response);
      const kopf: Record<string, string> = { 'content-type': 'application/json' };
      for (const [k, v] of Object.entries(f.headers)) kopf[k.toLowerCase()] = v;
      return { status: f.httpStatus, headers: { get: (n: string) => kopf[n.toLowerCase()] ?? null }, text: async () => rumpf, arrayBuffer: async () => new TextEncoder().encode(rumpf).buffer as ArrayBuffer };
    },
  });
  return { rufen, gesendet };
}

const ITEMS = [fromReceiptItemPayload({ name: 'Beratung', quantity: 1, unitPriceCents: 42500, vatRate: 20 } as never)];
const ZAHLUNG = [{ method: 'cash' as const, amountCents: 42500 }];
const FIRMA = {
  id: 'firma', type: 'company', printed: true, name: 'Max Hollerer GmbH', street: 'Lindengasse', houseNumber: '7', zip: '8010', city: 'Graz', country: 'AT', vatId: 'ATU12345675',
};

test('sellReceipt: customerId und printCustomer gehen hinaus, der Beleg traegt den eingefrorenen Kunden', async () => {
  const f = fall(BELEGE, 'sale_with_customer');
  const { rufen, gesendet } = weg(f);
  const beleg = await sellReceipt(rufen, { items: ITEMS, payments: ZAHLUNG, customerId: f.params.customerId, printCustomer: true });
  assert.equal(gesendet[0]!.customerId, f.params.customerId);
  assert.equal(gesendet[0]!.printCustomer, true);
  assert.deepEqual(beleg.customer, f.response.data.receipt.customer);
  assert.equal(beleg.customer!.vatId, 'ATU12345675');
  assert.deepEqual(beleg.customerDetails, ['Max Hollerer GmbH', 'Lindengasse 7', '8010 Graz', 'UID: ATU12345675']);
});

test('nicht auf dem Beleg: nur Kennung und printed false, keine Zeile', async () => {
  const { rufen } = weg(fall(BELEGE, 'sale_with_customer_not_printed'));
  const beleg = await sellReceipt(rufen, { items: ITEMS, payments: ZAHLUNG, customerId: 'k1' });
  assert.deepEqual(Object.keys(beleg.customer!).sort(), ['id', 'printed']);
  assert.equal(beleg.customer!.printed, false);
  assert.deepEqual(beleg.customerDetails, []);
});

test('ohne Kunden: weder Parameter noch Feld am Beleg', async () => {
  const { rufen, gesendet } = weg(fall(BELEGE, 'sale_cash_tendered'));
  const beleg = await sellReceipt(rufen, { items: ITEMS, payments: ZAHLUNG });
  for (const k of ['customerId', 'printCustomer']) assert.equal(k in gesendet[0]!, false, k);
  assert.equal('customer' in beleg, false);
});

test('was der Server sicher abweist, geht nicht hinaus', async () => {
  const { rufen, gesendet } = weg(fall(BELEGE, 'sale_cash_tendered'));
  const basis = { items: ITEMS, payments: ZAHLUNG };
  const falsch: Array<[string, () => Promise<unknown>]> = [
    ['customerId und customerDetails', () => sellReceipt(rufen, { ...basis, customerId: 'k1', customerDetails: ['Livia Lindmayr'] })],
    ['leere Kennung', () => sellReceipt(rufen, { ...basis, customerId: ' ' })],
    ['printCustomer ohne customerId', () => sellReceipt(rufen, { ...basis, printCustomer: true })],
    ['printCustomer kein Wahrheitswert', () => sellReceipt(rufen, { ...basis, customerId: 'k1', printCustomer: 'ja' as never })],
    ['Nullbeleg', () => createReceipt(rufen, { receiptType: ReceiptType.zero, customerId: 'k1' } as never)],
  ];
  for (const [was, ruf] of falsch) await assert.rejects(ruf, (e) => isKasseneckValidationError(e) && e.scope === 'request', was);
  assert.deepEqual(gesendet, []);
});

test('die neuen Codes sind bekannt und kommen am Fehler an', async () => {
  for (const [name, code] of [['error_customer_not_found', 'customer_not_found'], ['error_customer_details_conflict', 'customer_details_conflict']] as const) {
    const { rufen } = weg(fall(BELEGE, name));
    await assert.rejects(sellReceipt(rufen, { items: ITEMS, payments: ZAHLUNG, customerId: 'k1' }), (e) => isReceiptError(e, code), name);
  }
  assert.ok((RECEIPT_ERROR_CODES as readonly string[]).includes('customer_not_allowed'));
});

test('Storno: derselbe Kunde wie am Original', async () => {
  const f = fall(STORNO, 'cancel_sale_with_customer');
  const beleg = fromReceiptPayload(f.response.data.receipt) as Receipt;
  assert.deepEqual(beleg.customer, f.response.data.receipt.customer);
  assert.equal(beleg.customer!.name, 'Max Hollerer GmbH');
});

test('gespeicherter Beleg: innen `uid`, gelesen `vatId`; Unlesbares faellt weg', () => {
  const doc = Object.values(lies('stored/belege.json').documents as Record<string, Json>).find((d) => d.receiptType === 'standard');
  assert.ok(doc, 'kein gespeicherter Verkauf im Vertrag');
  const { vatId, ...rest } = FIRMA;
  assert.deepEqual(fromStoredReceipt({ ...(doc as Json), customer: { ...rest, uid: vatId } }).customer, FIRMA);
  const roh = fall(BELEGE, 'sale_cash_tendered').response.data.receipt;
  for (const customer of [null, 'x', {}, { id: '' }, []]) assert.equal('customer' in fromReceiptPayload({ ...roh, customer } as never), false, JSON.stringify(customer));
});
