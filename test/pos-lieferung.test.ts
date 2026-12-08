import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  listMyInboundDeliveries, getMyInboundDelivery, listMyInboundDeliveryCounts, startMyInboundDelivery,
  recordMyInboundDeliveryCounts, voidMyInboundDeliveryCount, closeMyInboundDelivery, learnMyArticleCode,
  INBOUND_DELIVERY_STATUSES, INBOUND_DELIVERY_CLOSE_TYPES,
  isPosError, POS_ERROR_CODES, MESSAGES, LABELS, messageText, labelText,
  type LabelKey, type MessageKey,
} from '../src/pos/index.js';
import { createTransport, POS_BASE_URL, type FetchLike, type HttpRequestInit, type HttpResponseLike } from '../src/client/transport.js';
import { registerUserAuth } from '../src/client/auth.js';
import { isKasseneckValidationError, isOutcomeUnknown, KasseneckNetworkError } from '../src/client/errors.js';

/*
 * Wareneingang an der Kasse (Lieferungen) am Kassenweg `/api/v3` gegen den
 * Vertrags-Export (fixtures/v3/antworten/kasse.json): was gesendet wird, wie
 * gelesen wird, jeder Fehler am Code, Fehler je Zaehlung im Erfolg, Werte nur
 * mit `stockCosts`, der unklare Ausgang beim Schreiben, die Saetze.
 */

type Json = Record<string, any>;
interface Fall { case: string; caller: string; params: Json; httpStatus: number; headers: Record<string, string>; response: Json }

const lies = (datei: string): Json => JSON.parse(readFileSync(fileURLToPath(new URL(`../../fixtures/${datei}`, import.meta.url)), 'utf8')) as Json;
const KASSE = lies('v3/antworten/kasse.json').endpoints as Record<string, { cases: Fall[] }>;
const ENDPUNKTE = [
  'listMyInboundDeliveries', 'getMyInboundDelivery', 'listMyInboundDeliveryCounts', 'startMyInboundDelivery',
  'recordMyInboundDeliveryCounts', 'voidMyInboundDeliveryCount', 'closeMyInboundDelivery', 'learnMyArticleCode',
] as const;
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

function kassenweg(holen: FetchLike) {
  return createTransport({
    auth: registerUserAuth({ getIdToken: () => 'eyJ-ID', getSessionId: () => 'sess-1', cashregisterId: 'KASSE1' }),
    fetch: holen,
    timeoutMs: 50,
  });
}

const fall = (endpunkt: Endpunkt, name: string): Fall => {
  const f = KASSE[endpunkt]!.cases.find((c) => c.case === name);
  if (!f) throw new Error(`antworten/kasse.json: kein Fall ${endpunkt}/${name}`);
  return f;
};

/** Ruft den Fall ueber die Paketfunktion; `cashregisterId` der Anmeldung zaehlt beim Vergleich nur, wenn der Fall sie nennt. */
async function rufe(endpunkt: Endpunkt, f: Fall): Promise<{ ergebnis?: unknown; fehler?: unknown; gesendet: Json[] }> {
  const gesendet: Json[] = [];
  const holen: FetchLike = async (url: string, init: HttpRequestInit) => {
    assert.equal(url, `${POS_BASE_URL}/${endpunkt}`);
    const p = (JSON.parse(init.body) as { params: Json }).params;
    if (!('cashregisterId' in f.params)) delete p.cashregisterId;
    gesendet.push(p);
    return antwortAus(f);
  };
  const r = kassenweg(holen);
  const p = f.params as never;
  const aufrufe: Record<Endpunkt, () => Promise<unknown>> = {
    listMyInboundDeliveries: () => listMyInboundDeliveries(r, p),
    getMyInboundDelivery: () => getMyInboundDelivery(r, p),
    listMyInboundDeliveryCounts: () => listMyInboundDeliveryCounts(r, p),
    startMyInboundDelivery: () => startMyInboundDelivery(r, p),
    recordMyInboundDeliveryCounts: () => recordMyInboundDeliveryCounts(r, p),
    voidMyInboundDeliveryCount: () => voidMyInboundDeliveryCount(r, p),
    closeMyInboundDelivery: () => closeMyInboundDelivery(r, p),
    learnMyArticleCode: () => learnMyArticleCode(r, p),
  };
  try {
    return { ergebnis: await aufrufe[endpunkt](), gesendet };
  } catch (fehler) {
    return { fehler, gesendet };
  }
}

