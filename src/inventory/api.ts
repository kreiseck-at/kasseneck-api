/**
 * Fassade ueber den Aufrufen der Lager-API (lesen, Webhooks, schreiben,
 * reservieren, Varianten, Inventur, Lieferungen, Abgaenge): Schluessel einmal binden, dann rufen. Wie [createInvoiceApi] bewusst keine Klasse; die Aufrufe sind freie
 * Funktionen (endpunkte.ts) und bleiben einzeln importierbar.
 */

import type { InternerDateiOderDatenTransport, InternerPdfOderDatenTransport, InternerTransport } from '../client/aufrufe.js';
import { createFileOrDataTransport, createPdfOrDataTransport, createTransport, type FetchLike } from '../client/transport.js';
import { downloadStockLossReport, getStockLossReport, iterateStockLosses, listStockLosses } from './abgang.js';
import { inventoryKeyAuth } from './auth.js';
import {
  createWebhook,
  deleteWebhook,
  getArticle,
  getStock,
  iterateArticles,
  iterateStock,
  iterateStockMovements,
  listArticles,
  listLocations,
  listStock,
  listStockMovements,
  listWebhookDeliveries,
  listWebhooks,
  lookupArticleByCode,
  rotateWebhookSecret,
  sendWebhookTest,
  updateWebhook,
} from './endpunkte.js';
import {
  changeStockCondition,
  createArticle,
  createReservation,
  deactivateArticle,
  extendReservation,
  getReservation,
  iterateReservations,
  listReservations,
  previewGoodsReceipt,
  previewStockLoss,
  receiveGoods,
  recordStockLoss,
  releaseReservation,
  reverseStockMovement,
  transferStock,
  updateArticle,
} from './schreiben.js';
import {
  cancelStocktake,
  closeStocktake,
  createStocktake,
  getStocktake,
  getStocktakePdf,
  iterateStocktakeCounts,
  iterateStocktakeItems,
  iterateStocktakes,
  listStocktakeCounts,
  listStocktakeItems,
  listStocktakes,
  recordStocktakeCount,
  recountStocktake,
  reviewStocktake,
  voidStocktakeCount,
} from './inventur.js';
import {
  closeInboundDelivery,
  getInboundDelivery,
  iterateInboundDeliveries,
  iterateInboundDeliveryCounts,
  learnArticleCode,
  listInboundDeliveries,
  listInboundDeliveryCounts,
  recordInboundDeliveryCounts,
  startInboundDelivery,
  voidInboundDeliveryCount,
} from './lieferung.js';
import {
  addVariant,
  createVariantGroup,
  getVariantGroup,
  iterateVariantGroups,
  listVariantGroups,
  updateVariantGroup,
} from './varianten.js';
import type {
  ArticleCodeLearnResult,
  CloseInboundDeliveryRequest,
  GetInboundDeliveryOptions,
  InboundDelivery,
  InboundDeliveryCloseResult,
  InboundDeliveryCount,
  InboundDeliveryCountListQuery,
  InboundDeliveryCountPage,
  InboundDeliveryCountResult,
  InboundDeliveryDetail,
  InboundDeliveryListQuery,
  InboundDeliveryPage,
  InboundDeliveryVoidResult,
  LearnArticleCodeRequest,
  RecordInboundDeliveryCountsRequest,
  StartInboundDeliveryRequest,
  VoidInboundDeliveryCountRequest,
  CancelStocktakeRequest,
  CloseStocktakeRequest,
  CloseStocktakeResult,
  CreateStocktakeRequest,
  RecordStocktakeCountRequest,
  RecountStocktakeRequest,
  ReviewStocktakeRequest,
  Stocktake,
  StocktakeCount,
  StocktakeCountListQuery,
  StocktakeCountPage,
  StocktakeCountResult,
  StocktakeItem,
  StocktakeItemListQuery,
  StocktakeItemPage,
  StocktakeListQuery,
  StocktakePage,
  StocktakePdf,
  VoidStocktakeCountRequest,
  AddVariantRequest,
  CreateVariantGroupRequest,
  UpdateVariantGroupRequest,
  VariantGroup,
  VariantGroupListQuery,
  VariantGroupPage,
  Article,
  ChangeStockConditionRequest,
  CreateArticleRequest,
  CreateReservationRequest,
  DeactivateArticleRequest,
  ExtendReservationRequest,
  GoodsReceiptPreview,
  GoodsReceiptPreviewRequest,
  ReceiveGoodsRequest,
  RecordStockLossRequest,
  ReleaseReservationRequest,
  Reservation,
  ReservationListQuery,
  ReservationPage,
  ReverseStockMovementRequest,
  StockOperation,
  TransferStockRequest,
  UpdateArticleRequest,
  ArticleListQuery,
  ArticleLookup,
  ArticlePage,
  CreateInventoryWebhookOptions,
  InventoryWebhook,
  InventoryWebhookDelivery,
  InventoryWebhookList,
  InventoryWebhookPatch,
  InventoryWebhookTestResult,
  InventoryWebhookWithSecret,
  Location,
  StockLevel,
  StockListQuery,
  StockMovement,
  StockMovementPage,
  StockMovementQuery,
  StockPage,
  StockResult,
  StockLoss,
  StockLossPage,
  StockLossPreview,
  StockLossPreviewRequest,
  StockLossQuery,
  StockLossReport,
  StockLossReportFile,
  StockLossReportFileOptions,
  StockLossReportOptions,
} from './typen.js';
import type { InventoryWebhookEventType } from './vertrag.js';

