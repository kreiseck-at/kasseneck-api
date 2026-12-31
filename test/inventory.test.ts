import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createInventoryClient,
  inventoryKeyAuth,
  verifyInventoryWebhookSignature,
  parseInventoryWebhookEvent,
  isInventoryError,
  isInventoryErrorCode,
  inventoryErrorCode,
  inventoryFieldErrors,
  inventoryRetryAfterSec,
  INVENTORY_ENDPOINTS,
  INVENTORY_WEBHOOK_EVENTS,
  RECEIPT_WEBHOOK_EVENTS,
  INVENTORY_WEBHOOK_ENVELOPE_FIELDS,
  INVENTORY_ERROR_CODES,
  INVENTORY_REQUEST_ERROR_CODES,
  LOCATION_TYPES,
  STOCK_MOVEMENT_TYPES,
  STOCK_MOVEMENT_SOURCES,
  STOCK_CONDITIONS,
  STOCK_CHANGE_CAUSES,
  WEBHOOK_DELIVERY_STATUSES,
  INVENTORY_WARNING_CODES,
  STOCK_KINDS,
  STOCK_LOSS_REASONS,
  WITHDRAWAL_TYPES,
  LANDED_COST_TYPES,
  LANDED_COST_ALLOCATIONS,
  RESERVATION_STATUSES,
  STOCKTAKE_STATUSES,
  STOCKTAKE_TYPES,
  STOCKTAKE_SCOPE_TYPES,
  STOCKTAKE_CHECK_REASONS,
  STOCKTAKE_NOT_BOOKED_REASONS,
  STOCKTAKE_SOURCES,
  STOCKTAKE_ACTOR_TYPES,
  STOCKTAKE_INVENTORY_AS_OF,
  STOCK_LOSS_RECIPIENT_KINDS,
  WITHDRAWAL_VALUE_SOURCES,
  STOCK_LOSS_REASONS_WITHOUT_TAX,
  STOCK_LOSS_TAX_LINE_KINDS,
  STOCK_LOSS_ACTOR_KINDS,
  STOCK_LOSS_REPORT_NOTICES,
  type Article,
  type InventoryWebhookEvent,
} from '../src/inventory/index.js';
import { ALL_CALLS, PUBLIC_CALLS } from '../src/client/aufrufe.js';
import { KasseneckApiError, KasseneckAuthError, KasseneckValidationError } from '../src/client/errors.js';
import type { FetchLike, HttpRequestInit, HttpResponseLike } from '../src/client/transport.js';
import { randUndAnmeldung } from './kassenweg-codes.js';

/*
 * Lager-API lesen und Konto-Webhooks (Backend Stufe 5a) gegen den
 * Vertrags-Export `fixtures/v3/v3-vokabular.json`: Endpunkte, Kataloge,
 * Feldnamen der Schemata und Ereignisse kommen aus dem Vertrag, nie aus diesem
 * Test. Die Drahtbeispiele folgen den Ansichten des Backends
 * (`lager-api-core.artikelAussen`, `bestandZeileAussen`,
 * `bewegungZeileAussen`, `konto-webhook-core.webhookAnsicht`/
 * `zustellungAnsicht`/`beispielNutzlast`), alle Daten erfunden.
 */

type Json = Record<string, any>;
const VOKABULAR = JSON.parse(readFileSync(new URL('../../fixtures/v3/v3-vokabular.json', import.meta.url), 'utf8')) as Json;
const API_KEY = 'kr_test_Beispielschluessel0123456789';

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
// Wie gemeinsam/antwort.js: der Code steht in data.code und daneben.
const fehler = (message: string, data: Json) => antwort({ status: 'error', message, data, code: data['code'] });

function attrappe(...antworten: HttpResponseLike[]): { fetch: FetchLike; anfragen: Aufzeichnung[] } {
  const anfragen: Aufzeichnung[] = [];
  let i = 0;
  const fetch: FetchLike = async (url, init) => {
    anfragen.push({ url, init });
    const naechste = antworten[i++];
    if (!naechste) throw new Error('Attrappe: keine Antwort mehr vorbereitet');
    return naechste;
  };
  return { fetch, anfragen };
}
const params = (a: Aufzeichnung | undefined): Json => JSON.parse(String(a?.init.body)).params;
const client = (...antworten: HttpResponseLike[]) => {
  const a = attrappe(...antworten);
  return { lager: createInventoryClient({ apiKey: API_KEY, fetch: a.fetch }), anfragen: a.anfragen };
};

// ---- Drahtbeispiele aus dem Vertrag ------------------------------------------
// `fixtures/v3/antworten/lager.json`: echte Antworten der Lager-Endpunkte unter
// /v3, erzeugt im Backend aus einem erfundenen Konto (Baeckerei Kornblum),
// dazu die zugestellten Webhook-Ereignisse. Nichts davon ist hier gebaut.

const LAGER = JSON.parse(readFileSync(new URL('../../fixtures/v3/antworten/lager.json', import.meta.url), 'utf8')) as Json;
function fall(name: string): Json {
  const c = (LAGER.cases as Json[]).find((x) => x.name === name);
  if (!c) throw new Error(`antworten/lager.json: kein Fall ${name}`);
  return c;
}
const daten = (name: string): Json => fall(name).response.data as Json;
const ARTIKEL: Json = daten('get_article').article;
const BESTAND: Json = daten('get_stock').stock[0];
const STANDORTE: Json[] = daten('list_locations').locations;
const BEWEGUNG: Json = daten('list_stock_movements').movements[0];
const WEBHOOK: Json = daten('list_webhooks').webhooks[0];
const ZUSTELLUNG: Json = daten('list_webhook_deliveries').deliveries[0];

// ---- Vertrag ------------------------------------------------------------------

const AEUSSER = (namen: string[]) => namen.map((n) => (VOKABULAR.names as Record<string, string>)[n] ?? n);

test('Lager-API: INVENTORY_ENDPOINTS sind die 52 zusammenhaengenden Endpunkte von Stufe 5a, 5b, 5c, der Inventur und der Lieferungen in endpoints.public, dahinter die zwei der Abgaenge (1.52.0), in Vertragsreihenfolge', () => {
  const oeffentlich = AEUSSER(VOKABULAR.endpoints.public as string[]);
  const start = oeffentlich.indexOf('getArticle');
  assert.ok(start > 0, 'getArticle fehlt im Vertrag');
  assert.deepEqual([...INVENTORY_ENDPOINTS.slice(0, 52)], oeffentlich.slice(start, start + 52));
  assert.equal(INVENTORY_ENDPOINTS.length, 54);
  assert.deepEqual(oeffentlich.slice(start + 52), [
    'orderSignatureCard', 'getSignatureCardOrder', 'listReceipts', 'createDepExport', 'getDepExport', 'getDepExportFile', 'createDepHandoverLink', 'revokeDepHandoverLink',
    'registerTerminalDevice', 'getTerminalAccess', 'claimTerminal', 'requestTerminalCode', 'getTerminalCode', 'reportTerminalLogin', 'reportTerminalReady', 'unfixTerminal', 'listDepositTypes',
    'getEwpReport', 'setEwpExtraQuantities', 'listStockLosses', 'getStockLossReport',
    'listVoucherTypes', 'checkVoucher', 'reprintVoucherLabel',
  ], 'hinter der Lager-API folgen nur die Signaturkarten-Bestellung, die Belegliste, der DEP-Export, das Kartenterminal, die Pfandarten, die EWP-Meldung, (seit 1.52.0) die Abgaenge der Lager-API und (seit 1.55.0) die Gutscheine mit API-Schluessel');
  // Seit 1.52.0 (Ware ausbuchen): die zwei Lese-Aufrufe stehen im Vertrag hinter der EWP-Meldung, im Paket hinter den Lieferungen.
  const abgaenge = oeffentlich.indexOf('listStockLosses');
  assert.deepEqual(INVENTORY_ENDPOINTS.slice(52), oeffentlich.slice(abgaenge, abgaenge + 2));
  assert.equal(INVENTORY_ENDPOINTS[13], 'listWebhookDeliveries');
  assert.equal(INVENTORY_ENDPOINTS[26], 'listReservations');
  assert.equal(INVENTORY_ENDPOINTS[31], 'addVariant');
  assert.equal(INVENTORY_ENDPOINTS[32], 'createStocktake');
  assert.equal(INVENTORY_ENDPOINTS[43], 'getStocktakePdf');
  // Seit 1.47.0 die Lieferungen (Wareneingang gegen erwartete Lieferung) hinter der Inventur.
  assert.deepEqual(INVENTORY_ENDPOINTS.slice(44, 52), [
    'listInboundDeliveries', 'getInboundDelivery', 'listInboundDeliveryCounts', 'startInboundDelivery',
    'recordInboundDeliveryCounts', 'voidInboundDeliveryCount', 'closeInboundDelivery', 'learnArticleCode',
  ]);
  assert.deepEqual(INVENTORY_ENDPOINTS.slice(52), ['listStockLosses', 'getStockLossReport']);
  for (const name of INVENTORY_ENDPOINTS) {
    assert.ok((PUBLIC_CALLS as readonly string[]).includes(name), `${name} fehlt in PUBLIC_CALLS`);
    assert.ok((ALL_CALLS as readonly string[]).includes(name), `${name} fehlt in ALL_CALLS`);
    assert.ok(VOKABULAR.schemas[name], `${name}: kein Schema im Vertrag`);
  }
});

