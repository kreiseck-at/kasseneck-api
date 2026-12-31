import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createInventoryClient,
  getInboundDelivery,
  inventoryErrorCode,
  inventoryKeyAuth,
  isInventoryError,
  isInventoryWarningCode,
  INBOUND_DELIVERY_CLOSE_TYPES,
  INBOUND_DELIVERY_COUNTS_MAX,
  INBOUND_DELIVERY_STATUSES,
  INVENTORY_ERROR_CODES,
  type InboundDelivery,
  type InboundDeliveryPosition,
} from '../src/inventory/index.js';
import { createTransport } from '../src/client/transport.js';
import { isOutcomeUnknown, KasseneckNetworkError, KasseneckValidationError } from '../src/client/errors.js';
import type { FetchLike, HttpRequestInit, HttpResponseLike } from '../src/client/transport.js';

/*
 * Lieferungen der Lager-API (Wareneingang gegen erwartete Lieferung) gegen den
 * Vertrags-Export `fixtures/v3/antworten/lager.json`: was gesendet wird, wie
 * die Antworten gelesen werden (jedes Feld des Drahts kommt im Modell an,
 * nichts Fehlendes wird 0), Fehler je Zaehlung im Erfolg, der Abschluss, der
 * als Teil endet, Werte nur mit Kosten-Recht, die Pruefung vor dem Senden.
 * Alle Daten erfunden (Baeckerei Kornblum, Muehle Sonnfeld).
 */

type Json = Record<string, any>;
const API_KEY = 'kr_test_Beispielschluessel0123456789';
const lies = (datei: string): Json => JSON.parse(readFileSync(new URL(`../../fixtures/${datei}`, import.meta.url), 'utf8')) as Json;
const LAGER = lies('v3/antworten/lager.json');
const VOKABULAR = lies('v3/v3-vokabular.json');
// Dieselben Antworten am Kassenweg (gleiche Positivlisten nach aussen); hier nur als Drahtbeispiel.
const KASSE = lies('v3/antworten/kasse.json').endpoints as Record<string, { cases: Json[] }>;

function fall(name: string): Json {
  const c = (LAGER.cases as Json[]).find((x) => x.name === name);
  if (!c) throw new Error(`antworten/lager.json: kein Fall ${name}`);
  return c;
}
function kassenFall(endpunkt: string, name: string): Json {
  const c = KASSE[endpunkt]?.cases.find((x) => x.case === name);
  if (!c) throw new Error(`antworten/kasse.json: kein Fall ${endpunkt}/${name}`);
  return c;
}

function antwort(rumpf: unknown): HttpResponseLike {
  const text = JSON.stringify(rumpf);
  return {
    status: 200,
    headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/json' : n.toLowerCase() === 'kasseneck-api-version' ? 'v3' : null) },
    text: async () => text,
    arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer,
  };
}
const erfolg = (data: unknown) => antwort({ status: 'success', message: '', data });

interface Aufzeichnung { url: string; init: HttpRequestInit }
function client(...antworten: HttpResponseLike[]) {
  const anfragen: Aufzeichnung[] = [];
  let i = 0;
  const fetch: FetchLike = async (url, init) => {
    anfragen.push({ url, init });
    const naechste = antworten[i++];
    if (!naechste) throw new Error('Attrappe: keine Antwort mehr vorbereitet');
    return naechste;
  };
  return { lager: createInventoryClient({ apiKey: API_KEY, fetch }), anfragen };
}
const params = (a: Aufzeichnung | undefined): Json => JSON.parse(String(a?.init.body)).params;

/**
 * Jedes Feld des Drahts steht im Modell, mit demselben Wert (rekursiv). Das
 * Modell darf mehr tragen (`countId: null` an einem Fehler), nie weniger.
 */
