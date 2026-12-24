import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  listPlatformOrders, getPlatformOrder, decidePlatformOrder, advancePlatformOrder, claimPlatformOrderSlip, platformOrderFromError,
  platformOrderClock, platformOrderGroups, platformOrderIsNew, platformOrderTimeProposal, platformOrderTimes, PLATFORM_ORDER_KITCHEN_CHOICES,
  isPosError, type PlatformOrder, type PlatformOrderLocation,
} from '../src/pos/index.js';
import { countPlatformOrdersForDevice, isRegisterError } from '../src/register/index.js';
import { createTransport, POS_BASE_URL, type FetchLike, type HttpResponseLike } from '../src/client/transport.js';
import { registerUserAuth } from '../src/client/auth.js';
import { isKasseneckValidationError, isOutcomeUnknown } from '../src/client/errors.js';

/*
 * Bestellungen der Lieferplattformen am Kassenweg `/api/v3` gegen den Vertrags-Export (fixtures/v3/antworten/kasse.json) und die
 * Rechnung fuers Kaestchen gegen die Prueffaelle, die Server, npm- und Dart-Paket teilen (fixtures/platform-order-cases.json).
 */

type Json = Record<string, any>;
interface Fall { case: string; params: Json; httpStatus: number; headers: Record<string, string>; response: Json }
const lies = (datei: string): Json => JSON.parse(readFileSync(fileURLToPath(new URL(`../../fixtures/${datei}`, import.meta.url)), 'utf8')) as Json;
const KASSE = lies('v3/antworten/kasse.json').endpoints as Record<string, { cases: Fall[] }>;
const FAELLE = lies('platform-order-cases.json');
const RUFE = { listPlatformOrders, getPlatformOrder, decidePlatformOrder, advancePlatformOrder, claimPlatformOrderSlip } as unknown as Record<string, (t: unknown, p: Json) => Promise<any>>;
const fall = (endpunkt: string, name: string): Fall => {
  const f = KASSE[endpunkt]!.cases.find((c) => c.case === name);
  assert.ok(f, `${endpunkt}/${name} fehlt im Vertrag`);
  return f;
};

function antwortAus(f: Pick<Fall, 'httpStatus' | 'headers' | 'response'>): HttpResponseLike {
  const rumpf = JSON.stringify(f.response);
  const kopf: Record<string, string> = { 'content-type': 'application/json' };
  for (const [k, v] of Object.entries(f.headers)) kopf[k.toLowerCase()] = v;
  return {
    status: f.httpStatus, headers: { get: (name: string) => kopf[name.toLowerCase()] ?? null },
    text: async () => rumpf, arrayBuffer: async () => new TextEncoder().encode(rumpf).buffer as ArrayBuffer,
  };
}
const erfolg = (data: unknown) => ({ httpStatus: 200, headers: { 'Kasseneck-Api-Version': 'v3' }, response: { status: 'success', message: '', data } });
const fehlschlag = (code: string) => ({ httpStatus: 200, headers: { 'Kasseneck-Api-Version': 'v3' }, response: { status: 'error', message: 'x', code } });

async function rufe(endpunkt: string, params: Json, antwort: Pick<Fall, 'httpStatus' | 'headers' | 'response'>): Promise<{ ergebnis?: any; fehler?: unknown; gesendet: Json[] }> {
  const gesendet: Json[] = [];
  const holen: FetchLike = async (url, init) => {
    assert.equal(url, `${POS_BASE_URL}/${endpunkt}`);
    gesendet.push((JSON.parse(init.body) as { params: Json }).params);
    return antwortAus(antwort);
  };
  const t = createTransport({ auth: registerUserAuth({ getIdToken: () => 'eyJ-ID', getSessionId: () => 'sess-1', cashregisterId: 'KASSE1' }), fetch: holen, timeoutMs: 50 });
  try { return { ergebnis: await RUFE[endpunkt]!(t, params), gesendet }; } catch (fehler) { return { fehler, gesendet }; }
}

// ---- Vertrag ------------------------------------------------------------------

for (const endpunkt of Object.keys(RUFE)) {
  test(`${endpunkt}: jeder Fehlerfall des Vertrags kommt am Code an`, async () => {
    const faelle = KASSE[endpunkt]!.cases.filter((c) => c.response.status !== 'success');
    assert.ok(faelle.length > 3);
    for (const f of faelle) {
      const { fehler } = await rufe(endpunkt, { id: 'po_x', decision: 'accept', step: 'ready', idempotencyKey: 'v1' }, f);
      assert.ok(isPosError(fehler, f.response.code), `${f.case}: ${f.response.code}`);
    }
  });
  test(`${endpunkt}: jeder Erfolgsfall des Vertrags ist lesbar, die Anfrage geht unveraendert hinaus`, async () => {
    const faelle = KASSE[endpunkt]!.cases.filter((c) => c.response.status === 'success');
    assert.ok(faelle.length > 0);
    for (const f of faelle) {
      const { ergebnis, fehler, gesendet } = await rufe(endpunkt, f.params, f);
      assert.equal(fehler, undefined, f.case);
      assert.deepEqual(gesendet, [{ cashregisterId: 'KASSE1', ...f.params }], f.case);
      if (endpunkt === 'getPlatformOrder') assert.equal(ergebnis.id, f.response.data.order.id);
    }
  });
}