/**
 * Faelle, die das Paket schon vor dem Senden abweist (sicher falsch ohne
 * Netz): genau diese. Fall -> Grund.
 */
const VOR_DEM_SENDEN: Record<string, string> = {
  'getMyInboundDelivery/data_missing': 'inboundDeliveryId fehlt',
  'getMyInboundDelivery/since_invalid': 'changedSince ist keine ganze Zahl (serverMs)',
  'startMyInboundDelivery/key_missing': 'idempotencyKey fehlt',
  'recordMyInboundDeliveryCounts/counts_empty': 'counts ist leer',
  'recordMyInboundDeliveryCounts/key_missing': 'counts[0] ohne idempotencyKey',
  'voidMyInboundDeliveryCount/data_missing': 'countId fehlt',
  'voidMyInboundDeliveryCount/reason_missing': 'leerer Grund',
  'voidMyInboundDeliveryCount/key_missing': 'idempotencyKey fehlt',
  'closeMyInboundDelivery/data_missing': 'type fehlt',
  'closeMyInboundDelivery/key_missing': 'idempotencyKey fehlt',
  'learnMyArticleCode/data_missing': 'code fehlt',
  'learnMyArticleCode/key_missing': 'idempotencyKey fehlt',
};

test('Kassenweg Lieferungen: der Vertrag fuehrt die acht Endpunkte, jeden mit Erfolg und Fehlern', () => {
  for (const e of ENDPUNKTE) {
    const faelle = KASSE[e]?.cases ?? [];
    assert.ok(faelle.some((c) => c.response.status === 'success'), `${e}: kein Erfolgsfall`);
    assert.ok(faelle.some((c) => c.response.status === 'error'), `${e}: kein Fehlerfall`);
  }
  assert.deepEqual([...INBOUND_DELIVERY_STATUSES], ['open', 'partial', 'completed', 'cancelled']);
  assert.deepEqual([...INBOUND_DELIVERY_CLOSE_TYPES], ['partial', 'complete']);
});

test('Kassenweg Lieferungen: jeder Erfolgsfall sendet die Parameter des Falls und liest das Modell', async () => {
  let n = 0;
  for (const endpunkt of ENDPUNKTE) {
    for (const f of KASSE[endpunkt]!.cases.filter((c) => c.response.status === 'success' && !('$body' in c.params))) {
      const { ergebnis, fehler, gesendet } = await rufe(endpunkt, f);
      assert.equal(fehler, undefined, `${endpunkt}/${f.case}: ${String(fehler)}`);
      assert.deepEqual(gesendet, [f.params], `${endpunkt}/${f.case}`);
      const d = f.response.data as Json;
      const e = ergebnis as Json;
      switch (endpunkt) {
        case 'listMyInboundDeliveries':
          assert.deepEqual(e.inboundDeliveries.map((l: Json) => [l.id, l.status, l.openDeviations]), d.inboundDeliveries.map((l: Json) => [l.id, l.status, l.openDeviations]), f.case);
          assert.equal(e.nextCursor, d.nextCursor);
          break;
        case 'getMyInboundDelivery':
          assert.equal(e.inboundDelivery.id, d.inboundDelivery.id, f.case);
          assert.deepEqual(e.positions.map((p: Json) => [p.positionId, p.expectedQuantity, p.countedQuantity, p.openQuantity]), d.positions.map((p: Json) => [p.positionId, p.expectedQuantity, p.countedQuantity, p.openQuantity]), f.case);
          assert.deepEqual(e.unknownCodes.map((z: Json) => z.code), d.unknownCodes.map((z: Json) => z.code), f.case);
          assert.equal(e.serverMs, d.serverMs);
          break;
        case 'listMyInboundDeliveryCounts':
          assert.deepEqual(e.counts.map((z: Json) => [z.countId, z.quantity, z.voided?.reason ?? null, z.unknownCode]), d.counts.map((z: Json) => [z.countId, z.quantity, z.voided?.reason ?? null, z.unknownCode]), f.case);
          break;
        case 'startMyInboundDelivery':
          assert.equal(e.id, d.inboundDelivery.id, f.case);
          assert.equal(e.source.type, 'without_invoice');
          break;
        case 'recordMyInboundDeliveryCounts':
          assert.deepEqual(e.results.map((r: Json) => [r.idempotencyKey, r.result, r.countId ?? null, r.error?.code ?? null]), d.results.map((r: Json) => [r.idempotencyKey, r.result, r.countId ?? null, r.error?.code ?? null]), f.case);
          assert.equal(e.positions.length, d.positions.length);
          break;
        case 'voidMyInboundDeliveryCount':
          assert.equal(e.count.countId, d.count.countId, f.case);
          assert.equal(e.count.voided.reason, d.count.voided.reason, f.case);
          break;
        case 'closeMyInboundDelivery':
          assert.equal(e.inboundDelivery.status, d.inboundDelivery.status, f.case);
          assert.deepEqual(e.operationIds, d.operationIds, f.case);
          break;
        case 'learnMyArticleCode':
          assert.deepEqual(e.code, d.code, f.case);
          break;
      }
      n += 1;
    }
  }
  assert.ok(n >= 25, `nur ${n} Erfolgsfaelle`);
});