function traegt(modell: unknown, draht: unknown, pfad: string): void {
  if (draht === null || typeof draht !== 'object') {
    assert.deepEqual(modell, draht, pfad);
    return;
  }
  if (Array.isArray(draht)) {
    assert.ok(Array.isArray(modell), `${pfad}: keine Liste`);
    assert.equal((modell as unknown[]).length, draht.length, `${pfad}: Laenge`);
    draht.forEach((x, i) => traegt((modell as unknown[])[i], x, `${pfad}[${i}]`));
    return;
  }
  assert.ok(modell !== null && typeof modell === 'object', `${pfad}: kein Objekt`);
  for (const [k, v] of Object.entries(draht as Json)) {
    assert.ok(k in (modell as Json), `${pfad}.${k} fehlt im Modell`);
    traegt((modell as Json)[k], v, `${pfad}.${k}`);
  }
}

const LIEFER_FAELLE = (LAGER.cases as Json[]).filter((c) => /InboundDeliver|ArticleCode/.test(c.endpoint));

/** Ruft den Fall ueber den Client: Ergebnis oder Fehler, dazu die Anfragen. */
async function durch(c: Json, rumpf: unknown = c.response): Promise<{ ergebnis?: any; fehler?: unknown; anfragen: Aufzeichnung[] }> {
  const { lager, anfragen } = client(antwort(rumpf));
  const p = c.params as Json;
  const aufrufe: Record<string, () => Promise<unknown>> = {
    listInboundDeliveries: () => lager.listInboundDeliveries(p),
    getInboundDelivery: () => {
      const { inboundDeliveryId, ...optionen } = p;
      return lager.getInboundDelivery(inboundDeliveryId, optionen);
    },
    listInboundDeliveryCounts: () => lager.listInboundDeliveryCounts(p as never),
    startInboundDelivery: () => lager.startInboundDelivery(p as never),
    recordInboundDeliveryCounts: () => lager.recordInboundDeliveryCounts(p as never),
    voidInboundDeliveryCount: () => lager.voidInboundDeliveryCount(p as never),
    closeInboundDelivery: () => lager.closeInboundDelivery(p as never),
    learnArticleCode: () => lager.learnArticleCode(p as never),
  };
  try {
    return { ergebnis: await aufrufe[c.endpoint]!(), anfragen };
  } catch (fehler) {
    return { fehler, anfragen };
  }
}

/** Wie [durch], aber der Aufruf muss gelingen und genau einmal an die Adresse des Falls gehen. */
async function rufe(c: Json, rumpf: unknown = c.response): Promise<{ ergebnis: any; gesendet: Json }> {
  const { ergebnis, fehler, anfragen } = await durch(c, rumpf);
  if (fehler !== undefined) throw fehler;
  assert.equal(anfragen.length, 1, c.name);
  assert.equal(anfragen[0]!.url, `https://api.kasseneck.at${c.path}`, c.name);
  return { ergebnis, gesendet: params(anfragen[0]) };
}

test('Lieferungen: der Vertrag fuehrt jeden der acht Endpunkte, mit Erfolg und Fehlern am Code', () => {
  assert.deepEqual([...new Set(LIEFER_FAELLE.map((c) => c.endpoint))].sort(), [
    'closeInboundDelivery', 'getInboundDelivery', 'learnArticleCode', 'listInboundDeliveries', 'listInboundDeliveryCounts',
    'recordInboundDeliveryCounts', 'startInboundDelivery', 'voidInboundDeliveryCount',
  ]);
  assert.ok(LIEFER_FAELLE.length >= 14, `nur ${LIEFER_FAELLE.length} Faelle`);
});

