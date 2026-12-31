/**
 * Zahlung auf eine Rechnung aus fremder Software (Server 2026-12): `createReceipt` mit `invoicePayments` statt `items`,
 * und der Bezug `external: true` am Beleg. Ohne `external` bleiben beide Kennungen Pflicht.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReceiptParams } from '../src/client/receipts.js';
import { CANCELLATION_ERROR_CODES } from '../src/models/cancellation.js';
import { readInvoicePaymentRefs } from '../src/models/invoice-payment-ref.js';
import { isKasseneckValidationError } from '../src/index.js';

const NR = 'RE-2026-0042';
const EINTRAG = { invoiceNumber: NR, amountCents: 10000, partial: true, taxNote: 'incl_vat' } as const;
const BAR = [{ method: 'cash' as const, amountCents: 10000 }];
const params = (extra: Record<string, unknown> = {}) => createReceiptParams({ receiptType: 'standard', payments: BAR, invoicePayments: [EINTRAG], ...extra } as never);
const wirft = (teil: string, extra: Record<string, unknown>) => assert.throws(() => params(extra), (e: unknown) => isKasseneckValidationError(e) && (e as Error).message.includes(teil));

test('createReceipt: invoicePayments geht ohne items hinaus, Nummer ohne Leerraum am Rand', () => {
  const p = params({ invoicePayments: [{ ...EINTRAG, invoiceNumber: ` ${NR} ` }], idempotencyKey: 'RE-2026-0042-Z1', customerId: 'cust_4711' });
  assert.deepEqual(p['invoicePayments'], [EINTRAG]);
  assert.equal(Object.hasOwn(p, 'items'), false);
  assert.equal(p['idempotencyKey'], 'RE-2026-0042-Z1');
  assert.equal(p['customerId'], 'cust_4711');
});

test('createReceipt: partial darf fehlen, training geht, leere Beigaben zaehlen nicht', () => {
  const { partial: _p, ...ohne } = EINTRAG;
  assert.deepEqual(params({ invoicePayments: [ohne] })['invoicePayments'], [ohne]);
  assert.equal(params({ receiptType: 'training' })['receiptType'], 'training');
  assert.deepEqual(params({ items: [], vouchers: [], autoDeposits: false })['invoicePayments'], [EINTRAG]);
});

test('createReceipt: nichts anderes auf dem Beleg', () => {
  const ware = { name: 'Reifenwechsel', quantity: 1, unitPriceCents: 4000, vatRate: 20 };
  for (const extra of [{ items: [ware] }, { tip: 100 }, { tip: { cents: 100 } }, { autoDeposits: true },
    { payments: [{ method: 'cash', amountCents: 10000, tipCents: 100 }] }, { vouchers: [{ action: 'redeem', type: 'multi_purpose', code: 'X', amountCents: 100 }] }]) {
    wirft('invoice_payment_mixed', extra);
  }
  wirft('nur bei receiptType standard oder training', { receiptType: 'zero', payments: undefined });
});

test('createReceipt: Eintraege wie am Server geprueft', () => {
  const mit = (o: Record<string, unknown>) => ({ invoicePayments: [{ ...EINTRAG, ...o }] });
  wirft('1 bis 20 Rechnungen', { invoicePayments: [] });
  wirft('1 bis 20 Rechnungen', { invoicePayments: Array.from({ length: 21 }, (_, i) => ({ ...EINTRAG, invoiceNumber: `R-${i}` })) });
  for (const invoiceNumber of ['', '  ', 'x'.repeat(51), 'RE\n1', 42]) wirft('invoiceNumber', mit({ invoiceNumber }));
  for (const amountCents of [0, -1, 99.5, '100', undefined]) wirft('amountCents', mit({ amountCents }));
  for (const taxNote of [undefined, 'inkl_ust', '']) wirft('taxNote', mit({ taxNote }));
  wirft('partial', mit({ partial: 'ja' }));
  wirft('jede Rechnung nur einmal', { invoicePayments: [EINTRAG, { ...EINTRAG, invoiceNumber: `${NR} ` }] });
});

test('createReceipt: ohne invoicePayments bleiben items Pflicht', () => {
  wirft('Positionen sind Pflicht', { invoicePayments: undefined });
});

const FREMD = { external: true, invoiceId: null, invoiceNumber: NR, paymentId: null, customerId: null, amountCents: 10000, partial: true, paidOn: null, taxNote: 'incl_vat' };
const EIGEN = { invoiceId: 'inv_8Kq2', invoiceNumber: '2026-0042', paymentId: 'pay_1', customerId: 'cus_7', amountCents: 10000, partial: false, paidOn: '2026-11-11', taxNote: 'incl_vat' };

test('Bezug external: gelesen ohne Kennungen, Kennungen vom Draht zaehlen nicht, der Kunde schon', () => {
  assert.deepEqual(readInvoicePaymentRefs([FREMD]), [FREMD]);
  assert.deepEqual(readInvoicePaymentRefs([{ ...FREMD, invoiceId: 'inv_1', paymentId: 'pay_1', customerId: 'cus_7' }]), [{ ...FREMD, customerId: 'cus_7' }]);
});

test('Bezug ohne external: beide Kennungen Pflicht, kein Feld external', () => {
  const { external: _e, ...ohne } = FREMD;
  assert.equal(readInvoicePaymentRefs([ohne]), undefined);
  assert.equal(readInvoicePaymentRefs([{ ...ohne, external: 'true' }]), undefined);
  assert.equal(readInvoicePaymentRefs([{ ...EIGEN, paymentId: null }]), undefined);
  assert.deepEqual(readInvoicePaymentRefs([EIGEN]), [EIGEN]);
  assert.equal(readInvoicePaymentRefs([{ ...FREMD, amountCents: 99.5 }]), undefined);
  assert.equal(readInvoicePaymentRefs([{ ...FREMD, invoiceNumber: '' }]), undefined);
});

test('Storno: der neue Code steht im Katalog', () => {
  assert.ok((CANCELLATION_ERROR_CODES as readonly string[]).includes('refund_as_voucher_invoice_payment'));
});