test('Kassenweg Lieferungen: jeder Fehlerfall wird am Code erkannt; vor dem Senden abgewiesen nur die benannten', async () => {
  const abgewiesen: string[] = [];
  for (const endpunkt of ENDPUNKTE) {
    for (const f of KASSE[endpunkt]!.cases.filter((c) => c.response.status === 'error' && !('$body' in c.params))) {
      const { fehler, gesendet } = await rufe(endpunkt, f);
      if (gesendet.length === 0) {
        assert.ok(isKasseneckValidationError(fehler) && fehler.scope === 'request', `${endpunkt}/${f.case}: ${String(fehler)}`);
        abgewiesen.push(`${endpunkt}/${f.case}`);
        continue;
      }
      assert.deepEqual(gesendet, [f.params], `${endpunkt}/${f.case}`);
      assert.ok(isPosError(fehler, f.response.code), `${endpunkt}/${f.case}: ${String(fehler)}`);
    }
  }
  assert.deepEqual(abgewiesen.sort(), Object.keys(VOR_DEM_SENDEN).sort());
  for (const c of [
    'inbound_delivery_not_found', 'inbound_delivery_closed', 'inbound_delivery_closing', 'invoice_missing', 'position_not_found',
    'count_already_booked', 'invalid_code', 'code_taken', 'too_many_codes', 'serial_articles_not_supported', 'too_many_counts',
  ]) {
    assert.ok((POS_ERROR_CODES as readonly string[]).includes(c), c);
  }
});

test('Zaehlen am Kassenweg: Fehler je Zaehlung stehen im Ergebnis und werfen nie', async () => {
  const teils = (await rufe('recordMyInboundDeliveryCounts', fall('recordMyInboundDeliveryCounts', 'success_partial_errors'))).ergebnis as Json;
  assert.deepEqual(teils.results.map((r: Json) => r.error?.code ?? r.result), ['article_not_found', 'invalid_quantity', 'invalid_expiry', 'position_not_found', 'counted']);
  assert.equal(teils.results[0].countId, null);
  assert.equal(teils.results[0].error.message, 'Artikel nicht gefunden.');
  const konflikt = (await rufe('recordMyInboundDeliveryCounts', fall('recordMyInboundDeliveryCounts', 'key_conflict'))).ergebnis as Json;
  assert.equal(konflikt.results[0].result, 'error');
  assert.equal(konflikt.results[0].error.code, 'idempotency_conflict');
  const unbekannt = (await rufe('recordMyInboundDeliveryCounts', fall('recordMyInboundDeliveryCounts', 'success_unknown_code'))).ergebnis as Json;
  assert.equal(unbekannt.results[0].result, 'unknown_code');
  assert.deepEqual(unbekannt.positions, []);
  // Ohne Angabe gilt die Kasse der Anmeldung; eine fremde geht hinaus und der Server weist sie ab.
  const fremd = await rufe('recordMyInboundDeliveryCounts', fall('recordMyInboundDeliveryCounts', 'foreign_cashregister'));
  assert.equal(fremd.gesendet[0]!.cashregisterId, 'KASSE2');
  assert.ok(isPosError(fremd.fehler, 'cashregister_not_assigned'));
});