test('Lieferungen: Status und Abschlussarten sind die Werte des Vertrags (paramWerte), in Vertragsreihenfolge', () => {
  assert.deepEqual([...INBOUND_DELIVERY_STATUSES], Object.values(VOKABULAR.schemas.listInboundDeliveries.paramWerte.status));
  assert.deepEqual([...INBOUND_DELIVERY_STATUSES], Object.values(VOKABULAR.schemas.listMyInboundDeliveries.paramWerte.status));
  assert.deepEqual([...INBOUND_DELIVERY_CLOSE_TYPES], Object.values(VOKABULAR.schemas.closeInboundDelivery.paramWerte.type));
  assert.deepEqual([...INBOUND_DELIVERY_CLOSE_TYPES], Object.values(VOKABULAR.schemas.closeMyInboundDelivery.paramWerte.type));
  assert.equal(INBOUND_DELIVERY_COUNTS_MAX, 50);
  // Die Codes der Lieferungen stehen im Katalog des Lagers, in Vertragsreihenfolge hinten; die Codes von
  // Ware ausbuchen (1.52.0) stehen im Vertrag vor code_not_found.
  const abgang = ['recipient_not_allowed', 'recipient_kind_mismatch', 'recipient_id_required', 'purchase_price_required', 'customer_not_found', 'gift_limit_entries'];
  assert.deepEqual(INVENTORY_ERROR_CODES.slice(-25).filter((c) => !abgang.includes(c)), [
    'inbound_delivery_not_found', 'inbound_delivery_closed', 'inbound_delivery_closing', 'inbound_delivery_has_bookings',
    'invoice_has_no_lines', 'invoice_already_linked', 'invoice_missing', 'position_not_found', 'count_already_booked',
    'deviation_not_found', 'deviation_already_resolved', 'price_required', 'invalid_code', 'too_many_codes',
    'serial_articles_not_supported', 'invalid_expiry', 'invoice_not_found', 'too_many_clarifications', 'code_not_found',
  ]);
  assert.deepEqual(INVENTORY_ERROR_CODES.slice(-7, -1), abgang);
  assert.ok(isInventoryWarningCode('booking_failed'));
});

test('Lieferungen: jeder Erfolgsfall sendet die Parameter des Falls und liest jedes Feld des Drahts', async () => {
  let n = 0;
  for (const c of LIEFER_FAELLE.filter((x) => x.response.status === 'success')) {
    const { ergebnis, gesendet } = await rufe(c);
    assert.deepEqual(gesendet, c.params, `${c.name}: Parameter`);
    const d = c.response.data as Json;
    switch (c.endpoint) {
      case 'listInboundDeliveries':
        traegt(ergebnis.inboundDeliveries, d.inboundDeliveries, `${c.name}.inboundDeliveries`);
        assert.equal(ergebnis.nextCursor, d.nextCursor);
        break;
      case 'listInboundDeliveryCounts':
        traegt(ergebnis.counts, d.counts, `${c.name}.counts`);
        assert.equal(ergebnis.nextCursor, d.nextCursor);
        break;
      case 'startInboundDelivery':
        traegt(ergebnis, d.inboundDelivery, `${c.name}.inboundDelivery`);
        break;
      default:
        traegt(ergebnis, d, c.name);
    }
    n += 1;
  }
  assert.ok(n >= 10, `nur ${n} Erfolgsfaelle`);
});

/** Faelle, die der Client schon vor dem Senden abweist: genau diese, mit Grund. */
const VOR_DEM_SENDEN: Record<string, string> = {
  error_record_inbound_delivery_counts_validation: 'counts[0] ohne quantity (Tausendstel)',
};

test('Lieferungen: jeder Fehlerfall ergibt den Code des Falls; vor dem Senden abgewiesen nur die benannten', async () => {
  const abgewiesen: string[] = [];
  const fehlerfaelle = LIEFER_FAELLE.filter((x) => x.response.status === 'error');
  assert.ok(fehlerfaelle.length >= 4);
  for (const c of fehlerfaelle) {
    const { fehler, anfragen } = await durch(c);
    if (anfragen.length === 0) {
      assert.ok(fehler instanceof KasseneckValidationError && fehler.scope === 'request', `${c.name}: ${String(fehler)}`);
      abgewiesen.push(c.name);
      continue;
    }
    assert.equal(anfragen[0]!.url, `https://api.kasseneck.at${c.path}`, c.name);
    assert.deepEqual(params(anfragen[0]), c.params, `${c.name}: Parameter`);
    assert.equal(inventoryErrorCode(fehler), c.response.code, c.name);
  }
  assert.deepEqual(abgewiesen.sort(), Object.keys(VOR_DEM_SENDEN).sort());
  // code_taken nennt den Artikel, dem der Code schon gehoert; invoice_missing: ohne Rechnung nur als Teil.
  assert.ok(isInventoryError((await durch(fall('error_learn_article_code_taken'))).fehler, 'code_taken'));
  assert.ok(isInventoryError((await durch(fall('error_close_inbound_delivery_invoice_missing'))).fehler, 'invoice_missing'));
});

