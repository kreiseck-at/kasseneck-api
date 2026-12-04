import { test } from 'node:test';
import assert from 'node:assert/strict';

import { KeckPaymentMethod, ReceiptType, VatRate } from '../src/enums/index.js';
import type { Receipt, ReceiptCompany } from '../src/models/index.js';
import { fromReceiptCompanyPayload } from '../src/models/index.js';
import { buildReceiptLayout, type ReceiptLayout } from '../src/receipt/layout.js';

/**
 * Geschaeftsname (Fantasiename) im Belegkopf: steht fett ueber dem
 * rechtlichen Namen, der dann normal gesetzt wird. Nullbelege tragen ihn nie.
 */
const FIRMA: ReceiptCompany = {
  companyName: 'Mirela Weinzierl', street: 'Musterstraße 1', zip: '1010', city: 'Wien', phone: '',
  taxNumber: '91-123/4565', isSmallBusiness: true,
  footer1: '', footer2: '', thanksMessage: [], showKreiseckLogo: false,
};
const QR = '_R1-AT1_KASSE1_AT0-KASSE1-42_2026-08-13T10:15:30_45,00_0,00_0,00_0,00_0,00_UMSATZ_VORGAENGER_5A1C3E07_SIGNATUR';
const BELEG: Receipt = {
  receiptId: 'AT0-KASSE1-42', cashregisterId: 'KASSE1', timeStamp: '2026-08-13T10:15:30',
  items: [{ name: 'Massage 30 min', quantity: 1, vat: VatRate.vat20, priceCents: 4500 }],
  vouchers: [], paymentMethod: KeckPaymentMethod.cash, turnoverCounterAES256ICM: 'UMSATZ', signaturePreviousReceipt: 'VORGAENGER',
  certificateSerialNumber: '5A1C3E07', receiptType: ReceiptType.standard, sig: 'eyJhbGciOiJFUzI1NiJ9.QVQx.SIGNATURWERT', qr: QR,
  fullReceiptId: 'VOLL', customerDetails: [], legalMessage: [],
};
const NULLBELEG: Receipt = { ...BELEG, items: [], paymentMethod: null as unknown as KeckPaymentMethod, receiptType: ReceiptType.zero };
const STARTBELEG: Receipt = { ...NULLBELEG, receiptType: ReceiptType.start };

/** Die ersten beiden Textzeilen des Belegs: Text und Fettdruck. */
const kopf = (l: ReceiptLayout): Array<[string, boolean]> => l.lines
  .filter((z): z is Extract<typeof z, { kind: 'text' }> => z.kind === 'text')
  .slice(0, 2)
  .map((z) => [z.text, z.bold === true]);

test('Geschaeftsname steht fett ueber dem Firmennamen, der normal gesetzt wird', () => {
  const l = buildReceiptLayout(BELEG, { ...FIRMA, tradeName: 'Massage am Bach' });
  assert.deepEqual(kopf(l), [['Massage am Bach', true], ['Mirela Weinzierl', false]]);
});

test('ohne Geschaeftsnamen bleibt der Firmenname fett und der Kopf gleich', () => {
  const ohne = buildReceiptLayout(BELEG, FIRMA);
  assert.deepEqual(kopf(ohne), [['Mirela Weinzierl', true], ['Musterstraße 1', false]]);
  assert.deepEqual(buildReceiptLayout(BELEG, { ...FIRMA, tradeName: '' }), ohne);
});

test('ein Geschaeftsname gleich dem Firmennamen (Gross/Klein, Leerzeichen) steht nur einmal', () => {
  const ohne = buildReceiptLayout(BELEG, FIRMA);
  assert.deepEqual(buildReceiptLayout(BELEG, { ...FIRMA, tradeName: '  mirela   WEINZIERL ' }), ohne);
});

test('Nullbelege tragen keinen Geschaeftsnamen', () => {
  for (const beleg of [NULLBELEG, STARTBELEG]) {
    assert.deepEqual(buildReceiptLayout(beleg, { ...FIRMA, tradeName: 'Massage am Bach' }), buildReceiptLayout(beleg, FIRMA), String(beleg === STARTBELEG ? 'start' : 'zero'));
  }
});

test('fromReceiptCompanyPayload liest trade_name; leer oder null ergibt kein Feld', () => {
  assert.equal(fromReceiptCompanyPayload({ company: 'Mirela Weinzierl', trade_name: 'Massage am Bach' }).tradeName, 'Massage am Bach');
  assert.equal('tradeName' in fromReceiptCompanyPayload({ company: 'Mirela Weinzierl', trade_name: '' }), false);
  assert.equal('tradeName' in fromReceiptCompanyPayload({ company: 'Mirela Weinzierl', trade_name: null }), false);
  assert.equal('tradeName' in fromReceiptCompanyPayload({ company: 'Mirela Weinzierl' }), false);
});

test('stored: fromStoredCompany liest tradeName der Kopf-Fassung; ohne Feld kein tradeName', async () => {
  const stored = await import('../src/stored/index.js');
  assert.equal(stored.fromStoredCompany({ companyName: 'Mirela Weinzierl', tradeName: 'Massage am Bach' }).tradeName, 'Massage am Bach');
  assert.equal('tradeName' in stored.fromStoredCompany({ companyName: 'Mirela Weinzierl' }), false);
  assert.equal('tradeName' in stored.fromStoredCompany({ companyName: 'Mirela Weinzierl', tradeName: null }), false);
});
