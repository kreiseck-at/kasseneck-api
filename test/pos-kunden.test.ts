import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  searchMyCustomers, saveMyCustomer, listMyCustomerNotes, addMyCustomerNote, deleteMyCustomerNote, lookupMyCustomerVatId,
  receiptCustomerLines, receiptCustomerHint, posCustomersEnabled, setMyPosSettings, mergePosSettings,
  CUSTOMER_TYPES, CUSTOMER_VAT_LOOKUP_STATUSES, RECEIPT_CUSTOMER_HINT_MESSAGES, CUSTOMER_NOTE_MAX, POS_BUSINESS_DEFAULTS, POS_BUSINESS_OPTIONAL_FIELDS,
  isPosError, POS_ERROR_CODES, messageText, posFieldErrors,
  type PosCustomer, type PosBusinessSettings,
} from '../src/pos/index.js';
import { createTransport, POS_BASE_URL, type FetchLike, type HttpRequestInit, type HttpResponseLike } from '../src/client/transport.js';
import { registerUserAuth } from '../src/client/auth.js';
import { isKasseneckValidationError, isOutcomeUnknown, KasseneckNetworkError } from '../src/client/errors.js';
import { isUnknownOutcomeCall } from '../src/client/aufrufe.js';

/*
 * Kunden an der Kasse am Kassenweg `/api/v3` gegen den Vertrags-Export (fixtures/v3/antworten/kasse.json), die Zeilen am
 * Beleg gegen die Prueffaelle des Servers (fixtures/customer-on-receipt-cases.json, byte-gleich aus dem Backend) und der
 * Hinweis ueber 400 Euro.
 */

type Json = Record<string, any>;
interface Fall { case: string; caller: string; params: Json; httpStatus: number; headers: Record<string, string>; response: Json }

const lies = (datei: string): Json => JSON.parse(readFileSync(fileURLToPath(new URL(`../../fixtures/${datei}`, import.meta.url)), 'utf8')) as Json;
const KASSE = lies('v3/antworten/kasse.json').endpoints as Record<string, { cases: Fall[] }>;
const ENDPUNKTE = ['searchMyCustomers', 'saveMyCustomer', 'listMyCustomerNotes', 'addMyCustomerNote', 'deleteMyCustomerNote', 'lookupMyCustomerVatId'] as const;
type Endpunkt = (typeof ENDPUNKTE)[number];

function antwortAus(f: Pick<Fall, 'httpStatus' | 'headers' | 'response'>): HttpResponseLike {
  const rumpf = JSON.stringify(f.response);
  const kopf: Record<string, string> = { 'content-type': 'application/json' };
  for (const [k, v] of Object.entries(f.headers)) kopf[k.toLowerCase()] = v;
  return {
    status: f.httpStatus,
    headers: { get: (name: string) => kopf[name.toLowerCase()] ?? null },
    text: async () => rumpf,
    arrayBuffer: async () => new TextEncoder().encode(rumpf).buffer as ArrayBuffer,
  };
}

const kassenweg = (holen: FetchLike) => createTransport({
  auth: registerUserAuth({ getIdToken: () => 'eyJ-ID', getSessionId: () => 'sess-1', cashregisterId: 'KASSE1' }),
  fetch: holen,
  timeoutMs: 50,
});

const fall = (endpunkt: Endpunkt, name: string): Fall => {
  const f = KASSE[endpunkt]!.cases.find((c) => c.case === name);
  if (!f) throw new Error(`antworten/kasse.json: kein Fall ${endpunkt}/${name}`);
  return f;
};