test('Zaehlen: Fehler je Zaehlung stehen im Ergebnis und werfen nicht; die uebrigen Zaehlungen gelten', async () => {
  // Dieselbe Antwortform wie am Kassenweg (lieferungZaehlenNachAussen); der Lager-Export hat keinen Fall mit Fehlern je Zaehlung.
  const teils = kassenFall('recordMyInboundDeliveryCounts', 'success_partial_errors');
  const { ergebnis } = await rufe(
    { endpoint: 'recordInboundDeliveryCounts', name: 'teils', path: '/v3/recordInboundDeliveryCounts', params: { inboundDeliveryId: 'lf_rechnung', counts: teils.params.counts } },
    teils.response,
  );
  traegt(ergebnis, teils.response.data, 'teils');
  assert.deepEqual(ergebnis.results.map((r: Json) => [r.result, r.error?.code ?? null]), [
    ['error', 'article_not_found'], ['error', 'invalid_quantity'], ['error', 'invalid_expiry'], ['error', 'position_not_found'], ['counted', null],
  ]);
  // Ein Fehler hat keine Zaehlung: countId ist null, nie ein leerer Text.
  assert.equal(ergebnis.results[0].countId, null);
  assert.equal(ergebnis.results[4].error, null);
  // Derselbe Schluessel mit anderem Inhalt: Fehler dieser Zaehlung, kein Wurf.
  const konflikt = kassenFall('recordMyInboundDeliveryCounts', 'key_conflict');
  const k = (await rufe(
    { endpoint: 'recordInboundDeliveryCounts', name: 'konflikt', path: '/v3/recordInboundDeliveryCounts', params: { inboundDeliveryId: 'lf_rechnung', counts: konflikt.params.counts } },
    konflikt.response,
  )).ergebnis;
  assert.equal(k.results[0].error.code, 'idempotency_conflict');
  // Eine Wiederholung bestaetigt mit repeated und derselben Zaehlung.
  const erst = (await rufe(fall('record_inbound_delivery_counts'))).ergebnis;
  const wieder = (await rufe(fall('record_inbound_delivery_counts_replayed'))).ergebnis;
  assert.deepEqual(wieder.results.map((r: Json) => r.result), ['repeated', 'repeated', 'repeated']);
  assert.deepEqual(wieder.results.map((r: Json) => r.countId), erst.results.map((r: Json) => r.countId));
  assert.equal(erst.results[2].result, 'unknown_code');
});

test('Zaehlen: der Stapel traegt keinen Schluessel oben; jede Zaehlung ihren eigenen', async () => {
  const c = fall('record_inbound_delivery_counts');
  const { gesendet } = await rufe(c);
  assert.equal('idempotencyKey' in gesendet, false);
  assert.deepEqual(gesendet.counts.map((z: Json) => z.idempotencyKey), ['shop-lf-scan-1', 'shop-lf-scan-2', 'shop-lf-scan-3']);
});