test('Lager-API: die Wertlisten sind die Kataloge des Vertrags (aussen, in Katalogreihenfolge)', () => {
  const werte = (k: string) => Object.values(VOKABULAR.catalogs[k] as Record<string, string>);
  assert.deepEqual([...LOCATION_TYPES], werte('STANDORT_TYP'));
  assert.deepEqual([...STOCK_MOVEMENT_TYPES], werte('BEWEGUNG_ART'));
  assert.deepEqual([...STOCK_MOVEMENT_SOURCES], werte('BEWEGUNG_QUELLE'));
  assert.deepEqual([...STOCK_CONDITIONS], werte('LAGER_ZUSTAND'));
  assert.deepEqual([...STOCK_CHANGE_CAUSES], werte('LAGER_URSACHE'));
  assert.deepEqual([...WEBHOOK_DELIVERY_STATUSES], werte('ZUSTELLUNG'));
  assert.deepEqual([...STOCK_LOSS_REASONS], werte('LAGER_ABGANG_GRUND'));
  assert.deepEqual([...WITHDRAWAL_TYPES], werte('LAGER_ENTNAHME_ART'));
  assert.deepEqual([...LANDED_COST_TYPES], werte('LAGER_NEBENKOSTEN_ART'));
  assert.deepEqual([...LANDED_COST_ALLOCATIONS], werte('LAGER_VERTEILUNG'));
  assert.deepEqual([...RESERVATION_STATUSES], werte('RESERVIERUNG_STATUS'));
  assert.equal(STOCK_MOVEMENT_TYPES.at(-1), 'reservation', 'neue Bewegungsart hinten (gespeicherte Reihenfolgen bleiben gueltig)');
  assert.deepEqual([...INVENTORY_WARNING_CODES], VOKABULAR.warningCodes.inventory);
  // Inventur (1.8.0): die Kataloge INVENTUR_*, aussen und in Katalogreihenfolge.
  assert.deepEqual([...STOCKTAKE_STATUSES], werte('INVENTUR_STATUS'));
  assert.deepEqual([...STOCKTAKE_TYPES], werte('INVENTUR_ART'));
  assert.deepEqual([...STOCKTAKE_SCOPE_TYPES], werte('INVENTUR_UMFANG'));
  assert.deepEqual([...STOCKTAKE_CHECK_REASONS], werte('INVENTUR_PRUEFGRUND'));
  assert.deepEqual([...STOCKTAKE_NOT_BOOKED_REASONS], werte('INVENTUR_NICHT_GEBUCHT'));
  assert.deepEqual([...STOCKTAKE_SOURCES], werte('INVENTUR_QUELLE'));
  assert.deepEqual([...STOCKTAKE_ACTOR_TYPES], werte('INVENTUR_AKTEUR'));
  assert.deepEqual([...STOCKTAKE_INVENTORY_AS_OF], werte('INVENTUR_INVENTAR_ZUM'));
  // Ware ausbuchen (1.52.0): Betriebsverbrauch hinten an den Gruenden, dazu die neuen Kataloge.
  assert.equal(STOCK_LOSS_REASONS.at(-1), 'internal_use', 'neuer Grund hinten (gespeicherte Reihenfolgen bleiben gueltig)');
  assert.deepEqual([...STOCK_LOSS_RECIPIENT_KINDS], werte('LAGER_EMPFAENGER_ART'));
  assert.deepEqual([...WITHDRAWAL_VALUE_SOURCES], werte('LAGER_ENTNAHME_QUELLE'));
  assert.deepEqual([...STOCK_LOSS_REASONS_WITHOUT_TAX], werte('LAGER_GRUND_OHNE_STEUER'));
  assert.deepEqual([...STOCK_LOSS_TAX_LINE_KINDS], werte('LAGER_STEUERZEILE_ART'));
  assert.deepEqual([...STOCK_LOSS_ACTOR_KINDS], werte('LAGER_AKTEUR_ART'));
  assert.deepEqual([...STOCK_LOSS_REPORT_NOTICES], werte('LAGER_BERICHT_HINWEIS'));
  assert.deepEqual(INVENTORY_WARNING_CODES.slice(-3), ['exceeded_stock', 'recipient_missing', 'recipient_link_conflict']);
  assert.deepEqual(VOKABULAR.schemas.listStockLosses.paramWerte, { reason: { $catalog: 'LAGER_ABGANG_GRUND' }, withdrawalType: { $catalog: 'LAGER_ENTNAHME_ART' } });
  assert.deepEqual(VOKABULAR.schemas.recordStockLoss.werte, {
    'preview[].withdrawalValueSource': { $catalog: 'LAGER_ENTNAHME_QUELLE' }, 'preview[].reasonWithoutTax': { $catalog: 'LAGER_GRUND_OHNE_STEUER' },
  });
  for (const [k, katalog] of Object.entries({
    'losses[].recipient.kind': 'LAGER_EMPFAENGER_ART', 'losses[].withdrawalValueSource': 'LAGER_ENTNAHME_QUELLE', 'losses[].reasonWithoutTax': 'LAGER_GRUND_OHNE_STEUER',
  })) assert.deepEqual(VOKABULAR.schemas.listStockLosses.werte[k], { $catalog: katalog }, k);
  for (const [k, katalog] of Object.entries({
    'report.items[].performedBy.kind': 'LAGER_AKTEUR_ART', 'report.laterChanges[].kind': 'LAGER_STEUERZEILE_ART', 'report.notices[]': 'LAGER_BERICHT_HINWEIS',
    'report.items[].recipient.kind': 'LAGER_EMPFAENGER_ART', 'report.stockValue.byReason[].reason': 'LAGER_ABGANG_GRUND',
  })) assert.deepEqual(VOKABULAR.schemas.getStockLossReport.werte[k], { $catalog: katalog }, k);
  assert.deepEqual(VOKABULAR.schemas.createStocktake.paramWerte, { 'scope.type': { $catalog: 'INVENTUR_UMFANG' }, type: { $catalog: 'INVENTUR_ART' } });
  assert.deepEqual(VOKABULAR.schemas.listStocktakes.paramWerte, { status: { $catalog: 'INVENTUR_STATUS' } });
  assert.deepEqual(VOKABULAR.schemas.recordStocktakeCount.paramWerte, { condition: { $catalog: 'LAGER_ZUSTAND' } });
  assert.deepEqual(VOKABULAR.schemas.recountStocktake.paramWerte, { 'items[].condition': { $catalog: 'LAGER_ZUSTAND' } });
  // Die Schemata verweisen wirklich auf diese Kataloge.
  assert.deepEqual(VOKABULAR.schemas.listLocations.werte['locations[].type'], { $catalog: 'STANDORT_TYP' });
  assert.deepEqual(VOKABULAR.schemas.listStockMovements.werte['movements[].type'], { $catalog: 'BEWEGUNG_ART' });
  assert.deepEqual(VOKABULAR.schemas.listStockMovements.werte['movements[].source.type'], { $catalog: 'BEWEGUNG_QUELLE' });
  assert.deepEqual(VOKABULAR.schemas.listStockMovements.werte['movements[].condition'], { $catalog: 'LAGER_ZUSTAND' });
  assert.deepEqual(VOKABULAR.schemas.listWebhookDeliveries.werte['deliveries[].status'], { $catalog: 'ZUSTELLUNG' });
  assert.deepEqual(VOKABULAR.events['stock.changed'].werte.cause, { $catalog: 'LAGER_URSACHE' });
  assert.deepEqual(VOKABULAR.schemas.recordStockLoss.paramWerte, {
    reason: { $catalog: 'LAGER_ABGANG_GRUND' }, withdrawalType: { $catalog: 'LAGER_ENTNAHME_ART' }, condition: { $catalog: 'LAGER_ZUSTAND' },
    'recipient.kind': { $catalog: 'LAGER_EMPFAENGER_ART' },
  });
  assert.deepEqual(VOKABULAR.schemas.changeStockCondition.paramWerte, { from: { $catalog: 'LAGER_ZUSTAND' }, to: { $catalog: 'LAGER_ZUSTAND' } });
  assert.deepEqual(VOKABULAR.schemas.receiveGoods.paramWerte, { allocation: { $catalog: 'LAGER_VERTEILUNG' }, 'landedCosts[].type': { $catalog: 'LAGER_NEBENKOSTEN_ART' } });
  assert.deepEqual(VOKABULAR.schemas.listReservations.paramWerte, { status: { $catalog: 'RESERVIERUNG_STATUS' } });
  for (const name of ['createReservation', 'extendReservation', 'releaseReservation', 'getReservation'] as const) {
    assert.deepEqual(VOKABULAR.schemas[name].werte, { 'reservation.status': { $catalog: 'RESERVIERUNG_STATUS' } }, name);
  }
  for (const e of ['reservation.expired', 'reservation.released', 'reservation.redeemed']) {
    assert.deepEqual(VOKABULAR.events[e].werte, { status: { $catalog: 'RESERVIERUNG_STATUS' } }, e);
  }
  // stockKind ist kein Katalog des Vokabulars: jeder Artikel im Vertrag traegt einen Wert aus STOCK_KINDS.
  const arten = new Set<string>();
  for (const c of LAGER.cases as Json[]) {
    const d = c.response.data ?? {};
    for (const a of [d.article, ...(d.articles ?? [])]) if (a) arten.add(a.stockKind);
  }
  assert.deepEqual([...arten].sort(), [...STOCK_KINDS].filter((k) => arten.has(k)).sort());
  assert.ok(arten.has('quantity'));
});

