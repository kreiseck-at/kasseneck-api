import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { receiptDueCents, receiptDueBreakdown, voucherRedeemMaxCents, ReceiptDueError, RECEIPT_DUE_ERROR_REASONS, isReceiptDueError, type ReceiptDueOptions } from '../src/receipt/due.js';
import { VoucherCode } from '@kreiseck/validator';
import { isOutcomeUnknown } from '../src/client/errors.js';
import * as wurzel from '../src/index.js';
import { fromReceiptItemPayload, fromVoucherPayload, type ReceiptItem, type Voucher, type VoucherPayload } from '../src/models/index.js';
import { VatRate } from '../src/enums/index.js';
import { istAbgelehnt, optionenAusSetup, optionenDesFalls, type VertragsEingabe, type VertragsErgebnis } from './gutschein-setup.js';

/*
 * Zahlbetrag als Zwilling des Backends (Nachtrag §8): jeder Fall aus
 * `fixtures/v3/zahlbetrag-faelle.json` muss auf den Cent stimmen. Die Datei
 * kommt aus dem echten Kern (beleg-toepfe + zahlungen-core + tip-core) und
 * ist bei `verifiedBy: createReceipt|cancelReceipt` gegen den echten Handler
 * geprueft; hier wird nichts nachgerechnet, nur verglichen.
 */

interface Fall {
  name: string;
  verifiedBy: string;
  input: VertragsEingabe;
  expected: VertragsErgebnis;
  serverItems?: Array<Record<string, unknown>>;
  /** Gutscheine, Einstellung, Artikel und Kassen-Benutzer der Welt (nur Faelle mit Gutscheinen der neuen Form). */
  setup?: Record<string, unknown>;
  /** Groesste Einloesung des Gutscheins an voucherIndex, die der Server annimmt. */
  redeemMax?: { voucherIndex: number; maxCents: number };
}

const datei = fileURLToPath(new URL('../../fixtures/v3/zahlbetrag-faelle.json', import.meta.url));
const FAELLE = (JSON.parse(readFileSync(datei, 'utf8')) as { cases: Fall[] }).cases;
const ANGENOMMEN = FAELLE.filter((f) => !istAbgelehnt(f.expected));
const ABGELEHNT = FAELLE.filter((f) => istAbgelehnt(f.expected));
/** Nur fuer angenommene Faelle: das Ergebnis mit Zahlbetrag. */
const erwartet = (f: Fall) => {
  if (istAbgelehnt(f.expected)) throw new Error(`${f.name}: abgelehnt`);
  return f.expected;
};

/** Positionen/Gutscheine der Datei in die Modelle, die ein Aufrufer an sellReceipt gibt. */
const positionen = (roh: Array<Record<string, unknown>>): ReceiptItem[] => roh.map((p) => fromReceiptItemPayload(vonServerForm(p)));
/** Pfand-/Leergutzeilen stehen im Vertrag in der Form des Servers (`pfand`, `pfand_rueckgabe`, `pfandArt`); /v3 nennt sie deposit. */
function vonServerForm(p: Record<string, unknown>): Record<string, unknown> {
  if (p['kind'] !== 'pfand' && p['kind'] !== 'pfand_rueckgabe') return p;
  return {
    ...p,
    kind: p['kind'] === 'pfand' ? 'deposit' : 'deposit_return',
    depositTypeId: p['pfandartId'],
    depositKind: p['pfandArt'] === 'einweg' ? 'single_use' : 'reusable',
  };
}
const gutscheine = (roh: Array<Record<string, unknown>>): Voucher[] => roh.map((v) => fromVoucherPayload(v as unknown as VoucherPayload));
/** Optionen eines Falls: Trinkgeld (tip bzw. payments[].tipCents) und, bei Gutscheinen der neuen Form, die Welt der Kasse (setup). */
const optionen = (fall: Fall): ReceiptDueOptions => optionenDesFalls(fall.input, fall.setup);

