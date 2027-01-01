import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { VatRate } from '../src/enums/index.js';
import { fromReceiptItemPayload, fromReceiptPayload, isForeignTaxItem, toReceiptPayload, type Receipt, type ReceiptCompany, type ReceiptItem } from '../src/models/index.js';
import { centsJeSatz, rabattwirkung, steuerSchluessel } from '../src/models/rabattgutschein.js';
import { toSendableItemPayload } from '../src/models/receipt-item.js';
import { buildReceiptLayout, foreignTaxNotices, receiptIsSmallBusinessConsistent, SMALL_BUSINESS_NOTICE, type LayoutLine } from '../src/receipt/index.js';

interface Zeile { country: string; rateBp: number; exemption: string | null; grossCents: number }
interface Fall { name: string; items: unknown[]; vouchers: unknown[]; steuerAusland: unknown; zeroCents: number; rows: Zeile[] }
const wurzel = new URL('../../fixtures/', import.meta.url);
const { cases } = JSON.parse(readFileSync(new URL('foreign-tax-cases.json', wurzel), 'utf8')) as { cases: Fall[] };

const FIRMA: ReceiptCompany = {
  companyName: 'Reisebus Muster', street: 'Bahnhofplatz 1', zip: '6020', city: 'Innsbruck', phone: '', uid: 'ATU12345678', taxnr: '',
  isSmallBusiness: false, thanksMessage: [], showKreiseckLogo: false,
} as unknown as ReceiptCompany;
const beleg = (mehr: Record<string, unknown>): Receipt => fromReceiptPayload({
  receiptId: 'K1-ID-1', cashregisterId: 'K1', timeStamp: '2027-01-02T10:00:00', items: [], vouchers: [], paymentMethod: 'cash', receiptType: 'standard',
  turnoverCounterAES256ICM: 'U', signaturePreviousReceipt: 'V', certificateSerialNumber: 'Z', sig: 'a.b.c', qr: 'QR', fullReceiptId: 'F',
  creditCardProvider: null, cardPaymentId: null, cardPaymentData: null, customerDetails: '', legalMessage: '', signatureSuccess: true, customProjectId: null, ...mehr,
} as never);
const fahrt = (cents: number, vatRate: number, steuerLand?: string, befreiung?: string): Record<string, unknown> =>
  ({ name: 'Anteil', quantity: 1, unitPriceCents: cents, vatRate, kind: 'passenger_transport', ...(steuerLand ? { steuerLand } : {}), ...(befreiung ? { befreiung } : {}) });
const DE = { DE: { weg: 'registriert', nummer: '181/815/08155' } };
const texte = (r: Receipt, firma: ReceiptCompany = FIRMA): string[] => buildReceiptLayout(r, firma).lines.flatMap((z: LayoutLine) => (z.kind === 'text' ? [z.text] : []));
const tabelle = (r: Receipt): string[][] => buildReceiptLayout(r, FIRMA).lines.flatMap((z: LayoutLine) => (z.kind === 'columns' && z.columns.length === 4 ? [z.columns.map((c) => c.text)] : []));

for (const fall of cases) {
  test(`Prueffall: ${fall.name}`, () => {
    const r = beleg({ items: fall.items, vouchers: fall.vouchers, steuerAusland: fall.steuerAusland });
    const rabatt = rabattwirkung(r.items, r.vouchers, false);
    const gruppen = [...centsJeSatz(r.items, r.vouchers)].map(([k, cents]) => [String(k), cents - (rabatt.jeSatz.get(k) ?? 0)]);
    const erwartet = fall.rows.map((z) => [z.country === 'AT' ? String(z.rateBp / 100) : [z.country, z.rateBp, ...(z.exemption ? [z.exemption] : [])].join('_'), z.grossCents]);
    assert.deepEqual(Object.fromEntries(gruppen), Object.fromEntries(erwartet));
    // Im Feld „Null“ liegen AT 0 % und alle Auslandszeilen.
    assert.equal(fall.rows.filter((z) => z.country !== 'AT' || z.rateBp === 0).reduce((s, z) => s + z.grossCents, 0), fall.zeroCents);
    const betraege = tabelle(r).slice(1).map((z) => z[3]).sort();
    assert.deepEqual(betraege, fall.rows.map((z) => (z.grossCents / 100).toFixed(2).replace('.', ',')).sort());
  });
}