/** Ruft den Fall ueber die Paketfunktion; die `cashregisterId` der Anmeldung zaehlt beim Vergleich nicht. */
async function rufe(endpunkt: Endpunkt, f: Fall): Promise<{ ergebnis?: any; fehler?: unknown; gesendet: Json[] }> {
  const gesendet: Json[] = [];
  const r = kassenweg(async (url: string, init: HttpRequestInit) => {
    assert.equal(url, `${POS_BASE_URL}/${endpunkt}`);
    const p = (JSON.parse(init.body) as { params: Json }).params;
    if (!('cashregisterId' in f.params)) delete p.cashregisterId;
    gesendet.push(p);
    return antwortAus(f);
  });
  const p = f.params as never;
  const aufrufe: Record<Endpunkt, () => Promise<unknown>> = {
    searchMyCustomers: () => searchMyCustomers(r, p),
    saveMyCustomer: () => saveMyCustomer(r, p),
    listMyCustomerNotes: () => listMyCustomerNotes(r, p),
    addMyCustomerNote: () => addMyCustomerNote(r, p),
    deleteMyCustomerNote: () => deleteMyCustomerNote(r, p),
    lookupMyCustomerVatId: () => lookupMyCustomerVatId(r, p),
  };
  try {
    return { ergebnis: await aufrufe[endpunkt](), gesendet };
  } catch (fehler) {
    return { fehler, gesendet };
  }
}

test('Kunden: jeder Erfolgsfall des Vertrags sendet die Parameter des Falls und liest die Antwort', async () => {
  let n = 0;
  for (const endpunkt of ENDPUNKTE) {
    for (const f of KASSE[endpunkt]!.cases.filter((c) => c.response.status === 'success')) {
      const { ergebnis, fehler, gesendet } = await rufe(endpunkt, f);
      assert.equal(fehler, undefined, `${endpunkt}/${f.case}: ${String(fehler)}`);
      assert.deepEqual(gesendet, [f.params], `${endpunkt}/${f.case}`);
      const d = f.response.data as Json;
      const soll = { searchMyCustomers: d.customers, saveMyCustomer: d.customer, listMyCustomerNotes: d.notes, addMyCustomerNote: d.note, deleteMyCustomerNote: d, lookupMyCustomerVatId: d }[endpunkt];
      assert.deepEqual(ergebnis, soll, `${endpunkt}/${f.case}`);
      n += 1;
    }
  }
  assert.ok(n >= 11, `nur ${n} Erfolgsfaelle`);
  assert.deepEqual([...CUSTOMER_TYPES], ['private', 'company']);
  assert.deepEqual([...CUSTOMER_VAT_LOOKUP_STATUSES], ['valid', 'invalid', 'no_answer']);
});

test('Kunden: jeder Fehlerfall wird am Code erkannt; vor dem Senden abgewiesen wird nur die Notiz ohne Text', async () => {
  const abgewiesen: string[] = [];
  for (const endpunkt of ENDPUNKTE) {
    for (const f of KASSE[endpunkt]!.cases.filter((c) => c.response.status === 'error' && !('$body' in c.params))) {
      const { fehler, gesendet } = await rufe(endpunkt, f);
      if (gesendet.length === 0) {
        assert.ok(isKasseneckValidationError(fehler) && fehler.scope === 'request', `${endpunkt}/${f.case}: ${String(fehler)}`);
        abgewiesen.push(`${endpunkt}/${f.case}`);
        continue;
      }
      assert.ok(isPosError(fehler, f.response.code), `${endpunkt}/${f.case}: ${String(fehler)}`);
    }
  }
  assert.deepEqual(abgewiesen, ['addMyCustomerNote/text_missing']);
  for (const c of ['customers_disabled', 'customer_not_found', 'note_not_found', 'not_permitted', 'vat_lookup_limit']) {
    assert.ok((POS_ERROR_CODES as readonly string[]).includes(c), c);
  }
  const ohneName = await rufe('saveMyCustomer', fall('saveMyCustomer', 'name_missing'));
  assert.deepEqual(posFieldErrors(ohneName.fehler).map((e) => e.field), ['customer.name']);
});

