import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { cancellationRefund, proratedDiscountCents, receiptItemTotalCents, refundableAmountsCents, remainingQuantities, type Receipt, type ReceiptItem, type Voucher } from '../src/models/index.js';
import { steuerSchluessel } from '../src/models/rabattgutschein.js';
import { distributeDiscount } from '../src/receipt/discount.js';
import { receiptDueBreakdown, receiptDueCents, ReceiptDueError, voucherRedeemMaxCents, type ReceiptDueOptions } from '../src/receipt/index.js';

/*
 * Umsatzsteuer anderer Laender in jeder Rechnung des Pakets, gegen Faelle aus dem echten Backend-Code
 * (scripts/v3-ausland-generieren.mjs). 10 % in Oesterreich und 10 % in Italien stehen darin auf demselben Beleg.
 */
interface Zeile { name: string; quantity: number; priceCents: number; vatRate: number; kind?: ReceiptItem['kind']; articleId?: string; vatCountry?: string; vatExemption?: string }
interface Ergebnis { dueCents: number; counterDeltaCents: number; bucketsCents: Record<string, number> }
interface DueFall { name: string; input: { items: Zeile[]; vouchers: Voucher[]; voucherInfo?: ReceiptDueOptions['voucherInfo']; today?: string; tip?: number; tipRecipient?: 'owner' | 'staff' }; expected: Ergebnis | { voucherError: string } }
interface StornoFall {
  name: string; items: Zeile[]; cancellations: unknown[][]; cancel: Array<{ index: number; quantity: number } | { index: number; amountCents: number }> | null;
  expected: { remaining: number[]; refundableAmountsCents: number[]; discountCents: number[]; refundCents: number };
}
const faelle = JSON.parse(readFileSync(new URL('../../fixtures/foreign-tax-generated.json', import.meta.url), 'utf8')) as { due: DueFall[]; voucher: DueFall[]; cancellation: StornoFall[] };
const modell = (items: readonly Zeile[]): ReceiptItem[] => items.map(({ vatRate, ...rest }) => ({ ...rest, vat: vatRate }));

function rechne({ input }: DueFall): Ergebnis | { voucherError: string } {
  const { items, vouchers, ...options } = input;
  try {
    const { dueCents, counterDeltaCents, bucketsCents } = receiptDueBreakdown(modell(items), vouchers, 'standard', options);
    return { dueCents, counterDeltaCents, bucketsCents: Object.fromEntries(Object.entries(bucketsCents ?? {}).filter(([, cents]) => cents !== 0)) };
  } catch (fehler) {
    if (fehler instanceof ReceiptDueError && fehler.voucherErrorCode) return { voucherError: fehler.voucherErrorCode };
    throw fehler;
  }
}
/** Alle Abweichungen auf einmal, damit ein Fehlschlag das Muster zeigt. */
function vergleiche<F extends { name: string }>(liste: readonly F[], ist: (f: F) => unknown, soll: (f: F) => unknown): void {
  const abweichend = liste.flatMap((f) => {
    const [a, b] = [ist(f), soll(f)];
    try { assert.deepEqual(a, b); return []; } catch { return [`${f.name}: ${JSON.stringify(a)} statt ${JSON.stringify(b)}`]; }
  });
  assert.deepEqual(abweichend.slice(0, 5), [], `${abweichend.length} von ${liste.length} weichen ab`);
}

test('Zahlbetrag mit Rabattgutschein, Wertgutschein und Trinkgeld wie der Server', () => vergleiche(faelle.due, rechne, (f) => f.expected));
test('Gutscheine: Einzweck und Leistung nie auf einer Fahrt im Ausland, Ergebnis und Ablehnung wie der Server', () => vergleiche(faelle.voucher, rechne, (f) => f.expected));

const beleg = (f: StornoFall): Receipt => ({
  items: modell(f.items), vouchers: [], cancellations: f.cancellations.map((items, i) => ({ receiptId: `S${i}`, at: 0, by: null, note: null, items })),
}) as unknown as Receipt;
test('Storno: Restmengen, erstattbare Betraege, Rabattanteil und Summe je Land wie der Server', () => vergleiche(
  faelle.cancellation,
  (f) => {
    const b = beleg(f);
    const wunsch = f.cancel ?? undefined;
    return { remaining: remainingQuantities(b), refundableAmountsCents: refundableAmountsCents(b), discountCents: proratedDiscountCents(b, wunsch), refundCents: cancellationRefund(b, wunsch).totalCents };
  },
  (f) => f.expected,
));