/**
 * Jeder Fall des Vertrags, namentlich. Ein neuer Fall im Backend macht diesen Test rot, bis er hier
 * eingetragen ist: kein Fall des Servers wird still mitgenommen oder uebersprungen.
 */
const BEKANNTE_FAELLE = [
  'sale_single_rate', 'sale_mixed_rates', 'sale_rate_4_9', 'sale_rate_19_and_0', 'sale_float_rounding', 'sale_decimal_quantity',
  'sale_v2_item_form', 'training_sale', 'promo_proportional', 'promo_remainder_cent', 'promo_exceeds_total', 'value_voucher_sell',
  'value_voucher_redeem_partial', 'tip_staff', 'tip_staff_received_immediately', 'tip_staff_with_promo', 'tip_owner_with_promo',
  'cancellation_negative', 'cancellation_value_voucher_sell', 'zero_receipt', 'single_purpose_voucher_sell', 'single_purpose_voucher_redeem',
  'service_voucher_sell', 'service_voucher_redeem', 'promotion_voucher_redeem',
  'tip_staff_value_voucher_capped', 'tip_owner_value_voucher_capped', 'tip_owner_value_voucher_over_tip', 'tip_payment_tipcents_value_voucher',
  'tip_promo_and_value_voucher', 'tip_value_voucher_boundary_accepted', 'tip_value_voucher_boundary_rejected', 'tip_single_purpose_voucher_goods_only',
  'tip_owner_promo_and_value_voucher', 'tip_owner_promo_and_value_voucher_over_tip', 'tip_owner_promotion_voucher', 'tip_promotion_and_value_voucher_rejected',
  'pfand_einweg', 'pfand_mehrweg_promo', 'leergut_rein', 'leergut_misch',
];

test('Zahlbetrag-Faelle: die Datei deckt alle Arten ab (sonst prueft der Zwilling zu wenig)', () => {
  const namen = FAELLE.map((f) => f.name);
  assert.ok(FAELLE.length >= 20, `nur ${FAELLE.length} Faelle`);
  for (const muster of [/^promo_/, /^value_voucher_/, /^tip_staff/, /^tip_owner/, /^cancellation_/, /float/, /decimal/, /^zero/]) {
    assert.ok(namen.some((n) => muster.test(n)), `kein Fall zu ${muster}`);
  }
});

test('Zahlbetrag-Faelle: genau die bekannten Faelle, keiner unbekannt, keiner fehlt', () => {
  assert.deepEqual([...FAELLE.map((f) => f.name)].sort(), [...BEKANNTE_FAELLE].sort());
  // Jeder Fall ist entweder angenommen (Zahlbetrag) oder abgelehnt (Code) - keiner faellt durch.
  assert.equal(ANGENOMMEN.length + ABGELEHNT.length, FAELLE.length);
  for (const f of ABGELEHNT) assert.deepEqual(Object.keys(f.expected), ['errorCode'], f.name);
});

for (const fall of ANGENOMMEN) {
  test(`receiptDueBreakdown: ${fall.name} stimmt exakt (${fall.verifiedBy})`, () => {
    const ergebnis = receiptDueBreakdown(
      positionen(fall.input.items),
      gutscheine(fall.input.vouchers),
      fall.input.receiptType,
      optionen(fall),
    );
    const { payout: _auszahlung, ...ohneAuszahlung } = ergebnis;
    assert.deepEqual(ohneAuszahlung, fall.expected);
    assert.equal(
      receiptDueCents(positionen(fall.input.items), gutscheine(fall.input.vouchers), fall.input.receiptType, optionen(fall)),
      erwartet(fall).dueCents,
    );
  });
}