test('Kunden: fehlende Kennungen werfen vor dem Senden; undefined geht nicht hinaus', async () => {
  const gesendet: Json[] = [];
  const r = kassenweg(async (_url, init) => { gesendet.push((JSON.parse(init.body) as { params: Json }).params); return antwortAus(fall('saveMyCustomer', 'success_new')); });
  const falsch: Array<[string, () => Promise<unknown>]> = [
    ['Notizen ohne Kunde', () => listMyCustomerNotes(r, { customerId: '' })],
    ['Notiz ohne Kunde', () => addMyCustomerNote(r, { customerId: ' ', text: '6/0' })],
    ['Notiz nur Leerraum', () => addMyCustomerNote(r, { customerId: 'k1', text: '  ' })],
    ['Notiz zu lang', () => addMyCustomerNote(r, { customerId: 'k1', text: 'x'.repeat(CUSTOMER_NOTE_MAX + 1) })],
    ['Loeschen ohne Notiz', () => deleteMyCustomerNote(r, { customerId: 'k1', noteId: '' })],
    ['Speichern ohne Angaben', () => saveMyCustomer(r, {} as never)],
    ['Speichern mit leerer Kennung', () => saveMyCustomer(r, { customerId: '', customer: { name: 'Livia Lindmayr' } })],
    ['Schluessel leer', () => saveMyCustomer(r, { customer: { type: 'private', name: 'A' }, idempotencyKey: '' })],
    ['Schluessel zu lang', () => addMyCustomerNote(r, { customerId: 'k1', text: '6/0', idempotencyKey: 'x'.repeat(121) })],
    ['UID fehlt', () => lookupMyCustomerVatId(r, { vatId: '' })],
  ];
  for (const [was, ruf] of falsch) await assert.rejects(ruf, (e) => isKasseneckValidationError(e) && e.scope === 'request', was);
  assert.deepEqual(gesendet, []);
  await saveMyCustomer(r, { customer: { type: 'private', name: 'Mirela Weinzierl', phone: undefined, street: null } });
  const rest: Json = Object.assign({}, gesendet.at(-1));
  delete rest.cashregisterId;
  assert.deepEqual(rest, { customer: { type: 'private', name: 'Mirela Weinzierl', street: null } });
});

test('Kunden: unbrauchbare Antworten werfen, ein unbekannter Wert eines neueren Servers nicht', async () => {
  const mit = (endpunkt: Endpunkt, data: unknown) => rufe(endpunkt, { ...fall(endpunkt, KASSE[endpunkt]!.cases.find((c) => c.response.status === 'success')!.case), response: { status: 'success', message: '', data } });
  for (const data of [{}, { customers: {} }, { customers: [{ name: 'ohne Kennung' }] }, { customers: [null] }]) {
    const { fehler } = await mit('searchMyCustomers', data);
    assert.ok(isKasseneckValidationError(fehler) && fehler.scope === 'response', JSON.stringify(data));
  }
  const { ergebnis } = await mit('searchMyCustomers', { customers: [{ id: 'k9', name: 'Blumen G\'schenk e.U.', type: 'association', neu: 1 }] });
  assert.deepEqual(ergebnis, [{
    id: 'k9', type: 'association', name: 'Blumen G\'schenk e.U.', phone: null, street: null, houseNumber: null, zip: null, city: null, country: 'AT',
    vatId: null, printOnReceipt: false, lastNote: null,
  }]);
});