test('Abschluss: complete kann als partial enden (booking_failed je Position), Mengen bleiben offen', async () => {
  // Gebaut aus dem Fall close_inbound_delivery_partial nach den Positivlisten lieferungAbschluss und
  // lieferungWarnung des Backends (api-vokabular-v3.js); der Vertrag fuehrt diesen Ausgang nicht als Fall.
  const vorlage = fall('close_inbound_delivery_partial');
  const warnungen = [
    { code: 'booking_failed', positionId: '002', articleId: 'kipferl', reason: 'article_not_found' },
    { code: 'booking_failed', operationId: 'lieferung_sonnfeld1_1_2', reason: 'article_not_found' },
  ];
  const kopf = vorlage.response.data.inboundDelivery as Json;
  const daten = {
    inboundDelivery: {
      ...kopf,
      status: 'partial',
      closings: [{ ...kopf.closings[0], type: 'complete', warnings: warnungen }],
    },
    operationIds: ['lieferung_sonnfeld1_1_1'],
    warnings: warnungen,
  };
  const c = { ...vorlage, params: { ...vorlage.params, type: 'complete' } };
  const { ergebnis, gesendet } = await rufe(c, { status: 'success', message: '', data: daten });
  assert.equal(gesendet.type, 'complete');
  traegt(ergebnis, daten, 'complete_teils');
  assert.equal(ergebnis.inboundDelivery.status, 'partial', 'erledigt verlangt, als Teil geendet');
  assert.equal(ergebnis.inboundDelivery.closings[0].type, 'complete');
  assert.equal('missing' in ergebnis.inboundDelivery.closings[0], false, 'kein fehlt bei einem abgewiesenen Teil');
  assert.deepEqual(ergebnis.warnings[0], { code: 'booking_failed', positionId: '002', articleId: 'kipferl', operationId: null, reason: 'article_not_found' });
  assert.deepEqual(ergebnis.warnings[1], { code: 'booking_failed', positionId: null, articleId: null, operationId: 'lieferung_sonnfeld1_1_2', reason: 'article_not_found' });
  // Ohne Hinweise: leere Liste, nie undefined.
  const ohne = (await rufe(vorlage)).ergebnis;
  assert.deepEqual(ohne.warnings, []);
  assert.deepEqual(ohne.operationIds, ['lieferung_sonnfeld1_1_1']);
});

test('Abschluss: ein laufender Abschluss steht am Kopf (closing), ohne Ende und ohne Vorgaenge', async () => {
  const liste = kassenFall('listMyInboundDeliveries', 'success_cashier');
  const { lager } = client(antwort(liste.response));
  const { inboundDeliveries } = await lager.listInboundDeliveries();
  const laeuft = inboundDeliveries.find((x) => x.id === 'lf_laeuft')!;
  assert.equal(laeuft.closing!.number, 1);
  assert.equal(laeuft.closing!.parts, 1);
  assert.equal(laeuft.closing!.completedAt, null);
  assert.deepEqual(laeuft.closing!.operationIds, []);
  assert.equal(laeuft.closing!.by!.name, 'Anna Chef');
  // Die Liste traegt Positionen und offene Menge, der Einzelabruf nicht.
  assert.equal(inboundDeliveries[1]!.positionCount, 2);
  assert.equal(inboundDeliveries[1]!.openQuantity, 13000);
});