export interface InventoryClientOptions {
  /** `api_key` des Kontos (`kr_live_…` / `kr_test_…`). Gehoert auf einen Server. */
  apiKey: string;
  /** Abweichende Basis-URL (eigener Proxy); muss auf `/v3` enden. Vorgabe `https://api.kasseneck.at/v3`. */
  baseUrl?: string;
  /** Zeitlimit je Aufruf in Millisekunden. */
  timeoutMs?: number;
  /** Eigene `fetch`-Umsetzung (Tests, Proxys). */
  fetch?: FetchLike;
}

export interface InventoryClient {
  // Artikel
  getArticle(articleId: string): Promise<Article>;
  listArticles(query?: ArticleListQuery): Promise<ArticlePage>;
  /** Alle Artikel der Abfrage ueber `nextCursor`: `for await (const a of client.iterateArticles())`. */
  iterateArticles(query?: ArticleListQuery): AsyncGenerator<Article, void, undefined>;
  lookupArticleByCode(lookup: ArticleLookup): Promise<Article>;

  // Standorte und Bestand
  listLocations(): Promise<Location[]>;
  getStock(articleId: string): Promise<StockResult>;
  listStock(query?: StockListQuery): Promise<StockPage>;
  iterateStock(query?: StockListQuery): AsyncGenerator<StockLevel, void, undefined>;
  listStockMovements(query?: StockMovementQuery): Promise<StockMovementPage>;
  iterateStockMovements(query?: StockMovementQuery): AsyncGenerator<StockMovement, void, undefined>;

  // Webhooks
  createWebhook(options: CreateInventoryWebhookOptions): Promise<InventoryWebhookWithSecret>;
  updateWebhook(webhookId: string, patch: InventoryWebhookPatch): Promise<InventoryWebhook>;
  deleteWebhook(webhookId: string): Promise<{ webhookId: string; deleted: boolean }>;
  listWebhooks(): Promise<InventoryWebhookList>;
  sendWebhookTest(webhookId: string, event: InventoryWebhookEventType | (string & {})): Promise<InventoryWebhookTestResult>;
  rotateWebhookSecret(webhookId: string): Promise<InventoryWebhookWithSecret>;
  listWebhookDeliveries(options?: { webhookId?: string; limit?: number }): Promise<InventoryWebhookDelivery[]>;

  // Schreiben (Stufe 5b): jeder Aufruf mit `idempotencyKey`, Konto-Schalter „Lager-API schreiben“.
  createArticle(request: CreateArticleRequest): Promise<Article>;
  updateArticle(request: UpdateArticleRequest): Promise<Article>;
  deactivateArticle(request: DeactivateArticleRequest): Promise<Article>;
  receiveGoods(request: ReceiveGoodsRequest): Promise<StockOperation>;
  /** `receiveGoods` mit `dryRun: true`: rechnet, schreibt nichts, Schluessel freigestellt. */
  previewGoodsReceipt(request: GoodsReceiptPreviewRequest): Promise<GoodsReceiptPreview>;
  transferStock(request: TransferStockRequest): Promise<StockOperation>;
  /** Abgang; seit 1.52.0 mit `recipient`, `performedBy`, `allowNegativeStock` und dem Grund `internal_use`. */
  recordStockLoss(request: RecordStockLossRequest): Promise<StockOperation>;
  /** `recordStockLoss` mit `dryRun: true`: rechnet Steuer und Geschenkgrenze, schreibt nichts, Schluessel freigestellt. Seit 1.52.0. */
  previewStockLoss(request: StockLossPreviewRequest): Promise<StockLossPreview>;
  changeStockCondition(request: ChangeStockConditionRequest): Promise<StockOperation>;
  reverseStockMovement(request: ReverseStockMovementRequest): Promise<StockOperation>;