test('Kassenweg Lieferungen: Werte nur mit stockCosts; ohne fehlen sie ganz', async () => {
  const kassier = (await rufe('getMyInboundDelivery', fall('getMyInboundDelivery', 'success_cashier'))).ergebnis as Json;
  for (const k of ['goodsValueCents', 'landedCosts']) assert.equal(k in kassier.inboundDelivery, false, k);
  for (const p of kassier.positions) for (const k of ['lineValueCents', 'bookedValueCents']) assert.equal(k in p, false, k);
  // Die offenen Codes kommen mit, auch fuer den Kassier.
  assert.equal(kassier.unknownCodes[0].unknownCode, true);
  assert.equal(kassier.unknownCodes[0].articleId, null);
  assert.deepEqual(kassier.unknownCodes[0].parts, []);
  // Rot-Probe: die Inhaberin sieht die Felder, auch als null bzw. leer.
  const chefin = (await rufe('closeMyInboundDelivery', fall('closeMyInboundDelivery', 'success_completed_owner'))).ergebnis as Json;
  assert.equal(chefin.inboundDelivery.goodsValueCents, null);
  assert.deepEqual(chefin.inboundDelivery.landedCosts, []);
  assert.deepEqual(chefin.inboundDelivery.closings[0].operations, [{ id: 'lieferung_lf_rechnung_1_1', valueCents: 600 }]);
  assert.equal(chefin.inboundDelivery.closings[0].missing.length, 2);
  const teil = (await rufe('closeMyInboundDelivery', fall('closeMyInboundDelivery', 'success_partial'))).ergebnis as Json;
  assert.equal('operations' in teil.inboundDelivery.closings[0], false);
  assert.equal('missing' in teil.inboundDelivery.closings[0], false);
});

test('Kassenweg Lieferungen: unklarer Ausgang beim Schreiben (unknown), Lesen bleibt rejected', async () => {
  const haengt: FetchLike = (_url, init) => new Promise((_, ab) => init.signal.addEventListener('abort', () => ab(new Error('abgebrochen')), { once: true }));
  const r = kassenweg(haengt);
  const stapel = recordMyInboundDeliveryCounts(r, { inboundDeliveryId: 'lf_rechnung', counts: [{ idempotencyKey: 'z-1', code: '4006381333931', quantity: 1000 }] });
  await assert.rejects(stapel, (e) => e instanceof KasseneckNetworkError && isOutcomeUnknown(e));
  for (const schreiben of [
    startMyInboundDelivery(r, { idempotencyKey: 'st-1' }),
    voidMyInboundDeliveryCount(r, { idempotencyKey: 's-1', inboundDeliveryId: 'lf_rechnung', countId: 'lz_kellner', reason: 'Doppelt gescannt' }),
    closeMyInboundDelivery(r, { idempotencyKey: 'a-1', inboundDeliveryId: 'lf_rechnung', type: 'partial' }),
    learnMyArticleCode(r, { idempotencyKey: 'l-1', code: 'GW-KARTON-12', articleId: 'art_kuchen', factor: 12000 }),
  ]) {
    await assert.rejects(schreiben, (e) => isOutcomeUnknown(e));
  }
  for (const lesen of [
    listMyInboundDeliveries(r),
    getMyInboundDelivery(r, { inboundDeliveryId: 'lf_rechnung' }),
    listMyInboundDeliveryCounts(r, { inboundDeliveryId: 'lf_rechnung' }),
  ]) {
    await assert.rejects(lesen, (e) => e instanceof KasseneckNetworkError && e.outcome === 'rejected');
  }
});

test('listMyInboundDeliveries: leerer Standort geht nicht hinaus, Status wie gegeben', async () => {
  const gesendet: Json[] = [];
  const holen: FetchLike = async (_url, init) => {
    gesendet.push((JSON.parse(init.body) as { params: Json }).params);
    return antwortAus({ httpStatus: 200, headers: { 'Kasseneck-Api-Version': 'v3' }, response: { status: 'success', message: '', data: { inboundDeliveries: [], nextCursor: null } } });
  };
  const r = kassenweg(holen);
  assert.deepEqual(await listMyInboundDeliveries(r, { locationId: '' }), { inboundDeliveries: [], nextCursor: null });
  await listMyInboundDeliveries(r, { locationId: 'haupt', status: 'partial' });
  assert.deepEqual(gesendet.map(({ cashregisterId: _k, ...p }) => p), [{}, { locationId: 'haupt', status: 'partial' }]);
});