test('Werte nur mit Kosten-Recht: ohne fehlen sie ganz, nicht null; mit Recht stehen sie da (auch null)', async () => {
  const ohne = (await rufe(fall('get_inbound_delivery'))).ergebnis as { inboundDelivery: InboundDelivery; positions: InboundDeliveryPosition[] };
  for (const k of ['goodsValueCents', 'landedCosts', 'positionCount', 'openQuantity']) assert.equal(k in ohne.inboundDelivery, false, k);
  for (const p of ohne.positions) for (const k of ['lineValueCents', 'bookedValueCents']) assert.equal(k in p, false, k);
  const mit = (await rufe(fall('get_inbound_delivery_with_costs'))).ergebnis as { inboundDelivery: InboundDelivery; positions: InboundDeliveryPosition[] };
  assert.equal(mit.inboundDelivery.goodsValueCents, 4600);
  assert.deepEqual(mit.inboundDelivery.landedCosts, [{ type: 'freight', line: 2, amountCents: 500, text: 'Zustellung' }]);
  assert.deepEqual(mit.inboundDelivery.closings[0]!.operations, [{ id: 'lieferung_sonnfeld1_1_1', valueCents: 2400 }]);
  assert.equal(mit.positions[0]!.lineValueCents, 2400);
  assert.equal(mit.positions[1]!.bookedValueCents, 0);
  // Rot-Probe: ohne Recht traegt der Abschluss keine Vorgaenge mit Wert.
  const teil = (await rufe(fall('close_inbound_delivery_partial'))).ergebnis;
  assert.equal('operations' in teil.inboundDelivery.closings[0], false);
  // Mit Recht und ohne Wert: null bleibt null (Inhaberin, erledigt ohne Warenwert).
  const owner = kassenFall('closeMyInboundDelivery', 'success_completed_owner');
  const { lager } = client(antwort(owner.response));
  const r = await lager.closeInboundDelivery({ idempotencyKey: 'a-1', inboundDeliveryId: 'lf_rechnung', type: 'complete' });
  assert.equal(r.inboundDelivery.goodsValueCents, null);
  assert.deepEqual(r.inboundDelivery.landedCosts, []);
  assert.deepEqual(r.inboundDelivery.closings[0]!.missing, [{ positionId: '001', quantity: 8000 }, { positionId: '002', quantity: 5000 }]);
});

test('Positionen: Artikel mit gelernten Codes samt Faktor; ein fehlender Artikel ist null', async () => {
  const gelernt = (await rufe(fall('learn_article_code'))).ergebnis;
  assert.deepEqual(gelernt.code, { code: 'MS-KARTON-10', factor: 10000, created: true });
  assert.deepEqual(gelernt.positions[0].article.additionalCodes, [{ code: 'MS-KARTON-10', factor: 10000 }]);
  const d = fall('get_inbound_delivery').response.data as Json;
  const ohneArtikel = { ...d, positions: [{ ...d.positions[0], article: null }] };
  const { lager } = client(erfolg(ohneArtikel));
  const r = await lager.getInboundDelivery('sonnfeld1');
  assert.equal(r.positions[0]!.article, null);
  assert.equal(r.serverMs, d.serverMs);
});

test('Lesen ist streng: eine Bruchzahl in einer Menge ist ein Antwortfehler, kein Ersatzwert', async () => {
  const d = fall('get_inbound_delivery').response.data as Json;
  const kaputt = { ...d, positions: [{ ...d.positions[0], countedQuantity: 1.5 }] };
  const { lager } = client(erfolg(kaputt));
  await assert.rejects(lager.getInboundDelivery('sonnfeld1'), (e) => e instanceof KasseneckValidationError && e.scope === 'response');
  const ohneId = { ...d, inboundDelivery: { ...d.inboundDelivery, id: '' } };
  await assert.rejects(client(erfolg(ohneId)).lager.getInboundDelivery('sonnfeld1'), (e) => e instanceof KasseneckValidationError && e.scope === 'response');
  const ohneServerzeit = { ...d, serverMs: undefined };
  await assert.rejects(client(erfolg(ohneServerzeit)).lager.getInboundDelivery('sonnfeld1'), (e) => e instanceof KasseneckValidationError && e.scope === 'response');
});

