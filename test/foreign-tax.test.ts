import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { VatRate } from '../src/enums/index.js';
import { fromReceiptItemPayload, fromReceiptPayload, isForeignTaxItem, RECEIPT_NOTICE_CODES, toReceiptPayload, type Receipt, type ReceiptCompany, type ReceiptItem } from '../src/models/index.js';
import { createTransport, type FetchLike } from '../src/client/transport.js';
import { apiKeyAuth } from '../src/client/auth.js';
import { listReceipts } from '../src/client/list-receipts.js';
import { sellReceiptWithCompany } from '../src/client/receipts.js';
import { createStripeLink } from '../src/payments/stripe.js';
import { centsJeSatz, rabattwirkung, steuerSchluessel } from '../src/models/rabattgutschein.js';
import { toReceiptItemPayload } from '../src/models/receipt-item.js';
import { fromStoredReceipt } from '../src/stored/index.js';
import { buildReceiptLayout, foreignTaxNotices, receiptIsSmallBusinessConsistent, SMALL_BUSINESS_NOTICE, type LayoutLine } from '../src/receipt/index.js';

interface Zeile { country: string; rateBp: number; exemption: string | null; grossCents: number }
interface Fall { name: string; items: unknown[]; vouchers: unknown[]; steuerAusland: unknown; zeroCents: number; rows: Zeile[] }
const wurzel = new URL('../../fixtures/', import.meta.url);
const { cases } = JSON.parse(readFileSync(new URL('stored/foreign-tax-cases.json', wurzel), 'utf8')) as { cases: Fall[] };

const FIRMA: ReceiptCompany = {
  companyName: 'Reisebus Muster', street: 'Bahnhofplatz 1', zip: '6020', city: 'Innsbruck', phone: '', vatId: 'ATU12345675', taxNumber: '',
  isSmallBusiness: false, thanksMessage: [], showKreiseckLogo: false,
} as unknown as ReceiptCompany;
const ROH = {
  receiptId: 'K1-ID-1', cashregisterId: 'K1', timeStamp: '2027-01-02T10:00:00', items: [], vouchers: [], paymentMethod: 'cash', receiptType: 'standard',
  turnoverCounterAES256ICM: 'U', signaturePreviousReceipt: 'V', certificateSerialNumber: 'Z', sig: 'a.b.c', qr: 'QR', fullReceiptId: 'F',
  creditCardProvider: null, cardPaymentId: null, cardPaymentData: null, customerDetails: '', legalMessage: '', signatureSuccess: true, customProjectId: null,
};
const beleg = (mehr: Record<string, unknown>): Receipt => fromReceiptPayload({ ...ROH, ...mehr } as never);
const fahrt = (cents: number, vatRate: number, vatCountry?: string, vatExemption?: string): Record<string, unknown> =>
  ({ name: 'Anteil', quantity: 1, unitPriceCents: cents, vatRate, kind: 'passenger_transport', ...(vatCountry ? { vatCountry } : {}), ...(vatExemption ? { vatExemption } : {}) });
const DE = [{ country: 'DE', method: 'registered', number: '181/815/08155' }];
const texte = (r: Receipt, firma: ReceiptCompany = FIRMA): string[] => buildReceiptLayout(r, firma).lines.flatMap((z: LayoutLine) => (z.kind === 'text' ? [z.text] : []));
const tabelle = (r: Receipt): string[][] => buildReceiptLayout(r, FIRMA).lines.flatMap((z: LayoutLine) => (z.kind === 'columns' && z.columns.length === 4 ? [z.columns.map((c) => c.text)] : []));