test('Liste: Felder der Bestellung, Lokale und „unveraendert“', async () => {
  const f = fall('listPlatformOrders', 'success_cashier');
  const { ergebnis } = await rufe('listPlatformOrders', f.params, f);
  assert.equal(ergebnis.connected, true);
  assert.equal(ergebnis.unchanged, false);
  assert.equal(ergebnis.orders.length, f.response.data.orders.length);
  const [roh, gelesen] = [f.response.data.orders[0], ergebnis.orders[0]];
  for (const feld of ['id', 'number', 'platform', 'status', 'fulfillment', 'acceptBy', 'readyBy', 'totalCents', 'toCollectCents', 'report', 'kitchenSlip', 'nextSteps', 'payments']) {
    assert.deepEqual(gelesen[feld], roh[feld], feld);
  }
  assert.deepEqual(ergebnis.locations, f.response.data.locations);
  const seit = await rufe('listPlatformOrders', { since: 7 }, erfolg({ connected: true, version: 7, locations: [], orders: [] }));
  assert.equal(seit.ergebnis.unchanged, true);
  const neu = await rufe('listPlatformOrders', { since: 7 }, erfolg({ connected: true, version: 8, locations: [], orders: [] }));
  assert.equal(neu.ergebnis.unchanged, false);
  const aus = fall('listPlatformOrders', 'success_not_connected');
  assert.equal((await rufe('listPlatformOrders', aus.params, aus)).ergebnis.connected, false);
});

test('Unbekannter Betrag bleibt null, nie 0; ein unbekannter Stand bleibt lesbar', async () => {
  const o = { id: 'po_1', status: 'etwas_neues', items: [{ id: 'a', name: 'Suppe', quantity: 1, unitPriceCents: null, extras: [] }], toCollectCents: null, totalCents: null };
  const { ergebnis } = await rufe('getPlatformOrder', { id: 'po_1' }, erfolg({ order: o }));
  assert.equal(ergebnis.toCollectCents, null);
  assert.equal(ergebnis.totalCents, null);
  assert.equal(ergebnis.items[0].unitPriceCents, null);
  assert.equal(ergebnis.status, 'etwas_neues');
  assert.equal(ergebnis.fulfillment, 'unknown');
});

test('Eine kaputte Antwort ist ein Antwortfehler, keine leere Liste', async () => {
  for (const [endpunkt, daten] of [
    ['listPlatformOrders', { version: 1, orders: [] }], ['listPlatformOrders', { connected: true, orders: [] }],
    ['listPlatformOrders', { connected: true, version: 1, orders: [{ id: 'po_1' }] }], ['getPlatformOrder', {}],
    ['getPlatformOrder', { order: { id: 'po_1', status: 'pending', items: [{ name: 'Suppe' }] } }],
    ['claimPlatformOrderSlip', {}], ['claimPlatformOrderSlip', { granted: true }],
  ] as [string, Json][]) {
    const { fehler } = await rufe(endpunkt, { id: 'po_1', idempotencyKey: 'v1' }, erfolg(daten));
    assert.ok(isKasseneckValidationError(fehler) && fehler.scope === 'response', `${endpunkt} ${JSON.stringify(daten)}`);
  }
});

test('Vor dem Senden: ohne id oder Vorgangsschluessel geht nichts hinaus', async () => {
  for (const [endpunkt, p] of [
    ['getPlatformOrder', {}], ['decidePlatformOrder', { id: 'po_1', decision: 'accept' }], ['advancePlatformOrder', { id: 'po_1', step: 'ready', idempotencyKey: '' }],
    ['claimPlatformOrderSlip', { idempotencyKey: 'v1' }], ['decidePlatformOrder', { id: 'po_1', decision: 'accept', idempotencyKey: 'x'.repeat(101) }],
  ] as [string, Json][]) {
    const { fehler, gesendet } = await rufe(endpunkt, p, erfolg({}));
    assert.ok(isKasseneckValidationError(fehler) && fehler.scope === 'request', endpunkt);
    assert.equal(gesendet.length, 0);
  }
});

test('Schon entschieden: die Bestellung steht am Fehler; sonst null', async () => {
  const f = fall('decidePlatformOrder', 'already_decided');
  const { fehler } = await rufe('decidePlatformOrder', { id: 'po_x', decision: 'accept', idempotencyKey: 'v1' }, f);
  assert.equal(platformOrderFromError(fehler)?.status, f.response.data?.order?.status ?? f.response.order?.status);
  assert.ok(platformOrderFromError(fehler));
  assert.equal(platformOrderFromError(new Error('x')), null);
});

