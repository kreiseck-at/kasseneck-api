import { test } from 'node:test';
import assert from 'node:assert/strict';

import { KeckPaymentMethod, ReceiptType, VatRate, VoucherAction, VoucherType } from '../src/enums/index.js';
import { receiptSubSumCents, receiptSumCents, type Receipt, type ReceiptCompany, type ReceiptItem } from '../src/models/index.js';
import { buildReceiptLayout, type ReceiptLayout } from '../src/receipt/index.js';

/**
 * Rabattgutschein am Bon = was der Server signiert (gemeinsam/beleg-toepfe.js): er mindert nur das Entgelt des Betriebs,
 * also weder Mitarbeiter-Trinkgeld noch Pfand, nie mehr als die Ware, und ein Rest-Cent zieht keinen Satz unter null.
 * Die erwarteten Werte sind von Hand gerechnet.
 */
const FIRMA: ReceiptCompany = {
  companyName: 'Melisse Nails e.U.', street: 'Melissenweg 7', zip: '1070', city: 'Wien', phone: '+43 1 2345678',
  vatId: 'ATU12345675', taxNumber: '', isSmallBusiness: false, footer1: '', footer2: '', thanksMessage: [], showKreiseckLogo: false,
};
const ware = (name: string, priceCents: number, vat: VatRate, quantity = 1): ReceiptItem => ({ name, quantity, vat, priceCents });
const trinkgeld = (priceCents: number): ReceiptItem => ({ name: 'Trinkgeld Personal', quantity: 1, vat: VatRate.vat0, priceCents, kind: 'tip', recipient: null });
const beleg = (items: ReceiptItem[], gutscheine: number[], receiptType: Receipt['receiptType'] = ReceiptType.standard): Receipt => ({
  receiptId: 'KECK-1-ID-7', cashregisterId: 'KECK-1', timeStamp: '2026-12-20T09:15:00', items,
  vouchers: gutscheine.map((valueCents) => ({ name: 'Aktion', action: VoucherAction.redeem, type: VoucherType.promo, valueCents })),
  paymentMethod: KeckPaymentMethod.cash, turnoverCounterAES256ICM: 'UMSATZ', signaturePreviousReceipt: 'VORGAENGER',
  certificateSerialNumber: '5A1C3E07', receiptType, sig: 'eyJhbGciOiJFUzI1NiJ9.QVQx.SIGNATURWERT', qr: '_R1-AT1_KECK-1_7_2026-12-20T09:15:00_0,00_0,00_0,00_0,00_0,00_x_5A1C3E07_y_z',
  fullReceiptId: 'VOLLBELEGNUMMER', customerDetails: [], legalMessage: [],
});
const spalten = (l: ReceiptLayout): string[][] => l.lines.flatMap((z) => (z.kind === 'columns' ? [z.columns.map((c) => c.text)] : []));
const steuer = (l: ReceiptLayout): Record<string, string> =>
  Object.fromEntries(spalten(l).filter((s) => s.length === 4 && /^[A-E] /.test(s[0]!)).map((s) => [s[0]!.slice(0, 1), s[3]!]));
const wert = (l: ReceiptLayout, text: string): string | undefined => spalten(l).find((s) => s[0] === text)?.[1];
const bon = (items: ReceiptItem[], gutscheine: number[]): ReceiptLayout => buildReceiptLayout(beleg(items, gutscheine), FIRMA);

test('Trinkgeld für Mitarbeiter bleibt ungekürzt: 40,00 + 5,00 Trinkgeld, Gutschein 4,00', () => {
  const l = bon([ware('Haarschnitt', 4000, VatRate.vat20), trinkgeld(500)], [400]);
  assert.deepEqual(steuer(l), { A: '36,00', D: '5,00' });
  assert.equal(wert(l, 'Gesamt:'), '41,00 €');
});

test('Trinkgeld des Inhabers ist Umsatz und wird wie Ware gemindert', () => {
  const tip: ReceiptItem = { name: 'Trinkgeld', quantity: 1, vat: VatRate.vat20, priceCents: 1000, kind: 'tip', recipient: { registerUserId: 'ru1', name: 'Livia', owner: true } };
  const l = bon([ware('Haarschnitt', 4000, VatRate.vat20), tip], [500]);
  assert.deepEqual(steuer(l), { A: '45,00' });
  assert.equal(wert(l, 'Gesamt:'), '45,00 €');
});