for (const fall of cases) {
  test(`Prueffall: ${fall.name}`, () => {
    // Die Faelle stehen in der Form des Servers; `./stored` uebersetzt sie wie der Rand.
    const r = fromStoredReceipt({ ...ROH, items: fall.items, vouchers: fall.vouchers, ...(fall.steuerAusland ? { steuerAusland: fall.steuerAusland } : {}) });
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
  const falsch = beleg({ items: [fahrt(100, 19, 'DE')], foreignTax: [{ country: 'CH', method: 'registered' }] });
  assert.equal(isForeignTaxItem(falsch.items[0]!), false);
  const mit = beleg({ items: [fahrt(100, 7, 'DE'), fahrt(100, 0, 'IT', 'international_transport')], foreignTax: [{ country: 'IT', method: 'neu' }, ...DE, { country: 'AT', method: 'oss' }, { country: 'xx' }, null] });
  assert.deepEqual(mit.foreignTax, [{ country: 'DE', method: 'registered', number: '181/815/08155' }, { country: 'IT', method: 'unknown' }]);
  assert.deepEqual(mit.items.map(steuerSchluessel), ['DE_700', 'IT_0_international_transport']);
});

test('Rundreise: gelesen und geschrieben dieselben Felder; ohne Auslandszeile kein Feld', () => {
  const nutzlast = toReceiptPayload(beleg({ items: [fahrt(100, 7, 'DE'), fahrt(100, 10)], foreignTax: DE }));
  assert.deepEqual(nutzlast.foreignTax, DE);
  assert.deepEqual(nutzlast.items.map((i) => [i.vatRate, i.kind, i.vatCountry]), [[7, 'passenger_transport', 'DE'], [10, 'passenger_transport', undefined]]);
  assert.equal('foreignTax' in toReceiptPayload(beleg({ items: [fahrt(100, 10)] })), false);
});

test('Senden: Land, Satz und Befreiung gehen hinaus, wie sie angegeben sind; Oesterreich bleibt, wie es war', () => {
  const zeile: ReceiptItem = { name: 'Anteil', quantity: 1, vat: VatRate.vat19, priceCents: 100, kind: 'passenger_transport', vatCountry: 'DE' };
  assert.deepEqual(toReceiptItemPayload(zeile), { name: 'Anteil', quantity: 1, unitPriceCents: 100, vatRate: 19, kind: 'passenger_transport', vatCountry: 'DE' });
  // Saetze, die es in Oesterreich nicht gibt, gehen als Zahl.
  assert.equal(toReceiptItemPayload({ ...zeile, vat: 8.1, vatCountry: 'CH' }).vatRate, 8.1);
  const frei = toReceiptItemPayload({ ...zeile, vat: 0, vatCountry: 'IT', vatExemption: 'international_transport' });
  assert.deepEqual([frei.vatRate, frei.vatCountry, frei.vatExemption], [0, 'IT', 'international_transport']);
  const { vatCountry: _land, kind: _art, ...inland } = zeile;
  assert.deepEqual(toReceiptItemPayload(inland), { name: 'Anteil', quantity: 1, unitPriceCents: 100, vatRate: 19 });
});

test('Hinweise: Weg nur bei Steuer, Nummer immer bei Registrierung, unbekanntes Land mit Kennzeichen', () => {
  const nur = (items: unknown[], foreignTax: unknown): string[] => foreignTaxNotices(beleg({ items, foreignTax }));
  assert.deepEqual(nur([fahrt(100, 10)], undefined), []);
  assert.deepEqual(nur([fahrt(100, 0, 'CH', 'international_transport')], [{ country: 'CH', method: 'registered', number: 'CHE-123.456.788' }]), [
    'Streckenanteil Schweiz: in Österreich nicht steuerbar (§ 3a Abs. 10 UStG 1994).',
    'Steuernummer Schweiz: CHE-123.456.788',
    'In der Schweiz steuerbefreit: internationaler Busverkehr (Art. 43 Abs. 1 MWSTV).',
  ]);
  assert.deepEqual(nur([fahrt(100, 25, 'HR')], [{ country: 'HR', method: 'registered', number: 'HR1' }]), [
    'Streckenanteil HR: in Österreich nicht steuerbar (§ 3a Abs. 10 UStG 1994).', 'Steuernummer HR: HR1',
  ]);
});

test('Trinkgeld des Personals ist in keinem Land Umsatz: „0%“ ohne Land, das des Inhabers folgt der Fahrt', () => {
  const trinkgeld = (cents: number, vatRate: number, mehr: Record<string, unknown> = {}): Record<string, unknown> =>
    ({ name: 'Trinkgeld', quantity: 1, unitPriceCents: cents, vatRate, kind: 'tip', paymentMethod: 'cash', recipient: null, ...mehr });
  const saetze = (items: unknown[]): string[] => tabelle(beleg({ items, foreignTax: DE })).map((z) => z[0]!).slice(1);
  const zeile = (items: unknown[]): string[] => buildReceiptLayout(beleg({ items, foreignTax: DE }), FIRMA).lines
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
  assert.deepEqual(zeile([fahrt(11900, 19, 'DE'), trinkgeld(119, 19, { ...inhaber, vatCountry: 'DE' })]), ['DE 19%']);
  assert.deepEqual(zeile([fahrt(11900, 19, 'DE'), fahrt(1000, 0), trinkgeld(100, 0, inhaber)]), ['AT 0%']);
});

test('Kleinunternehmer: der Hinweis gilt den oesterreichischen Zeilen', () => {
  const klein = { ...FIRMA, isSmallBusiness: true };
  const nurAusland = beleg({ items: [fahrt(100, 19, 'DE')], foreignTax: DE });
  const gemischt = beleg({ items: [fahrt(100, 19, 'DE'), fahrt(100, 0)], foreignTax: DE });
  assert.equal(texte(nurAusland, klein).includes(SMALL_BUSINESS_NOTICE), false);
  assert.equal(texte(gemischt, klein).includes(SMALL_BUSINESS_NOTICE), true);
  assert.equal(receiptIsSmallBusinessConsistent(gemischt), true);
  assert.equal(receiptIsSmallBusinessConsistent(beleg({ items: [fahrt(100, 19)] })), false);
  // Nacherfasst mit deutscher Steuer: der Beleg ist fuer die USt ein Duplikat, auch beim Kleinunternehmer.
  const handbeleg = { type: 'single', reason: 'power_outage', number: '12', date: '2027-01-02' };
  assert.equal(texte({ ...nurAusland, manualReceipt: handbeleg as never }, klein).includes('USt: Duplikat des Handbelegs'), true);
  assert.equal(texte({ ...beleg({ items: [fahrt(100, 0)] }), manualReceipt: handbeleg as never }, klein).includes('USt: Duplikat des Handbelegs'), false);
});

test('Gespeicherter Beleg: derselbe Beleg wie aus der Antwort von /v3, jeder Weg uebersetzt', () => {
  const innen = fromStoredReceipt({
    ...ROH, items: [{ name: 'Anteil', quantity: 1, unitPriceCents: 100, vatRate: 19, kind: 'passenger_transport', steuerLand: 'DE' }, { name: 'Anteil', quantity: 1, unitPriceCents: 50, vatRate: 0, kind: 'passenger_transport', steuerLand: 'IT', befreiung: 'international_transport' }],
    steuerAusland: { SI: { weg: 'kleinunternehmer' }, IT: { weg: 'befreit' }, DE: { weg: 'registriert', nummer: '181/815/08155' }, CZ: { weg: 'oss' }, CH: { weg: 'neu' } },
  });
  assert.deepEqual(innen.foreignTax, [{ country: 'CH', method: 'unknown' }, { country: 'CZ', method: 'oss' }, ...DE, { country: 'IT', method: 'exempt' }, { country: 'SI', method: 'small_business' }]);
  assert.deepEqual(innen, beleg({ items: [fahrt(100, 19, 'DE'), fahrt(50, 0, 'IT', 'international_transport')], foreignTax: innen.foreignTax }));
});

// --- Aufrufe: Verkauf, Liste, Parken, Zahlungslink -----------------------------------------------------------------------
type Json = Record<string, any>;
const VERKAUF = (JSON.parse(readFileSync(new URL('v3/antworten/belege.json', wurzel), 'utf8')) as { cases: Json[] }).cases.find((f) => f.name === 'sale_with_foreign_tax')!;
function server(data: unknown): { rufen: ReturnType<typeof createTransport>; gesendet: Json[] } {
  const gesendet: Json[] = [];
  const fetch: FetchLike = async (_url, init) => {
    gesendet.push((JSON.parse(init.body!) as { params: Json }).params);
    const koepfe: Record<string, string> = { 'content-type': 'application/json', 'kasseneck-api-version': 'v3' };
    return { ok: true, status: 200, headers: { get: (n: string) => koepfe[n.toLowerCase()] ?? null }, text: async () => JSON.stringify({ status: 'success', data }) } as never;
  };
  return { rufen: createTransport({ auth: apiKeyAuth({ apiKey: 'kr_test_x', cashregisterToken: 't' }), fetch }), gesendet };
}

test('createReceipt: Land und Befreiung stehen in der Anfrage, Hinweise und Block in der Antwort', async () => {
  const { rufen, gesendet } = server(VERKAUF.response.data);
  const items = (VERKAUF.params.items as Json[]).map(({ vatRate, unitPriceCents, ...rest }) => ({ ...rest, vat: vatRate, priceCents: unitPriceCents })) as unknown as ReceiptItem[];
  const r = await sellReceiptWithCompany(rufen, { items, payments: VERKAUF.params.payments });
  assert.deepEqual(gesendet[0]!.items, VERKAUF.params.items);
  assert.ok((gesendet[0]!.items as Json[]).some((i) => i.vatCountry));
  assert.deepEqual(r.notices, VERKAUF.response.data.notices);
  assert.ok(RECEIPT_NOTICE_CODES.includes(r.notices![0]!.code as never));
  assert.deepEqual(r.receipt.foreignTax, VERKAUF.response.data.receipt.foreignTax);
  // Ohne brauchbaren Hinweis fehlt das Feld; eine kaputte Liste kostet nie den Beleg.
  for (const notices of [undefined, [], 'x', [null, { code: 5 }]]) {
    assert.equal('notices' in await sellReceiptWithCompany(server({ ...VERKAUF.response.data, notices }).rufen, { items, payments: VERKAUF.params.payments }), false);
  }
});

test('listReceipts: Umsatz je Land in der Tagessumme, Block an der Zeile', async () => {
  const zeile = { receiptId: 'K1-ID-1', receiptType: 'standard', timeStamp: '2027-01-02T10:00:00', totalCents: 100, grossByRateCents: { zero: 100 }, cancellationStatus: 'none' };
  const daySummary = {
    date: '2027-01-02', receiptCount: 2, revenueCents: 300, revenueByRate: [{ rateBp: 1000, grossCents: 100 }],
    foreignRevenue: [{ country: 'DE', method: 'registered', rateBp: 1900, grossCents: 150 }, { country: 'IT', method: 'neu', rateBp: 0, vatExemption: 'international_transport', grossCents: 50 }],
  };
  const seite = await listReceipts(server({ receipts: [{ ...zeile, foreignTax: DE }, zeile], hasMore: false, nextCursor: null, daySummary }).rufen, { date: '2027-01-02' });
  assert.deepEqual(seite.daySummary, { ...daySummary, foreignRevenue: [daySummary.foreignRevenue[0], { ...daySummary.foreignRevenue[1], method: 'unknown' }] });
  assert.deepEqual(seite.receipts.map((r) => r.foreignTax), [DE, undefined]);
  assert.equal('foreignTax' in seite.receipts[1]!, false);
  const { foreignRevenue: _f, ...ohne } = daySummary;
  assert.deepEqual((await listReceipts(server({ receipts: [], hasMore: false, nextCursor: null, daySummary: ohne }).rufen, { date: '2027-01-02' })).daySummary, ohne);
});

test('Zahlungslink: eine Fahrt mit der Steuer eines anderen Landes geht nie hinaus', async () => {
  const { rufen, gesendet } = server({});
  const item: ReceiptItem = { name: 'Anteil', quantity: 1, vat: 19, priceCents: 100, kind: 'passenger_transport', vatCountry: 'DE' };
  await assert.rejects(createStripeLink(rufen, { items: [item], createReceiptAfterPayment: false, mode: 'payment' }), /anderen Landes/);
  assert.deepEqual(gesendet, []);
});

test('createReceipt: Saetze, die es in Oesterreich nicht gibt, gehen mit Land und Zahl hinaus', async () => {
  for (const [vat, vatCountry] of [[8.1, 'CH'], [22, 'IT'], [27, 'HU'], [9.5, 'SI'], [21, 'CZ'], [23, 'SK']] as const) {
    const { rufen, gesendet } = server(VERKAUF.response.data);
    const item = { name: 'Anteil', quantity: 1, vat, priceCents: 1000, kind: 'passenger_transport', vatCountry } as unknown as ReceiptItem;
    await sellReceiptWithCompany(rufen, { items: [item], payments: [{ method: 'cash', amountCents: 1000 }] } as never);
    const [zeile] = gesendet[0]!.items as Json[];
    assert.deepEqual([zeile!.vatRate, zeile!.vatCountry, zeile!.kind, zeile!.unitPriceCents], [vat, vatCountry, 'passenger_transport', 1000], `${vatCountry} ${vat}`);
  }
});