test('Kunden: Anlegen und Notizen haben nach einem Abbruch einen unklaren Ausgang, Lesen und UID-Suche nicht', async () => {
  const weg = kassenweg(async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(saveMyCustomer(weg, { customer: { type: 'private', name: 'Livia Lindmayr' } }), (e) => e instanceof KasseneckNetworkError && isOutcomeUnknown(e));
  await assert.rejects(addMyCustomerNote(weg, { customerId: 'k1', text: '6/0' }), (e) => isOutcomeUnknown(e));
  await assert.rejects(searchMyCustomers(weg), (e) => !isOutcomeUnknown(e));
  assert.deepEqual(ENDPUNKTE.map(isUnknownOutcomeCall), [false, true, false, true, true, false]);
});

// --- Am Beleg ---------------------------------------------------------------------

const LAENDER = new Intl.DisplayNames(['de'], { type: 'region', fallback: 'code' });
const countryName = (code: string): string => (/^[A-Z]{2}$/.test(code) ? LAENDER.of(code) ?? code : code);

test('Zeilen am Beleg: jeder Prueffall des Servers, wie der Server ihn druckt', () => {
  const faelle = lies('customer-on-receipt-cases.json').lineCases as Json[];
  assert.ok(faelle.length >= 10, String(faelle.length));
  for (const f of faelle) assert.deepEqual(receiptCustomerLines(f.customer as PosCustomer, { print: f.print, amountCents: f.amountCents, countryName }), f.lines, f.name);
});

test('Zeilen am Beleg: ohne Laendernamen steht der Code', () => {
  const kunde = { type: 'company', name: 'Max Hollerer GmbH', street: 'Fő utca', houseNumber: '7', zip: '1011', city: 'Budapest', country: 'HU' } as unknown as PosCustomer;
  assert.deepEqual(receiptCustomerLines(kunde, { print: true, amountCents: 100 }), ['Max Hollerer GmbH', 'Fő utca 7', '1011 Budapest', 'HU']);
});

test('Hinweis ueber 400 Euro: nur wenn fuer eine Rechnung etwas fehlt', () => {
  const firma = { type: 'company', name: 'Max Hollerer GmbH', street: 'Lindengasse', houseNumber: '7', zip: '8010', city: 'Graz', vatId: 'ATU12345675' } as unknown as PosCustomer;
  const livia = { type: 'private', name: 'Livia Lindmayr', street: null, zip: null, city: null } as unknown as PosCustomer;
  const h = (customer: PosCustomer | null, print: boolean, amountCents: number) => receiptCustomerHint({ customer, print, amountCents });
  assert.equal(h(null, false, 40000), null);
  assert.equal(h(null, false, 40001), 'ask_customer');
  assert.equal(h(livia, false, 40001), 'ask_customer');
  assert.equal(h(livia, true, 40000), null);
  assert.equal(h(livia, true, 40001), 'address_missing');
  assert.equal(h({ ...livia, street: 'Lindengasse', zip: '8010' }, true, 40001), 'address_missing');
  assert.equal(h({ ...livia, street: 'Dorf 1', zip: '8010', city: 'Graz' }, true, 2000000), null);
  assert.equal(h(firma, true, 1000001), null);
  assert.equal(h({ ...firma, vatId: null }, true, 1000000), null);
  assert.equal(h({ ...firma, vatId: null }, true, 1000001), 'vat_id_missing');
  assert.equal(h(null, false, -50000), null);
  for (const f of lies('customer-on-receipt-cases.json').hintCases as Json[]) {
    assert.equal(h(f.customer as PosCustomer | null, f.print, f.amountCents), f.hint, f.name);
  }
  assert.deepEqual(Object.values(RECEIPT_CUSTOMER_HINT_MESSAGES).map((k) => messageText(k)), [
    'Über 400 €: Braucht der Kunde eine Rechnung?',
    'Über 400 €: Für die Rechnung fehlt die Anschrift.',
    'Über 10.000 €: Für die Rechnung fehlt die UID.',
  ]);
});

test('Schalter „Kunden an der Kasse“: optional, fehlt er, gilt aus', async () => {
  assert.ok((POS_BUSINESS_OPTIONAL_FIELDS as readonly string[]).includes('customers'));
  assert.equal('customers' in POS_BUSINESS_DEFAULTS, false);
  assert.deepEqual([undefined, null, {}, { customers: false }, { customers: 'ja' }, { customers: true }].map((b) => posCustomersEnabled(b as never)), [false, false, false, false, false, true]);
  assert.equal(mergePosSettings(POS_BUSINESS_DEFAULTS, { customers: true } as Partial<PosBusinessSettings>).customers, true);
  const gesendet: Json[] = [];
  const r = kassenweg(async (_url, init) => {
    gesendet.push((JSON.parse(init.body) as { params: Json }).params);
    return antwortAus({ httpStatus: 200, headers: { 'Kasseneck-Api-Version': 'v3' }, response: { status: 'success', message: '', data: { business: { ...POS_BUSINESS_DEFAULTS, customers: true } } } });
  });
  assert.equal((await setMyPosSettings(r, { customers: true })).customers, true);
  assert.deepEqual(gesendet[0]!.business, { customers: true });
});