test('changedSince ist das serverMs der letzten Antwort: eine Zahl, nie ein Datum', async () => {
  const d = fall('get_inbound_delivery').response.data as Json;
  const { lager, anfragen } = client(erfolg(d));
  await lager.getInboundDelivery('sonnfeld1', { changedSince: d.serverMs });
  assert.deepEqual(params(anfragen[0]), { inboundDeliveryId: 'sonnfeld1', changedSince: d.serverMs });
  const leer = client();
  await assert.rejects(leer.lager.getInboundDelivery('sonnfeld1', { changedSince: new Date() as never }), (e) => e instanceof KasseneckValidationError && e.scope === 'request');
  await assert.rejects(leer.lager.getInboundDelivery('sonnfeld1', { changedSince: 'gestern' as never }), (e) => e instanceof KasseneckValidationError && e.scope === 'request');
  await assert.rejects(leer.lager.getInboundDelivery(''), (e) => e instanceof KasseneckValidationError && e.scope === 'request');
  assert.equal(leer.anfragen.length, 0);
  // Als freie Funktion mit eigenem Transport.
  const transport = createTransport({ auth: inventoryKeyAuth({ apiKey: API_KEY }), fetch: async () => erfolg(d) });
  const r = await getInboundDelivery(transport as never, 'sonnfeld1');
  assert.equal(r.inboundDelivery.id, 'sonnfeld1');
});