test('Die Faelle decken ab, was sie sollen', () => {
  const { due, voucher, cancellation } = faelle;
  const saetze = (items: Zeile[], ausland: boolean): number[] => items.filter((p) => (p.vatCountry !== undefined) === ausland).map((p) => p.vatRate);
  const gleicherSatz = (items: Zeile[]): boolean => saetze(items, true).some((s) => saetze(items, false).includes(s));
  const mindestens = { due: [due.length, 250], gutschein: [voucher.length, 120], storno: [cancellation.length, 250],
    'gleicher Satz': [[...due, ...voucher].filter((f) => gleicherSatz(f.input.items)).length, 80],
    'gleicher Satz, Storno': [cancellation.filter((f) => gleicherSatz(f.items)).length, 50],
    'halbe Cent': [due.filter((f) => f.input.items.some((p) => !Number.isInteger(p.quantity))).length, 100],
    'Trinkgeld des Inhabers': [due.filter((f) => f.input.tipRecipient === 'owner').length, 60],
    'mit Betrag': [cancellation.filter((f) => f.cancel?.some((p) => 'amountCents' in p)).length, 50],
    'mit Vorgeschichte': [cancellation.filter((f) => f.cancellations.length > 0).length, 100],
    'mit Rabatt': [cancellation.filter((f) => f.expected.discountCents.some((c) => c !== 0)).length, 50] };
  assert.deepEqual(Object.entries(mindestens).filter(([, [ist, soll]]) => ist! < soll!), []);
});

const fahrt = (priceCents: number, vat: number, vatCountry?: string, vatExemption?: string): ReceiptItem =>
  ({ name: 'Fahrt', quantity: 1, priceCents, vat, kind: 'passenger_transport', ...(vatCountry ? { vatCountry } : {}), ...(vatExemption ? { vatExemption } : {}) });

test('distributeDiscount: je Land, Satz und Befreiung eine Zeile, in Summe genau der Nachlass', () => {
  const korb = [fahrt(1000, 10), fahrt(2000, 10, 'IT'), fahrt(1000, 0, 'IT', 'international_transport'), fahrt(1000, 10, 'AT')];
  const zeilen = distributeDiscount(korb, 501);
  assert.equal(zeilen.reduce((s, z) => s + receiptItemTotalCents(z), 0), -501);
  assert.deepEqual(new Map(zeilen.map((z) => [steuerSchluessel(z), z.priceCents])), new Map<string | number, number>([[10, -201], ['IT_1000', -200], ['IT_0_international_transport', -100]]));
  assert.deepEqual(zeilen.map((z) => [z.kind, z.vatCountry, z.vatExemption]), [['discount', undefined, undefined], ['discount', 'IT', undefined], ['discount', 'IT', 'international_transport']]);
});

test('voucherRedeemMaxCents: ein Einzweckgutschein deckt nur die oesterreichischen Positionen seines Satzes', () => {
  const code = '5TD5-9ECF-5KN2';
  const korb = [fahrt(1000, 10), fahrt(3000, 10, 'IT')];
  const check = { type: 'single_purpose', status: 'active', codeSuffix: '5KN2', balanceCents: 9000, faceValueCents: 9000, vatRateBp: 1000 } as const;
  const options: ReceiptDueOptions = { voucherInfo: [{ code, check }], today: '2027-01-02' };
  assert.equal(voucherRedeemMaxCents(korb, check, { options }), 1000);
  assert.equal(voucherRedeemMaxCents([fahrt(3000, 10, 'IT')], check, { options }), 0);
  assert.equal(voucherRedeemMaxCents(korb, { ...check, type: 'multi_purpose' }, { options: { ...options, voucherInfo: [{ code, check: { ...check, type: 'multi_purpose' } }] } }), 4000);
  assert.equal(receiptDueCents(korb, [{ action: 'redeem', type: 'single_purpose', code, amountCents: 1000 }], 'standard', options), 3000);
});
