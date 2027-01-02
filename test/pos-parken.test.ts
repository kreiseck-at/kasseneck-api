import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  listParkedCarts, parkCart, fetchParkedCart, completeParkedCart, discardParkedCart, parkedCartHolder, parkedCartTotalCents, parkedCartItemCount,
  posParkCartsEnabled, setMyPosSettings, mergePosSettings, POS_BUSINESS_DEFAULTS, POS_BUSINESS_OPTIONAL_FIELDS, POS_ERROR_CODES, PARKED_CART_SOURCES,
  PARKED_CART_STATUSES, isPosError, type ParkedCartContent, type PosBusinessSettings,
} from '../src/pos/index.js';
import { createTransport, POS_BASE_URL, type FetchLike, type HttpRequestInit, type HttpResponseLike } from '../src/client/transport.js';
import { registerUserAuth } from '../src/client/auth.js';
import { isKasseneckValidationError, isOutcomeUnknown } from '../src/client/errors.js';
import { isUnknownOutcomeCall } from '../src/client/aufrufe.js';

/*
 * Warenkorb parken am Kassenweg `/api/v3` gegen den Vertrags-Export (fixtures/v3/antworten/kasse.json) und Summe und
 * Stueckzahl gegen die Prueffaelle des Servers (fixtures/parked-cart-cases.json, byte-gleich aus dem Backend).
 */

type Json = Record<string, any>;
interface Fall { case: string; params: Json; httpStatus: number; headers: Record<string, string>; response: Json }

const lies = (datei: string): Json => JSON.parse(readFileSync(fileURLToPath(new URL(`../../fixtures/${datei}`, import.meta.url)), 'utf8')) as Json;
const KASSE = lies('v3/antworten/kasse.json').endpoints as Record<string, { cases: Fall[] }>;
const RUFE = { listParkedCarts, parkCart, fetchParkedCart, completeParkedCart, discardParkedCart } as unknown as Record<string, (t: unknown, p: Json) => Promise<any>>;
const ENDPUNKTE = Object.keys(RUFE);
const SCHLUESSEL = 'geraet-hauptkasse-01';
const KORB: ParkedCartContent = { items: [{ name: 'Rosen', quantity: 1, unitPriceCents: 1200, vatRate: 13 }] };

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
  auth: registerUserAuth({ getIdToken: () => 'eyJ-ID', getSessionId: () => 'sess-1', cashregisterId: 'KASSE1' }), fetch: holen, timeoutMs: 50,
});
const erfolg = (data: unknown): Pick<Fall, 'httpStatus' | 'headers' | 'response'> => ({ httpStatus: 200, headers: { 'Kasseneck-Api-Version': 'v3' }, response: { status: 'success', message: '', data } });

async function rufe(endpunkt: string, f: Pick<Fall, 'params' | 'httpStatus' | 'headers' | 'response'>): Promise<{ ergebnis?: any; fehler?: unknown; gesendet: Json[] }> {
  const gesendet: Json[] = [];
  const t = kassenweg(async (url: string, init: HttpRequestInit) => {
    assert.equal(url, `${POS_BASE_URL}/${endpunkt}`);
    const p = (JSON.parse(init.body) as { params: Json }).params;
    if (!('cashregisterId' in f.params)) delete p.cashregisterId;
    gesendet.push(p);
    return antwortAus(f);
  });
  try {
    return { ergebnis: await RUFE[endpunkt]!(t, f.params), gesendet };
  } catch (fehler) {
    return { fehler, gesendet };
  }
}

test('Parken: jeder Erfolgsfall des Vertrags sendet die Parameter des Falls und liest die Antwort', async () => {
  let n = 0;
  for (const endpunkt of ENDPUNKTE) {
    for (const f of KASSE[endpunkt]!.cases.filter((c) => c.response.status === 'success')) {
      const { ergebnis, fehler, gesendet } = await rufe(endpunkt, f);
      assert.equal(fehler, undefined, `${endpunkt}/${f.case}: ${String(fehler)}`);
      assert.deepEqual(gesendet, [f.params], `${endpunkt}/${f.case}`);
      assert.deepEqual(ergebnis, f.response.data, `${endpunkt}/${f.case}`);
      n += 1;
    }
  }
  assert.ok(n >= 11, `nur ${n} Erfolgsfaelle`);
  assert.deepEqual([...PARKED_CART_SOURCES], ['register', 'phone']);
  assert.deepEqual([...PARKED_CART_STATUSES], ['waiting', 'in_progress']);
});