test('Pruefung vor dem Senden: nur sicher Falsches; Fachliches (Menge 0, Faktor 0, falscher Tag) geht hinaus', async () => {
  const abgewiesen = async (f: (l: ReturnType<typeof client>['lager']) => Promise<unknown>, grund: RegExp) => {
    const { lager, anfragen } = client();
    await assert.rejects(f(lager), (e) => e instanceof KasseneckValidationError && e.scope === 'request' && grund.test(e.message));
    assert.equal(anfragen.length, 0);
  };
  await abgewiesen((l) => l.recordInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1', counts: [] }), /counts/);
  await abgewiesen((l) => l.recordInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1', counts: [{ articleId: 'kipferl', quantity: 1000 } as never] }), /counts\[0\]\.idempotencyKey/);
  await abgewiesen((l) => l.recordInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1', counts: [{ idempotencyKey: 'k', articleId: 'kipferl', quantity: 1.5 }] }), /counts\[0\]\.quantity/);
  await abgewiesen((l) => l.recordInboundDeliveryCounts({ inboundDeliveryId: '', counts: [{ idempotencyKey: 'k', articleId: 'kipferl', quantity: 1000 }] }), /inboundDeliveryId/);
  await abgewiesen((l) => l.startInboundDelivery({} as never), /idempotencyKey/);
  await abgewiesen((l) => l.voidInboundDeliveryCount({ idempotencyKey: 'k', inboundDeliveryId: 'sonnfeld1', countId: 'z1', reason: ' ' }), /reason/);
  await abgewiesen((l) => l.voidInboundDeliveryCount({ idempotencyKey: 'k', inboundDeliveryId: 'sonnfeld1', countId: '', reason: 'doppelt' }), /countId/);
  await abgewiesen((l) => l.closeInboundDelivery({ idempotencyKey: 'k', inboundDeliveryId: 'sonnfeld1' } as never), /type/);
  await abgewiesen((l) => l.learnArticleCode({ idempotencyKey: 'k', articleId: 'roggenbrot' } as never), /code/);
  await abgewiesen((l) => l.learnArticleCode({ idempotencyKey: 'k', code: 'MS-1', articleId: 'roggenbrot', factor: 2.5 }), /factor/);
  await abgewiesen((l) => l.listInboundDeliveryCounts({} as never), /inboundDeliveryId/);
  // Was nur der Server beurteilt, geht hinaus: Menge 0, ungueltiger Tag, Faktor 0, zwei Ziele, mehr als 50 Zaehlungen.
  const erlaubt = async (f: (l: ReturnType<typeof client>['lager']) => Promise<unknown>) => {
    const { lager, anfragen } = client(antwort({ status: 'error', message: 'Bitte Eingaben prüfen.', data: { code: 'validation' }, code: 'validation' }));
    await assert.rejects(f(lager), (e) => inventoryErrorCode(e) === 'validation');
    assert.equal(anfragen.length, 1);
  };
  await erlaubt((l) => l.recordInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1', counts: [{ idempotencyKey: 'k', articleId: 'kipferl', quantity: 0, expiresOn: '2027-02-30' }] }));
  await erlaubt((l) => l.recordInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1', counts: [{ idempotencyKey: 'k', articleId: 'kipferl', code: '4006381333931', quantity: 1000 }] }));
  const viele = Array.from({ length: INBOUND_DELIVERY_COUNTS_MAX + 1 }, (_, i) => ({ idempotencyKey: `k-${i}`, articleId: 'kipferl', quantity: 1000 }));
  await erlaubt((l) => l.recordInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1', counts: viele }));
  await erlaubt((l) => l.learnArticleCode({ idempotencyKey: 'k', code: 'ab', articleId: 'roggenbrot', factor: 0 }));
  await erlaubt((l) => l.closeInboundDelivery({ idempotencyKey: 'k', inboundDeliveryId: 'sonnfeld1', type: 'halb' as never }));
  await erlaubt((l) => l.listInboundDeliveries({ status: 'gibtsnicht' as never }));
});

test('Schreiben hat Wirkung: Zeitlimit beim Zaehlen und Abschliessen ist unklar, Lesen bleibt rejected', async () => {
  const haengt: FetchLike = (_url, init) => new Promise((_, ab) => init.signal.addEventListener('abort', () => ab(new Error('abgebrochen')), { once: true }));
  const lager = createInventoryClient({ apiKey: API_KEY, fetch: haengt, timeoutMs: 30 });
  const zaehlung = { idempotencyKey: 'k-1', articleId: 'kipferl', quantity: 1000 };
  await assert.rejects(lager.recordInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1', counts: [zaehlung] }), (e) => e instanceof KasseneckNetworkError && isOutcomeUnknown(e));
  await assert.rejects(lager.closeInboundDelivery({ idempotencyKey: 'a-1', inboundDeliveryId: 'sonnfeld1', type: 'partial' }), (e) => isOutcomeUnknown(e));
  await assert.rejects(lager.learnArticleCode({ idempotencyKey: 'l-1', code: 'MS-KARTON-10', articleId: 'roggenbrot' }), (e) => isOutcomeUnknown(e));
  await assert.rejects(lager.getInboundDelivery('sonnfeld1'), (e) => e instanceof KasseneckNetworkError && e.outcome === 'rejected');
  await assert.rejects(lager.listInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1' }), (e) => e instanceof KasseneckNetworkError && e.outcome === 'rejected');
});

test('Blaettern: iterateInboundDeliveries und iterateInboundDeliveryCounts folgen nextCursor', async () => {
  const kopf = fall('list_inbound_deliveries').response.data.inboundDeliveries[0] as Json;
  const { lager, anfragen } = client(
    erfolg({ inboundDeliveries: [kopf], nextCursor: 'c1' }),
    erfolg({ inboundDeliveries: [{ ...kopf, id: 'sonnfeld2' }], nextCursor: null }),
  );
  const ids: string[] = [];
  for await (const l of lager.iterateInboundDeliveries({ status: 'open' })) ids.push(l.id);
  assert.deepEqual(ids, ['sonnfeld1', 'sonnfeld2']);
  assert.deepEqual(anfragen.map(params), [{ status: 'open' }, { status: 'open', cursor: 'c1' }]);
  const zaehlung = fall('list_inbound_delivery_counts').response.data.counts[0] as Json;
  const z = client(erfolg({ counts: [zaehlung], nextCursor: 'z1' }), erfolg({ counts: [zaehlung], nextCursor: null }));
  const counts: string[] = [];
  for await (const x of z.lager.iterateInboundDeliveryCounts({ inboundDeliveryId: 'sonnfeld1', positionId: '001' })) counts.push(x.countId);
  assert.equal(counts.length, 2);
  assert.deepEqual(z.anfragen.map(params), [{ inboundDeliveryId: 'sonnfeld1', positionId: '001' }, { inboundDeliveryId: 'sonnfeld1', positionId: '001', cursor: 'z1' }]);
});