test('Saetze des Wareneingangs: Wortlaut exakt, Platzhalter, Halbgeviertstrich mit Leerraum, beide Seiten', () => {
  const meldungen: Record<string, string> = {
    'delivery.none_open': 'Gerade ist keine Lieferung offen. Lieferungen aus Rechnungen legt der Inhaber im Panel an.',
    'delivery.scan_or_search': 'Ware scannen oder Artikel suchen.',
    'delivery.counted': '{name}: {quantity} erfasst.',
    'delivery.not_expected': '{name} steht nicht auf der Rechnung – erfasst und als Abweichung vermerkt.',
    'delivery.unknown_code': 'Zu „{code}“ gibt es keinen Artikel – erfasst und vermerkt. Bitte den Code einem Artikel zuordnen.',
    'delivery.count_failed': '{name}: nicht erfasst. {reason}',
    'delivery.outcome_unknown': 'Unklar, ob die Zählungen angekommen sind. „Erneut senden“ schickt dieselben Zählungen – sie zählen auch dann nur einmal.',
    'delivery.reason_missing': 'Bitte einen Grund eingeben, warum die Zählung storniert wird.',
    'delivery.without_invoice_hint': 'Ohne Rechnung wird nichts gebucht: die Zählungen bleiben festgehalten, bis der Inhaber die Rechnung verknüpft.',
    'delivery.close_complete_confirm': 'Lieferung als erledigt abschließen? Was fehlt, wird als fehlend vermerkt; danach lässt sich nichts mehr zählen.',
    'delivery.closed_partial': 'Teil gebucht. Die Lieferung bleibt offen, weiterzählen geht.',
    'delivery.closed_complete': 'Lieferung erledigt und gebucht.',
    'delivery.booking_failed': 'Ein Teil wurde nicht gebucht und bleibt offen. Den Grund sieht der Inhaber im Panel.',
    'delivery.code_learned': '„{code}“ gehört jetzt zu {name}.',
  };
  const beschriftungen: Record<string, string> = {
    'delivery.title': 'Wareneingang',
    'delivery.list_title': 'Lieferungen',
    'delivery.start_without_invoice': 'Ohne Rechnung starten',
    'delivery.expected': 'Soll',
    'delivery.counted': 'Gezählt',
    'delivery.open': 'Offen',
    'delivery.not_expected': 'Nicht erwartet',
    'delivery.unknown_codes': 'Unbekannte Codes',
    'delivery.batch': 'Charge',
    'delivery.expires_on': 'Ablaufdatum',
    'delivery.close_partial': 'Teil abschließen',
    'delivery.close_complete': 'Erledigt abschließen',
    'delivery.assign_code': 'Code zuordnen',
    'delivery.void': 'Stornieren',
    'delivery.resend': 'Erneut senden',
    'delivery.last_scans': 'Letzte Scans',
    'delivery.unconfirmed': 'unbestätigt',
    'delivery.status_open': 'offen',
    'delivery.status_partial': 'teilweise geliefert',
    'delivery.status_completed': 'erledigt',
    'delivery.status_cancelled': 'storniert',
  };
  assert.deepEqual(Object.keys(MESSAGES).filter((k) => k.startsWith('delivery.')).sort(), Object.keys(meldungen).sort());
  assert.deepEqual(Object.keys(LABELS).filter((k) => k.startsWith('delivery.')).sort(), Object.keys(beschriftungen).sort());
  for (const [k, text] of Object.entries(meldungen)) {
    const eintrag = MESSAGES[k as MessageKey];
    assert.equal(eintrag.text, text, k);
    assert.equal('only' in eintrag, false, `${k}: gilt auf beiden Seiten`);
  }
  for (const [k, text] of Object.entries(beschriftungen)) assert.equal(LABELS[k as LabelKey].text, text, k);
  assert.equal(messageText('delivery.counted' as MessageKey, { name: 'Kaffee', quantity: '12 Stk' }), 'Kaffee: 12 Stk erfasst.');
  assert.equal(messageText('delivery.count_failed' as MessageKey, { name: 'Kuchen', reason: 'Das Ablaufdatum ist kein gültiger Tag (YYYY-MM-DD).' }), 'Kuchen: nicht erfasst. Das Ablaufdatum ist kein gültiger Tag (YYYY-MM-DD).');
  assert.equal(messageText('delivery.code_learned' as MessageKey, { code: 'GW-KARTON-12', name: 'Kuchen' }), '„GW-KARTON-12“ gehört jetzt zu Kuchen.');
  // Je Status der Lieferung eine Beschriftung.
  for (const s of INBOUND_DELIVERY_STATUSES) assert.ok(labelText(`delivery.status_${s}` as LabelKey).length > 0, s);
});