  // Reservierung (Stufe 5b): eingeloest ueber `issueInvoice` mit `items[].reservationId`.
  createReservation(request: CreateReservationRequest): Promise<Reservation>;
  extendReservation(request: ExtendReservationRequest): Promise<Reservation>;
  releaseReservation(request: ReleaseReservationRequest): Promise<Reservation>;
  getReservation(reservationId: string): Promise<Reservation>;
  listReservations(query?: ReservationListQuery): Promise<ReservationPage>;
  iterateReservations(query?: ReservationListQuery): AsyncGenerator<Reservation, void, undefined>;

  // Varianten (Stufe 5c, seit 1.6.0): eine Variante ist ein Artikel mit
  // `variantGroupId`; die schreibenden Aufrufe mit `idempotencyKey` und dem
  // Konto-Schalter „Lager-API schreiben“, wie oben.
  createVariantGroup(request: CreateVariantGroupRequest): Promise<VariantGroup>;
  /** Name, Vorgaben, neue Werte; oder `active: false` (Gruppe und alle Varianten stilllegen, endgueltig). */
  updateVariantGroup(request: UpdateVariantGroupRequest): Promise<VariantGroup>;
  /** Eine Variante mehr; Antwort: der Artikel wie `createArticle`. */
  addVariant(request: AddVariantRequest): Promise<Article>;
  getVariantGroup(variantGroupId: string): Promise<VariantGroup>;
  listVariantGroups(query?: VariantGroupListQuery): Promise<VariantGroupPage>;
  iterateVariantGroups(query?: VariantGroupListQuery): AsyncGenerator<VariantGroup, void, undefined>;

  // Inventur (Lager-Kern Stufe 3, seit 1.8.0): blind zaehlen, pruefen,
  // nachzaehlen, abschliessen. Die schreibenden Aufrufe (auch Zaehlen) mit
  // `idempotencyKey` und dem Konto-Schalter „Lager-API schreiben“, wie oben.
  createStocktake(request: CreateStocktakeRequest): Promise<Stocktake>;
  /** Ohne `updatedSince` zuletzt geaenderte zuerst, mit `updatedSince` aufsteigend und inklusive. */
  listStocktakes(query?: StocktakeListQuery): Promise<StocktakePage>;
  iterateStocktakes(query?: StocktakeListQuery): AsyncGenerator<Stocktake, void, undefined>;
  getStocktake(stocktakeId: string): Promise<Stocktake>;
  listStocktakeItems(query: StocktakeItemListQuery): Promise<StocktakeItemPage>;
  iterateStocktakeItems(query: StocktakeItemListQuery): AsyncGenerator<StocktakeItem, void, undefined>;
  recordStocktakeCount(request: RecordStocktakeCountRequest): Promise<StocktakeCountResult>;
  voidStocktakeCount(request: VoidStocktakeCountRequest): Promise<StocktakeCountResult>;
  listStocktakeCounts(query: StocktakeCountListQuery): Promise<StocktakeCountPage>;
  iterateStocktakeCounts(query: StocktakeCountListQuery): AsyncGenerator<StocktakeCount, void, undefined>;
  /** Pruefen; die Antwort kommt mit `review.complete: false`, gerechnet wird im Hintergrund. */
  reviewStocktake(request: ReviewStocktakeRequest): Promise<Stocktake>;
  recountStocktake(request: RecountStocktakeRequest): Promise<Stocktake>;
  /** Abschliessen; der Server bucht in Teilen weiter (`status: 'closing'`). */
  closeStocktake(request: CloseStocktakeRequest): Promise<CloseStocktakeResult>;
  cancelStocktake(request: CancelStocktakeRequest): Promise<Stocktake>;
  /** Das Inventurprotokoll: die Datei (`kind: 'pdf'`) oder, ueber 9 MiB, ein Lese-Link (`kind: 'download'`). */
  getStocktakePdf(stocktakeId: string): Promise<StocktakePdf>;