test('Lager-API: INVENTORY_WEBHOOK_EVENTS sind genau die Konto-Ereignisse des Vertrags, in der Reihenfolge von listWebhooks', () => {
  const imVertrag = Object.keys(VOKABULAR.events).filter((e) => /^(stock|article|reservation|variant_group|receipt)\./.test(e));
  assert.deepEqual([...INVENTORY_WEBHOOK_EVENTS].sort(), imVertrag.sort());
  assert.deepEqual([...INVENTORY_WEBHOOK_EVENTS], daten('list_webhooks').events);
  // Angehaengt wird hinten: 5b die Reservierung, 5c die Variantengruppen, dann die Beleg-Webhooks.
  assert.deepEqual(INVENTORY_WEBHOOK_EVENTS.slice(5, 8), ['reservation.expired', 'reservation.released', 'reservation.redeemed']);
  assert.deepEqual(INVENTORY_WEBHOOK_EVENTS.slice(8, 10), ['variant_group.created', 'variant_group.updated']);
  assert.deepEqual(INVENTORY_WEBHOOK_EVENTS.slice(-2), ['receipt.created', 'receipt.cancelled']);
  assert.deepEqual(INVENTORY_WEBHOOK_EVENTS.slice(-2), [...RECEIPT_WEBHOOK_EVENTS]);
  assert.deepEqual([...INVENTORY_WEBHOOK_ENVELOPE_FIELDS], ['id', 'type', 'createdAt', 'accountId', 'test', 'data']);
});

/** Die aeusseren Schluessel eines Schema-Eintrags (ohne `__`). */
const schluessel = (schema: Json): string[] => Object.keys(schema).filter((k) => k !== '__');

test('Lager-API: jedes Feld der Schemata kommt im gelesenen Modell an (Artikel, Bestand, Standort, Bewegung)', async () => {
  const { lager } = client(
    erfolg({ article: { ...ARTIKEL, purchasePriceMicros: 1_234_500 } }),
    erfolg({ stock: [BESTAND] }),
    erfolg({ locations: STANDORTE }),
    erfolg({
      movements: [{
        ...BEWEGUNG, valueDeltaCents: -90, consumedValueCents: 90, withdrawalValueCents: null, withdrawalValueSource: null,
        lots: [{ ...BEWEGUNG.lots[0], valueCents: 90 }],
      }],
      nextCursor: null,
    }),
    // Ein Abgang mit Empfaenger, gebucht von und Entnahmewert (Recht costs, seit 1.52.0).
    erfolg(daten('list_stock_movements_losses_with_costs')),
  );
  const artikel = await lager.getArticle('roggenbrot');
  for (const k of schluessel(VOKABULAR.schemas.getArticle.data.article)) assert.ok(k in artikel, `Article.${k}`);
  for (const k of VOKABULAR.articleFields.outer as string[]) {
    // Die Lager-API sendet den Kern; Kassenfelder (Kachel, Mengenregel …) nicht.
    if (k in ARTIKEL) assert.ok(k in artikel, `Article.${k}`);
  }
  const { stock } = await lager.getStock('roggenbrot');
  for (const k of schluessel(VOKABULAR.schemas.getStock.data.stock[0])) assert.ok(k in stock[0]!, `StockLevel.${k}`);
  const standorte = await lager.listLocations();
  const s = VOKABULAR.schemas.listLocations.data.locations[0];
  const mitAdresse = standorte.find((x) => x.address)!;
  for (const k of schluessel(s)) assert.ok(k in mitAdresse, `Location.${k}`);
  for (const k of schluessel(s.address)) assert.ok(k in mitAdresse.address!, `Location.address.${k}`);
  const { movements } = await lager.listStockMovements();
  const m = VOKABULAR.schemas.listStockMovements.data.movements[0];
  const b = movements[0]!;
  for (const k of schluessel(m)) assert.ok(k in b, `StockMovement.${k}`);
  for (const k of schluessel(m.stockAfter)) assert.ok(k in b.stockAfter!, `StockMovement.stockAfter.${k}`);
  for (const k of schluessel(m.source)) assert.ok(k in b.source!, `StockMovement.source.${k}`);
  for (const k of schluessel(m.lots[0])) assert.ok(k in b.lots[0]!, `StockMovement.lots.${k}`);
  const abgang = (await lager.listStockMovements()).movements[1]!;
  for (const k of schluessel(m)) assert.ok(k in abgang, `StockMovement.${k} (Abgang)`);
  for (const k of schluessel(m.recipient)) assert.ok(k in abgang.recipient!, `StockMovement.recipient.${k}`);
  for (const k of schluessel(m.performedBy)) assert.ok(k in abgang.performedBy!, `StockMovement.performedBy.${k}`);
});

test('Lager-API: jedes Feld der Webhook-Schemata kommt im gelesenen Modell an', async () => {
  const { lager } = client(erfolg({ webhooks: [WEBHOOK], events: [...INVENTORY_WEBHOOK_EVENTS] }), erfolg({ deliveries: [ZUSTELLUNG] }));
  const { webhooks } = await lager.listWebhooks();
  for (const k of schluessel(VOKABULAR.schemas.listWebhooks.data.webhooks[0])) assert.ok(k in webhooks[0]!, `InventoryWebhook.${k}`);
  const [z] = await lager.listWebhookDeliveries();
  for (const k of schluessel(VOKABULAR.schemas.listWebhookDeliveries.data.deliveries[0])) assert.ok(k in z!, `InventoryWebhookDelivery.${k}`);
});

// Jeder Fall aus antworten/lager.json durch den Client: gesendet wird genau, was
// das Backend bekam, und die echte Antwort liest sich (Erfolg) bzw. ergibt den
// Code des Falls (Fehler). Lehnt der Client eine Anfrage schon vorher ab, ist
// das ein Anfragefehler, nie ein stiller Erfolg.
type Lager = ReturnType<typeof createInventoryClient>;
const RUFE: Record<string, (l: Lager, p: Json) => Promise<unknown>> = {
  getArticle: (l, p) => l.getArticle(p['articleId']),
  listArticles: (l, p) => l.listArticles(p),
  lookupArticleByCode: (l, p) => l.lookupArticleByCode(p['code']),
  listLocations: (l) => l.listLocations(),
  getStock: (l, p) => l.getStock(p['articleId']),
  listStock: (l, p) => l.listStock(p),
  listStockMovements: (l, p) => l.listStockMovements(p),
  createWebhook: (l, p) => l.createWebhook(p as never),
  updateWebhook: (l, { webhookId, ...rest }) => l.updateWebhook(webhookId, rest),
  deleteWebhook: (l, p) => l.deleteWebhook(p['webhookId']),
  listWebhooks: (l) => l.listWebhooks(),
  sendWebhookTest: (l, p) => l.sendWebhookTest(p['webhookId'], p['event']),
  rotateWebhookSecret: (l, p) => l.rotateWebhookSecret(p['webhookId']),
  listWebhookDeliveries: (l, p) => l.listWebhookDeliveries(p),
  createArticle: (l, p) => l.createArticle(p as never),
  updateArticle: (l, p) => l.updateArticle(p as never),
  deactivateArticle: (l, p) => l.deactivateArticle(p as never),
  // Die Vorschau ist ein eigener Aufruf: dryRun gehoert nicht in die Buchung.
  receiveGoods: (l, { dryRun, ...p }) => (dryRun === true ? l.previewGoodsReceipt(p as never) : l.receiveGoods(p as never)),
  transferStock: (l, p) => l.transferStock(p as never),
  // Wie beim Wareneingang: die Vorschau (dryRun) ist ein eigener Aufruf.
  recordStockLoss: (l, { dryRun, ...p }) => (dryRun === true ? l.previewStockLoss(p as never) : l.recordStockLoss(p as never)),
  changeStockCondition: (l, p) => l.changeStockCondition(p as never),
  reverseStockMovement: (l, p) => l.reverseStockMovement(p as never),
  createReservation: (l, p) => l.createReservation(p as never),
  extendReservation: (l, p) => l.extendReservation(p as never),
  releaseReservation: (l, p) => l.releaseReservation(p as never),
  getReservation: (l, p) => l.getReservation(p['reservationId']),
  listReservations: (l, p) => l.listReservations(p),
  createVariantGroup: (l, p) => l.createVariantGroup(p as never),
  updateVariantGroup: (l, p) => l.updateVariantGroup(p as never),
  getVariantGroup: (l, p) => l.getVariantGroup(p['variantGroupId']),
  listVariantGroups: (l, p) => l.listVariantGroups(p),
  addVariant: (l, p) => l.addVariant(p as never),
  createStocktake: (l, p) => l.createStocktake(p as never),
  listStocktakes: (l, p) => l.listStocktakes(p),
  getStocktake: (l, p) => l.getStocktake(p['stocktakeId']),
  listStocktakeItems: (l, p) => l.listStocktakeItems(p as never),
  recordStocktakeCount: (l, p) => l.recordStocktakeCount(p as never),
  voidStocktakeCount: (l, p) => l.voidStocktakeCount(p as never),
  listStocktakeCounts: (l, p) => l.listStocktakeCounts(p as never),
  reviewStocktake: (l, p) => l.reviewStocktake(p as never),
  recountStocktake: (l, p) => l.recountStocktake(p as never),
  closeStocktake: (l, p) => l.closeStocktake(p as never),
  cancelStocktake: (l, p) => l.cancelStocktake(p as never),
  getStocktakePdf: (l, p) => l.getStocktakePdf(p['stocktakeId']),
  listInboundDeliveries: (l, p) => l.listInboundDeliveries(p),
  getInboundDelivery: (l, { inboundDeliveryId, ...optionen }) => l.getInboundDelivery(inboundDeliveryId, optionen),
  listInboundDeliveryCounts: (l, p) => l.listInboundDeliveryCounts(p as never),
  startInboundDelivery: (l, p) => l.startInboundDelivery(p as never),
  recordInboundDeliveryCounts: (l, p) => l.recordInboundDeliveryCounts(p as never),
  voidInboundDeliveryCount: (l, p) => l.voidInboundDeliveryCount(p as never),
  closeInboundDelivery: (l, p) => l.closeInboundDelivery(p as never),
  learnArticleCode: (l, p) => l.learnArticleCode(p as never),
  listStockLosses: (l, p) => l.listStockLosses(p as never),
  getStockLossReport: (l, p) => l.getStockLossReport(p as never),
};

