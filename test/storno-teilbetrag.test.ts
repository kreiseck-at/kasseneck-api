import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { cancelReceipt, type CancelReceiptOptions } from '../src/client/receipts.js';
import { isKasseneckApiError, isKasseneckValidationError } from '../src/client/errors.js';
import {
  fromReceiptPayload, isCancellationError, remainingQuantities, toReceiptItemPayload, type Receipt, type ReceiptPayloadRead,
} from '../src/models/index.js';
import { parseInventoryWebhookEvent } from '../src/inventory/index.js';
import { fromStoredReceipt } from '../src/stored/index.js';

// Teilerstattung (`items[].amountCents`) und Storno vom Papier (`manualReceipt`) an cancelReceipt, Server 2026-12.
// Die Antworten kommen aus dem Vertrag des Backends (fixtures/v3/antworten).

type Json = any;
const lies = (datei: string): Json => JSON.parse(readFileSync(new URL(`../../fixtures/v3/antworten/${datei}`, import.meta.url), 'utf8'));
const faelle = (datei: string): Json[] => { const d = lies(datei); return d.faelle ?? d.cases; };
const STORNO = faelle('storno.json');
const BELEGE = faelle('belege.json');
const fallVon = (name: string): Json => STORNO.find((f) => f.channel === 'api' && f.name === name)!;
const belegVon = (name: string): Receipt => fromReceiptPayload(BELEGE.find((f) => f.name === name)!.response.data.receipt as ReceiptPayloadRead);

const KASSE = { cashregisterId: 'KECK-1', originalReceiptId: 'KECK-1-ID-14', reason: 'other' } as const;

function weg(antwort: Json = fallVon('cancel_amount').response.data) {
  const gesendet: Json[] = [];
  const rufen = (async (_name: string, params: Json) => { gesendet.push(params); return antwort; }) as never;
  return { rufen, gesendet };
}

test('Teilerstattung: der Betrag geht ohne Menge hinaus, die Antwort nennt den offenen Rest', async () => {
  const { rufen, gesendet } = weg();
  const r = await cancelReceipt(rufen, { ...KASSE, items: [{ index: 0, amountCents: 3510 }], idempotencyKey: 'refund-1' });
  assert.deepEqual(gesendet, [{ ...KASSE, items: [{ index: 0, amountCents: 3510 }], idempotencyKey: 'refund-1' }]);
  assert.deepEqual(r.remaining, [1]);
  assert.deepEqual(r.remainingCents, [1490]);
  assert.equal(r.receipt.items[0]!.partialRefundOf, 0);
  assert.equal(r.receipt.items[0]!.priceCents, -3510);
});

test('Teilerstattung: Menge und Betrag an verschiedenen Positionen gehen zusammen', async () => {
  const { rufen, gesendet } = weg();
  const items = [{ index: 0, quantity: 2, returnDisposition: 'defective' as const }, { index: 1, amountCents: 1 }];
  await cancelReceipt(rufen, { ...KASSE, items, idempotencyKey: 'k' });
  assert.deepEqual(gesendet[0].items, items);
});

test('ohne Betrag bleibt die Anfrage, wie sie war; remainingCents fehlt, wenn der Server es nicht nennt', async () => {
  const antwort = { ...fallVon('cancel_amount').response.data };
  delete antwort.remainingCents;
  const { rufen, gesendet } = weg(antwort);
  const r = await cancelReceipt(rufen, { ...KASSE, items: [{ index: 0, quantity: 1 }] });
  assert.deepEqual(gesendet, [{ ...KASSE, items: [{ index: 0, quantity: 1 }] }]);
  assert.equal('remainingCents' in r, false);
});

