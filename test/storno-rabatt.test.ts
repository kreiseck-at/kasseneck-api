import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { cancelReceipt } from '../src/client/receipts.js';
import { isKasseneckValidationError } from '../src/client/errors.js';
import { cancellationRefund, fromReceiptPayload, proratedDiscountCents, refundableAmountsCents, remainingQuantities, type Receipt, type ReceiptPayloadRead } from '../src/models/index.js';
import { fromStoredReceipt } from '../src/stored/index.js';

// Anteiliger Rabatt beim Teilstorno (`prorateDiscount`), Server 2026-12. Die Rechenfaelle teilt sich der Helfer mit dem
// Backend (functions/test/unit/fixtures/storno-rabatt-faelle.json) und dem Dart-Zwilling.

type Json = any;
const lies = (pfad: string): Json => JSON.parse(readFileSync(new URL(`../../fixtures/${pfad}`, import.meta.url), 'utf8'));
const RECHNUNG = lies('cancellation-discount-cases.json').cases as Json[];
const fallVon = (datei: string, name: string): Json => lies(`v3/antworten/${datei}.json`).cases.find((f: Json) => f.name === name)!;

/** Beleg mit den Zeilen `[Name, Menge, Cent, Satz, Art]` und fertigen Stornos. */
const beleg = (zeilen: Json[][], stornos: Json[][] = []): Receipt => ({
  items: zeilen.map(([name, quantity, priceCents, vat, kind]) => ({ name, quantity, priceCents, vat, ...(kind ? { kind } : {}) })),
  cancellations: stornos.map((items, i) => ({ receiptId: `S${i}`, at: 0, by: null, note: null, items })),
}) as unknown as Receipt;
const wunsch = (cancel: number[][] | null) => cancel?.map(([index, quantity]) => ({ index: index!, quantity: quantity! }));

for (const fall of RECHNUNG) {
  test(`Anteil wie der Server: ${fall.name}`, () => {
    const b = beleg(fall.items, fall.cancellations);
    const cents = proratedDiscountCents(b, wunsch(fall.cancel));
    assert.deepEqual(cents, b.items.map((_, i) => fall.discountCents[i] ?? 0));
    assert.deepEqual(refundableAmountsCents(b), fall.refundableAmountsCents);
    const zurueck = cancellationRefund(b, wunsch(fall.cancel));
    assert.equal(zurueck.totalCents, fall.refundCents);
    assert.equal(zurueck.lineCents.reduce((s, c) => s + c, 0), fall.refundCents);
  });
}

test('Beleg ohne Rabattzeile: ueberall 0', () => {
  assert.deepEqual(proratedDiscountCents(beleg([['Creme', 3, 1000, 20]]), [{ index: 0, quantity: 1 }]), [0]);
});

test('Summe nach einer Teilerstattung: die Menge bringt nur noch den offenen Wert, Betrag und Trinkgeld zaehlen dazu', () => {
  const b = beleg([['Behandlung', 2, 5000, 20], ['Creme', 1, 1000, 20], ['Trinkgeld', 1, 300, 0, 'tip']], [[{ index: 0, quantity: 0, amountCents: 3510 }]]);
  assert.deepEqual(cancellationRefund(b), { lineCents: [6490, 1000, 300], totalCents: 7790 });
  assert.deepEqual(cancellationRefund(b, [{ index: 0, quantity: 1 }, { index: 1, amountCents: 250 }]), { lineCents: [3245, 250, 0], totalCents: 3495 });
});

test('Summe bei gebrochenen Mengen: jeder Steuersatz rundet einmal', () => {
  const b = beleg([['Wurst', 0.5, 333, 10], ['Kaese', 0.5, 333, 10]]);
  assert.deepEqual(cancellationRefund(b), { lineCents: [167, 167], totalCents: 333 });
});

test('erstattbar als Betrag: nie Trinkgeld, Pfand, Gutscheinzeile oder Rechnungszahlung, nie an einem Beleg mit Gutschein', () => {
  const zeilen: Json[][] = [['Essen', 2, 1000, 10], ['Pfand', 2, 25, 20, 'deposit'], ['Trinkgeld', 1, 300, 0, 'tip'], ['Gutschein', 1, 5000, 0, 'voucher_float'], ['Rechnung', 1, 700, 0, 'invoice_payment']];
  assert.deepEqual(refundableAmountsCents(beleg(zeilen)), [2000, 0, 0, 0, 0]);
  assert.deepEqual(refundableAmountsCents({ ...beleg(zeilen), vouchers: [{ type: 'promo' }] } as unknown as Receipt), [0, 0, 0, 0, 0]);
});

test('ein aufgebrauchter Steuersatz ist zu: Restmenge 0 an allen seinen Zeilen', () => {
  const b = beleg([['Essen', 3, 207, 10], ['Wein', 3, 470, 20], ['Rabatt', 1, -592, 10, 'discount']], [[{ index: 0, quantity: 0, amountCents: 29 }]]);
  assert.deepEqual(remainingQuantities(b), [0, 3, 0]);
});