  // Lieferungen (Wareneingang gegen erwartete Lieferung, seit 1.47.0): lesen,
  // im Stapel zaehlen, stornieren, abschliessen, Code lernen. Schreiben mit
  // `idempotencyKey` (beim Zaehlen je Zaehlung) und dem Konto-Schalter
  // „Lager-API schreiben“; Fehler je Zaehlung stehen im Ergebnis.
  listInboundDeliveries(query?: InboundDeliveryListQuery): Promise<InboundDeliveryPage>;
  iterateInboundDeliveries(query?: InboundDeliveryListQuery): AsyncGenerator<InboundDelivery, void, undefined>;
  /** Alles fuer das Zuordnen; mit `changedSince` (serverMs der letzten Antwort) nur Geaendertes. */
  getInboundDelivery(inboundDeliveryId: string, options?: GetInboundDeliveryOptions): Promise<InboundDeliveryDetail>;
  listInboundDeliveryCounts(query: InboundDeliveryCountListQuery): Promise<InboundDeliveryCountPage>;
  iterateInboundDeliveryCounts(query: InboundDeliveryCountListQuery): AsyncGenerator<InboundDeliveryCount, void, undefined>;
  startInboundDelivery(request: StartInboundDeliveryRequest): Promise<InboundDelivery>;
  recordInboundDeliveryCounts(request: RecordInboundDeliveryCountsRequest): Promise<InboundDeliveryCountResult>;
  voidInboundDeliveryCount(request: VoidInboundDeliveryCountRequest): Promise<InboundDeliveryVoidResult>;
  /** `complete` kann als `partial` enden (`booking_failed`); die Mengen bleiben dann offen. */
  closeInboundDelivery(request: CloseInboundDeliveryRequest): Promise<InboundDeliveryCloseResult>;
  learnArticleCode(request: LearnArticleCodeRequest): Promise<ArticleCodeLearnResult>;

  // Ware ausbuchen lesen (seit 1.52.0): Abgaenge mit Umsatzsteuer, Monatsbericht
  // (nur mit dem Recht `costs`). Der Bericht hat ein eigenes Zeitlimit je Aufruf.
  /** Abgaenge eines Zeitraums (`from`, `to` Pflicht, hoechstens 366 Tage), neueste zuerst. */
  listStockLosses(query: StockLossQuery): Promise<StockLossPage>;
  iterateStockLosses(query: StockLossQuery): AsyncGenerator<StockLoss, void, undefined>;
  /** Der Monatsbericht als Daten. */
  getStockLossReport(options: StockLossReportOptions): Promise<StockLossReport>;
  /** Der Monatsbericht als PDF oder CSV (Bytes unveraendert). */
  downloadStockLossReport(options: StockLossReportFileOptions): Promise<StockLossReportFile>;
}