test('server_error beim Entscheiden, Weitermelden und Bon ist unklar, beim Lesen nicht', async () => {
  const p = { id: 'po_1', decision: 'accept', step: 'ready', idempotencyKey: 'v1' };
  for (const e of ['decidePlatformOrder', 'advancePlatformOrder', 'claimPlatformOrderSlip']) assert.ok(isOutcomeUnknown((await rufe(e, p, fehlschlag('server_error'))).fehler), e);
  assert.ok(!isOutcomeUnknown((await rufe('listPlatformOrders', {}, fehlschlag('server_error'))).fehler));
  assert.ok(!isOutcomeUnknown((await rufe('decidePlatformOrder', p, fehlschlag('platform_order_expired'))).fehler));
});

test('Kuechenbon: Inhalt, vergeben und nach der Loeschfrist', async () => {
  const f = fall('claimPlatformOrderSlip', 'success');
  assert.deepEqual((await rufe('claimPlatformOrderSlip', f.params, f)).ergebnis, f.response.data.slip);
  const weg = fall('claimPlatformOrderSlip', 'success_taken');
  assert.equal((await rufe('claimPlatformOrderSlip', weg.params, weg)).ergebnis, null);
  const alt = { platform: 'wolt', number: '1', items: [{ name: 'Suppe', quantity: 1, notes: null, extras: [] }], kitchenNote: null, otherNotes: null, reprint: true };
  const { ergebnis } = await rufe('claimPlatformOrderSlip', f.params, erfolg({ granted: true, slip: alt }));
  assert.equal(ergebnis.items[0].notes, null);
  assert.equal(ergebnis.otherNotes, null);
  assert.equal(ergebnis.reprint, true);
});

test('Zahl fuer die abgemeldete Kasse: Vertrag, Fehler, kein Geheimnis im Fehler', async () => {
  const geraet = { ownerUid: 'kornblum', deviceId: 'dev_1', deviceSecret: 'ganz-geheim' };
  const mit = (f: Pick<Fall, 'httpStatus' | 'headers' | 'response'>) => countPlatformOrdersForDevice({ ...geraet, fetch: (async (url: string) => { assert.equal(url, `${POS_BASE_URL}/countPlatformOrdersForDevice`); return antwortAus(f); }) as FetchLike });
  for (const f of KASSE.countPlatformOrdersForDevice!.cases) {
    if (f.response.status === 'success') { assert.deepEqual(await mit(f), f.response.data); continue; }
    await assert.rejects(mit(f), (e) => isRegisterError(e, f.response.code) && !String((e as Error).stack).includes('ganz-geheim') && !JSON.stringify(e).includes('ganz-geheim'), f.case);
  }
  for (const kaputt of [{}, { connected: true, pending: -1 }, { connected: true, pending: '1' }]) await assert.rejects(mit(erfolg(kaputt)), isKasseneckValidationError);
});

// ---- Rechnung fuers Kaestchen ---------------------------------------------------

const JETZT = Date.parse(FAELLE.now);
const LOKALE = FAELLE.locations as PlatformOrderLocation[];
const bestellung = (mehr: Json): PlatformOrder => ({ ...FAELLE.base, ...mehr }) as PlatformOrder;

for (const f of FAELLE.clock) test(`Uhr: ${f.name}`, () => assert.deepEqual(platformOrderClock(bestellung(f.order), JETZT), f.expected));
for (const f of FAELLE.timeProposal) {
  test(`Vorschlag: ${f.name}`, () => {
    const { choices, ...rest } = platformOrderTimeProposal(bestellung(f.order), LOKALE[0]!);
    assert.deepEqual(rest, f.expected);
    assert.deepEqual(choices, f.expected.fixed ? [] : PLATFORM_ORDER_KITCHEN_CHOICES);
  });
}
for (const f of FAELLE.times) test(`Zeit: ${f.name}`, () => assert.deepEqual(platformOrderTimes(bestellung(f.order), f.choice, JETZT), f.expected));
for (const f of FAELLE.groups) {
  test(`Gruppen: ${f.name}`, () => {
    const g = platformOrderGroups(f.orders.map(bestellung), LOKALE, Date.parse(f.now), new Set(f.keepCancelled));
    assert.deepEqual(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, (v as PlatformOrder[]).map((o) => o.id)])), f.expected);
  });
}

test('Neu ist nur, was noch niemand entschieden hat', () => {
  assert.equal(platformOrderIsNew(bestellung({})), true);
  assert.equal(platformOrderIsNew(bestellung({ report: 'pending' })), false);
  assert.equal(platformOrderIsNew(bestellung({ status: 'accepted' })), false);
});