test('gelesener Anteil 0 bleibt 0 und wird nicht als ganze Rabattzeile gezaehlt', () => {
  const roh = structuredClone(fallVon('belege', 'get_receipt_with_prorated_discount').response.data.receipt);
  roh.cancellations[1].items[1].discountCents = 0;
  assert.equal(fromReceiptPayload(roh as ReceiptPayloadRead).cancellations![1]!.items[1]!.discountCents, 0);
});

test('eine frische Reservierung zaehlt, eine liegengebliebene nicht', () => {
  const b = beleg([['Creme', 3, 1000, 20], ['Rabatt', 1, -600, 20, 'discount']]);
  const reserviert = { ...b, cancellations: [{ pending: true, at: 1_000_000, by: null, note: null, items: [{ index: 0, quantity: 1 }, { index: 1, quantity: 0, discountCents: 200 }] }] } as Receipt;
  assert.deepEqual(proratedDiscountCents(reserviert, undefined, 1_000_000), [0, 400]);
  assert.deepEqual(proratedDiscountCents(reserviert, undefined, 9_000_000), [0, 600]);
});

test('ein Betrag im selben Aufruf mindert die offene Ware', () => {
  const b = beleg([['Schnitt', 1, 1000, 20], ['Farbe', 1, 1000, 20], ['Rabatt', 1, -1000, 20, 'discount']]);
  assert.deepEqual(proratedDiscountCents(b, [{ index: 0, amountCents: 800 }, { index: 1, quantity: 1 }]), [0, 0, 833]);
});

test('prorateDiscount geht hinaus; der Storno-Beleg und das Original tragen den Anteil', async () => {
  const fall = fallVon('storno', 'cancel_prorated_discount');
  const gesendet: Json[] = [];
  const rufen = (async (_n: string, params: Json) => { gesendet.push(params); return fall.response.data; }) as never;
  const r = await cancelReceipt(rufen, { cashregisterId: 'KECK-1', originalReceiptId: fall.params.originalReceiptId, reason: 'other', items: [{ index: 0, quantity: 1 }], prorateDiscount: true });
  assert.deepEqual(gesendet, [{ ...fall.params }]);
  assert.deepEqual(r.remaining, [2, 1]);
  assert.deepEqual(r.receipt.items.map((z) => [z.kind, z.priceCents, z.partialRefundOf]), [[undefined, -1000, undefined], ['discount', 200, 1]]);

  const original = fromReceiptPayload(fallVon('belege', 'get_receipt_with_prorated_discount').response.data.receipt as ReceiptPayloadRead);
  assert.deepEqual(original.cancellations!.map((e) => e.items.map((p) => p.discountCents)), [[undefined, 200], [undefined, 400]]);
  assert.deepEqual(remainingQuantities(original), [0, 0]);
  assert.deepEqual(proratedDiscountCents(original), [0, 0]);
});

test('ohne das Feld bleibt die Anfrage, wie sie war; ein falscher Wert geht nicht hinaus', async () => {
  const fall = fallVon('storno', 'cancel_prorated_discount');
  const gesendet: Json[] = [];
  const rufen = (async (_n: string, params: Json) => { gesendet.push(params); return fall.response.data; }) as never;
  const aufruf = { cashregisterId: 'KECK-1', originalReceiptId: 'KECK-1-ID-17', reason: 'other' as const, items: [{ index: 0, quantity: 1 }] };
  await cancelReceipt(rufen, aufruf);
  assert.deepEqual(gesendet, [aufruf]);
  await assert.rejects(cancelReceipt(rufen, { ...aufruf, prorateDiscount: 'ja' as never }), (e) => isKasseneckValidationError(e) && /prorateDiscount/.test(e.message));
  assert.equal(gesendet.length, 1);
});

test('gespeicherter Beleg: rabattCents wird discountCents', () => {
  const roh = { receiptId: 'K-1', items: [], cancellations: [{ receiptId: 'K-2', at: 1, by: null, note: null, items: [{ index: 1, quantity: 0, rabattCents: 200 }] }] };
  const b = fromStoredReceipt(roh as never) as Json;
  assert.deepEqual((b.cancellations ?? b.receipt?.cancellations)[0].items, [{ index: 1, quantity: 0, discountCents: 200 }]);
});

test('Papierbeleg: Gruende und Codes kommen aus dem Paket selbst', async () => {
  const paket = await import('../src/index.js');
  assert.deepEqual([...paket.MANUAL_RECEIPT_REASONS], ['network_outage', 'power_outage', 'device_failure', 'system_outage', 'other', 'outside_premises']);
  assert.equal(paket.isManualReceiptErrorCode('manual_receipt_duplicate'), true);
  assert.equal(paket.isManualReceiptErrorCode('receipt_not_found'), false);
  assert.equal(paket.MANUAL_RECEIPT_ERROR_CODES.length, 5);
  // Jeder Grund hat sein Wort fuer die Wahl an der Kasse.
  const { LABELS } = await import('../src/pos/index.js');
  for (const grund of paket.MANUAL_RECEIPT_REASONS) assert.ok(`manual_receipt.${grund}` in LABELS, grund);
});
