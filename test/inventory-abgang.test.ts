import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createInventoryClient,
  downloadStockLossReport,
  getStockLossReport,
  inventoryKeyAuth,
  inventoryStockExcesses,
  isInventoryError,
  isInventoryWarningCode,
  STOCK_LOSS_PERIOD_MAX_DAYS,
  STOCK_LOSS_REPORT_FILE_FORMATS,
  STOCK_LOSS_REPORT_TIMEOUT_MS,
  type InventoryClient,
  type StockLoss,
  type StockLossReport,
} from '../src/inventory/index.js';
import { createFileOrDataTransport } from '../src/index.js';
import { isOutcomeUnknown, KasseneckApiError, KasseneckNetworkError, KasseneckValidationError } from '../src/client/errors.js';
import type { FetchLike, HttpRequestInit, HttpResponseLike } from '../src/client/transport.js';

/*
 * Ware ausbuchen (seit 1.52.0) gegen den Vertrags-Export
 * `fixtures/v3/antworten/lager.json`: Abgang mit Empfaenger, gebucht von,
 * Buchen ins Minus und Betriebsverbrauch; die Vorschau (`dryRun: true`); die
 * Liste der Abgaenge mit Steuerfeldern; der Monatsbericht als Daten oder als
 * Datei (PDF, CSV); die neuen Felder der Bewegungen und die Mengen an
 * `exceeds_stock`. Alle Daten erfunden (Baeckerei Kornblum, Livia Lindmayr,
 * Mirela Weinzierl).
 */

type Json = Record<string, any>;
const API_KEY = 'kr_test_Beispielschluessel0123456789';
const LAGER = JSON.parse(readFileSync(new URL('../../fixtures/v3/antworten/lager.json', import.meta.url), 'utf8')) as Json;

function fall(name: string): Json {
  const c = (LAGER.cases as Json[]).find((x) => x.name === name);
  if (!c) throw new Error(`antworten/lager.json: kein Fall ${name}`);
  return c;
}
const daten = (name: string): Json => fall(name).response.data as Json;

interface Aufzeichnung { url: string; init: HttpRequestInit }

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

/** Eine Datei wie der Rand des Backends sie sendet (`MitDatei`: inline, Name ohne Anfuehrungszeichen). */
function datei(bytes: Uint8Array, kopf: Record<string, string>): HttpResponseLike {
  const k = Object.fromEntries(Object.entries({ 'kasseneck-api-version': 'v3', ...kopf }).map(([n, w]) => [n.toLowerCase(), w]));
  return {
    status: 200,
    headers: { get: (n) => k[n.toLowerCase()] ?? null },
    text: async () => new TextDecoder().decode(bytes),
    arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer,
  };
}