/**
 * Die Faelle, die der Client schon vor dem Senden abweist (sicher falsch ohne
 * Netz): genau diese, keiner mehr. Kommt ein Fall dazu, steht er hier mit Grund.
 */
const VOR_DEM_SENDEN: Record<string, string> = {
  error_list_articles_validation: 'limit 500 liegt ueber 200',
  error_create_article_idempotency_key_required: 'idempotencyKey fehlt',
  error_receive_goods_validation: 'quantity 1.5 ist keine Ganzzahl (Tausendstel)',
  error_create_reservation_validation: 'expiresInMinutes 2 liegt unter 5',
  error_create_variant_group_validation: 'createMatrix true zusammen mit variants',
  error_record_inbound_delivery_counts_validation: 'counts[0] ohne quantity (Tausendstel)',
};

test('Vertrag antworten/lager.json: jeder Endpunkt kommt vor, jeder Fall laeuft durch den Client', async () => {
  const faelle = LAGER.cases as Json[];
  assert.deepEqual([...new Set(faelle.map((c) => c.endpoint))].sort(), [...INVENTORY_ENDPOINTS].sort());
  let gesendet = 0;
  const abgewiesen: string[] = [];
  for (const c of faelle) {
    const { lager, anfragen } = client(antwort(c.response));
    const rufe = RUFE[c.endpoint];
    assert.ok(rufe, `${c.name}: kein Aufruf fuer ${c.endpoint}`);
    let ergebnis: unknown;
    let fehlerWert: unknown;
    try { ergebnis = await rufe(lager, c.params); } catch (e) { fehlerWert = e; }
    if (anfragen.length === 0) {
      // Der Client hat die Anfrage selbst abgewiesen: nur bei Fehlerfaellen erlaubt.
      assert.equal(c.response.status, 'error', `${c.name}: Erfolgsfall nicht gesendet`);
      assert.ok(fehlerWert instanceof KasseneckValidationError && fehlerWert.scope === 'request', `${c.name}: ${String(fehlerWert)}`);
      abgewiesen.push(c.name);
      continue;
    }
    gesendet += 1;
    assert.equal(anfragen[0]!.url, `https://api.kasseneck.at${c.path}`, c.name);
    assert.deepEqual(params(anfragen[0]), c.params, `${c.name}: Parameter`);
    if (c.response.status === 'error') {
      assert.equal(inventoryErrorCode(fehlerWert), c.response.code, c.name);
      if (c.response.code === 'rate_limited') assert.equal(inventoryRetryAfterSec(fehlerWert), c.response.data.retryAfterSec);
    } else {
      assert.equal(fehlerWert, undefined, `${c.name}: ${String(fehlerWert)}`);
      assert.ok(ergebnis !== undefined, c.name);
    }
  }
  assert.deepEqual(abgewiesen.sort(), Object.keys(VOR_DEM_SENDEN).sort(), 'vor dem Senden abgewiesen');
  assert.equal(gesendet, faelle.length - abgewiesen.length);
});

test('Vertrag antworten/lager.json: Zustellungen und Webhooks tragen die Namen der Partner-Webhooks', async () => {
  const probe = (await client(antwort(fall('send_webhook_test').response)).lager.sendWebhookTest('wh', 'stock.below_minimum'));
  assert.equal(probe.deliveries[0]!.deliveryId, fall('send_webhook_test').response.data.deliveries[0].deliveryId);
  const [z] = await client(antwort(fall('list_webhook_deliveries').response)).lager.listWebhookDeliveries();
  assert.equal(z!.deliveryId, ZUSTELLUNG['deliveryId']);
  const { webhooks } = await client(antwort(fall('list_webhooks').response)).lager.listWebhooks();
  assert.equal(webhooks[0]!.consecutiveFailures, 0);
  const limit = fall('error_create_webhook_limit').response;
  assert.equal(limit.code, 'webhook_limit');
  assert.ok((INVENTORY_ERROR_CODES as readonly string[]).includes(limit.code));
});

test('Vertrag antworten/lager.json: jedes zugestellte Ereignis liest sich typisiert', () => {
  const ereignisse = LAGER.webhookEvents as Json[];
  // Die Beleg-Ereignisse zeigt der Lager-Export nicht (eigener Test unten, mit dem Beleg aus antworten/belege.json).
  const lager = INVENTORY_WEBHOOK_EVENTS.filter((e) => !(RECEIPT_WEBHOOK_EVENTS as readonly string[]).includes(e));
  assert.deepEqual([...new Set(ereignisse.map((e) => e.event))].sort(), [...lager].sort());
  for (const { event, body } of ereignisse.filter((e) => /^(reservation|variant_group)\./.test(e.event))) {
    for (const k of schluessel(VOKABULAR.events[event].data)) assert.ok(k in body.data, `${event}.${k}`);
  }
  for (const { event, body } of ereignisse) {
    const e = parseInventoryWebhookEvent(JSON.stringify(body));
    assert.ok(e, event);
    assert.equal(e.type, event);
    assert.equal(e.id, body.id);
    assert.equal(e.accountId, body.accountId);
    assert.equal(e.test, false);
    assert.deepEqual(e.data, body.data, event);
  }
  const unter = ereignisse.find((e) => e.event === 'stock.below_minimum')!.body.data;
  assert.ok(unter.available < unter.minStock);
  const zugang = ereignisse.filter((e) => e.event === 'stock.changed').map((e) => e.body.data.cause);
  assert.ok(zugang.every((c: string) => (STOCK_CHANGE_CAUSES as readonly string[]).includes(c)), zugang.join());
});