for (const fall of ABGELEHNT) {
  test(`receiptDueCents: ${fall.name} weist ab wie der Server (${fall.verifiedBy})`, () => {
    const { errorCode } = fall.expected as { errorCode: string };
    assert.throws(
      () => receiptDueCents(positionen(fall.input.items), gutscheine(fall.input.vouchers), fall.input.receiptType, optionen(fall)),
      (e: unknown) => {
        assert.ok(e instanceof ReceiptDueError, String(e));
        assert.equal(e.reason, 'invalid_voucher');
        assert.equal(e.voucherErrorCode, errorCode);
        return true;
      },
    );
  });
}

const MIT_HOECHSTBETRAG = FAELLE.filter((f) => f.redeemMax != null);

test('Zahlbetrag-Faelle: die Faelle mit redeemMax sind da (sonst verschwaenden ihre Tests still)', () => {
  assert.ok(MIT_HOECHSTBETRAG.length >= 6, `nur ${MIT_HOECHSTBETRAG.length} Faelle mit redeemMax`);
});

for (const fall of MIT_HOECHSTBETRAG) {
  test(`voucherRedeemMaxCents: ${fall.name} belegt genau die groesste Einloesung vor, die der Server annimmt`, () => {
    const { voucherIndex, maxCents } = fall.redeemMax!;
    const vouchers = gutscheine(fall.input.vouchers);
    const o = optionen(fall);
    const code = String(fall.input.vouchers[voucherIndex]!['code']);
    const info = (o.voucherInfo ?? []).find((i) => VoucherCode.normalize(i.code) === VoucherCode.normalize(code));
    assert.ok(info, `${fall.name}: keine Pruefung zum Code`);
    assert.equal(voucherIndex, vouchers.length - 1, 'nach dem Gutschein kommt keiner');
    assert.equal(voucherRedeemMaxCents(positionen(fall.input.items), info.check, { vouchers: vouchers.slice(0, voucherIndex), options: o }), maxCents);
  });
}

test('Trinkgeld als fertige Position (so steht es im Beleg und im Storno) ergibt denselben Betrag wie der Parameter tip', () => {
  const mitPositionen = FAELLE.filter((f) => f.serverItems != null);
  assert.ok(mitPositionen.length >= 3);
  for (const fall of mitPositionen) {
    const alle = [...positionen(fall.input.items), ...positionen(fall.serverItems!)];
    assert.equal(receiptDueCents(alle, gutscheine(fall.input.vouchers), fall.input.receiptType, optionenAusSetup(fall.setup)), erwartet(fall).dueCents, fall.name);
  }
});

test('Trinkgeld als Zahl bei Personal-Anmeldung', () => {
  const fall = FAELLE.find((f) => f.name === 'tip_staff')!;
  assert.equal(receiptDueCents(positionen(fall.input.items), [], 'standard', { tip: 160, tipRecipient: 'staff' }), erwartet(fall).dueCents);
});

test('Inhaber-Trinkgeld ist Umsatz und wird rabattiert, Personal-Trinkgeld nie', () => {
  // Rabatt groesser als die Ware: beim Personal bleibt das Trinkgeld voll,
  // beim Inhaber verschwindet es im Rabatt (Deckel = Ware + Inhaber-Trinkgeld).
  const ware = [{ name: 'Semmel', quantity: 1, priceCents: 100, vat: VatRate.vat10 }];
  const rabatt: Voucher[] = [{ action: 'redeem', type: 'promo', valueCents: 500, code: 'R' }];
  assert.equal(receiptDueCents(ware, rabatt, 'standard', { tip: 50, tipRecipient: 'staff' }), 50);
  assert.equal(receiptDueCents(ware, rabatt, 'standard', { tip: 50, tipRecipient: 'owner' }), 0);
  assert.equal(receiptDueCents(ware, rabatt, 'standard', { tip: { cents: 50, recipients: [{ cents: 50, owner: true }] } }), 0);
});

