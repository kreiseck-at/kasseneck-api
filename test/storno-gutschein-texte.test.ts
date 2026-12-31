import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelText, messageText, cancellationErrorMessage, CANCELLATION_VOUCHER_ERROR_MESSAGES } from '../src/pos/texte.js';
import { CANCELLATION_ERROR_CODES } from '../src/models/index.js';

// Rueckgabe als Gutschein (Server 2026-11): Knopf, Bestaetigung und je Code ein Satz an der Kasse –
// Web-Kasse und App sagen dasselbe (Katalog pos-texts.json).

test('Knopf und Bestaetigung', () => {
  assert.equal(labelText('cancellation.as_voucher'), 'Als Gutschein');
  assert.equal(labelText('cancellation.voucher_confirm', { amount: '24,90 €' }), '24,90 € als Gutschein zurückgeben');
});

test('Zeile unter „wie bezahlt“: Teile je Zahlart, mit „ · “ verbunden; Trinkgeld beim Gutschein bar (1.25.1)', () => {
  const teile = [labelText('cancellation.refund_card', { amount: '20,00 €' }), labelText('cancellation.refund_cash', { amount: '4,90 €' })].join(' · ');
  assert.equal(labelText('cancellation.refund_line', { refunds: teile }), '20,00 € auf die Karte · 4,90 € bar zurückgeben');
  assert.equal(labelText('cancellation.refund_line_estimated', { refunds: labelText('cancellation.refund_cash', { amount: '5,96 €' }) }), 'voraussichtlich 5,96 € bar zurückgeben');
  assert.equal(labelText('cancellation.refund_other', { amount: '5,00 €', method: 'Onlinezahlung' }), '5,00 € per Onlinezahlung');
  assert.equal(labelText('cancellation.voucher_tip_cash', { amount: '2,00 €' }), '2,00 € Trinkgeld bar zurückgeben');
});

test('jeder Rueckgabe-Code hat einen eigenen Satz oder den Satz fuer abgelehnte Eingaben', () => {
  const erwartet: Record<string, string> = {
    refund_as_voucher_not_available: 'Als Gutschein geht hier nicht – bitte wie bezahlt zurückgeben.',
    refund_as_voucher_reason: 'Als Gutschein nur bei „Kunde hat storniert“ oder „Sonstiges“.',
    refund_as_voucher_with_voucher: 'Dieser Beleg hat einen Gutschein – bitte wie bezahlt zurückgeben.',
    refund_as_voucher_no_type: 'Keine Gutschein-Sorte für Rückgaben eingestellt – bitte wie bezahlt zurückgeben.',
    refund_as_voucher_amount: 'Dieser Betrag geht nicht als Gutschein – bitte wie bezahlt zurückgeben.',
    voucher_type_not_found: 'Die Gutschein-Sorte für Rückgaben hat sich geändert – bitte erneut versuchen.',
    voucher_amount_mismatch: 'Die Gutschein-Sorte für Rückgaben hat sich geändert – bitte erneut versuchen.',
  };
  for (const [code, satz] of Object.entries(erwartet)) assert.equal(messageText(cancellationErrorMessage(code)), satz, code);
  for (const code of ['refund_as_invalid', 'refund_as_conflict', 'refund_as_voucher_invoice_payment', 'idempotency_key_required', 'idempotency_conflict']) {
    assert.equal(cancellationErrorMessage(code), 'cancellation.input_rejected', code);
  }
  for (const code of CANCELLATION_ERROR_CODES.filter((c) => c.startsWith('refund_as') || c === 'idempotency_key_required')) {
    assert.ok(code in CANCELLATION_VOUCHER_ERROR_MESSAGES, code);
  }
  // Die uebrigen Storno-Codes gehen weiter den Weg der Zahlungen.
  assert.equal(cancellationErrorMessage('cancellation_outcome_unknown'), 'cancellation.outcome_unknown');
  assert.equal(cancellationErrorMessage('irgendwas'), 'cancellation.failed');
});

import { posVoucherSettingsFromWire } from '../src/pos/gutschein.js';

test('Kasseneinstellung: vouchers.returnType wird gelesen, fehlt sonst', () => {
  const basis = { sale: false, valueVoucherType: null, vatRateBp: null, typeSale: false, types: [], serviceArticles: false };
  assert.deepEqual(posVoucherSettingsFromWire({ ...basis, returnType: { typeId: 's1', typeName: 'Rückgabe' } }).returnType, { typeId: 's1', typeName: 'Rückgabe' });
  assert.equal('returnType' in posVoucherSettingsFromWire(basis), false);
  for (const kaputt of [null, 'x', { typeId: '' , typeName: 'R' }, { typeId: 's1' }, { typeId: 's1', typeName: 3 }]) {
    assert.equal('returnType' in posVoucherSettingsFromWire({ ...basis, returnType: kaputt }), false, JSON.stringify(kaputt));
  }
});