function client(...antworten: HttpResponseLike[]): { lager: InventoryClient; anfragen: Aufzeichnung[] } {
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
const anfragefehler = (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'request';
const antwortfehler = (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response';

/**
 * Jedes Feld des Drahts steht im Modell, mit demselben Wert (rekursiv). Das
 * Modell darf mehr tragen (`null` fuer ein Feld, das der Server weglaesst), nie weniger.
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

// ---- Buchen ------------------------------------------------------------------------

test('recordStockLoss: Empfaenger, gebucht von und allowNegativeStock gehen unveraendert hinaus', async () => {
  for (const name of ['record_stock_loss_gift', 'record_stock_loss_allow_negative_stock']) {
    const c = fall(name);
    const { lager, anfragen } = client(antwort(c.response));
    const r = await lager.recordStockLoss(c.params as never);
    assert.equal(anfragen[0]!.url, 'https://api.kasseneck.at/v3/recordStockLoss');
    assert.deepEqual(params(anfragen[0]), c.params, name);
    assert.equal(r.operationId, c.response.data.operationId);
  }
});

test('recordStockLoss: internal_use (Betriebsverbrauch) ist ein Grund wie jeder andere', async () => {
  const { lager, anfragen } = client(erfolg({ operationId: 'op1', movementIds: ['op1_0'], lotIds: [], warnings: [] }));
  await lager.recordStockLoss({ idempotencyKey: 'verbrauch-1', reason: 'internal_use', items: [{ articleId: 'kipferl', quantity: 3000 }] });
  assert.deepEqual(params(anfragen[0]), { idempotencyKey: 'verbrauch-1', reason: 'internal_use', items: [{ articleId: 'kipferl', quantity: 3000 }] });
});

test('recordStockLoss: Hinweise recipient_missing, exceeded_stock (mit missingQuantity) und recipient_link_conflict', async () => {
  const ohne = await client(antwort(fall('record_stock_loss_withdrawal').response)).lager.recordStockLoss(fall('record_stock_loss_withdrawal').params as never);
  assert.deepEqual(ohne.warnings, [{
    code: 'recipient_missing', articleId: 'kipferl', locationId: null,
    message: 'Ohne Empfänger gebucht: bitte nachtragen, wem die Ware gegeben wurde.',
  }]);
  assert.equal('missingQuantity' in ohne.warnings[0]!, false, 'nur exceeded_stock nennt eine Fehlmenge');
  // Der echte Fall: 6 Stueck bei 4 vorhandenen, mit allowNegativeStock gebucht.
  const c = fall('record_stock_loss_allow_negative_stock');
  const minus = await client(antwort(c.response)).lager.recordStockLoss(c.params as never);
  assert.deepEqual(minus.warnings, [
    { code: 'insufficient_stock', articleId: 'roggenbrot', locationId: 'haupt', message: 'Roggenbrot 1 kg: Bestand am Standort ist negativ.' },
    { code: 'below_minimum', articleId: 'roggenbrot', locationId: 'haupt', message: 'Roggenbrot 1 kg: unter dem Mindestbestand.' },
    { code: 'exceeded_stock', articleId: 'roggenbrot', locationId: 'haupt', missingQuantity: 2000, message: 'Roggenbrot 1 kg: mehr ausgebucht, als im System lag.' },
  ]);
  assert.equal('missingQuantity' in minus.warnings[0]!, false);
  for (const w of minus.warnings) assert.ok(isInventoryWarningCode(w.code), w.code);
  // recipient_link_conflict hat keinen Fall im Vertrag: ohne Artikel und Standort (null).
  const konflikt = await client(erfolg({
    operationId: 'op2', movementIds: ['op2_0'], lotIds: [],
    warnings: [{ code: 'recipient_link_conflict', message: 'Der Kassenbenutzer ist schon mit einer anderen Kennung verknuepft.' }],
  })).lager.recordStockLoss({
    idempotencyKey: 'k', reason: 'withdrawal', withdrawalType: 'staff', items: [{ articleId: 'roggenbrot', quantity: 1000 }],
    recipient: { kind: 'staff', registerUserId: 'kb1', externalSystem: 'shop', externalId: 'p-8' },
  });
  assert.deepEqual(konflikt.warnings, [{ code: 'recipient_link_conflict', articleId: null, locationId: null, message: 'Der Kassenbenutzer ist schon mit einer anderen Kennung verknuepft.' }]);
  assert.ok(isInventoryWarningCode('recipient_link_conflict'));
  // Eine Fehlmenge, die keine Ganzzahl ist, ist eine kaputte Antwort, nie still 0.
  const kaputt = client(erfolg({ operationId: 'op3', warnings: [{ code: 'exceeded_stock', articleId: 'a', locationId: 'haupt', missingQuantity: 1.5, message: '' }] }));
  await assert.rejects(kaputt.lager.recordStockLoss({ idempotencyKey: 'k', reason: 'theft', items: [{ articleId: 'a', quantity: 1000 }] }), antwortfehler);
});

test('recordStockLoss: was ohne Netz sicher falsch ist, geht nicht hinaus', async () => {
  const basis = { idempotencyKey: 'k', reason: 'withdrawal', withdrawalType: 'gift', items: [{ articleId: 'kipferl', quantity: 2000 }] };
  const faelle: Array<[string, Json, RegExp]> = [
    ['dryRun true (dafuer previewStockLoss)', { ...basis, dryRun: true }, /previewStockLoss/],
    ['Empfaenger kein Objekt', { ...basis, recipient: 'customer:k1' }, /recipient/],
    ['Empfaenger null', { ...basis, recipient: null }, /recipient/],
    ['Empfaenger als Liste', { ...basis, recipient: [{ kind: 'customer' }] }, /recipient/],
    ['Empfaenger ohne Art', { ...basis, recipient: { customerId: 'k1' } }, /recipient\.kind/],
    ['Empfaenger mit leerer Art', { ...basis, recipient: { kind: '' } }, /recipient\.kind/],
    ['externalSystem ohne externalId', { ...basis, recipient: { kind: 'customer', externalSystem: 'shop' } }, /externalId/],
    ['externalId ohne externalSystem', { ...basis, recipient: { kind: 'customer', externalId: 'c-7' } }, /externalSystem/],
    ['gebucht von kein Objekt', { ...basis, performedBy: 'm-3' }, /performedBy/],
    ['gebucht von ohne externalId', { ...basis, performedBy: { externalSystem: 'shop' } }, /performedBy\.externalId/],
    ['gebucht von ohne externalSystem', { ...basis, performedBy: { externalId: 'm-3', name: 'Livia Lindmayr' } }, /performedBy\.externalSystem/],
    ['allowNegativeStock als Text', { ...basis, allowNegativeStock: 'ja' }, /allowNegativeStock/],
    ['ohne Schluessel', { ...basis, idempotencyKey: undefined }, /idempotencyKey/],
    ['Menge als Bruch', { ...basis, items: [{ articleId: 'kipferl', quantity: 1.5 }] }, /quantity/],
  ];
  for (const [name, anfrage, grund] of faelle) {
    const { lager, anfragen } = client();
    await assert.rejects(lager.recordStockLoss(anfrage as never), (e: unknown) => anfragefehler(e) && grund.test(String((e as Error).message)), name);
    assert.equal(anfragen.length, 0, name);
  }
  // Was der Server fachlich entscheidet (Art passt zum Grund, Kennung vorhanden), geht hinaus.
  const fachlich = client(antwort(fall('error_record_stock_loss_recipient_kind_mismatch').response));
  await assert.rejects(fachlich.lager.recordStockLoss(fall('error_record_stock_loss_recipient_kind_mismatch').params as never), (e) => isInventoryError(e, 'recipient_kind_mismatch'));
  assert.equal(fachlich.anfragen.length, 1);
});

test('recordStockLoss: nach einem Zeitlimit ist der Ausgang offen (Wiederholung mit demselben Schluessel), die Vorschau bleibt rejected', async () => {
  const haengt: FetchLike = (_url, init) => new Promise((_, ablehnen) => {
    init.signal.addEventListener('abort', () => ablehnen(new Error('abgebrochen')), { once: true });
  });
  const lager = createInventoryClient({ apiKey: API_KEY, fetch: haengt, timeoutMs: 20 });
  const buchung = await lager.recordStockLoss(fall('record_stock_loss_gift').params as never).catch((e: unknown) => e);
  assert.ok(buchung instanceof KasseneckNetworkError && buchung.timedOut);
  assert.equal(isOutcomeUnknown(buchung), true);
  const { dryRun: _d, ...vorschau } = fall('record_stock_loss_dry_run').params;
  const probe = await lager.previewStockLoss(vorschau as never).catch((e: unknown) => e);
  assert.ok(probe instanceof KasseneckNetworkError && probe.timedOut);
  assert.equal((probe as KasseneckNetworkError).outcome, 'rejected');
});

// ---- Vorschau --------------------------------------------------------------------------

test('previewStockLoss: dryRun true an recordStockLoss, ohne Schluessel; Werte nur mit dem Recht costs', async () => {
  const ohne = fall('record_stock_loss_dry_run');
  const mit = fall('record_stock_loss_dry_run_with_costs');
  const { dryRun: _a, ...anfrage } = ohne.params;
  const { lager, anfragen } = client(antwort(ohne.response), antwort(mit.response));
  const v1 = await lager.previewStockLoss(anfrage as never);
  assert.equal(anfragen[0]!.url, 'https://api.kasseneck.at/v3/recordStockLoss');
  assert.deepEqual(params(anfragen[0]), ohne.params);
  traegt(v1, ohne.response.data, 'ohne');
  // Ohne das Recht costs sagt der Server auch nicht, ob Steuer anfaellt: daraus liesse sich auf den Einkaufswert schliessen.
  assert.equal(v1.preview[0]!.taxable, null);
  assert.equal(v1.preview[0]!.reasonWithoutTax, null);
  assert.equal(v1.preview[0]!.vatRateBp, 1000);
  for (const k of ['valueCents', 'withdrawalValueCents', 'withdrawalValueSource', 'taxBaseCents', 'taxCents']) {
    assert.equal(k in v1.preview[0]!, false, `ohne Recht costs fehlt ${k} ganz`);
  }
  assert.equal(v1.giftLimit, null);
  const v2 = await lager.previewStockLoss(anfrage as never);
  traegt(v2, mit.response.data, 'mit');
  assert.equal(v2.preview[0]!.withdrawalValueCents, 83);
  assert.equal(v2.preview[0]!.withdrawalValueSource, 'purchase_price');
  assert.equal(v2.giftLimit!.limitCents, 4000);
  assert.equal(v2.giftLimit!.usedAfterCents, 81);
});

test('previewStockLoss: Schluessel freigestellt (null wie nicht angegeben, ein Text wird nur geprueft)', async () => {
  const c = fall('record_stock_loss_dry_run');
  const { dryRun: _a, ...anfrage } = c.params;
  const { lager, anfragen } = client(antwort(c.response), antwort(c.response));
  await lager.previewStockLoss({ ...(anfrage as Json), idempotencyKey: null } as never);
  assert.deepEqual(params(anfragen[0]), c.params);
  await lager.previewStockLoss({ ...(anfrage as Json), idempotencyKey: 'shop-ab-6' } as never);
  assert.equal(params(anfragen[1])['idempotencyKey'], 'shop-ab-6');
  assert.equal(params(anfragen[1])['dryRun'], true);
  await assert.rejects(lager.previewStockLoss({ ...(anfrage as Json), idempotencyKey: '' } as never), anfragefehler);
  await assert.rejects(lager.previewStockLoss({ ...(anfrage as Json), recipient: { customerId: 'k1' } } as never), anfragefehler);
  assert.equal(anfragen.length, 2);
});

test('previewStockLoss: ueberzogene Position im Zustand defective ohne Werte und Steuer (null, nie false); keine Geschenkgrenze ist null', async () => {
  const { lager } = client(
    erfolg({ warnings: [], preview: [{ articleId: 'kipferl', quantity: 5000, availableQuantity: 1000, exceedsStock: true }], giftLimit: null }),
    erfolg({ warnings: [], preview: [{ articleId: 'kipferl', quantity: 1000, availableQuantity: 74000, exceedsStock: false, taxable: false, taxBaseCents: 0, vatRateBp: null, taxCents: 0 }] }),
  );
  const v = await lager.previewStockLoss({ reason: 'disposal', condition: 'defective', items: [{ articleId: 'kipferl', quantity: 5000 }] });
  assert.deepEqual(v.preview[0], {
    articleId: 'kipferl', quantity: 5000, availableQuantity: 1000, exceedsStock: true, taxable: null, reasonWithoutTax: null, vatRateBp: null,
  });
  assert.equal(v.giftLimit, null);
  const bruch = await lager.previewStockLoss({ reason: 'breakage', items: [{ articleId: 'kipferl', quantity: 1000 }] });
  assert.equal(bruch.preview[0]!.taxable, false);
  assert.equal(bruch.giftLimit, null, 'fehlt die Geschenkgrenze, ist sie null');
});

test('previewStockLoss: kaputte Antwort ist ein Antwortfehler, nie ein Ersatzwert', async () => {
  const zeile = daten('record_stock_loss_dry_run_with_costs').preview[0];
  const grenze = daten('record_stock_loss_dry_run_with_costs').giftLimit;
  const kaputt: Json[] = [
    { preview: [{ ...zeile, quantity: 1.5 }], giftLimit: grenze },
    { preview: [{ ...zeile, availableQuantity: undefined }], giftLimit: grenze },
    { preview: [{ ...zeile, exceedsStock: 'nein' }], giftLimit: grenze },
    { preview: [{ ...zeile, withdrawalValueCents: 83.5 }], giftLimit: grenze },
    { preview: [{ ...zeile, articleId: '' }], giftLimit: grenze },
    { preview: [zeile], giftLimit: { ...grenze, usedAfterCents: '81' } },
    { preview: [zeile], giftLimit: { ...grenze, exceeded: undefined } },
    { preview: [zeile], giftLimit: { ...grenze, retroMonths: '2026-09' } },
    { preview: [zeile], giftLimit: 'nein' },
    { giftLimit: grenze },
  ];
  for (const d of kaputt) {
    const { lager } = client(erfolg({ warnings: [], ...d }));
    await assert.rejects(lager.previewStockLoss({ reason: 'breakage', items: [{ articleId: 'kipferl', quantity: 1000 }] }), antwortfehler, JSON.stringify(d));
  }
});

// ---- exceeds_stock -------------------------------------------------------------------------

test('inventoryStockExcesses: exceeds_stock nennt je Position angefragt und vorhanden; sonst leer', async () => {
  const c = fall('error_record_stock_loss_exceeds_stock');
  const e = await client(antwort(c.response)).lager.recordStockLoss(c.params as never).catch((x: unknown) => x);
  assert.ok(isInventoryError(e, 'exceeds_stock'));
  assert.deepEqual(inventoryStockExcesses(e), [{ articleId: 'roggenbrot', locationId: 'haupt', requestedQuantity: 6000, availableQuantity: 4000 }]);
  // Ein kaputter Eintrag faellt weg; ein anderer Fehler oder kein Fehler ergibt eine leere Liste.
  const gemischt = new KasseneckApiError('recordStockLoss', 'Mehr als am Standort vorhanden.', {
    code: 'exceeds_stock',
    errors: [{ articleId: 'a', locationId: 'haupt', requestedQuantity: 1.5, availableQuantity: 0 }, null, { articleId: 'b', locationId: 'haupt', requestedQuantity: 2000, availableQuantity: -1000 }],
  });
  assert.deepEqual(inventoryStockExcesses(gemischt), [{ articleId: 'b', locationId: 'haupt', requestedQuantity: 2000, availableQuantity: -1000 }]);
  const anderer = await client(antwort(fall('error_record_stock_loss_customer_not_found').response)).lager
    .recordStockLoss(fall('error_record_stock_loss_customer_not_found').params as never).catch((x: unknown) => x);
  assert.ok(isInventoryError(anderer, 'customer_not_found'));
  assert.deepEqual(inventoryStockExcesses(anderer), []);
  assert.deepEqual(inventoryStockExcesses(new Error('x')), []);
});

// ---- Bewegungen ----------------------------------------------------------------------------

test('listStockMovements: Grund, Entnahme-Art, Notiz, Empfaenger, gebucht von, ueberzogen; Entnahmewert nur mit costs', async () => {
  const c = fall('list_stock_movements_losses_with_costs');
  const { lager, anfragen } = client(antwort(c.response));
  const { movements } = await lager.listStockMovements(c.params as never);
  assert.deepEqual(params(anfragen[0]), c.params);
  traegt(movements, c.response.data.movements, 'movements');
  const [personal, geschenk] = movements;
  assert.deepEqual(personal!.recipient, { kind: 'staff', registerUserId: 'kb1', customerId: null, externalSystem: 'shop', externalId: 'p-7', name: 'Livia Lindmayr' });
  assert.equal(personal!.performedBy, null);
  // Ueberzogen gebucht (allowNegativeStock): 6 Stueck, davon 2 ueber den Bestand.
  assert.equal(personal!.quantityDelta, -6000);
  assert.equal(personal!.exceededStock, true);
  assert.equal(personal!.missingQuantity, 2000);
  assert.equal(personal!.stockAfter!.sellable, -2000);
  assert.equal(personal!.withdrawalValueCents, 782);
  assert.equal(personal!.withdrawalValueSource, 'purchase_price');
  assert.equal(geschenk!.exceededStock, false);
  assert.equal(geschenk!.missingQuantity, 0);
  assert.deepEqual(geschenk!.performedBy, { externalSystem: 'shop', externalId: 'm-3', name: 'Livia Lindmayr', registerUserId: 'kb1' });
  assert.equal(geschenk!.reason, 'withdrawal');
  assert.equal(geschenk!.withdrawalType, 'gift');
  // Ohne Recht costs fehlen die Werte ganz.
  const ohne = (await client(antwort(fall('list_stock_movements').response)).lager.listStockMovements()).movements[0]!;
  assert.equal('withdrawalValueCents' in ohne, false);
  assert.equal(ohne.reason, 'breakage');
  assert.equal(ohne.exceededStock, false);
  assert.equal(ohne.missingQuantity, 0);
});

test('listStockMovements: ein Server vor 1.52.0 sendet die neuen Felder nicht (null, false, 0)', async () => {
  const { reason: _r, withdrawalType: _w, note: _n, recipient: _e, performedBy: _p, exceededStock: _u, missingQuantity: _m, ...alt } = daten('list_stock_movements').movements[0];
  const b = (await client(erfolg({ movements: [alt], nextCursor: null })).lager.listStockMovements()).movements[0]!;
  assert.equal(b.reason, null);
  assert.equal(b.withdrawalType, null);
  assert.equal(b.note, null);
  assert.equal(b.recipient, null);
  assert.equal(b.performedBy, null);
  assert.equal(b.exceededStock, false);
  assert.equal(b.missingQuantity, 0);
});

test('listStockMovements: kaputte neue Felder sind ein Antwortfehler', async () => {
  const b = daten('list_stock_movements_losses_with_costs').movements[0];
  for (const kaputt of [
    { missingQuantity: 0.5 }, { missingQuantity: '0' }, { exceededStock: 'nein' }, { recipient: 'staff:kb1' },
    { performedBy: ['shop'] }, { withdrawalValueCents: 130.5 },
  ]) {
    const { lager } = client(erfolg({ movements: [{ ...b, ...kaputt }], nextCursor: null }));
    await assert.rejects(lager.listStockMovements(), antwortfehler, JSON.stringify(kaputt));
  }
});

// ---- Abgaenge lesen ------------------------------------------------------------------------

test('listStockLosses: Zeitraum und Filter wie gesendet; je Zeile die Bewegung mit Empfaenger-Schluessel und Steuer', async () => {
  const c = fall('list_stock_losses');
  const { lager, anfragen } = client(antwort(c.response));
  const seite = await lager.listStockLosses(c.params as never);
  assert.equal(anfragen[0]!.url, 'https://api.kasseneck.at/v3/listStockLosses');
  assert.deepEqual(params(anfragen[0]), c.params);
  traegt(seite.losses, c.response.data.losses, 'losses');
  assert.equal(seite.nextCursor, null);
  const l: StockLoss = seite.losses[0]!;
  assert.equal(l.recipientKey, 'customer:k1');
  assert.equal(l.taxable, false);
  assert.equal(l.reasonWithoutTax, 'below_gift_limit');
  assert.equal(l.taxMonth, '2026-10');
  assert.equal(l.reversed, false);
  for (const k of ['taxBaseCents', 'taxCents', 'withdrawalValueCents', 'withdrawalValueSource', 'valueDeltaCents']) {
    assert.equal(k in l, false, `ohne Recht costs fehlt ${k} ganz`);
  }
  const mit = fall('list_stock_losses_by_recipient_with_costs');
  const m = (await client(antwort(mit.response)).lager.listStockLosses(mit.params as never)).losses[0]!;
  traegt(m, mit.response.data.losses[0], 'mit');
  assert.equal(m.taxBaseCents, 0);
  assert.equal(m.taxCents, 0);
  assert.equal(m.withdrawalValueCents, 83);
});

test('listStockLosses: vor dem Start null (nicht gerechnet), kein Entnahme-Abgang false und 0', async () => {
  const zeile = daten('list_stock_losses_by_recipient_with_costs').losses[0];
  const vorStart = { ...zeile, recipientKey: null, recipient: null, taxable: null, reasonWithoutTax: undefined, taxBaseCents: null, vatRateBp: null, taxCents: null, taxMonth: null };
  const bruch = { ...zeile, reason: 'breakage', withdrawalType: null, recipientKey: null, recipient: null, taxable: false, reasonWithoutTax: undefined, taxBaseCents: 0, vatRateBp: null, taxCents: 0, taxMonth: null };
  const { losses } = await client(erfolg({ losses: [vorStart, bruch], nextCursor: null })).lager.listStockLosses({ from: '2026-10-01T00:00:00.000Z', to: '2026-10-31T23:00:00.000Z' });
  assert.deepEqual([losses[0]!.taxable, losses[0]!.taxBaseCents, losses[0]!.taxCents, losses[0]!.taxMonth, losses[0]!.reasonWithoutTax], [null, null, null, null, null]);
  assert.deepEqual([losses[1]!.taxable, losses[1]!.taxBaseCents, losses[1]!.vatRateBp, losses[1]!.taxCents], [false, 0, null, 0]);
});

test('listStockLosses: from und to Pflicht, ein Date geht als ISO UTC hinaus; limit 1–200; Seiten ueber nextCursor', async () => {
  const zeile = daten('list_stock_losses').losses[0];
  const { lager, anfragen } = client(
    erfolg({ losses: [zeile], nextCursor: 'c1' }),
    erfolg({ losses: [{ ...zeile, id: 'auto99_0' }], nextCursor: null }),
  );
  const ids: string[] = [];
  const von = new Date(Date.UTC(2026, 9, 1, 6));
  for await (const l of lager.iterateStockLosses({ from: von, to: '2026-10-31T23:00:00.000Z', recipientKey: 'external:shop:p-7' })) ids.push(l.id);
  assert.deepEqual(ids, ['auto45_0', 'auto99_0']);
  assert.deepEqual(params(anfragen[0]), { from: '2026-10-01T06:00:00.000Z', to: '2026-10-31T23:00:00.000Z', recipientKey: 'external:shop:p-7' });
  assert.deepEqual(params(anfragen[1]), { from: '2026-10-01T06:00:00.000Z', to: '2026-10-31T23:00:00.000Z', recipientKey: 'external:shop:p-7', cursor: 'c1' });
  const leer = client();
  for (const [name, q] of [
    ['ohne from', { to: '2026-10-31T23:00:00.000Z' }],
    ['ohne to', { from: '2026-10-01T00:00:00.000Z' }],
    ['ohne Abfrage', undefined],
    ['limit 0', { from: '2026-10-01T00:00:00.000Z', to: '2026-10-31T23:00:00.000Z', limit: 0 }],
    ['kaputtes Date', { from: new Date(Number.NaN), to: '2026-10-31T23:00:00.000Z' }],
  ] as Array<[string, Json | undefined]>) {
    await assert.rejects(leer.lager.listStockLosses(q as never), anfragefehler, name);
  }
  assert.equal(leer.anfragen.length, 0);
  // Die 366 Tage prueft der Server (validation an `to`).
  assert.equal(STOCK_LOSS_PERIOD_MAX_DAYS, 366);
  const c = fall('error_list_stock_losses_period');
  const e = await client(antwort(c.response)).lager.listStockLosses(c.params as never).catch((x: unknown) => x);
  assert.ok(isInventoryError(e, 'validation'));
});

test('listStockLosses: kaputte Zeile ist ein Antwortfehler', async () => {
  const zeile = daten('list_stock_losses_by_recipient_with_costs').losses[0];
  for (const kaputt of [{ taxBaseCents: 0.5 }, { reversed: undefined }, { reversed: 'nein' }, { taxable: 'false' }, { vatRateBp: '1000' }, { id: '' }]) {
    const { lager } = client(erfolg({ losses: [{ ...zeile, ...kaputt }], nextCursor: null }));
    await assert.rejects(lager.listStockLosses({ from: '2026-10-01T00:00:00.000Z', to: '2026-10-31T23:00:00.000Z' }), antwortfehler, JSON.stringify(kaputt));
  }
  const { lager } = client(erfolg({ nextCursor: null }));
  await assert.rejects(lager.listStockLosses({ from: '2026-10-01T00:00:00.000Z', to: '2026-10-31T23:00:00.000Z' }), antwortfehler);
});

// ---- Monatsbericht -------------------------------------------------------------------------

test('getStockLossReport: sendet nur den Monat; der Bericht kommt typisiert, jedes Feld des Drahts im Modell', async () => {
  const c = fall('get_stock_loss_report_with_costs');
  const { lager, anfragen } = client(antwort(c.response));
  const r: StockLossReport = await lager.getStockLossReport({ month: '2026-10' });
  assert.equal(anfragen[0]!.url, 'https://api.kasseneck.at/v3/getStockLossReport');
  assert.deepEqual(params(anfragen[0]), { month: '2026-10' });
  traegt(r, c.response.data.report, 'report');
  assert.equal(r.provisional, true);
  assert.deepEqual(r.notices, ['provisional', 'exceeded_stock', 'gifts_income_tax', 'staff_allowance']);
  // Kennzahl 001 (Eigenverbrauch) hat keinen Satz und keine eigene Steuer.
  assert.deepEqual(r.vatReturn.lines[0], { box: '001', vatRateBp: null, taxBaseCents: 83, taxCents: null });
  assert.deepEqual(r.vatReturn.lines[1], { box: '029', vatRateBp: 1000, taxBaseCents: 83, taxCents: 8 });
  const bruch = r.items[0]!;
  assert.equal(bruch.withdrawalValueCents, null);
  assert.equal(bruch.recipient, null);
  assert.deepEqual(bruch.performedBy, { kind: 'owner', name: null, registerUserId: null, externalSystem: null, externalId: null });
  assert.deepEqual(r.items[3]!.recipient, { kind: 'customer', name: 'Mirela Weinzierl', recipientKey: 'customer:k1' });
  // Ueber /v3 gebucht: der mitgeschickte Kassenbenutzer steht bei gebucht von.
  assert.deepEqual(r.items[3]!.performedBy, { kind: 'api', name: 'Livia Lindmayr', registerUserId: 'kb1', externalSystem: 'shop', externalId: 'm-3' });
  // Die ueberzogene, danach stornierte Entnahme: Fehlmenge und Storno als Kennzeichen, Steuer 0.
  const storniert = r.items[4]!;
  assert.equal(storniert.exceededStock, true);
  assert.equal(storniert.missingQuantity, 2000);
  assert.equal(storniert.reversed, true);
  assert.equal(storniert.taxCents, 0);
  assert.equal(r.staff.people.length, 1);
  assert.equal(r.staff.people[0]!.recipientKey, null, 'Personal ohne Zuordnung');
  assert.equal(r.gifts.recipients[0]!.overLimit, false);
  assert.equal(r.stockValue.reductionCents, 3653);
  assert.equal(r.checksum.length, 64);
});

test('getStockLossReport: ohne Recht costs inventory_api_not_enabled; Monat falsch geformt geht nicht hinaus', async () => {
  const c = fall('error_get_stock_loss_report_costs');
  const e = await client(antwort(c.response)).lager.getStockLossReport({ month: '2026-10' }).catch((x: unknown) => x);
  assert.ok(isInventoryError(e, 'inventory_api_not_enabled'));
  const { lager, anfragen } = client();
  for (const month of ['2026-13', '2026-1', '26-10', '', undefined, 202610]) {
    await assert.rejects(lager.getStockLossReport({ month } as never), anfragefehler, String(month));
  }
  await assert.rejects(lager.getStockLossReport(undefined as never), anfragefehler);
  await assert.rejects(lager.getStockLossReport({ month: '2026-10', timeoutMs: 0 }), anfragefehler);
  assert.equal(anfragen.length, 0);
});

test('getStockLossReport: kaputter Bericht ist ein Antwortfehler; eine Datei statt Daten auch', async () => {
  const r = daten('get_stock_loss_report_with_costs').report;
  const item = r.items[0];
  for (const kaputt of [
    { provisional: 'ja' }, { ruleVersions: ['1'] }, { giftLimitCents: 40.5 }, { items: 'keine' },
    { items: [{ ...item, stockValueCents: 9.6 }] }, { items: [{ ...item, priceMissing: undefined }] },
    { vatReturn: { ...r.vatReturn, lines: [{ box: '001', taxBaseCents: '213' }] } },
    { gifts: { ...r.gifts, withoutRecipient: null } }, { stockValue: { ...r.stockValue, reductionCents: undefined } },
    { notices: [1] }, { checksum: 7 },
  ]) {
    const { lager } = client(erfolg({ report: { ...r, ...kaputt } }));
    await assert.rejects(lager.getStockLossReport({ month: '2026-10' }), antwortfehler, JSON.stringify(kaputt).slice(0, 80));
  }
  await assert.rejects(client(erfolg({})).lager.getStockLossReport({ month: '2026-10' }), antwortfehler);
  const pdf = datei(new TextEncoder().encode('%PDF-1.7'), { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename=stock-losses-2026-10.pdf' });
  await assert.rejects(client(pdf).lager.getStockLossReport({ month: '2026-10' }), antwortfehler);
});

test('downloadStockLossReport: CSV und PDF als Datei mit Namen und Inhaltstyp des Servers; Bytes unveraendert (BOM bleibt)', async () => {
  const csv = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Monat;2026-10\r\nArtikel;Butterkipferl\r\n')]);
  const pdf = new TextEncoder().encode('%PDF-1.7\n%Beispiel\n');
  const { lager, anfragen } = client(
    datei(csv, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'inline; filename=stock-losses-2026-10.csv' }),
    datei(pdf, { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename=stock-losses-2026-10.pdf' }),
  );
  const a = await lager.downloadStockLossReport({ month: '2026-10', format: 'csv' });
  assert.deepEqual(params(anfragen[0]), { month: '2026-10', format: 'csv' });
  assert.equal(anfragen[0]!.url, 'https://api.kasseneck.at/v3/getStockLossReport');
  assert.deepEqual(a, { format: 'csv', bytes: csv, fileName: 'stock-losses-2026-10.csv', contentType: 'text/csv; charset=utf-8' });
  assert.deepEqual([...a.bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const b = await lager.downloadStockLossReport({ month: '2026-10', format: 'pdf' });
  assert.deepEqual(params(anfragen[1]), { month: '2026-10', format: 'pdf' });
  assert.deepEqual(b, { format: 'pdf', bytes: pdf, fileName: 'stock-losses-2026-10.pdf', contentType: 'application/pdf' });
  assert.deepEqual([...STOCK_LOSS_REPORT_FILE_FORMATS], ['pdf', 'csv']);
  // Der Name kommt wirklich aus der Kopfzeile (ohne Anfuehrungszeichen, wie der Server sie sendet), nicht aus der Vorgabe.
  const anders = await client(datei(csv, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'inline; filename=abgaenge-oktober.csv' }))
    .lager.downloadStockLossReport({ month: '2026-10', format: 'csv' });
  assert.equal(anders.fileName, 'abgaenge-oktober.csv');
});

test('downloadStockLossReport: ohne Namen und Typ im Kopf gelten stock-losses-<Monat> und der Typ des Formats', async () => {
  const csv = new TextEncoder().encode('Monat;2026-10\r\n');
  const { lager } = client(datei(csv, { 'content-disposition': 'inline' }));
  const a = await lager.downloadStockLossReport({ month: '2026-10', format: 'csv' });
  assert.equal(a.fileName, 'stock-losses-2026-10.csv');
  assert.equal(a.contentType, 'text/csv; charset=utf-8');
});

test('downloadStockLossReport: Fehler als Huelle bleibt der Fehler; Daten statt Datei sind ein Antwortfehler; json und fremdes Format gehen nicht hinaus', async () => {
  const c = fall('error_get_stock_loss_report_costs');
  const e = await client(antwort(c.response)).lager.downloadStockLossReport({ month: '2026-10', format: 'pdf' }).catch((x: unknown) => x);
  assert.ok(isInventoryError(e, 'inventory_api_not_enabled'));
  assert.equal((e as KasseneckApiError).outcome, 'rejected');
  await assert.rejects(client(antwort(fall('get_stock_loss_report_with_costs').response)).lager.downloadStockLossReport({ month: '2026-10', format: 'csv' }), antwortfehler);
  const { lager, anfragen } = client();
  for (const format of ['json', 'xlsx', undefined, 'PDF']) {
    await assert.rejects(lager.downloadStockLossReport({ month: '2026-10', format } as never), anfragefehler, String(format));
  }
  await assert.rejects(lager.downloadStockLossReport({ month: '2026-1', format: 'csv' }), anfragefehler);
  assert.equal(anfragen.length, 0);
});

test('Monatsbericht: eigenes Zeitlimit je Aufruf (Vorgabe 130 s, der Server rechnet bis 120 s), timeoutMs setzbar', async () => {
  assert.equal(STOCK_LOSS_REPORT_TIMEOUT_MS, 130_000);
  const haengt: FetchLike = (_url, init) => new Promise((_, ablehnen) => {
    init.signal.addEventListener('abort', () => ablehnen(new Error('abgebrochen')), { once: true });
  });
  // Das allgemeine Zeitlimit des Clients (hier 5 s) gilt fuer den Bericht nicht; timeoutMs je Aufruf schon.
  const lager = createInventoryClient({ apiKey: API_KEY, fetch: haengt, timeoutMs: 5_000 });
  const start = Date.now();
  const e = await lager.downloadStockLossReport({ month: '2026-10', format: 'pdf', timeoutMs: 15 }).catch((x: unknown) => x);
  assert.ok(e instanceof KasseneckNetworkError && e.timedOut);
  assert.equal(e.timeoutMs, 15);
  assert.equal(e.outcome, 'rejected');
  const j = await lager.getStockLossReport({ month: '2026-10', timeoutMs: 15 }).catch((x: unknown) => x);
  assert.ok(j instanceof KasseneckNetworkError && j.timedOut && j.timeoutMs === 15);
  assert.ok(Date.now() - start < 4_000);
});

test('Monatsbericht: ein kurzes Zeitlimit des Clients bricht den Bericht nicht ab (Vorgabe je Aufruf gilt, auch nach oben)', async () => {
  const bericht = fall('get_stock_loss_report_with_costs').response;
  const csv = new TextEncoder().encode('Monat;2026-10\r\n');
  let n = 0;
  // Antwortet erst nach 80 ms; das Zeitlimit des Clients (20 ms) waere da laengst abgelaufen.
  const langsam: FetchLike = (_url, init) => new Promise((erfuellen, ablehnen) => {
    init.signal.addEventListener('abort', () => ablehnen(new Error('abgebrochen')), { once: true });
    const r = n++ === 0 ? antwort(bericht) : datei(csv, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'inline; filename=stock-losses-2026-10.csv' });
    setTimeout(() => erfuellen(r), 80);
  });
  const lager = createInventoryClient({ apiKey: API_KEY, fetch: langsam, timeoutMs: 20 });
  const r = await lager.getStockLossReport({ month: '2026-10' });
  assert.equal(r.month, '2026-10');
  const f = await lager.downloadStockLossReport({ month: '2026-10', format: 'csv' });
  assert.deepEqual(f.bytes, csv);
});

test('Monatsbericht als freie Funktion: mit createFileOrDataTransport von der Paketwurzel', async () => {
  const csv = new TextEncoder().encode('﻿Monat;2026-10\r\n');
  const antworten = [
    antwort(fall('get_stock_loss_report_with_costs').response),
    datei(csv, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'inline; filename=stock-losses-2026-10.csv' }),
  ];
  const gesendet: Json[] = [];
  const transport = createFileOrDataTransport({
    auth: inventoryKeyAuth({ apiKey: API_KEY }),
    fetch: async (_url, init) => {
      gesendet.push(JSON.parse(String(init.body)).params);
      return antworten.shift()!;
    },
  });
  const r = await getStockLossReport(transport, { month: '2026-10' });
  assert.equal(r.month, '2026-10');
  const f = await downloadStockLossReport(transport, { month: '2026-10', format: 'csv' });
  assert.deepEqual(f.bytes, csv);
  assert.deepEqual(gesendet, [{ month: '2026-10' }, { month: '2026-10', format: 'csv' }]);
});

test('Datei-oder-Daten-Weg: Content-Disposition inline ist eine Datei wie attachment; ohne die Kopfzeile bleibt es die Huelle', async () => {
  const bytes = new TextEncoder().encode('{"status":"success","data":{}}');
  const transport = createFileOrDataTransport({
    auth: inventoryKeyAuth({ apiKey: API_KEY }),
    fetch: async () => datei(bytes, { 'content-type': 'application/json', 'content-disposition': 'INLINE; filename="bericht.json"' }),
  });
  const r = await transport('getStockLossReport', { month: '2026-10' });
  assert.ok('file' in r);
  assert.deepEqual(r.file, { bytes, fileName: 'bericht.json', contentType: 'application/json' });
  const huelle = createFileOrDataTransport({ auth: inventoryKeyAuth({ apiKey: API_KEY }), fetch: async () => datei(bytes, { 'content-type': 'application/json' }) });
  assert.deepEqual(await huelle('getStockLossReport', { month: '2026-10' }), { data: {} });
  // Ein anderer Typ (form-data u. ae.) ist keine Datei.
  const fremd = createFileOrDataTransport({ auth: inventoryKeyAuth({ apiKey: API_KEY }), fetch: async () => datei(bytes, { 'content-type': 'application/json', 'content-disposition': 'form-data; name="x"' }) });
  assert.deepEqual(await fremd('getStockLossReport', { month: '2026-10' }), { data: {} });
});