test('Lager-API: INVENTORY_ERROR_CODES = errorCodes.inventory (ohne register_user_not_allowed und register_user_not_found), 5a-Reihenfolge vorn, 5b, 5c, Inventur, Lieferungen und Abgaenge hinten', () => {
  const alle = new Set(VOKABULAR.errorCodes.all as string[]);
  assert.deepEqual(INVENTORY_ERROR_CODES.filter((c) => !alle.has(c)), []);
  // Beide Kassenbenutzer-Codes kommen auch aus der Anmeldung und stehen darum bei INVENTORY_REQUEST_ERROR_CODES
  // (register_user_not_found seit 1.52.0 auch als Fehler eines Empfaengers oder von performedBy).
  const anmeldung = new Set(['register_user_not_allowed', 'register_user_not_found']);
  const vertrag = (VOKABULAR.errorCodes.inventory as string[]).filter((c) => !anmeldung.has(c));
  for (const c of anmeldung) assert.ok((VOKABULAR.errorCodes.inventory as string[]).includes(c), `${c} steht im Vertrag`);
  for (const c of anmeldung) assert.ok((INVENTORY_REQUEST_ERROR_CODES as readonly string[]).includes(c), c);
  assert.deepEqual([...INVENTORY_ERROR_CODES].sort(), [...vertrag].sort());
  // Die 12 Codes aus 1.4.0 stehen unveraendert vorn, dahinter (wie im Vertrag) webhook_event_not_available der
  // Beleg-Webhooks, dann 5b in Vertragsreihenfolge.
  assert.deepEqual(INVENTORY_ERROR_CODES.slice(0, 13), [
    'validation', 'invalid_cursor', 'article_not_found', 'webhook_not_found', 'webhook_limit', 'invalid_webhook_url',
    'event_not_subscribed', 'webhook_inactive', 'inventory_api_not_enabled', 'module_inactive', 'rate_limited', 'server_error',
    'webhook_event_not_available',
  ]);
  assert.deepEqual(INVENTORY_ERROR_CODES.slice(12), vertrag.slice(vertrag.indexOf('server_error') + 1));
  // 5c haengt hinter 5b an (die Reihenfolge der 1.5-Codes bleibt), die Inventur (1.8.0) dahinter, die Lieferungen (1.47.0) zuletzt.
  const fuenfC = INVENTORY_ERROR_CODES.indexOf('variant_group_not_found');
  assert.deepEqual(INVENTORY_ERROR_CODES.slice(fuenfC - 1, fuenfC + 5), [
    'reservation_not_active', 'variant_group_not_found', 'variant_already_exists', 'invalid_variant_attributes',
    'variant_group_inactive', 'variant_limit',
  ]);
  assert.deepEqual(INVENTORY_ERROR_CODES.slice(fuenfC + 5, fuenfC + 20), [
    'stocktake_not_found', 'stocktake_not_open', 'stocktake_closed', 'stocktake_not_in_review', 'stocktake_closing',
    'stocktake_location_busy', 'stocktake_review_running', 'stocktake_recount_open', 'article_not_in_scope', 'article_not_tracked',
    'count_not_found', 'count_already_voided', 'serial_already_counted', 'too_many_counts', 'stocktake_not_closed',
  ]);
  assert.deepEqual(INVENTORY_ERROR_CODES.slice(fuenfC + 20), [
    'inbound_delivery_not_found', 'inbound_delivery_closed', 'inbound_delivery_closing', 'inbound_delivery_has_bookings',
    'invoice_has_no_lines', 'invoice_already_linked', 'invoice_missing', 'position_not_found', 'count_already_booked',
    'deviation_not_found', 'deviation_already_resolved', 'price_required', 'invalid_code', 'too_many_codes',
    'serial_articles_not_supported', 'invalid_expiry', 'invoice_not_found', 'too_many_clarifications',
    // Ware ausbuchen (1.52.0), im Vertrag vor code_not_found eingefuegt.
    'recipient_not_allowed', 'recipient_kind_mismatch', 'recipient_id_required', 'purchase_price_required',
    'customer_not_found', 'gift_limit_entries', 'code_not_found',
  ]);
  // Hinweise sind nie Fehler.
  for (const w of INVENTORY_WARNING_CODES) assert.ok(!(INVENTORY_ERROR_CODES as readonly string[]).includes(w), w);
  // Jeder Fehlercode, den ein Vertragsfall der Lager-API zeigt, steht im Katalog oder bei den Anfragecodes.
  for (const c of LAGER.cases as Json[]) if (c.response.status === 'error') assert.ok(isInventoryErrorCode(c.response.code), `${c.name}: ${c.response.code}`);
  for (const c of ['rate_limited', 'module_inactive', 'validation', 'event_not_subscribed', 'webhook_inactive', 'server_error']) {
    assert.ok((INVENTORY_ERROR_CODES as readonly string[]).includes(c), c);
  }
});

test('Lager-API: INVENTORY_REQUEST_ERROR_CODES = Anmeldung und Rand aus dem Vertrag ohne den Katalog, dahinter route_missing', () => {
  const katalog = new Set<string>(INVENTORY_ERROR_CODES);
  assert.deepEqual([...INVENTORY_REQUEST_ERROR_CODES], [...randUndAnmeldung().filter((c) => !katalog.has(c)), 'route_missing']);
  for (const c of ['api_not_approved', 'unauthorized', 'register_user_not_allowed', 'dialect_mismatch', 'route_missing', 'article_not_found']) {
    assert.ok(isInventoryErrorCode(c), c);
  }
  assert.equal(isInventoryErrorCode('brand_new_code_2027'), false);
});

// ---- Anmeldung ------------------------------------------------------------------

test('inventoryKeyAuth: Bearer des Kontoschluessels; Partner-Schluessel und Kassen-Token abgewiesen, ohne den Wert zu nennen', async () => {
  const cred = await inventoryKeyAuth({ apiKey: API_KEY })();
  assert.equal(cred.headers['Authorization'], `Bearer ${API_KEY}`);
  assert.equal(cred.headers['cashregister-token'], undefined);
  assert.throws(() => inventoryKeyAuth({ apiKey: ' ' }), KasseneckAuthError);
  for (const falsch of ['pk_live_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345', 'cb_live_ZmFsc2NoZXJUb2tlbg']) {
    assert.throws(() => inventoryKeyAuth({ apiKey: falsch }), (e: unknown) => e instanceof KasseneckAuthError && !e.message.includes(falsch));
  }
});

// ---- Artikel ------------------------------------------------------------------

test('getArticle: POST an api.kasseneck.at/v3/getArticle, Ganzzahlen bleiben, ohne Kosten-Recht kein purchasePriceMicros', async () => {
  const { lager, anfragen } = client(erfolg({ article: ARTIKEL }));
  const a: Article = await lager.getArticle('roggenbrot');
  assert.equal(anfragen[0]!.url, 'https://api.kasseneck.at/v3/getArticle');
  assert.deepEqual(params(anfragen[0]), { articleId: 'roggenbrot' });
  const h = anfragen[0]!.init.headers as Record<string, string>;
  assert.equal(h['Authorization'], `Bearer ${API_KEY}`);
  assert.deepEqual(a, ARTIKEL);
  // Das Feld fehlt ganz (nicht null): ohne Recht `costs` sendet der Server es nicht.
  assert.equal('purchasePriceMicros' in a, false);
});

test('getArticle: purchasePriceMicros, externalIds, metadata und Varianten kommen durch, wenn der Server sie sendet', async () => {
  const mehr = { ...ARTIKEL, externalIds: { shop: '4711' }, metadata: { farbe: 'dunkel' }, variantGroupId: 'vg1', variantAttributes: { size: 'L' }, purchasePriceMicros: 1_234_500 };
  const { lager } = client(erfolg({ article: mehr }), erfolg({ article: { ...ARTIKEL, purchasePriceMicros: null } }));
  assert.deepEqual(await lager.getArticle('roggenbrot'), mehr);
  assert.equal((await lager.getArticle('roggenbrot')).purchasePriceMicros, null);
});