test('Nur der Block am Beleg macht die Position zur Auslandszeile', () => {
  assert.equal(isForeignTaxItem(fromReceiptItemPayload(fahrt(100, 19, 'DE') as never)), false);
  const ohne = beleg({ items: [fahrt(100, 19, 'DE')] });
  assert.deepEqual([ohne.foreignTax, ohne.items[0]!.vatCountry, steuerSchluessel(ohne.items[0]!)], [undefined, undefined, 19]);
  const falsch = beleg({ items: [fahrt(100, 19, 'DE')], steuerAusland: { CH: { weg: 'registriert' } } });
  assert.equal(isForeignTaxItem(falsch.items[0]!), false);
  const mit = beleg({ items: [fahrt(100, 7, 'DE'), fahrt(100, 0, 'IT', 'international_transport')], steuerAusland: { IT: { weg: 'neu' }, ...DE, AT: { weg: 'oss' }, xx: {} } });
  assert.deepEqual(mit.foreignTax, [{ country: 'DE', method: 'registered', number: '181/815/08155' }, { country: 'IT', method: 'unknown' }]);
  assert.deepEqual(mit.items.map(steuerSchluessel), ['DE_700', 'IT_0_international_transport']);
});

test('Rundreise: gelesen und geschrieben dieselben Felder; ohne Auslandszeile kein Feld', () => {
  const nutzlast = toReceiptPayload(beleg({ items: [fahrt(100, 7, 'DE'), fahrt(100, 10)], steuerAusland: DE }));
  assert.deepEqual(nutzlast.steuerAusland, DE);
  assert.deepEqual(nutzlast.items.map((i) => [i.vatRate, i.kind, i.steuerLand]), [[7, 'passenger_transport', 'DE'], [10, 'passenger_transport', undefined]]);
  assert.equal('steuerAusland' in toReceiptPayload(beleg({ items: [fahrt(100, 10)] })), false);
});

test('Senden: eine Auslandszeile verlaesst das Paket nie', () => {
  const zeile: ReceiptItem = { name: 'Anteil', quantity: 1, vat: VatRate.vat19, priceCents: 100, kind: 'passenger_transport', vatCountry: 'DE' };
  assert.throws(() => toSendableItemPayload(zeile), /\/v3/);
  const { vatCountry: _land, ...inland } = zeile;
  assert.equal(toSendableItemPayload(inland).vatRate, 19);
});

test('Hinweise: Weg nur bei Steuer, Nummer immer bei Registrierung, unbekanntes Land mit Kennzeichen', () => {
  const nur = (items: unknown[], steuerAusland: unknown): string[] => foreignTaxNotices(beleg({ items, steuerAusland }));
  assert.deepEqual(nur([fahrt(100, 10)], undefined), []);
  assert.deepEqual(nur([fahrt(100, 0, 'CH', 'international_transport')], { CH: { weg: 'registriert', nummer: 'CHE-123.456.788' } }), [
    'Streckenanteil Schweiz: in Österreich nicht steuerbar (§ 3a Abs. 10 UStG 1994).',
    'Steuernummer Schweiz: CHE-123.456.788',
    'In der Schweiz steuerbefreit: internationaler Busverkehr (Art. 43 Abs. 1 MWSTV).',
  ]);
  assert.deepEqual(nur([fahrt(100, 25, 'HR')], { HR: { weg: 'registriert', nummer: 'HR1' } }), [
    'Streckenanteil HR: in Österreich nicht steuerbar (§ 3a Abs. 10 UStG 1994).', 'Steuernummer HR: HR1',
  ]);
});