test('Ergebnis ist immer ein ganzer Cent-Betrag, die Eingaben bleiben unveraendert', () => {
  for (const fall of ANGENOMMEN) {
    const items = positionen(fall.input.items);
    const vouchers = gutscheine(fall.input.vouchers);
    const vorher = JSON.stringify([items, vouchers]);
    const e = receiptDueBreakdown(items, vouchers, fall.input.receiptType, optionen(fall));
    for (const wert of [e.dueCents, e.counterDeltaCents, e.valueVoucherFlowCents, ...Object.values(e.bucketsCents ?? {})]) {
      assert.ok(Number.isSafeInteger(wert), `${fall.name}: ${wert}`);
    }
    assert.equal(JSON.stringify([items, vouchers]), vorher, `${fall.name}: Eingabe veraendert`);
  }
});

test('Kein Gleitkomma-Fehler: 3 x 0,10 + 7 x 0,70 ergibt 5,20, nicht 5,19', () => {
  const items = [
    { name: 'A', quantity: 3, priceCents: 10, vat: VatRate.vat20 },
    { name: 'B', quantity: 7, priceCents: 70, vat: VatRate.vat10 },
  ];
  assert.equal(receiptDueCents(items, [], 'standard'), 520);
});

test('Belegtyp als Enum-Eintrag wie als Text; Null- und Startbeleg sind 0', () => {
  const items = [{ name: 'A', quantity: 2, priceCents: 320, vat: VatRate.vat20 }];
  assert.equal(receiptDueCents(items, [], wurzel.ReceiptType.standard), 640);
  assert.equal(receiptDueCents([], [], 'start'), 0);
  assert.equal(receiptDueCents([], [], wurzel.ReceiptType.zero), 0);
});

test('Unbrauchbare Eingaben werfen ReceiptDueError mit festem Code statt still falsch zu rechnen', () => {
  const gut = { name: 'A', quantity: 1, priceCents: 100, vat: VatRate.vat20 };
  const wirft = (f: () => unknown, reason: string, text?: RegExp) => assert.throws(f, (e: unknown) => {
    assert.ok(e instanceof ReceiptDueError, String(e));
    assert.ok(!(e instanceof RangeError), 'kein RangeError mehr');
    assert.equal(e.code, 'receipt_due_unavailable');
    assert.equal(e.reason, reason);
    assert.equal(e.outcome, 'rejected');
    assert.equal(isOutcomeUnknown(e), false);
    assert.ok(isReceiptDueError(e));
    if (text) assert.match(e.message, text);
    return true;
  });
  wirft(() => receiptDueCents([{ ...gut, priceCents: 1.5 }], [], 'standard'), 'invalid_item');
  wirft(() => receiptDueCents([{ ...gut, quantity: Number.NaN }], [], 'standard'), 'invalid_item');
  wirft(() => receiptDueCents([gut], [{ action: 'redeem', type: 'value', valueCents: 0.5 }], 'standard'), 'invalid_voucher');
  wirft(() => receiptDueCents([gut], [], 'rechnung'), 'unknown_receipt_type');
  wirft(() => receiptDueCents([gut], [], 'zero', { tip: 100, tipRecipient: 'staff' }), 'tip_not_allowed');
  // Trinkgeld ohne Ware hat keine Basis (Backend: FEHLER_KEINE_WARE), fuer Inhaber wie Personal.
  wirft(() => receiptDueCents([], [], 'standard', { tip: 100, tipRecipient: 'owner' }), 'tip_without_goods');
  wirft(() => receiptDueCents([], [], 'standard', { tip: 100, tipRecipient: 'staff' }), 'tip_without_goods');
  // Wer das Trinkgeld bekommt, entscheidet der Server am angemeldeten Benutzer: ohne Angabe kein Raten.
  wirft(() => receiptDueCents([gut], [], 'standard', { tip: 100 }), 'tip_recipient_missing', /tipRecipient/);
  wirft(() => receiptDueCents([gut], [], 'standard', { payments: [{ method: 'cash', tipCents: 10 }] }), 'tip_recipient_missing', /tipRecipient/);
  // tip und payments[].tipCents zugleich weist der Server ab (tip_conflict).
  wirft(() => receiptDueCents([gut], [], 'standard', { tip: 10, tipRecipient: 'staff', payments: [{ method: 'cash', tipCents: 10 }] }), 'tip_conflict', /tip_conflict/);
});

