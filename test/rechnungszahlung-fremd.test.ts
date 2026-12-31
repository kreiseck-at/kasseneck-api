/**
 * Bezug auf eine Rechnung aus fremder Software (`extern: true`): Der Server kennt weder Rechnung noch Zahlungseintrag,
 * beide Kennungen sind `null`. Ohne `extern` bleiben sie Pflicht -- ein Bezug auf eine Kasseneck-Rechnung ohne Kennung
 * ist unbrauchbar und faellt weiter weg.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseRechnungszahlung } from '../src/models/rechnungszahlung.js';

const FREMD = {
  extern: true, invoiceId: null, nummer: 'RE-2026-0042', paymentId: null, kundeId: null,
  betragCents: 10000, teil: true, zahlungVom: null, steuerhinweis: 'inkl_ust',
};
const EIGEN = {
  invoiceId: 'inv_8Kq2', nummer: '2026-0042', paymentId: 'pay_1', kundeId: 'cus_7',
  betragCents: 10000, teil: false, zahlungVom: '2026-11-11', steuerhinweis: 'inkl_ust',
};

test('fremde Rechnung: gelesen ohne Rechnungs- und Zahlungskennung', () => {
  assert.deepEqual(leseRechnungszahlung([FREMD]), [FREMD]);
});

test('fremde Rechnung: Kennungen vom Draht zaehlen nicht, der Kunde schon', () => {
  assert.deepEqual(leseRechnungszahlung([{ ...FREMD, invoiceId: 'inv_1', paymentId: 'pay_1', kundeId: 'cus_7' }]), [{ ...FREMD, kundeId: 'cus_7' }]);
});

test('ohne extern bleiben beide Kennungen Pflicht', () => {
  const { extern: _extern, ...ohne } = FREMD;
  assert.equal(leseRechnungszahlung([ohne]), undefined);
  assert.equal(leseRechnungszahlung([{ ...ohne, extern: 'true' }]), undefined);
  assert.equal(leseRechnungszahlung([{ ...EIGEN, paymentId: null }]), undefined);
});

test('Nummer und ganzer Betrag bleiben auch bei extern Pflicht', () => {
  assert.equal(leseRechnungszahlung([{ ...FREMD, nummer: '' }]), undefined);
  assert.equal(leseRechnungszahlung([{ ...FREMD, betragCents: 99.5 }]), undefined);
});

test('ein Bezug auf eine Kasseneck-Rechnung traegt kein Feld extern', () => {
  const [e] = leseRechnungszahlung([EIGEN]) ?? [];
  assert.deepEqual(e, EIGEN);
  assert.equal(Object.hasOwn(e ?? {}, 'extern'), false);
});