export function createInventoryClient(options: InventoryClientOptions): InventoryClient {
  const transportOptionen = {
    auth: inventoryKeyAuth({ apiKey: options.apiKey }),
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs,
    fetch: options.fetch,
  };
  const rufen = createTransport(transportOptionen) as InternerTransport;
  // Das Inventurprotokoll kommt als Datei oder als Lese-Link (ueber 9 MiB).
  const rufenDatei = createPdfOrDataTransport(transportOptionen) as InternerPdfOderDatenTransport;
  // Der Monatsbericht der Abgaenge: Daten oder Datei (PDF, CSV), mit eigenem Zeitlimit je Aufruf.
  const rufenBericht = createFileOrDataTransport(transportOptionen) as InternerDateiOderDatenTransport;

  return {
    getArticle: (id) => getArticle(rufen, id),
    listArticles: (q) => listArticles(rufen, q),
    iterateArticles: (q) => iterateArticles(rufen, q),
    lookupArticleByCode: (l) => lookupArticleByCode(rufen, l),

    listLocations: () => listLocations(rufen),
    getStock: (id) => getStock(rufen, id),
    listStock: (q) => listStock(rufen, q),
    iterateStock: (q) => iterateStock(rufen, q),
    listStockMovements: (q) => listStockMovements(rufen, q),
    iterateStockMovements: (q) => iterateStockMovements(rufen, q),

    createWebhook: (o) => createWebhook(rufen, o),
    updateWebhook: (id, patch) => updateWebhook(rufen, id, patch),
    deleteWebhook: (id) => deleteWebhook(rufen, id),
    listWebhooks: () => listWebhooks(rufen),
    sendWebhookTest: (id, event) => sendWebhookTest(rufen, id, event),
    rotateWebhookSecret: (id) => rotateWebhookSecret(rufen, id),
    listWebhookDeliveries: (o) => listWebhookDeliveries(rufen, o),

    createArticle: (r) => createArticle(rufen, r),
    updateArticle: (r) => updateArticle(rufen, r),
    deactivateArticle: (r) => deactivateArticle(rufen, r),
    receiveGoods: (r) => receiveGoods(rufen, r),
    previewGoodsReceipt: (r) => previewGoodsReceipt(rufen, r),
    transferStock: (r) => transferStock(rufen, r),
    recordStockLoss: (r) => recordStockLoss(rufen, r),
    previewStockLoss: (r) => previewStockLoss(rufen, r),
    changeStockCondition: (r) => changeStockCondition(rufen, r),
    reverseStockMovement: (r) => reverseStockMovement(rufen, r),

    createReservation: (r) => createReservation(rufen, r),
    extendReservation: (r) => extendReservation(rufen, r),
    releaseReservation: (r) => releaseReservation(rufen, r),
    getReservation: (id) => getReservation(rufen, id),
    listReservations: (q) => listReservations(rufen, q),
    iterateReservations: (q) => iterateReservations(rufen, q),

    createVariantGroup: (r) => createVariantGroup(rufen, r),
    updateVariantGroup: (r) => updateVariantGroup(rufen, r),
    addVariant: (r) => addVariant(rufen, r),
    getVariantGroup: (id) => getVariantGroup(rufen, id),
    listVariantGroups: (q) => listVariantGroups(rufen, q),
    iterateVariantGroups: (q) => iterateVariantGroups(rufen, q),

    createStocktake: (r) => createStocktake(rufen, r),
    listStocktakes: (q) => listStocktakes(rufen, q),
    iterateStocktakes: (q) => iterateStocktakes(rufen, q),
    getStocktake: (id) => getStocktake(rufen, id),
    listStocktakeItems: (q) => listStocktakeItems(rufen, q),
    iterateStocktakeItems: (q) => iterateStocktakeItems(rufen, q),
    recordStocktakeCount: (r) => recordStocktakeCount(rufen, r),
    voidStocktakeCount: (r) => voidStocktakeCount(rufen, r),
    listStocktakeCounts: (q) => listStocktakeCounts(rufen, q),
    iterateStocktakeCounts: (q) => iterateStocktakeCounts(rufen, q),
    reviewStocktake: (r) => reviewStocktake(rufen, r),
    recountStocktake: (r) => recountStocktake(rufen, r),
    closeStocktake: (r) => closeStocktake(rufen, r),
    cancelStocktake: (r) => cancelStocktake(rufen, r),
    getStocktakePdf: (id) => getStocktakePdf(rufenDatei, id),

    listInboundDeliveries: (q) => listInboundDeliveries(rufen, q),
    iterateInboundDeliveries: (q) => iterateInboundDeliveries(rufen, q),
    getInboundDelivery: (id, o) => getInboundDelivery(rufen, id, o),
    listInboundDeliveryCounts: (q) => listInboundDeliveryCounts(rufen, q),
    iterateInboundDeliveryCounts: (q) => iterateInboundDeliveryCounts(rufen, q),
    startInboundDelivery: (r) => startInboundDelivery(rufen, r),
    recordInboundDeliveryCounts: (r) => recordInboundDeliveryCounts(rufen, r),
    voidInboundDeliveryCount: (r) => voidInboundDeliveryCount(rufen, r),
    closeInboundDelivery: (r) => closeInboundDelivery(rufen, r),
    learnArticleCode: (r) => learnArticleCode(rufen, r),

    listStockLosses: (q) => listStockLosses(rufen, q),
    iterateStockLosses: (q) => iterateStockLosses(rufen, q),
    getStockLossReport: (o) => getStockLossReport(rufenBericht, o),
    downloadStockLossReport: (o) => downloadStockLossReport(rufenBericht, o),
  };
}