// --- Nicht rechenbare Faelle (fixtures/receipt-due-errors.json, auch fuer Dart) ------

interface FehlerFall {
  name: string;
  input: {
    receiptType: string;
    items: Array<{ name: string; quantity: number; priceCents: number; vatRate?: number }>;
    vouchers: Array<{ action: string; type: string; valueCents: number }>;
    tip?: ReceiptDueOptions['tip'];
    payments?: ReceiptDueOptions['payments'];
    tipRecipient?: ReceiptDueOptions['tipRecipient'];
  };
  expected: { reason: string };
}
const fehlerDatei = JSON.parse(readFileSync(fileURLToPath(new URL('../../fixtures/receipt-due-errors.json', import.meta.url)), 'utf8')) as {
  version: number; code: string; reasons: string[]; cases: FehlerFall[];
};

test('Fehlerfaelle: jeder wirft ReceiptDueError mit seinem reason, jeder reason hat einen Fall', () => {
  assert.equal(fehlerDatei.code, 'receipt_due_unavailable');
  assert.deepEqual(fehlerDatei.reasons, [...RECEIPT_DUE_ERROR_REASONS]);
  for (const f of fehlerDatei.cases) {
    const items = f.input.items.map((p) => ({ name: p.name, quantity: p.quantity, priceCents: p.priceCents, vat: p.vatRate as number }));
    assert.throws(
      () => receiptDueCents(items, f.input.vouchers, f.input.receiptType, { tip: f.input.tip, payments: f.input.payments, tipRecipient: f.input.tipRecipient }),
      (e: unknown) => e instanceof ReceiptDueError && e.code === fehlerDatei.code && e.reason === f.expected.reason,
      f.name,
    );
  }
  const gedeckt = new Set(fehlerDatei.cases.map((f) => f.expected.reason));
  assert.deepEqual(RECEIPT_DUE_ERROR_REASONS.filter((r) => !gedeckt.has(r)), []);
  // Trinkgeld ohne Ware ist der Fall, an dem die Kasse haengt: mehrere Wege dorthin.
  assert.ok(fehlerDatei.cases.filter((f) => f.expected.reason === 'tip_without_goods').length >= 3);
});

test('Paketwurzel und ./receipt exportieren den Zwilling', async () => {
  assert.equal(wurzel.receiptDueCents, receiptDueCents);
  assert.equal(wurzel.receiptDueBreakdown, receiptDueBreakdown);
  const beleg = await import('../src/receipt/index.js');
  assert.equal(beleg.receiptDueCents, receiptDueCents);
});

// --- Generierte Faelle (echter Backend-Code, scripts/v3-zahlbetrag-generieren.mjs) --------

interface GenFall {
  name: string;
  input: {
    receiptType: string;
    items: Array<{ name: string; quantity: number; priceCents: number; vatRate: number; kind?: 'tip'; owner?: boolean }>;
    vouchers: Array<{ action: string; type: string; valueCents: number }>;
    tip?: ReceiptDueOptions['tip'];
    payments?: ReceiptDueOptions['payments'];
    tipRecipient?: ReceiptDueOptions['tipRecipient'];
  };
  expected: Fall['expected'] | { error: string };
}
const generiert = JSON.parse(readFileSync(fileURLToPath(new URL('../../fixtures/receipt-due-generated.json', import.meta.url)), 'utf8')) as { cases: GenFall[] };