test('Teilerstattung: was der Server sicher ablehnt, geht nicht hinaus', async () => {
  const faelleFalsch: [string, Partial<Record<keyof CancelReceiptOptions, unknown>>][] = [
    ['ohne idempotencyKey', { items: [{ index: 0, amountCents: 100 }] }],
    ['leerer idempotencyKey', { items: [{ index: 0, amountCents: 100 }], idempotencyKey: ' ' }],
    ['null Cent', { items: [{ index: 0, amountCents: 0 }], idempotencyKey: 'k' }],
    ['negativ', { items: [{ index: 0, amountCents: -5 }], idempotencyKey: 'k' }],
    ['Kommazahl', { items: [{ index: 0, amountCents: 35.1 }], idempotencyKey: 'k' }],
    ['Text', { items: [{ index: 0, amountCents: '100' }], idempotencyKey: 'k' }],
    ['Menge und Betrag', { items: [{ index: 0, quantity: 1, amountCents: 100 }], idempotencyKey: 'k' }],
    ['Rueckgabe-Wahl am Betrag', { items: [{ index: 0, amountCents: 100, returnDisposition: 'restock' }], idempotencyKey: 'k' }],
    ['Index negativ', { items: [{ index: -1, amountCents: 100 }], idempotencyKey: 'k' }],
  ];
  for (const [name, zusatz] of faelleFalsch) {
    const { rufen, gesendet } = weg();
    const fehler = await cancelReceipt(rufen, { ...KASSE, ...zusatz } as never).then(() => null, (e: unknown) => e);
    assert.ok(isKasseneckValidationError(fehler), name);
    assert.equal(gesendet.length, 0, name);
  }
});

test('manualReceipt geht unveraendert hinaus, ohne Angabe fehlt es', async () => {
  const manualReceipt = { number: 'H-18', date: '2026-12-31', time: '15:10', reason: 'network_outage' };
  const mit = weg();
  await cancelReceipt(mit.rufen, { ...KASSE, manualReceipt });
  assert.deepEqual(mit.gesendet, [{ ...KASSE, manualReceipt }]);
  const ohne = weg();
  await cancelReceipt(ohne.rufen, { ...KASSE });
  assert.deepEqual(ohne.gesendet, [{ ...KASSE }]);
});

test('Original mit Teilerstattung: Betraege lesen, Restmenge erst bei ganz erstatteter Position null', () => {
  const ganz = belegVon('get_receipt_with_partial_refund');
  assert.deepEqual(ganz.cancellations!.map((c) => c.items), [
    [{ index: 0, quantity: 0, amountCents: 3510 }],
    [{ index: 0, quantity: 1, alreadyRefundedCents: 3510 }],
  ]);
  assert.deepEqual(ganz.cancellations!.map((c) => c.idempotencyKey), ['refund-1', undefined]);
  assert.deepEqual(remainingQuantities(ganz), [0]);

  const teil: Receipt = { ...ganz, cancellations: ganz.cancellations!.slice(0, 1) };
  assert.deepEqual(remainingQuantities(teil), [1]);
  const rest = { ...ganz.cancellations![0]!, items: [{ index: 0, quantity: 0, amountCents: 1490 }] };
  assert.deepEqual(remainingQuantities({ ...teil, cancellations: [...teil.cancellations!, rest] }), [0]);
  // Eine liegengebliebene Reservierung zaehlt auch mit Betrag nicht.
  assert.deepEqual(remainingQuantities({ ...teil, cancellations: [...teil.cancellations!, { ...rest, pending: true, at: 0 }] }, 1_000_000), [1]);
});

test('Storno einer Menge nach einer Teilerstattung: der Rest rechnet mit dem, was schon erstattet ist', () => {
  const basis = belegVon('sale_for_partial_refund');
  const beleg: Receipt = { ...basis, items: [{ ...basis.items[0]!, quantity: 4, priceCents: 500 }] };
  const eintrag = (items: Json[]) => ({ receiptId: 'x', at: 1, by: null, note: null, items });
  // 4 x 5,00; 8,00 erstattet, dann 2 Stueck zum Anteil (2 x 5,00 minus 4,00) = 6,00: offen 6,00 fuer 2 Stueck.
  const vorher = [eintrag([{ index: 0, quantity: 0, amountCents: 800 }]), eintrag([{ index: 0, quantity: 2, alreadyRefundedCents: 400 }])];
  assert.deepEqual(remainingQuantities({ ...beleg, cancellations: vorher }), [2]);
  assert.deepEqual(remainingQuantities({ ...beleg, cancellations: [...vorher, eintrag([{ index: 0, quantity: 0, amountCents: 599 }])] }), [2]);
  assert.deepEqual(remainingQuantities({ ...beleg, cancellations: [...vorher, eintrag([{ index: 0, quantity: 0, amountCents: 600 }])] }), [0]);
});