test('Gutschein über der Ware: die Ware geht auf null, das Trinkgeld bleibt zu zahlen', () => {
  const r = beleg([ware('Haarschnitt', 4000, VatRate.vat20), trinkgeld(500)], [4500]);
  const l = buildReceiptLayout(r, FIRMA);
  assert.deepEqual(steuer(l), { A: '0,00', D: '5,00' });
  assert.equal(wert(l, 'Gesamt:'), '5,00 €');
  // Abgezogen wird, was der Gutschein wirklich mindert: sonst ginge die Rechnung am Bon nicht auf.
  assert.equal(wert(l, 'Aktionsgutschein - Aktion'), '-40,00 €');
  assert.deepEqual([receiptSubSumCents(r), receiptSumCents(r)], [500, 500]);
});

test('Gutschein über der Ware ohne Trinkgeld: Gesamt 0,00 statt eines Minusbetrags', () => {
  const l = bon([ware('Semmel', 1000, VatRate.vat10)], [1500]);
  assert.deepEqual(steuer(l), { B: '0,00' });
  assert.equal(wert(l, 'Gesamt:'), '0,00 €');
  assert.equal(wert(l, 'Aktionsgutschein - Aktion'), '-10,00 €');
});

test('zwei Gutscheine über der Ware: der zweite zählt nur noch mit dem Rest', () => {
  const l = bon([ware('Torte', 1000, VatRate.vat10)], [700, 500]);
  assert.deepEqual(spalten(l).filter((s) => s[0] === 'Aktionsgutschein - Aktion').map((s) => s[1]), ['-7,00 €', '-3,00 €']);
  assert.equal(wert(l, 'Gesamt:'), '0,00 €');
});

test('Pfand und Leergut bleiben ungekürzt, auch Mehrweg im Satz der Ware', () => {
  const einweg: ReceiptItem = { name: 'Pfand Einweg', quantity: 6, vat: VatRate.vat0, priceCents: 25, kind: 'deposit', depositKind: 'single_use', depositFor: 0, perUnit: 25 };
  const l = bon([ware('Dose Zitrone', 100, VatRate.vat20, 6), einweg], [300]);
  assert.deepEqual(steuer(l), { A: '3,00', D: '1,50' });
  assert.equal(wert(l, 'Gesamt:'), '4,50 €');
  // Kiste 30,00 + Pfand 3,00 (20 %), Leergut -2,00 (20 %), Brot 10,00 (10 %), Gutschein 8,00:
  // Basis 40,00; 20 % gibt 6,00 ab, 10 % gibt 2,00 ab.
  const mehrweg: ReceiptItem = { name: 'Pfand Kiste', quantity: 1, vat: VatRate.vat20, priceCents: 300, kind: 'deposit', depositKind: 'reusable', depositFor: 0, perUnit: 300 };
  const leergut: ReceiptItem = { name: 'Leergut Kiste', quantity: 1, vat: VatRate.vat20, priceCents: -200, kind: 'deposit_return', depositKind: 'reusable', perUnit: 200 };
  const m = bon([ware('Kiste Bier', 3000, VatRate.vat20), mehrweg, leergut, ware('Brot', 1000, VatRate.vat10)], [800]);
  assert.deepEqual(steuer(m), { A: '25,00', B: '8,00' });
  assert.equal(wert(m, 'Gesamt:'), '33,00 €');
  // Deckt der Gutschein alles, bleibt das Pfand zu zahlen.
  const alles = bon([ware('Dose Zitrone', 100, VatRate.vat20, 6), einweg], [1000]);
  assert.deepEqual(steuer(alles), { A: '0,00', D: '1,50' });
  assert.equal(wert(alles, 'Gesamt:'), '1,50 €');
});

test('Rest-Cent: kein Satz geht unter null, der Überhang geht an den nächstgrößten', () => {
  // 2 + 2 + 2 Cent, Gutschein 5: je 1 Cent, Rest 2. Der erste Satz trägt davon noch einen, der nächste den anderen.
  const l = bon([ware('A', 2, VatRate.vat20), ware('B', 2, VatRate.vat10), ware('C', 2, VatRate.vat13)], [5]);
  assert.deepEqual(steuer(l), { A: '0,00', B: '0,00', C: '0,01' });
  assert.equal(wert(l, 'Gesamt:'), '0,01 €');
});