function genRechnen(f: GenFall) {
  const items: ReceiptItem[] = f.input.items.map((p) => ({
    name: p.name, quantity: p.quantity, priceCents: p.priceCents, vat: p.vatRate,
    ...(p.kind === 'tip' ? { kind: 'tip' as const, recipient: p.owner ? { registerUserId: 'ru', name: 'I', owner: true } : null } : {}),
  }));
  return receiptDueBreakdown(items, f.input.vouchers, f.input.receiptType, { tip: f.input.tip, payments: f.input.payments, tipRecipient: f.input.tipRecipient });
}

test('Generierte Faelle: mindestens 1000, mit Bruchmengen, Gutscheinen, Trinkgeld und tipCents', () => {
  const c = generiert.cases;
  assert.ok(c.length >= 1000, `nur ${c.length}`);
  assert.ok(c.filter((f) => f.input.items.some((p) => !Number.isInteger(p.quantity))).length >= 300);
  assert.ok(c.some((f) => f.input.vouchers.some((v) => v.type === 'promo')));
  assert.ok(c.some((f) => f.input.vouchers.some((v) => v.type === 'value')));
  assert.ok(c.some((f) => f.input.tipRecipient === 'owner' && f.input.tip != null));
  assert.ok(c.some((f) => f.input.tipRecipient === 'staff' && f.input.tip != null));
  assert.ok(c.some((f) => f.input.payments?.some((z) => z.tipCents != null)));
  assert.ok(c.some((f) => f.input.receiptType === 'cancellation' && f.input.items.some((p) => p.kind === 'tip')));
});

test('Generierte Faelle: jeder stimmt exakt mit dem Backend ueberein', () => {
  const abweichend: string[] = [];
  for (const f of generiert.cases) {
    if ('error' in f.expected) {
      // Der Backend-Satz „mindestens eine Position mit Betrag“ ist tip_without_goods.
      const reason = /mindestens eine Position mit Betrag/.test(f.expected.error) ? 'tip_without_goods' : undefined;
      if (!(() => { try { genRechnen(f); return false; } catch (e) { return e instanceof ReceiptDueError && (reason === undefined || e.reason === reason); } })()) {
        abweichend.push(`${f.name}: ReceiptDueError ${reason ?? ''} erwartet`);
      }
      continue;
    }
    let ist: unknown;
    try {
      ist = genRechnen(f);
    } catch (e) {
      ist = String(e);
    }
    try {
      assert.deepEqual(ist, f.expected);
    } catch {
      abweichend.push(`${f.name}: ${JSON.stringify(ist)} statt ${JSON.stringify(f.expected)}`);
    }
  }
  assert.deepEqual(abweichend.slice(0, 5), [], `${abweichend.length} Abweichungen`);
});

test('Review-Faelle: 0,5 x 29 ct ist 15, der Mischfall ist 465, die Inhaber-Aufteilung 48/96', () => {
  const nach = (name: string) => genRechnen(generiert.cases.find((f) => f.name === name)!);
  assert.equal(nach('half_cent_single').dueCents, 15);
  assert.equal(nach('half_cent_promo_value_staff_tip').dueCents, 465);
  assert.deepEqual([nach('half_cent_owner_split').bucketsCents?.amountRateStandard, nach('half_cent_owner_split').bucketsCents?.amountRateReduced1], [48, 96]);
  assert.equal(nach('owner_login_promo_exceeds').dueCents, 0);
});

test('halbe Cent gehen weg von der Null: ein Vollstorno hebt seinen Verkauf auf den Cent auf', () => {
  // 1,5 x 1,45 = 2,175 ist in Gleitkomma 2,17499... und zaehlt trotzdem als halber Cent.
  for (const [quantity, priceCents, cents] of [[0.5, 29, 15], [0.5, 35, 18], [1.5, 145, 218]] as const) {
    const zeile = (menge: number) => [{ name: 'A', quantity: menge, priceCents, vat: VatRate.vat20 }];
    assert.equal(receiptDueCents(zeile(quantity), [], 'standard'), cents);
    assert.equal(receiptDueCents(zeile(-quantity), [], 'cancellation'), -cents);
  }
});