test('partialRefundOf ist eine Angabe des Servers und geht nie hinaus', () => {
  const zeile = belegVon('get_partial_refund_receipt').items[0]!;
  assert.equal(zeile.partialRefundOf, 0);
  assert.equal('partialRefundOf' in toReceiptItemPayload(zeile), false);
});

test('gespeicherter Beleg (./stored): Betraege tragen die Namen der /v3-Antwort', () => {
  const draht = BELEGE.find((f) => f.name === 'get_receipt_with_partial_refund')!.response.data.receipt;
  const doc = {
    ...draht,
    items: [{ ...draht.items[0], teilbetragZu: 3 }],
    cancellations: [
      { ...draht.cancellations[0], items: [{ index: 0, quantity: 0, betragCents: 3510 }] },
      { ...draht.cancellations[1], items: [{ index: 0, quantity: 1, ausgleichCents: 3510, rueckgabe: 'defekt' }] },
    ],
  };
  const beleg = fromStoredReceipt(doc);
  assert.equal(beleg.items[0]!.partialRefundOf, 3);
  assert.deepEqual(beleg.cancellations!.map((c) => c.items), [
    [{ index: 0, quantity: 0, amountCents: 3510 }],
    [{ index: 0, quantity: 1, returnDisposition: 'defective', alreadyRefundedCents: 3510 }],
  ]);
});

test('gespeicherter Beleg (./stored): die Pruefsumme des Schluessels und die Marke bleiben drinnen', async () => {
  const { _storedReceiptToWire } = await import('../src/stored/draht.js');
  const draht = BELEGE.find((f) => f.name === 'get_receipt_with_partial_refund')!.response.data.receipt;
  const [eintrag] = draht.cancellations;
  const aus = _storedReceiptToWire({ ...draht, ewpVorOrt: true, cancellations: [{ ...eintrag, idemPruefsumme: 'p', marke: 'm' }] }) as Json;
  assert.deepEqual(aus.cancellations, [eintrag]);
  assert.equal('ewpVorOrt' in aus, false);
});

test('Webhook receipt.cancelled: erstattete Betraege mit Menge 0, sonst ohne das Feld', () => {
  const receipt = BELEGE.find((f) => f.name === 'get_partial_refund_receipt')!.response.data.receipt;
  const ereignis = parseInventoryWebhookEvent(JSON.stringify({
    id: 'evt_0123456789abcdefghij', type: 'receipt.cancelled', createdAt: 1_762_334_130_000, accountId: 'kw_betrieb1',
    data: {
      receipt, cancellationOf: 'KECK-1-ID-14', refunds: [{ refundOf: 'p1', amountCents: 3510, method: 'cash' }],
      cancelledItems: [{ index: 0, quantity: 0, amountCents: 3510 }, { index: 1, quantity: 2 }],
    },
  }))!;
  assert.equal(ereignis.type, 'receipt.cancelled');
  assert.deepEqual((ereignis.data as Json).cancelledItems, [{ index: 0, quantity: 0, amountCents: 3510 }, { index: 1, quantity: 2 }]);
});

test('Fehler der Teilerstattung: Code aus dem Katalog, der Rest steht in details', async () => {
  const { KasseneckApiError } = await import('../src/client/errors.js');
  const fall = fallVon('error_amount_exceeds_remaining');
  const fehler: unknown = new KasseneckApiError('cancelReceipt', fall.response.message, fall.response.data, fall.response.code);
  assert.ok(isKasseneckApiError(fehler));
  assert.ok(isCancellationError(fehler, 'amount_exceeds_remaining'));
});