test('Gleichstand entscheidet der Satz (20, 10, 13, 0 %), nicht die Reihenfolge am Beleg', () => {
  // 100 + 100 Cent, Gutschein 1: der eine Cent geht an 20 %, auch wenn 10 % zuerst am Beleg steht.
  const l = bon([ware('Brot', 100, VatRate.vat10), ware('Seife', 100, VatRate.vat20)], [1]);
  assert.deepEqual(steuer(l), { B: '1,00', A: '0,99' });
  const m = bon([ware('Wein', 100, VatRate.vat13), ware('Brot', 100, VatRate.vat10)], [1]);
  assert.deepEqual(steuer(m), { C: '1,00', B: '0,99' });
});

test('Rabattzeile drückt einen Satz unter null: geteilt wird wie am Server (abgerundet)', () => {
  // 20 %: 10,00; 10 %: 1,00 - 1,50 = -0,50. Basis 9,50, Gutschein 1,00.
  // 20 % floor(100·1000/950) = 105, 10 % floor(100·-50/950) = -6, Rest 1 an 20 % = 106.
  const rabatt: ReceiptItem = { name: 'Rabatt', quantity: 1, vat: VatRate.vat10, priceCents: -150, kind: 'discount' };
  const l = bon([ware('Seife', 1000, VatRate.vat20), ware('Brot', 100, VatRate.vat10), rabatt], [100]);
  assert.deepEqual(steuer(l), { A: '8,94', B: '-0,44' });
  assert.equal(wert(l, 'Gesamt:'), '8,50 €');
});

test('Storno: der Rabattgutschein steht nur als Bezug und mindert nichts', () => {
  const l = buildReceiptLayout(beleg([ware('Haarschnitt', -4000, VatRate.vat20), { ...ware('Gutschein-Ausgleich', 400, VatRate.vat20), kind: 'discount' }, trinkgeld(-500)], [400], ReceiptType.cancellation), FIRMA);
  assert.deepEqual(steuer(l), { A: '-36,00', D: '-5,00' });
  assert.equal(wert(l, 'Gesamt:'), '-41,00 €');
});

test('Menge mit Nachkommastellen: halbe Cent weg von der Null wie im signierten Beleg, je Satz einmal', () => {
  // 0,5 x 0,35 = 0,175 -> 0,18; zwei Sätze mit je 0,175 ergeben 0,36, nicht 0,35.
  const l = bon([ware('Käse', 35, VatRate.vat10, 0.5)], []);
  assert.deepEqual([steuer(l), wert(l, 'Gesamt:')], [{ B: '0,18' }, '0,18 €']);
  const m = bon([ware('Käse', 35, VatRate.vat10, 0.5), ware('Seife', 35, VatRate.vat20, 0.5)], []);
  assert.deepEqual([steuer(m), wert(m, 'Gesamt:')], [{ B: '0,18', A: '0,18' }, '0,36 €']);
  const s = buildReceiptLayout(beleg([ware('Käse', -35, VatRate.vat10, 0.5)], [], ReceiptType.cancellation), FIRMA);
  assert.deepEqual([steuer(s), wert(s, 'Gesamt:')], [{ B: '-0,18' }, '-0,18 €']);
});

test('halber Cent und Leergut im selben Satz: mit Gutschein am Beleg wird die Ware für sich gerundet, wie am Server', () => {
  // Ware 0,5 x 0,35 = 0,175; Leergut -2,00; Brot 5,00 (10 %), Gutschein 0,01 geht an Brot.
  const leergut: ReceiptItem = { name: 'Leergut Kiste', quantity: 1, vat: VatRate.vat20, priceCents: -200, kind: 'deposit_return', depositKind: 'reusable', perUnit: 200 };
  const items = [ware('Seife', 35, VatRate.vat20, 0.5), leergut, ware('Brot', 500, VatRate.vat10)];
  const mit = bon(items, [1]);
  assert.deepEqual([steuer(mit), wert(mit, 'Gesamt:')], [{ A: '-1,82', B: '4,99' }, '3,17 €']);
  const ohne = bon(items, []);
  assert.deepEqual([steuer(ohne), wert(ohne, 'Gesamt:')], [{ A: '-1,83', B: '5,00' }, '3,17 €']);
});