test('Parken: jeder Fehlerfall wird am Code erkannt; wer den Korb hat, steht am Fehler', async () => {
  let mitHalter = 0;
  for (const endpunkt of ENDPUNKTE) {
    for (const f of KASSE[endpunkt]!.cases.filter((c) => c.response.status === 'error' && !('$body' in c.params))) {
      const { fehler, gesendet } = await rufe(endpunkt, f);
      if (gesendet.length === 0) { assert.ok(isKasseneckValidationError(fehler) && fehler.scope === 'request', `${endpunkt}/${f.case}: ${String(fehler)}`); continue; }
      assert.ok(isPosError(fehler, f.response.code), `${endpunkt}/${f.case}: ${String(fehler)}`);
      if (f.response.code === 'parked_cart_in_use') {
        assert.deepEqual(parkedCartHolder(fehler), f.response.data.heldBy, `${endpunkt}/${f.case}`);
        assert.ok(parkedCartHolder(fehler)!.name);
        mitHalter += 1;
      } else assert.equal(parkedCartHolder(fehler), null);
    }
  }
  assert.ok(mitHalter >= 2, String(mitHalter));
  assert.equal(parkedCartHolder(new Error('x')), null);
  for (const c of ['parked_carts_disabled', 'parked_cart_not_found', 'parked_cart_in_use', 'parked_cart_done', 'parked_carts_limit']) assert.ok((POS_ERROR_CODES as readonly string[]).includes(c), c);
});

test('Parken: was ohne Netz sicher falsch ist, geht nicht hinaus', async () => {
  let gesendet = 0;
  const t = kassenweg(async () => { gesendet += 1; return antwortAus(erfolg({ version: 1 })); });
  const falsch: Array<[string, () => Promise<unknown>]> = [
    ['Schluessel zu kurz', () => listParkedCarts(t, { holdKey: 'kurz' })],
    ['ohne Vorgang', () => parkCart(t, { holdKey: SCHLUESSEL, cart: KORB, idempotencyKey: '' })],
    ['Vorgang zu lang', () => parkCart(t, { holdKey: SCHLUESSEL, cart: KORB, idempotencyKey: 'x'.repeat(121) })],
    ['leerer Korb', () => parkCart(t, { holdKey: SCHLUESSEL, cart: { items: [] }, idempotencyKey: 'v1' })],
    ['Holen ohne Korb', () => fetchParkedCart(t, { holdKey: SCHLUESSEL, cartId: '' })],
    ['Tausch mit leerem Korb', () => fetchParkedCart(t, { holdKey: SCHLUESSEL, cartId: 'i1', park: { cart: { items: [] }, idempotencyKey: 'v1' } })],
    ['Erledigen ohne Korb', () => completeParkedCart(t, { holdKey: SCHLUESSEL, cartId: '' })],
    ['Verwerfen ohne Korb', () => discardParkedCart(t, { holdKey: SCHLUESSEL, cartId: '' })],
  ];
  for (const [was, ruf] of falsch) await assert.rejects(ruf, (e) => isKasseneckValidationError(e) && e.scope === 'request', was);
  assert.equal(gesendet, 0);
});

test('Parken: eine unbrauchbare Antwort wirft, nie fehlt still eine Position; ein neuer Stand oder ein neues Feld nicht', async () => {
  const holen = (data: unknown) => rufe('fetchParkedCart', { params: { holdKey: SCHLUESSEL, cartId: 'i1' }, ...erfolg(data) });
  const gut = { version: 3, id: 'i1', cart: KORB, customer: null, parked: null };
  assert.deepEqual((await holen(gut)).ergebnis, gut);
  for (const data of [{ ...gut, id: null }, { ...gut, cart: null }, { ...gut, cart: { items: [] } }, { ...gut, cart: { items: [KORB.items[0], null] } },
    { ...gut, cart: { items: [{ ...KORB.items[0], unitPriceCents: 12.5 }] } }, { ...gut, version: null }]) {
    const { fehler } = await holen(data);
    assert.ok(isKasseneckValidationError(fehler) && fehler.scope === 'response', JSON.stringify(data));
  }
  const liste = (carts: unknown) => rufe('listParkedCarts', { params: { holdKey: SCHLUESSEL }, ...erfolg({ version: 1, unchanged: false, carts }) });
  assert.ok(isKasseneckValidationError((await liste([{ id: 'i1', status: 'waiting', positionCount: 1, itemCount: 1 }])).fehler), 'ohne Summe');
  assert.equal((await liste([{ id: 'i1', status: 'neu', positionCount: 1, itemCount: 1, totalCents: 5, spaeter: 1 }])).ergebnis.carts[0].status, 'neu');
});