test('getArticle: Bruchzahl als Preis, Mindestbestand oder Einkaufspreis ist ein Antwortfehler, nie gerundet', async () => {
  for (const kaputt of [{ unitPriceCents: 4.5 }, { minStock: 2.5 }, { purchasePriceMicros: 10.25 }, { id: '' }, { stockLocationIds: 'haupt' }]) {
    const { lager } = client(erfolg({ article: { ...ARTIKEL, ...kaputt } }));
    await assert.rejects(lager.getArticle('roggenbrot'), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response', JSON.stringify(kaputt));
  }
  const { lager } = client(erfolg({}));
  await assert.rejects(lager.getArticle('roggenbrot'), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response');
});

test('getArticle: leere Kennung geht nicht raus', async () => {
  const { lager, anfragen } = client();
  await assert.rejects(lager.getArticle(''), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'request');
  assert.equal(anfragen.length, 0);
});

test('listArticles: Filter und Cursor gehen unveraendert hinaus, ein Date wird ISO UTC; nextCursor null am Ende', async () => {
  const { lager, anfragen } = client(erfolg({ articles: [ARTIKEL], nextCursor: 'eyJ6ZWl0IjoxfQ' }));
  const seite = await lager.listArticles({ updatedSince: new Date('2026-10-06T06:00:00Z'), active: true, limit: 1 });
  assert.deepEqual(params(anfragen[0]), { updatedSince: '2026-10-06T06:00:00.000Z', active: true, limit: 1 });
  assert.equal(seite.nextCursor, 'eyJ6ZWl0IjoxfQ');
  assert.deepEqual(seite.articles, [ARTIKEL]);
});

test('listArticles: limit ausserhalb 1–200 geht nicht raus', async () => {
  const { lager, anfragen } = client();
  for (const limit of [0, 201, 2.5]) {
    await assert.rejects(lager.listArticles({ limit }), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'request');
  }
  assert.equal(anfragen.length, 0);
});

test('iterateArticles: folgt nextCursor bis null, der Filter bleibt auf jeder Seite', async () => {
  const zweiter = { ...ARTIKEL, id: 'semmel', name: 'Semmel' };
  const { lager, anfragen } = client(
    erfolg({ articles: [ARTIKEL], nextCursor: 'c1' }),
    erfolg({ articles: [], nextCursor: 'c2' }),
    erfolg({ articles: [zweiter], nextCursor: null }),
  );
  const ids: string[] = [];
  for await (const a of lager.iterateArticles({ updatedSince: '2026-10-01T00:00:00.000Z' })) ids.push(a.id);
  assert.deepEqual(ids, ['roggenbrot', 'semmel']);
  assert.deepEqual(anfragen.map(params), [
    { updatedSince: '2026-10-01T00:00:00.000Z' },
    { updatedSince: '2026-10-01T00:00:00.000Z', cursor: 'c1' },
    { updatedSince: '2026-10-01T00:00:00.000Z', cursor: 'c2' },
  ]);
});

test('iterateArticles: nennt die erste Antwort den Startcursor wieder, endet es mit einem Antwortfehler', async () => {
  const { lager, anfragen } = client(erfolg({ articles: [ARTIKEL], nextCursor: 'c0' }));
  await assert.rejects(async () => {
    for await (const _ of lager.iterateArticles({ cursor: 'c0' })) { /* leer */ }
  }, (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response');
  assert.equal(anfragen.length, 1);
  assert.deepEqual(params(anfragen[0]), { cursor: 'c0' });
});

test('iterateArticles: derselbe Cursor zweimal ist ein Antwortfehler statt einer Endlosschleife', async () => {
  const { lager } = client(erfolg({ articles: [ARTIKEL], nextCursor: 'c1' }), erfolg({ articles: [ARTIKEL], nextCursor: 'c1' }));
  await assert.rejects(async () => {
    for await (const _ of lager.iterateArticles()) { /* leer */ }
  }, (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response');
});

test('lookupArticleByCode: Code als Text oder Objekt, oder externalSystem mit externalId', async () => {
  const { lager, anfragen } = client(erfolg({ article: ARTIKEL }), erfolg({ article: ARTIKEL }), erfolg({ article: ARTIKEL }));
  await lager.lookupArticleByCode('9001234567896');
  await lager.lookupArticleByCode({ code: 'A-100' });
  await lager.lookupArticleByCode({ externalSystem: 'shop', externalId: '4711' });
  assert.deepEqual(anfragen.map(params), [{ code: '9001234567896' }, { code: 'A-100' }, { externalSystem: 'shop', externalId: '4711' }]);
  assert.ok(anfragen.every((a) => a.url.endsWith('/v3/lookupArticleByCode')));
});

test('lookupArticleByCode: unvollstaendige Kennung geht nicht raus', async () => {
  const { lager, anfragen } = client();
  for (const falsch of ['', { externalSystem: 'shop' }, { externalId: '4711' }, {}, { code: 'A', externalSystem: 'shop', externalId: '1' }]) {
    await assert.rejects(lager.lookupArticleByCode(falsch as never), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'request', JSON.stringify(falsch));
  }
  assert.equal(anfragen.length, 0);
});

// ---- Standorte und Bestand --------------------------------------------------------

test('listLocations: Typen aus dem Katalog, Adresse oder null, virtual nur bei true', async () => {
  const { lager, anfragen } = client(erfolg({ locations: [...STANDORTE, { id: 'x', name: 'Neu', type: 'spaceship', active: true }] }));
  const l = await lager.listLocations();
  assert.deepEqual(params(anfragen[0]), {});
  STANDORTE.forEach((s, i) => assert.deepEqual(l[i], { ...s, virtual: s['virtual'] === true }));
  assert.equal(l[STANDORTE.length]!.type, null, 'ein unbekannter Typ wird null, nicht geraten');
  const virtuell = (await client(erfolg({ locations: [{ id: 'haupt', name: 'Hauptstandort', type: 'store', address: null, licensePlate: null, active: true, virtual: true }] })).lager.listLocations())[0]!;
  assert.equal(virtuell.virtual, true);
});

test('getStock: Zeilen je Standort, available darf negativ sein; values null ohne Kosten-Recht, Liste mit', async () => {
  const minus = { ...BESTAND, locationId: 'lieferwagen', onHand: 1000, reserved: 3000, available: -2000, sequence: 7 };
  const werte = [{ articleId: 'roggenbrot', stockValueCents: 2700, averageCostMicros: 225_000 }];
  const { lager, anfragen } = client(erfolg({ stock: [BESTAND, minus] }), erfolg({ stock: [BESTAND], values: werte }));
  const ohne = await lager.getStock('roggenbrot');
  assert.deepEqual(params(anfragen[0]), { articleId: 'roggenbrot' });
  assert.deepEqual(ohne, { stock: [BESTAND, minus], values: null });
  assert.deepEqual(await lager.getStock('roggenbrot'), { stock: [BESTAND], values: werte });
});

test('getStock: Bruchzahl, fehlende Menge oder Text statt Zahl ist ein Antwortfehler, nie 0', async () => {
  for (const kaputt of [{ onHand: 1.5 }, { reserved: undefined }, { available: '10000' }, { sequence: 1.1 }, { locationId: '' }]) {
    const { lager } = client(erfolg({ stock: [{ ...BESTAND, ...kaputt }] }));
    await assert.rejects(lager.getStock('roggenbrot'), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response', JSON.stringify(kaputt));
  }
});

test('listStock und iterateStock: Filter, changedSince als Date, Seiten bis nextCursor null', async () => {
  const { lager, anfragen } = client(
    erfolg({ stock: [BESTAND], nextCursor: 'c1' }),
    erfolg({ stock: [{ ...BESTAND, locationId: 'lager1' }], nextCursor: null }),
    erfolg({ stock: [BESTAND], nextCursor: null, values: [] }),
  );
  const orte: string[] = [];
  for await (const z of lager.iterateStock({ articleId: 'roggenbrot', changedSince: new Date('2026-10-06T08:00:00Z') })) orte.push(z.locationId);
  assert.deepEqual(orte, ['haupt', 'lager1']);
  assert.deepEqual(params(anfragen[1]), { articleId: 'roggenbrot', changedSince: '2026-10-06T08:00:00.000Z', cursor: 'c1' });
  const seite = await lager.listStock({ belowMinimum: true });
  assert.deepEqual(params(anfragen[2]), { belowMinimum: true });
  assert.deepEqual(seite, { stock: [BESTAND], values: [], nextCursor: null });
});

test('listStockMovements: Filter type/source englisch wie gesendet, Wertfelder nur wenn vorhanden', async () => {
  const mitWert = { ...BEWEGUNG, valueDeltaCents: -90, consumedValueCents: 90, lots: [{ ...BEWEGUNG.lots[0], valueCents: 90 }] };
  const { lager, anfragen } = client(erfolg({ movements: [BEWEGUNG], nextCursor: 'c1' }), erfolg({ movements: [mitWert], nextCursor: null }));
  const seite = await lager.listStockMovements({ articleId: 'roggenbrot', type: 'sale', source: 'receipt', from: '2026-10-01T00:00:00.000Z' });
  assert.deepEqual(params(anfragen[0]), { articleId: 'roggenbrot', type: 'sale', source: 'receipt', from: '2026-10-01T00:00:00.000Z' });
  assert.deepEqual(seite.movements, [BEWEGUNG]);
  assert.equal('valueDeltaCents' in seite.movements[0]!, false);
  const zweite = await lager.listStockMovements({ articleId: 'roggenbrot', cursor: 'c1' });
  assert.deepEqual(zweite.movements, [mitWert]);
  assert.deepEqual(params(anfragen[1]), { articleId: 'roggenbrot', cursor: 'c1' });
});

test('iterateStockMovements: alle Seiten', async () => {
  const { lager } = client(erfolg({ movements: [BEWEGUNG], nextCursor: 'c1' }), erfolg({ movements: [{ ...BEWEGUNG, id: 'bw2' }], nextCursor: null }));
  const ids: string[] = [];
  for await (const b of lager.iterateStockMovements()) ids.push(b.id);
  assert.deepEqual(ids, [BEWEGUNG['id'], 'bw2']);
});

test('listStockMovements: Bruchzahl in quantityDelta, stockAfter oder einem Los ist ein Antwortfehler', async () => {
  for (const kaputt of [{ quantityDelta: -1.5 }, { stockAfter: { sellable: 0.5, defective: 0 } }, { lots: [{ ...BEWEGUNG.lots[0], quantity: 0.1 }] }]) {
    const { lager } = client(erfolg({ movements: [{ ...BEWEGUNG, ...kaputt }], nextCursor: null }));
    await assert.rejects(lager.listStockMovements(), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response', JSON.stringify(kaputt));
  }
});

// ---- Fehler ---------------------------------------------------------------------

test('Fehler: rate_limited traegt retryAfterSec; inventory_api_not_enabled, module_inactive, article_not_found, invalid_cursor am Code', async () => {
  const { lager } = client(
    fehler('Zu viele Anfragen – bitte später erneut versuchen.', { code: 'rate_limited', retryAfterSec: 3 }),
    fehler('Die Lager-API ist für dieses Konto nicht freigeschaltet.', { code: 'inventory_api_not_enabled' }),
    fehler('Modul inaktiv', { code: 'module_inactive' }),
    fehler('Artikel nicht gefunden.', { code: 'article_not_found' }),
    fehler('Der Blätter-Zeiger ist ungültig.', { code: 'invalid_cursor' }),
  );
  const fang = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e; } assert.fail('kein Fehler'); };
  const e1 = await fang(lager.getStock('roggenbrot'));
  assert.ok(e1 instanceof KasseneckApiError && isInventoryError(e1, 'rate_limited'));
  assert.equal(inventoryRetryAfterSec(e1), 3);
  assert.equal((e1 as KasseneckApiError).outcome, 'rejected');
  assert.equal(inventoryErrorCode(await fang(lager.listArticles())), 'inventory_api_not_enabled');
  assert.equal(inventoryErrorCode(await fang(lager.listLocations())), 'module_inactive');
  const e4 = await fang(lager.getArticle('weg'));
  assert.ok(isInventoryError(e4, 'article_not_found'));
  assert.equal(inventoryRetryAfterSec(e4), undefined);
  assert.equal(inventoryErrorCode(await fang(lager.listStock({ cursor: 'kaputt' }))), 'invalid_cursor');
});

test('Fehler: validation liefert die Feldfehler; fremde Codes sind keine Lager-Fehler', async () => {
  const { lager } = client(fehler('Bitte Eingaben prüfen.', { code: 'validation', errors: [{ field: 'limit', message: 'Limit muss eine ganze Zahl von 1 bis 200 sein.' }] }));
  try {
    await lager.listStockMovements({ type: 'sale' });
    assert.fail('kein Fehler');
  } catch (e) {
    assert.deepEqual(inventoryFieldErrors(e), [{ field: 'limit', message: 'Limit muss eine ganze Zahl von 1 bis 200 sein.' }]);
  }
  assert.equal(isInventoryError(new KasseneckApiError('getStock', 'x', {}, 'brand_new_code_2027')), false);
  assert.equal(isInventoryError(new Error('x')), false);
});

// ---- Webhooks verwalten ------------------------------------------------------------

test('createWebhook: Secret genau einmal in der Antwort; ohne Secret ist die Antwort unbrauchbar', async () => {
  const { lager, anfragen } = client(erfolg({ webhook: WEBHOOK, secret: 'whsec_Beispiel0123456789' }), erfolg({ webhook: WEBHOOK }));
  const r = await lager.createWebhook({ url: 'https://shop.example.com/kasseneck-webhook', events: ['stock.changed', 'stock.below_minimum'], description: 'Shop' });
  assert.equal(anfragen[0]!.url, 'https://api.kasseneck.at/v3/createWebhook');
  assert.deepEqual(params(anfragen[0]), { url: 'https://shop.example.com/kasseneck-webhook', events: ['stock.changed', 'stock.below_minimum'], description: 'Shop' });
  assert.equal(r.secret, 'whsec_Beispiel0123456789');
  assert.deepEqual(r.webhook, WEBHOOK);
  await assert.rejects(lager.createWebhook({ url: 'https://shop.example.com/x', events: ['stock.changed'] }),
    (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response');
});

test('createWebhook: ohne url oder ohne Ereignis geht nichts raus', async () => {
  const { lager, anfragen } = client();
  await assert.rejects(lager.createWebhook({ url: '', events: ['stock.changed'] }), KasseneckValidationError);
  await assert.rejects(lager.createWebhook({ url: 'https://shop.example.com/x', events: [] }), KasseneckValidationError);
  assert.equal(anfragen.length, 0);
});

test('updateWebhook: flache Parameter neben webhookId; description null loescht; leere Aenderung geht nicht raus', async () => {
  const { lager, anfragen } = client(erfolg({ webhook: { ...WEBHOOK, active: false, description: null } }));
  const w = await lager.updateWebhook('wh1', { active: false, description: null });
  assert.deepEqual(params(anfragen[0]), { webhookId: 'wh1', active: false, description: null });
  assert.equal(w.active, false);
  assert.equal(w.description, null);
  await assert.rejects(lager.updateWebhook('wh1', {}), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'request');
  await assert.rejects(lager.updateWebhook('', { active: true }), KasseneckValidationError);
  assert.equal(anfragen.length, 1);
});

test('deleteWebhook, listWebhooks, rotateWebhookSecret, sendWebhookTest, listWebhookDeliveries', async () => {
  const { lager, anfragen } = client(
    erfolg({ webhookId: 'wh1', deleted: true }),
    erfolg({ webhooks: [WEBHOOK, { ...WEBHOOK, id: 'wh2', lastDelivery: null }], events: [...INVENTORY_WEBHOOK_EVENTS] }),
    erfolg({ webhook: WEBHOOK, secret: 'whsec_Neu0123456789' }),
    erfolg(daten('send_webhook_test')),
    erfolg({ deliveries: [ZUSTELLUNG] }),
  );
  assert.deepEqual(await lager.deleteWebhook('wh1'), { webhookId: 'wh1', deleted: true });
  const liste = await lager.listWebhooks();
  assert.deepEqual(liste.events, [...INVENTORY_WEBHOOK_EVENTS]);
  assert.equal(liste.webhooks[1]!.lastDelivery, null);
  assert.equal((await lager.rotateWebhookSecret('wh1')).secret, 'whsec_Neu0123456789');
  const probe = await lager.sendWebhookTest('wh1', 'stock.changed');
  assert.deepEqual(probe, daten('send_webhook_test'));
  assert.match(probe.deliveries[0]!.deliveryId, /\S/);
  const zustellungen = await lager.listWebhookDeliveries({ webhookId: 'wh1', limit: 20 });
  assert.deepEqual(zustellungen, [ZUSTELLUNG]);
  assert.deepEqual(anfragen.map((a) => a.url.split('/').pop()),
    ['deleteWebhook', 'listWebhooks', 'rotateWebhookSecret', 'sendWebhookTest', 'listWebhookDeliveries']);
  assert.deepEqual(anfragen.map(params), [
    { webhookId: 'wh1' }, {}, { webhookId: 'wh1' }, { webhookId: 'wh1', event: 'stock.changed' }, { webhookId: 'wh1', limit: 20 },
  ]);
});

test('Webhooks: Antwort ohne Kennung ist unbrauchbar; limit der Zustellungen 1–200', async () => {
  const { lager, anfragen } = client(erfolg({ webhooks: [{ ...WEBHOOK, id: '' }], events: [] }));
  await assert.rejects(lager.listWebhooks(), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'response');
  await assert.rejects(lager.listWebhookDeliveries({ limit: 0 }), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'request');
  await assert.rejects(lager.sendWebhookTest('wh1', ''), (e: unknown) => e instanceof KasseneckValidationError && e.scope === 'request');
  assert.equal(anfragen.length, 1);
});

// ---- Signatur ------------------------------------------------------------------

// Testvektor des Backends (functions/test/unit/webhook-core.test.js).
const VEKTOR = { secret: 'whsec_test', t: 1700000000, body: '{"id":"evt_1","type":"webhook.test"}' };
const VEKTOR_HEX = '684fbc8999ff13aa332102c10e23ad56af8cb3b34c5d3bcba8bf53317e5f6c33';
const um = (sek: number) => new Date(sek * 1000);

test('verifyInventoryWebhookSignature: Testvektor des Backends (t=1700000000) ist gueltig', async () => {
  assert.equal(createHmac('sha256', VEKTOR.secret).update(`${VEKTOR.t}.${VEKTOR.body}`).digest('hex'), VEKTOR_HEX);
  const kopf = `t=${VEKTOR.t},v1=${VEKTOR_HEX}`;
  assert.equal(await verifyInventoryWebhookSignature(VEKTOR.secret, kopf, VEKTOR.body, { now: um(VEKTOR.t) }), true);
  assert.equal(await verifyInventoryWebhookSignature(VEKTOR.secret, kopf, new TextEncoder().encode(VEKTOR.body), { now: VEKTOR.t * 1000 }), true);
  // Ein zweiter v1-Anteil (Schluesselwechsel) stoert nicht.
  assert.equal(await verifyInventoryWebhookSignature(VEKTOR.secret, `t=${VEKTOR.t},v1=${'0'.repeat(64)},v1=${VEKTOR_HEX}`, VEKTOR.body, { now: um(VEKTOR.t) }), true);
});

test('verifyInventoryWebhookSignature: falscher Schluessel, veraenderter Rumpf, kaputter Kopf: nein, nie ein Wurf (Rot-Probe)', async () => {
  const kopf = `t=${VEKTOR.t},v1=${VEKTOR_HEX}`;
  const jetzt = { now: um(VEKTOR.t) };
  assert.equal(await verifyInventoryWebhookSignature('whsec_anders', kopf, VEKTOR.body, jetzt), false);
  assert.equal(await verifyInventoryWebhookSignature(VEKTOR.secret, kopf, `${VEKTOR.body} `, jetzt), false);
  assert.equal(await verifyInventoryWebhookSignature(VEKTOR.secret, kopf, JSON.stringify(JSON.parse(VEKTOR.body), null, 1), jetzt), false);
  for (const schlecht of ['', 'unsinn', `t=abc,v1=${VEKTOR_HEX}`, `v1=${VEKTOR_HEX}`, `t=${VEKTOR.t}`, `t=${VEKTOR.t},v1=zz`, null, undefined]) {
    assert.equal(await verifyInventoryWebhookSignature(VEKTOR.secret, schlecht as never, VEKTOR.body, jetzt), false, String(schlecht));
  }
  assert.equal(await verifyInventoryWebhookSignature('', kopf, VEKTOR.body, jetzt), false);
  assert.equal(await verifyInventoryWebhookSignature(VEKTOR.secret, kopf, null as never, jetzt), false);
});

test('verifyInventoryWebhookSignature: Secret als Liste (Schluesselwechsel) prueft mit dem zweiten Schluessel', async () => {
  const kopf = `t=${VEKTOR.t},v1=${VEKTOR_HEX}`;
  const jetzt = { now: um(VEKTOR.t) };
  assert.equal(await verifyInventoryWebhookSignature(['whsec_alt', VEKTOR.secret], kopf, VEKTOR.body, jetzt), true);
  assert.equal(await verifyInventoryWebhookSignature(['whsec_alt', 'whsec_anders'], kopf, VEKTOR.body, jetzt), false);
  assert.equal(await verifyInventoryWebhookSignature([], kopf, VEKTOR.body, jetzt), false);
});

test('Lager-API: die Pruefung heisst anders als die Partner-Pruefung (Objekt waere truthy, Verwechslung liesse alles durch)', async () => {
  const lagerModul = await import('../src/inventory/index.js') as Record<string, unknown>;
  assert.equal('verifyWebhookSignature' in lagerModul, false);
  assert.equal('parseWebhookEvent' in lagerModul, false);
  assert.equal(typeof lagerModul['verifyInventoryWebhookSignature'], 'function');
  assert.equal(typeof lagerModul['parseInventoryWebhookEvent'], 'function');
});

test('verifyInventoryWebhookSignature: Zeitfenster 300 s in beide Richtungen, toleranceSec setzbar', async () => {
  const kopf = `t=${VEKTOR.t},v1=${VEKTOR_HEX}`;
  const pruefe = (sek: number, toleranceSec?: number) =>
    verifyInventoryWebhookSignature(VEKTOR.secret, kopf, VEKTOR.body, toleranceSec === undefined ? { now: um(sek) } : { now: um(sek), toleranceSec });
  assert.equal(await pruefe(VEKTOR.t + 300), true);
  assert.equal(await pruefe(VEKTOR.t - 300), true);
  assert.equal(await pruefe(VEKTOR.t + 301), false);
  assert.equal(await pruefe(VEKTOR.t - 301), false);
  assert.equal(await pruefe(VEKTOR.t + 600, 600), true);
  assert.equal(await pruefe(VEKTOR.t + 61, 60), false);
  // Ohne `now` gilt die Systemuhr: der Vektor von 2023 ist laengst abgelaufen.
  assert.equal(await verifyInventoryWebhookSignature(VEKTOR.secret, kopf, VEKTOR.body), false);
});

// ---- Ereignisse ------------------------------------------------------------------

/** Wie gemeinsam/webhook-core.payload fuer Konto-Webhooks: id,type,createdAt,accountId,[test],data. */
const huelle = (type: string, data: unknown, test = false) =>
  JSON.stringify({ id: 'evt_Beispiel', type, createdAt: 1791274500000, accountId: 'konto_kornblum', ...(test ? { test: true } : {}), data });

// Nutzlasten wie konto-webhook-core.beispielNutzlast (aussen, englisch).
const STOCK_CHANGED = {
  articleId: 'beispiel_roggenbrot', locationId: 'haupt', onHand: 12000, reserved: 0, available: 12000, defective: 0,
  sequence: 42, updatedAt: '2026-10-06T08:15:00.000Z', cause: 'sale', movementId: 'beispiel_bewegung_1',
};
const UNTER_MINDEST = { articleId: 'beispiel_roggenbrot', locationId: 'haupt', available: 4000, minStock: 5000 };

test('parseInventoryWebhookEvent: stock.changed typisiert, Huelle mit accountId, test nur bei true', () => {
  const e = parseInventoryWebhookEvent(huelle('stock.changed', STOCK_CHANGED));
  assert.ok(e);
  assert.deepEqual(Object.keys(e), [...INVENTORY_WEBHOOK_ENVELOPE_FIELDS]);
  assert.equal(e.accountId, 'konto_kornblum');
  assert.equal(e.createdAt, 1791274500000);
  assert.equal(e.test, false);
  if (e.type !== 'stock.changed') assert.fail(e.type);
  assert.deepEqual(e.data, STOCK_CHANGED);
  for (const k of schluessel(VOKABULAR.events['stock.changed'].data)) assert.ok(k in e.data, `stock.changed.${k}`);
  const probe = parseInventoryWebhookEvent(new TextEncoder().encode(huelle('stock.changed', { ...STOCK_CHANGED, movementId: null, cause: 'other' }, true)));
  assert.equal(probe?.test, true);
  assert.equal(probe?.type === 'stock.changed' && probe.data.movementId, null);
});

test('parseInventoryWebhookEvent: stock.below_minimum und article.* (Artikel wie getArticle)', () => {
  const u = parseInventoryWebhookEvent(huelle('stock.below_minimum', UNTER_MINDEST));
  assert.ok(u && u.type === 'stock.below_minimum');
  assert.deepEqual(u.data, UNTER_MINDEST);
  for (const art of ['article.created', 'article.updated', 'article.deactivated'] as const) {
    const a = parseInventoryWebhookEvent(huelle(art, { ...ARTIKEL, active: art !== 'article.deactivated' }));
    assert.ok(a && a.type === art);
    assert.equal((a.data as Article).id, 'roggenbrot');
    assert.equal((a.data as Article).active, art !== 'article.deactivated');
  }
});

test('parseInventoryWebhookEvent: unbekannter Typ ist null (2xx antworten und uebergehen), kaputter Rumpf wirft', () => {
  // Seit 1.6.0 kennt das Paket variant_group.*; ein Ereignis einer spaeteren Stufe bleibt null.
  assert.equal(parseInventoryWebhookEvent(huelle('price_list.updated', { priceListId: 'pl1' })), null);
  for (const kaputt of ['', 'kein json', '[]', '{"type":"stock.changed"}', huelle('stock.changed', { ...STOCK_CHANGED, onHand: 1.5 }),
    huelle('stock.changed', { ...STOCK_CHANGED, sequence: undefined }), huelle('stock.below_minimum', { ...UNTER_MINDEST, minStock: '5000' })]) {
    assert.throws(() => parseInventoryWebhookEvent(kaputt), KasseneckValidationError, kaputt);
  }
});

test('Shop-Ablauf: Signatur pruefen, dann Ereignis lesen, Stand nur bei groesserer sequence uebernehmen', async () => {
  const secret = 'whsec_Beispiel0123456789';
  const t = 1791274510;
  const body = huelle('stock.changed', STOCK_CHANGED);
  const kopf = `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
  const stand = new Map<string, number>([['beispiel_roggenbrot/haupt', 41]]);
  assert.equal(await verifyInventoryWebhookSignature(secret, kopf, body, { now: um(t + 2) }), true);
  const e: InventoryWebhookEvent | null = parseInventoryWebhookEvent(body);
  if (!e || e.type !== 'stock.changed') assert.fail('kein stock.changed');
  const schluesselStand = `${e.data.articleId}/${e.data.locationId}`;
  if (e.data.sequence > (stand.get(schluesselStand) ?? -1)) stand.set(schluesselStand, e.data.sequence);
  assert.equal(stand.get(schluesselStand), 42);
});

test('Lager-API: ein Ereignis aus dem Kopf X-Kasseneck-Event entspricht body.type (Konstanten wie bei Partnern)', async () => {
  const lagerModul = await import('../src/inventory/index.js');
  assert.equal(lagerModul.WEBHOOK_SIGNATURE_HEADER, 'X-Kasseneck-Signature');
  assert.equal(lagerModul.WEBHOOK_EVENT_HEADER, 'X-Kasseneck-Event');
  assert.equal(lagerModul.WEBHOOK_DELIVERY_HEADER, 'X-Kasseneck-Delivery');
  assert.equal(lagerModul.WEBHOOK_TOLERANCE_SEC, 300);
  assert.equal(lagerModul.INVENTORY_WEBHOOK_LIMIT, 5);
  assert.equal(lagerModul.INVENTORY_LIST_LIMIT_MAX, 200);
});

test('Lager-API: inventoryKeyAuth haengt an createInventoryClient, baseUrl abweichend erlaubt (eigener Proxy auf /v3)', async () => {
  const a = attrappe(erfolg({ locations: [] }));
  const lager = createInventoryClient({ apiKey: API_KEY, fetch: a.fetch, baseUrl: 'https://proxy.example.com/kasseneck/v3' });
  assert.deepEqual(await lager.listLocations(), []);
  assert.equal(a.anfragen[0]!.url, 'https://proxy.example.com/kasseneck/v3/listLocations');
  assert.throws(() => createInventoryClient({ apiKey: 'pk_test_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345' }), KasseneckAuthError);
});