test('Trinkgeld des Personals ist in keinem Land Umsatz: „0%“ ohne Land, das des Inhabers folgt der Fahrt', () => {
  const trinkgeld = (cents: number, vatRate: number, mehr: Record<string, unknown> = {}): Record<string, unknown> =>
    ({ name: 'Trinkgeld', quantity: 1, unitPriceCents: cents, vatRate, kind: 'tip', paymentMethod: 'cash', recipient: null, ...mehr });
  const saetze = (items: unknown[]): string[] => tabelle(beleg({ items, steuerAusland: DE })).map((z) => z[0]!).slice(1);
  const zeile = (items: unknown[]): string[] => buildReceiptLayout(beleg({ items, steuerAusland: DE }), FIRMA).lines
    .flatMap((z: LayoutLine) => (z.kind === 'columns' && z.columns[0]!.text === 'Trinkgeld' ? [z.columns[1]!.text] : []));
  const nurPersonal = [fahrt(11900, 19, 'DE'), fahrt(11000, 10), trinkgeld(500, 0)];
  assert.deepEqual(saetze(nurPersonal), ['DE 19%', 'AT 10%', '0%']);
  assert.deepEqual(zeile(nurPersonal), ['0%']);
  const mitName = [...nurPersonal.slice(0, 2), trinkgeld(500, 0, { recipient: { registerUserId: 'a', name: 'Anna' } })];
  assert.deepEqual(saetze(mitName), ['DE 19%', 'AT 10%', '0%']);
  // Daneben oesterreichischer Umsatz zu 0 %: eine Zeile, und sie nennt das Land, gleich in welcher Reihenfolge.
  assert.deepEqual(saetze([fahrt(11900, 19, 'DE'), trinkgeld(500, 0), fahrt(1000, 0)]), ['DE 19%', 'AT 0%']);
  assert.deepEqual(saetze([fahrt(11900, 19, 'DE'), fahrt(1000, 0), trinkgeld(500, 0)]), ['DE 19%', 'AT 0%']);
  const inhaber = { recipient: { registerUserId: 'i', name: 'Mirela', owner: true } };
  assert.deepEqual(zeile([fahrt(11900, 19, 'DE'), trinkgeld(119, 19, { ...inhaber, steuerLand: 'DE' })]), ['DE 19%']);
  assert.deepEqual(zeile([fahrt(11900, 19, 'DE'), fahrt(1000, 0), trinkgeld(100, 0, inhaber)]), ['AT 0%']);
});

test('Kleinunternehmer: der Hinweis gilt den oesterreichischen Zeilen', () => {
  const klein = { ...FIRMA, isSmallBusiness: true };
  const nurAusland = beleg({ items: [fahrt(100, 19, 'DE')], steuerAusland: DE });
  const gemischt = beleg({ items: [fahrt(100, 19, 'DE'), fahrt(100, 0)], steuerAusland: DE });
  assert.equal(texte(nurAusland, klein).includes(SMALL_BUSINESS_NOTICE), false);
  assert.equal(texte(gemischt, klein).includes(SMALL_BUSINESS_NOTICE), true);
  assert.equal(receiptIsSmallBusinessConsistent(gemischt), true);
  assert.equal(receiptIsSmallBusinessConsistent(beleg({ items: [fahrt(100, 19)] })), false);
  // Nacherfasst mit deutscher Steuer: der Beleg ist fuer die USt ein Duplikat, auch beim Kleinunternehmer.
  const handbeleg = { art: 'einzel', grund: 'strom', nummer: '12', datum: '2027-01-02' };
  assert.equal(texte({ ...nurAusland, handbeleg: handbeleg as never }, klein).includes('USt: Duplikat des Handbelegs'), true);
  assert.equal(texte({ ...beleg({ items: [fahrt(100, 0)] }), handbeleg: handbeleg as never }, klein).includes('USt: Duplikat des Handbelegs'), false);
});