test('Parken: nach einem Abbruch ist der Ausgang unklar, nur die Liste nicht', async () => {
  const weg = kassenweg(async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(parkCart(weg, { holdKey: SCHLUESSEL, cart: KORB, idempotencyKey: 'v1' }), (e) => isOutcomeUnknown(e));
  await assert.rejects(listParkedCarts(weg, { holdKey: SCHLUESSEL }), (e) => !isOutcomeUnknown(e));
  // server_error kann nach dem Speichern kommen; ein Fachfehler ist eine klare Absage.
  const antwortet = (code: string) => kassenweg(async () => antwortAus({ httpStatus: 200, headers: { 'Kasseneck-Api-Version': 'v3' }, response: { status: 'error', message: 'x', code, data: { code } } }));
  for (const [code, unklar] of [['server_error', true], ['parked_carts_limit', false]] as const) {
    await assert.rejects(parkCart(antwortet(code), { holdKey: SCHLUESSEL, cart: KORB, idempotencyKey: 'v1' }), (e) => isOutcomeUnknown(e) === unklar, code);
    await assert.rejects(fetchParkedCart(antwortet(code), { holdKey: SCHLUESSEL, cartId: 'i1' }), (e) => isOutcomeUnknown(e) === unklar, code);
  }
  assert.deepEqual(ENDPUNKTE.map((e) => isUnknownOutcomeCall(e as never)), [false, true, true, true, true]);
});

test('Parken: jeder gueltige Korb geht unveraendert hinaus und kommt unveraendert zurueck, auch die Fahrt ueber die Grenze', async () => {
  const faelle = lies('parked-cart-cases.json').valid as Json[];
  assert.ok(faelle.some((f) => (f.cart as Json).items.some((i: Json) => i.vatCountry && i.vatExemption)), 'kein Fall mit Land und Befreiung');
  for (const f of faelle) {
    const gesendet: Json[] = [];
    const t = kassenweg(async (_url, init) => {
      const { params } = JSON.parse(init.body) as { params: Json };
      gesendet.push(params);
      return antwortAus(erfolg(params.cartId ? { version: 2, id: params.cartId, cart: f.cart, customer: null, parked: null } : { version: 1, parked: null }));
    });
    await parkCart(t, { holdKey: SCHLUESSEL, cart: f.cart as ParkedCartContent, idempotencyKey: 'v1' });
    assert.deepEqual(gesendet[0]!.cart, f.cart, f.name);
    assert.deepEqual((await fetchParkedCart(t, { holdKey: SCHLUESSEL, cartId: 'i1' })).cart, f.cart, f.name);
  }
});

test('Parken: Summe und Stueckzahl wie am Server', () => {
  const faelle = lies('parked-cart-cases.json').valid as Json[];
  assert.ok(faelle.length >= 5, String(faelle.length));
  for (const f of faelle) {
    assert.equal(parkedCartTotalCents(f.cart as ParkedCartContent), f.totalCents, f.name);
    assert.equal(parkedCartItemCount(f.cart as ParkedCartContent), f.itemCount, f.name);
  }
});

test('Schalter „Warenkorb parken“: optional, fehlt er, gilt aus', async () => {
  assert.ok((POS_BUSINESS_OPTIONAL_FIELDS as readonly string[]).includes('parkCarts'));
  assert.equal('parkCarts' in POS_BUSINESS_DEFAULTS, false);
  assert.deepEqual([undefined, null, {}, { parkCarts: false }, { parkCarts: 'ja' }, { parkCarts: true }].map((b) => posParkCartsEnabled(b as never)), [false, false, false, false, false, true]);
  assert.equal(mergePosSettings(POS_BUSINESS_DEFAULTS, { parkCarts: true } as Partial<PosBusinessSettings>).parkCarts, true);
  const gesendet: Json[] = [];
  const t = kassenweg(async (_url, init) => {
    gesendet.push((JSON.parse(init.body) as { params: Json }).params);
    return antwortAus(erfolg({ business: { ...POS_BUSINESS_DEFAULTS, parkCarts: true } }));
  });
  assert.equal((await setMyPosSettings(t, { parkCarts: true })).parkCarts, true);
  assert.deepEqual(gesendet[0]!.business, { parkCarts: true });
});
