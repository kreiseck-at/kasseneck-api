/**
 * Die Modelle der Lager-API, so wie sie am Draht `/v3` stehen.
 *
 * **Ganzzahlen mit fester Skala:** Mengen in Tausendstel der Basiseinheit
 * (`1000` = 1 Stueck, `250` = 0,250 kg), Geld in Cent, Einkaufspreise in
 * Mikro-Euro (`1_000_000` = 1 €). Nichts davon wird geteilt oder gerundet;
 * eine Bruchzahl in einer Antwort ist ein Antwortfehler
 * (`KasseneckValidationError`, `scope: 'response'`), nie ein Ersatzwert.
 *
 * Zeitpunkte sind ISO 8601 in UTC (`2026-10-06T08:15:00.000Z`), Tage (Wiener
 * Tag) `YYYY-MM-DD`.
 */

import type {
  InboundDeliveryCloseType,
  InboundDeliveryStatus,
  InventoryErrorCode,
  InventoryWarningCode,
  InventoryWebhookEventType,
  LandedCostAllocation,
  LandedCostType,
  LocationType,
  ReservationStatus,
  StockChangeCause,
  StockCondition,
  StockKind,
  StockLossActorKind,
  StockLossReason,
  StockLossReasonWithoutTax,
  StockLossRecipientKind,
  StockLossReportFileFormat,
  StockLossReportNotice,
  StockLossTaxLineKind,
  StockMovementSource,
  StockMovementType,
  StocktakeActorType,
  StocktakeCheckReason,
  StocktakeInventoryAsOf,
  StocktakeNotBookedReason,
  StocktakeScopeType,
  StocktakeSource,
  StocktakeStatus,
  StocktakeType,
  WebhookDeliveryStatus,
  WithdrawalType,
  WithdrawalValueSource,
} from './vertrag.js';
import type { ListedFullReceipt } from '../client/list-receipts.js';

// ---- Artikel ------------------------------------------------------------------

/**
 * Ein Artikel, wie `getArticle`, `listArticles`, `lookupArticleByCode` und die
 * Ereignisse `article.*` ihn senden.
 *
 * Optionale Felder fehlen ganz, wenn der Server sie nicht sendet:
 * `purchasePriceMicros` nur mit dem Recht `costs` (Konto-Schalter
 * `lagerApi.kosten`, sonst fehlt das Feld, nicht `null`), `externalIds`,
 * `metadata`, `variantGroupId` und `variantAttributes` nur, wenn der Artikel
 * sie traegt (eine Variante, siehe [VariantGroup]).
 */
export interface Article {
  id: string;
  name: string | null;
  /** Beschreibung (bis 2000 Zeichen); `null` = keine. Seit 1.5.0. */
  description: string | null;
  unitPriceCents: number | null;
  /** USt-Satz in Prozent, z. B. `20`, `10`, `4.9`. */
  vatRate: number | null;
  unit: string | null;
  number: string | null;
  ean: string | null;
  internalCode: string | null;
  groupId: string | null;
  revenueGroupId: string | null;
  stockTracked: boolean;
  /**
   * `quantity` (Menge) oder `serial` (Einzelstueck); `null`, wenn der Server
   * das Feld nicht sendet (vor Stufe 5b). Ein Wert, den diese Paketversion
   * nicht kennt, bleibt als Text stehen. Seit 1.5.0.
   */
  stockKind: StockKind | (string & {}) | null;
  /** Standorte, an denen der Artikel gefuehrt wird; leer = nur der Standard-Standort. */
  stockLocationIds: string[];
  /**
   * **Altfeld.** Mindestbestand des Artikels in Tausendstel; `null` = keiner.
   * Er loest nichts aus: Warnungen, `belowMinimum` und `stock.below_minimum`
   * richten sich nach [minStockByLocation].
   */
  minStock: number | null;
  /**
   * Mindestbestand je Standort in Tausendstel (`{ haupt: 20000 }`), die
   * Schwelle fuer `below_minimum`, gemessen am verfuegbaren Bestand
   * (`onHand − reserved`). Leer = keiner. Seit 1.5.0.
   */
  minStockByLocation: Record<string, number>;
  active: boolean;
  externalIds?: Record<string, string>;
  metadata?: Record<string, string>;
  /** Nur an einer Variante: die Variantengruppe. Gesetzt nur ueber `createVariantGroup`/`addVariant`, nie umgehaengt. */
  variantGroupId?: string;
  /**
   * Nur an einer Variante: je Merkmal der Gruppe genau ein Wert
   * (`{ farbe: 'rot', groesse: 'S' }`). Die Schluessel kommen nach Codepunkt
   * sortiert, nicht in der Merkmalsreihenfolge der Gruppe; die steht in
   * [VariantGroup.attributes].
   */
  variantAttributes?: Record<string, string>;
  createdAt: string | null;
  updatedAt: string | null;
  /**
   * Einkaufspreis je Basiseinheit in Mikro-Euro (Wiederbeschaffungs- vor
   * letztem vor Standard-Einkaufspreis); `null` = keiner hinterlegt. Fehlt
   * ganz ohne das Recht `costs`.
   */
  purchasePriceMicros?: number | null;
}

export interface ArticleListQuery {
  /**
   * Nur Artikel, die seitdem geaendert wurden (inklusive). Die Liste ist nach
   * `updatedAt` aufsteigend sortiert: wer sich das `updatedAt` des letzten
   * Treffers merkt und damit wieder fragt, verliert nichts.
   */
  updatedSince?: string | Date;
  groupId?: string;
  /**
   * Nur die Varianten dieser Gruppe (Backend ab Stufe 5c), wie ohne Filter
   * nach `updatedAt` aufsteigend; mit `updatedSince` der Abgleich
   * einer Gruppe. Die Artikel einer neuen Gruppe liest man so, die Antwort von
   * `createVariantGroup` traegt nur ihre Kennungen.
   */
  variantGroupId?: string;
  active?: boolean;
  stockTracked?: boolean;
  /** 1–200, Vorgabe des Servers 50. */
  limit?: number;
  /** `nextCursor` der vorigen Seite. */
  cursor?: string;
}

export interface ArticlePage {
  articles: Article[];
  /** `null` = letzte Seite. */
  nextCursor: string | null;
}

/** Ein Artikel per Code (`number`, `ean`, `internalCode`) oder per eigener Kennung. */
export type ArticleLookup = string | { code: string } | { externalSystem: string; externalId: string };

// ---- Standorte ------------------------------------------------------------------

export interface LocationAddress {
  street: string | null;
  zip: string | null;
  city: string | null;
  country: string | null;
}

export interface Location {
  id: string;
  name: string;
  /** `null`: ein Typ, den diese Paketversion nicht kennt. */
  type: LocationType | null;
  address: LocationAddress | null;
  /** Kennzeichen, nur bei `vehicle`. */
  licensePlate: string | null;
  /** `false` = aufgeloest. */
  active: boolean;
  /** `true` = Hauptstandort, den der Server ohne eigenes Dokument ergaenzt. */
  virtual: boolean;
}

// ---- Bestand ------------------------------------------------------------------

/** Bestand eines Artikels an einem Standort, Mengen in Tausendstel. */
export interface StockLevel {
  articleId: string;
  locationId: string;
  /** Verkaufbare Menge am Standort. */
  onHand: number;
  /** Reserviert (Checkout im Shop). */
  reserved: number;
  /** `onHand - reserved`, vom Server gerechnet; darf negativ sein (die Kasse verkauft trotzdem). */
  available: number;
  defective: number;
  /**
   * Steigt bei jedem Schreiben dieses Bestands um 1. Einen gespeicherten Stand
   * nur ueberschreiben, wenn `sequence` groesser ist: so richten doppelte oder
   * verspaetete Ereignisse nichts an.
   */
  sequence: number;
  updatedAt: string | null;
}

/** Lagerwert eines Artikels, nur mit dem Recht `costs`. */
export interface StockValue {
  articleId: string;
  stockValueCents: number;
  /** Durchschnittlicher Einstandspreis je Basiseinheit in Mikro-Euro; `null` bei Menge 0. */
  averageCostMicros: number | null;
}

export interface StockResult {
  stock: StockLevel[];
  /** `null` ohne das Recht `costs` (der Server laesst das Feld weg), sonst die Werte. */
  values: StockValue[] | null;
}

export interface StockListQuery {
  locationId?: string;
  articleId?: string;
  /**
   * `true`: nur Zeilen, deren verfuegbarer Bestand (`available = onHand − reserved`)
   * unter dem Mindestbestand ihres Standorts liegt (dieselbe Regel wie
   * `stock.below_minimum`; `minStock` des Artikels zaehlt nicht).
   */
  belowMinimum?: boolean;
  /** Nur Zeilen, die sich seitdem geaendert haben (inklusive), nach `updatedAt` aufsteigend. */
  changedSince?: string | Date;
  limit?: number;
  cursor?: string;
}

export interface StockPage extends StockResult {
  nextCursor: string | null;
}

// ---- Bewegungen ------------------------------------------------------------------

export interface StockMovementLot {
  lotId: string | null;
  quantity: number;
  expiresOn: string | null;
  batch: string | null;
  serialNumber: string | null;
  receivedAt: string | null;
  /** Nur mit dem Recht `costs`. */
  valueCents?: number | null;
}

export interface StockMovementSourceRef {
  type: StockMovementSource | (string & {}) | null;
  /** Kennung des Belegs, der Rechnung o. Ae. */
  id: string | null;
  /** Kasse, an der verkauft wurde. */
  register: string | null;
  /** Position im Beleg bzw. in der Rechnung. */
  position: number | null;
}

/** Eine Zeile des Lagerprotokolls; neueste zuerst. */
export interface StockMovement {
  id: string;
  type: StockMovementType | (string & {}) | null;
  articleId: string | null;
  locationId: string | null;
  condition: StockCondition | (string & {}) | null;
  /** Mengenaenderung in Tausendstel (Abgang negativ); bei `reservation` immer 0. */
  quantityDelta: number;
  /**
   * Aenderung von `reserved` in Tausendstel: positiv beim Reservieren, negativ
   * bei Freigabe, Ablauf und Einloesen; 0 bei allen anderen Bewegungen. Seit 1.5.0.
   */
  reservedDelta: number;
  /**
   * Bestand am Standort nach der Bewegung. `reserved` steht nur an
   * Reservierungsbewegungen, sonst `null` (nicht erfasst, nicht „0“).
   */
  stockAfter: { sellable: number; defective: number; reserved: number | null } | null;
  operationId: string | null;
  source: StockMovementSourceRef | null;
  /** Wiener Tag `YYYY-MM-DD`. */
  viennaDay: string | null;
  time: string | null;
  lots: StockMovementLot[];
  /** Nur mit dem Recht `costs`. */
  valueDeltaCents?: number | null;
  /** Nur mit dem Recht `costs`. */
  consumedValueCents?: number | null;
  /** Grund eines Abgangs (`type: 'loss'`), sonst `null`. Seit 1.52.0; ein aelterer Server sendet ihn nicht (`null`). */
  reason: StockLossReason | (string & {}) | null;
  /** Art einer Entnahme (`reason: 'withdrawal'`), sonst `null`. Seit 1.52.0. */
  withdrawalType: WithdrawalType | (string & {}) | null;
  /** Notiz der Buchung; `null` = keine. Seit 1.52.0. */
  note: string | null;
  /** Empfaenger einer Entnahme; `null` = keiner angegeben (oder keine Entnahme). Seit 1.52.0. */
  recipient: StockMovementRecipient | null;
  /** Wer gebucht hat, wie der Aufrufer es mit `performedBy` nannte; `null` = nicht angegeben. Seit 1.52.0. */
  performedBy: StockMovementPerformer | null;
  /**
   * `true`: mit `allowNegativeStock` mehr ausgebucht, als im System war
   * (`missingQuantity` nennt die Fehlmenge). Seit 1.52.0; ein aelterer Server
   * sendet das Feld nicht, dort konnte ein Abgang nie ueberziehen (`false`).
   */
  exceededStock: boolean;
  /** Fehlmenge in Tausendstel bei `exceededStock`, sonst 0. Seit 1.52.0. */
  missingQuantity: number;
  /** Entnahmewert (Einkaufspreis ohne USt) einer Entnahme in Cent; nur mit dem Recht `costs`. Seit 1.52.0. */
  withdrawalValueCents?: number | null;
  /** Woher der Entnahmewert kommt; nur mit dem Recht `costs`. Seit 1.52.0. */
  withdrawalValueSource?: WithdrawalValueSource | (string & {}) | null;
}

/** Empfaenger an einer Abgangsbewegung (seit 1.52.0); jede Angabe `null`, wenn der Aufrufer sie nicht nannte. */
export interface StockMovementRecipient {
  kind: StockLossRecipientKind | (string & {}) | null;
  registerUserId: string | null;
  customerId: string | null;
  externalSystem: string | null;
  externalId: string | null;
  /** Name, wie gesendet bzw. aus dem Kundenstamm. */
  name: string | null;
}

/** Wer gebucht hat (`performedBy` der Anfrage, vom Aufrufer behauptet, vom Server nicht geprueft). Seit 1.52.0. */
export interface StockMovementPerformer {
  externalSystem: string | null;
  externalId: string | null;
  name: string | null;
  registerUserId: string | null;
}

export interface StockMovementQuery {
  /** Nur nach `articleId` **oder** `locationId` filtern, nicht beides. */
  articleId?: string;
  locationId?: string;
  from?: string | Date;
  to?: string | Date;
  type?: StockMovementType;
  source?: StockMovementSource;
  limit?: number;
  cursor?: string;
}

export interface StockMovementPage {
  movements: StockMovement[];
  nextCursor: string | null;
}

// ---- Webhooks ------------------------------------------------------------------

export interface InventoryWebhook {
  id: string;
  url: string;
  events: (InventoryWebhookEventType | (string & {}))[];
  active: boolean;
  description: string | null;
  createdAt: string | null;
  /** Die letzte Zustellung; `null`, solange keine versucht wurde. */
  lastDelivery: {
    at: string | null;
    status: WebhookDeliveryStatus | (string & {}) | null;
    statusCode: number | null;
  } | null;
  /** Fehlversuche in Folge (wie bei Partner-Webhooks); steigt der Wert, stimmt beim Empfaenger etwas nicht. */
  consecutiveFailures: number;
}

export interface CreateInventoryWebhookOptions {
  /** Vollstaendige `https://`-Adresse, hoechstens 500 Zeichen. */
  url: string;
  /** Mindestens eines. */
  events: (InventoryWebhookEventType | (string & {}))[];
  /** Hoechstens 120 Zeichen. */
  description?: string;
}

export interface InventoryWebhookPatch {
  url?: string;
  events?: (InventoryWebhookEventType | (string & {}))[];
  active?: boolean;
  /** `null` loescht die Beschreibung. */
  description?: string | null;
}

export interface InventoryWebhookWithSecret {
  webhook: InventoryWebhook;
  /**
   * Das Secret fuer [verifyInventoryWebhookSignature]. **Es kommt genau einmal**, bei
   * `createWebhook` bzw. `rotateWebhookSecret`; danach gibt der Server es nie
   * wieder aus. Nach einem Wechsel gilt sofort nur das neue.
   */
  secret: string;
}

export interface InventoryWebhookList {
  webhooks: InventoryWebhook[];
  /** Die Ereignisse, die dieses Konto abonnieren kann. */
  events: string[];
}

export interface InventoryWebhookTestDelivery {
  /** Kennung der Zustellung (Kopfzeile `X-Kasseneck-Delivery`), wie bei Partner-Webhooks. */
  deliveryId: string;
  webhookId: string;
  status: WebhookDeliveryStatus | (string & {}) | null;
  statusCode: number | null;
}

export interface InventoryWebhookTestResult {
  eventId: string;
  event: string;
  deliveries: InventoryWebhookTestDelivery[];
}

export interface InventoryWebhookDelivery {
  /** Kennung der Zustellung (Kopfzeile `X-Kasseneck-Delivery`), wie bei Partner-Webhooks. */
  deliveryId: string;
  webhookId: string | null;
  event: string | null;
  eventId: string | null;
  /** `dropped`: der Webhook wurde vor der Faelligkeit deaktiviert oder geloescht. */
  status: WebhookDeliveryStatus | (string & {}) | null;
  attempts: number;
  statusCode: number | null;
  /** Auszug der Antwort des Empfaengers, hoechstens 500 Zeichen. */
  response: string | null;
  error: string | null;
  createdAt: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  test: boolean;
}

// ---- Ereignisse ------------------------------------------------------------------

/** Nutzlast von `stock.changed`: der aktuelle Stand, nicht die Aenderung. */
export interface StockChangedEventData extends StockLevel {
  cause: StockChangeCause | (string & {});
  /** Die Bewegung, aus der `cause` stammt; `null` bei `other` ohne Bewegung. */
  movementId: string | null;
}

/** Nutzlast von `stock.below_minimum`: nur beim Unterschreiten, nicht bei jedem weiteren Sinken. */
export interface StockBelowMinimumEventData {
  articleId: string;
  locationId: string;
  /** Verfuegbarer Bestand (`onHand − reserved`); eine Reservierung allein kann ausloesen. */
  available: number;
  /**
   * Der Mindestbestand des Standorts in Tausendstel (`minStockByLocation`) –
   * die unterschrittene Schwelle, gemessen an `available`. Der `minStock` des
   * Artikels allein loest nie aus.
   */
  minStock: number;
}

export interface InventoryWebhookEnvelope<T extends InventoryWebhookEventType, D> {
  /** `evt_…`: darauf entdoppeln. */
  id: string;
  type: T;
  /** Millisekunden seit 1970 (UTC). */
  createdAt: number;
  /** Das Konto, dessen Lager das Ereignis betrifft. */
  accountId: string;
  /**
   * `true` nur bei einer Probe aus `sendWebhookTest` (erfundene Nutzlast).
   * An den Anfang jedes Handlers: `if (event.test) return;`
   */
  test: boolean;
  data: D;
}

/**
 * Nutzlast von `receipt.created` (Beleg-Webhooks): der Beleg wie `listReceipts` mit `view: 'full'` (dieselbe
 * Darstellung, auch Fremdgutscheine mit Nummer, eigene maskiert). Ist der Beleg fuer eine Zustellung zu gross,
 * fehlen seine Positionen (`receipt.items` leer), `truncated` ist `true` und `hint` sagt, ihn mit `getReceipt`
 * zu holen.
 */
export interface ReceiptCreatedEventData {
  receipt: ListedFullReceipt;
  /** Nur bei einer gekuerzten Zustellung: `true` (die Positionen fehlen). */
  truncated?: true;
  /** Nur bei einer gekuerzten Zustellung: Hinweis (deutsch). */
  hint?: string;
}

/** Eine stornierte Position aus dem Storno-Beleg (`cancelledItems[]`). */
export interface ReceiptCancelledItem {
  /** Index der Position im Original; `null`, wenn der Storno-Beleg ihn nicht traegt (Positionen ohne Artikel). */
  index: number | null;
  /** Menge; 0 an einer Zeile mit `amountCents` (sie bewegt keine Ware). */
  quantity: number | null;
  /**
   * Nur an den Zeilen einer Teilerstattung (Server 2026-12): positiv = erstatteter Betrag in Cent; negativ = schon
   * frueher Erstattetes, das ein spaeterer Storno der Position abzieht.
   */
  amountCents?: number;
}

/** Eine Rueckzahlung des Storno-Belegs (`refunds[]`): Betrag positiv in Cent. */
export interface ReceiptRefund {
  /** Kennung der Zahlung im Original (`payments[].id`); `null` ohne Bezug (etwa bar zurueck). */
  refundOf: string | null;
  amountCents: number | null;
  /** Zahlart wie in `payments[].method`. */
  method: string | null;
}

/**
 * Nutzlast von `receipt.cancelled`: der Storno-Beleg wie bei `receipt.created`, dazu Bezug, stornierte Positionen
 * und Rueckzahlungen, abgeleitet aus dem Storno-Beleg selbst. `cancellationOf` ist die Beleg-ID des Originals;
 * der veraltete Storno ohne Bezug traegt `null`.
 */
export interface ReceiptCancelledEventData extends ReceiptCreatedEventData {
  cancellationOf: string | null;
  cancelledItems: ReceiptCancelledItem[];
  refunds: ReceiptRefund[];
}

export type InventoryWebhookEvent =
  | InventoryWebhookEnvelope<'stock.changed', StockChangedEventData>
  | InventoryWebhookEnvelope<'stock.below_minimum', StockBelowMinimumEventData>
  | InventoryWebhookEnvelope<'article.created', Article>
  | InventoryWebhookEnvelope<'article.updated', Article>
  | InventoryWebhookEnvelope<'article.deactivated', Article>
  | InventoryWebhookEnvelope<'reservation.expired', Reservation>
  | InventoryWebhookEnvelope<'reservation.released', Reservation>
  | InventoryWebhookEnvelope<'reservation.redeemed', Reservation>
  | InventoryWebhookEnvelope<'variant_group.created', VariantGroup>
  | InventoryWebhookEnvelope<'variant_group.updated', VariantGroup>
  | InventoryWebhookEnvelope<'receipt.created', ReceiptCreatedEventData>
  | InventoryWebhookEnvelope<'receipt.cancelled', ReceiptCancelledEventData>;

// ---- Schreiben (Backend Stufe 5b, seit 1.5.0) ---------------------------------
//
// Jede schreibende Anfrage traegt `idempotencyKey` (1–120 Zeichen, Pflicht):
// dieselbe Anfrage mit demselben Schluessel wirkt genau einmal, eine
// Wiederholung liefert die gespeicherte Antwort von damals. Derselbe Schluessel
// mit anderem Inhalt ergibt `idempotency_conflict`. Nach einem Zeitlimit also
// mit **demselben** Schluessel wiederholen, nie mit einem neuen.
//
// Schreiben braucht den Konto-Schalter „Lager-API schreiben“ (sonst
// `inventory_api_not_enabled`); in der Test-Umgebung (`kr_test_…`) ist er immer an.

/**
 * Die Felder eines Artikels beim Anlegen. Bei der Anlage heisst `null` „nicht
 * angegeben“ (ausser bei `name`, der Pflicht ist).
 */
export interface ArticleInput {
  /** 1–200 Zeichen, getrimmt gespeichert. */
  name: string;
  /** Bis 2000 Zeichen. */
  description?: string | null;
  unitPriceCents?: number | null;
  /** USt-Satz in Prozent (`20`, `13`, `10`, `4.9`, `0`, `19`). */
  vatRate?: number | null;
  /** 1–20 Zeichen; ohne Angabe die Vorgabe des Kontos. */
  unit?: string | null;
  /** Artikelnummer, 1–64 Zeichen. */
  number?: string | null;
  /**
   * GTIN/EAN mit gueltiger Pruefziffer: der Artikel wird ein Fremdartikel mit
   * diesem Code. Ohne `ean` vergibt der Server einen eigenen Code nach den
   * Einstellungen des Kontos (`internalCode`). Ein Code, der schon einem
   * anderen Artikel gehoert, ergibt `code_taken`.
   */
  ean?: string | null;
  /** Artikelgruppe; unbekannt = `group_not_found`. */
  groupId?: string | null;
  /** Erloesgruppe; unbekannt = `revenue_group_not_found`. */
  revenueGroupId?: string | null;
  stockTracked?: boolean | null;
  /** Hoechstens 50 Standorte; unbekannt = `location_not_found`. */
  stockLocationIds?: string[] | null;
  /** **Altfeld** ohne Wirkung auf Meldungen; Tausendstel in ganzen Einheiten (Vielfaches von 1000). */
  minStock?: number | null;
  /** Mindestbestand je Standort in Tausendstel, hoechstens 50 Standorte. */
  minStockByLocation?: Record<string, number | null> | null;
  stockKind?: StockKind | null;
  /**
   * Standard-Einkaufspreis je Basiseinheit in Mikro-Euro. Nur mit dem
   * Konto-Recht `costs`, sonst `inventory_api_not_enabled` mit
   * `errors: [{ field: 'purchasePriceMicros' }]`.
   */
  purchasePriceMicros?: number | null;
  /**
   * Eigene Kennungen je System (`{ shop: '1001' }`): hoechstens 10 Systeme
   * `^[a-z0-9_]{1,32}$`, Werte 1–128 Zeichen, je System und Wert eindeutig im
   * Konto (`external_id_taken`). Damit findet `lookupArticleByCode` den Artikel.
   */
  externalIds?: Record<string, string> | null;
  /** Freie Merkmale, nie ausgewertet: hoechstens 20 Schluessel `^[a-zA-Z0-9_]{1,40}$`, Werte bis 500 Zeichen, zusammen 4 KB. */
  metadata?: Record<string, string> | null;
}

export interface CreateArticleRequest extends ArticleInput {
  idempotencyKey: string;
}

/**
 * Eine Aenderung: nur die genannten Felder, mindestens eines. `null` leert ein
 * optionales Feld (`description`, `unitPriceCents`, `vatRate`, `number`,
 * `groupId`, `revenueGroupId`, `minStock`, `stockLocationIds`, `externalIds`,
 * `metadata`, `minStockByLocation`, `purchasePriceMicros`). `name`, `unit`,
 * `ean`, `stockTracked` und `stockKind` lassen sich nicht leeren.
 *
 * `externalIds` und `metadata` werden ganz ersetzt, `minStockByLocation` je
 * Standort zusammengefuehrt (`{ haupt: null }` nimmt nur diesen Standort weg).
 * Die EAN laesst sich nur bei Fremdartikeln wechseln; `stockKind` nach der
 * ersten Bewegung nicht mehr (`stock_kind_locked`). Ein stillgelegter Artikel
 * ergibt `article_inactive`.
 */
export interface UpdateArticleRequest {
  idempotencyKey: string;
  articleId: string;
  name?: string;
  description?: string | null;
  unitPriceCents?: number | null;
  vatRate?: number | null;
  unit?: string;
  number?: string | null;
  ean?: string;
  groupId?: string | null;
  revenueGroupId?: string | null;
  stockTracked?: boolean;
  stockLocationIds?: string[] | null;
  minStock?: number | null;
  minStockByLocation?: Record<string, number | null> | null;
  stockKind?: StockKind;
  purchasePriceMicros?: number | null;
  externalIds?: Record<string, string> | null;
  metadata?: Record<string, string> | null;
}

/**
 * Stilllegen: `active: false`; Code und eigene Kennungen werden frei. Schon
 * stillgelegt = dieselbe Antwort, nichts geschrieben. Den Bestand behaelt der
 * Artikel, gebucht werden darf weiter.
 */
export interface DeactivateArticleRequest {
  idempotencyKey: string;
  articleId: string;
}

// ---- Buchen ------------------------------------------------------------------

/** Ein Hinweis einer Buchung: sie hat gewirkt, es gibt nur etwas zu wissen. */
export interface InventoryWarning {
  code: InventoryWarningCode | (string & {});
  articleId: string | null;
  locationId: string | null;
  /** Fuer Menschen, deutsch; nie darauf verzweigen. */
  message: string;
  /** Nur an `exceeded_stock` (seit 1.52.0): die Fehlmenge in Tausendstel, die ueber den Bestand hinaus ausgebucht wurde. */
  missingQuantity?: number;
}

/**
 * Antwort jeder Buchung (`receiveGoods`, `transferStock`, `recordStockLoss`,
 * `changeStockCondition`, `reverseStockMovement`). Werte traegt sie nie. Eine
 * Wiederholung mit demselben `idempotencyKey` liefert genau diese Antwort
 * noch einmal (ohne Kennzeichen, die beiden sind gleich).
 */
export interface StockOperation {
  /** Kennung des Vorgangs; `reverseStockMovement` nimmt ihn zurueck. */
  operationId: string;
  movementIds: string[];
  lotIds: string[];
  warnings: InventoryWarning[];
}

/** Eine Position eines Wareneingangs. */
export interface GoodsReceiptItem {
  articleId: string;
  /** Tausendstel, groesser als 0. */
  quantity: number;
  /** Gesamtpreis der Position in Cent. Entweder dieser oder `unitPriceMicros`; ohne beide der Einkaufspreis des Artikels. */
  totalCents?: number;
  /** Einzelpreis je Basiseinheit in Mikro-Euro. */
  unitPriceMicros?: number;
  /** Nebenkosten dieser Position in Cent; gilt nur bei `allocation: 'manual'`. */
  landedCostCents?: number;
  /** Ablaufdatum `YYYY-MM-DD`. */
  expiresOn?: string;
  /** Charge, 1–64 Zeichen. */
  batch?: string;
  /** Seriennummern (Einzelstuecke), hoechstens 80, je 1–128 Zeichen. */
  serialNumbers?: string[];
}

export interface LandedCost {
  type: LandedCostType;
  /** Betrag in Cent; `discount` und `cash_discount` mindern den Wert. */
  amountCents: number;
}

/**
 * Wareneingang. Preise und Nebenkosten darf jeder Schreibende senden (so
 * bekommt der Bestand seinen Wert); zurueck kommen Werte nur mit dem Recht
 * `costs` und nur in der Vorschau ([previewGoodsReceipt]).
 */
export interface ReceiveGoodsRequest {
  idempotencyKey: string;
  /** Hoechstens 80 Positionen (`too_many_positions`). */
  items: GoodsReceiptItem[];
  /** Ohne Angabe der Standard-Standort des Kontos. */
  locationId?: string;
  /** Hoechstens 20. */
  landedCosts?: LandedCost[];
  allocation?: LandedCostAllocation;
  supplier?: { name: string; address?: string };
  /** Lieferschein o. Ae., 1–80 Zeichen. */
  reference?: string;
  /** 1–500 Zeichen. */
  note?: string;
}

/**
 * Vorschau eines Wareneingangs (`dryRun: true`): schreibt nichts, der
 * Schluessel ist freigestellt (wenn da, wird nur seine Form geprueft), das
 * Schreibrecht braucht sie trotzdem. Den Standort prueft erst die Buchung.
 */
export type GoodsReceiptPreviewRequest = Omit<ReceiveGoodsRequest, 'idempotencyKey'> & { idempotencyKey?: string };

/**
 * Eine Zeile der Vorschau. Die vier Werte (`baseCents`, `landedCostCents`,
 * `valueCents`, `unitCostMicros`) kommen nur mit dem Recht `costs` und fehlen
 * sonst ganz.
 */
export interface GoodsReceiptPreviewLine {
  articleId: string;
  quantity: number;
  expiresOn: string | null;
  batch: string | null;
  serialNumbers: string[];
  /** `true`: der Preis kam aus dem Artikel, nicht aus der Anfrage. */
  priceFromArticle: boolean;
  baseCents?: number | null;
  landedCostCents?: number | null;
  valueCents?: number | null;
  unitCostMicros?: number | null;
}

export interface GoodsReceiptPreview {
  preview: GoodsReceiptPreviewLine[];
}

/** Eine Position von Umbuchung, Abgang oder Zustandswechsel. */
export interface StockItem {
  articleId: string;
  /** Tausendstel, groesser als 0. */
  quantity: number;
  /** Bei Einzelstuecken das Stueck. */
  serialNumber?: string;
}

/** Umbuchung zwischen zwei Standorten. Ueberzieht nie (`exceeds_stock`). */
export interface TransferStockRequest {
  idempotencyKey: string;
  fromLocationId: string;
  toLocationId: string;
  items: StockItem[];
  note?: string;
}

/**
 * Abgang (Bruch, Schwund, Betriebsverbrauch, Entnahme …). Ueberzieht nicht
 * (`exceeds_stock`, siehe [inventoryStockExcesses]), ausser mit
 * `allowNegativeStock: true`. `reason: 'other'` braucht `note`
 * (`note_required`), `reason: 'withdrawal'` braucht `withdrawalType`
 * (`withdrawal_type_required`).
 */
export interface RecordStockLossRequest {
  idempotencyKey: string;
  reason: StockLossReason;
  withdrawalType?: WithdrawalType;
  /** Aus welchem Zustand; Vorgabe `sellable`. */
  condition?: StockCondition;
  locationId?: string;
  items: StockItem[];
  note?: string;
  /**
   * Wem die Ware gegeben wurde; nur bei einer Entnahme (`recipient_not_allowed`).
   * Bei `staff` und `gift` erwartet: fehlt er, wird trotzdem gebucht (Hinweis
   * `recipient_missing`), ein Geschenk ist dann immer steuerpflichtig. Seit 1.52.0.
   */
  recipient?: StockLossRecipientInput;
  /** Wer bucht (Person im eigenen System); steht an der Bewegung und im Monatsbericht. Seit 1.52.0. */
  performedBy?: StockLossPerformerInput;
  /**
   * `true`: mehr ausbuchen als im System ist (nur im Zustand `sellable`); der
   * Rest wird als Fehlmenge vermerkt (Hinweis `exceeded_stock`). Ohne Angabe
   * weist der Server das mit `exceeds_stock` ab. Seit 1.52.0.
   */
  allowNegativeStock?: boolean;
}

/**
 * Empfaenger einer Entnahme (seit 1.52.0). Gleiche Kennung = gleiche Person:
 * die Geschenkgrenze und die Personal-Liste zaehlen je Kennung.
 * `externalSystem` und `externalId` nur gemeinsam.
 */
export interface StockLossRecipientInput {
  kind: StockLossRecipientKind;
  /** Kassenbenutzer des Kontos (`register_user_not_found`); bei `staff`. */
  registerUserId?: string;
  /** Kunde des Kontos (`customer_not_found`); bei `customer` und `other`, nicht zusammen mit der externen Kennung. */
  customerId?: string;
  /** Eigenes System, 1–40 Zeichen `[a-z0-9_-]`. */
  externalSystem?: string;
  /** Kennung im eigenen System, 1–128 Zeichen. */
  externalId?: string;
  /** Name, 1–120 Zeichen; erscheint im Monatsbericht. */
  name?: string;
}

/** Wer bucht (seit 1.52.0): Kennung im eigenen System, Pflicht beide. */
export interface StockLossPerformerInput {
  /** 1–40 Zeichen `[a-z0-9_-]`. */
  externalSystem: string;
  /** 1–128 Zeichen. */
  externalId: string;
  /** 1–120 Zeichen. */
  name?: string;
  registerUserId?: string;
}

/**
 * Vorschau eines Abgangs (`recordStockLoss` mit `dryRun: true`, seit 1.52.0):
 * rechnet wie die Buchung, schreibt nichts; der Schluessel ist freigestellt
 * (wenn da, wird nur seine Form geprueft), das Schreibrecht braucht sie
 * trotzdem.
 */
export type StockLossPreviewRequest = Omit<RecordStockLossRequest, 'idempotencyKey'> & { idempotencyKey?: string };

/**
 * Eine Position der Vorschau. Werte (`valueCents` Lagerwert,
 * `withdrawalValueCents`, `withdrawalValueSource`, `taxBaseCents`, `taxCents`)
 * nur mit dem Recht `costs`, sonst fehlen sie ganz. Eine Position mit zu wenig
 * Bestand rechnet der Server, als waere `allowNegativeStock` gesetzt
 * (`exceedsStock: true`); im Zustand `defective` dann ohne Werte und ohne
 * Steuer (`taxable: null`).
 */
export interface StockLossPreviewLine {
  articleId: string;
  /** Tausendstel. */
  quantity: number;
  /** Vorhanden am Standort, Tausendstel; darf negativ sein. */
  availableQuantity: number;
  exceedsStock: boolean;
  /** Umsatzsteuerpflichtig; `null` = nicht gerechnet (ueberzogen im Zustand `defective`). */
  taxable: boolean | null;
  /** Warum keine Steuer, wenn `taxable: false` bei einer Entnahme; sonst `null`. */
  reasonWithoutTax: StockLossReasonWithoutTax | (string & {}) | null;
  /** Steuersatz in Basispunkten (`1000` = 10 %); `null` = kein Satz (kein Entnahme-Abgang oder Satz fehlt am Artikel). */
  vatRateBp: number | null;
  valueCents?: number | null;
  withdrawalValueCents?: number | null;
  withdrawalValueSource?: WithdrawalValueSource | (string & {}) | null;
  taxBaseCents?: number | null;
  taxCents?: number | null;
}

/**
 * Stand der Geschenkgrenze eines Geschenks (je Empfaenger und Kalenderjahr).
 * Die Betraege nur mit dem Recht `costs`; `exceeded` und `retroMonths` immer.
 */
export interface StockLossGiftLimit {
  /** `true`: die Summe nach diesem Geschenk liegt ueber der Grenze. */
  exceeded: boolean;
  /** Monate `YYYY-MM` vor dem Buchungsmonat, die sich durch die Nachversteuerung nachtraeglich aendern. */
  retroMonths: string[];
  limitCents?: number | null;
  usedBeforeCents?: number | null;
  usedAfterCents?: number | null;
  /** Nachversteuerung frueherer Geschenke durch diesen Vorgang. */
  retroTaxBaseCents?: number | null;
  retroTaxCents?: number | null;
}

/** Ergebnis von [previewStockLoss]. Eine Momentaufnahme; massgeblich ist die Buchung. */
export interface StockLossPreview {
  preview: StockLossPreviewLine[];
  /** Nur bei einem Geschenk mit Empfaenger, sonst `null`. */
  giftLimit: StockLossGiftLimit | null;
  warnings: InventoryWarning[];
}

/** Ware zwischen verkaufbar und defekt umbuchen. Ueberzieht nie (`exceeds_stock`). */
export interface ChangeStockConditionRequest {
  idempotencyKey: string;
  from: StockCondition;
  to: StockCondition;
  locationId?: string;
  items: StockItem[];
  note?: string;
}

/**
 * Gegenbuchung: nimmt einen ganzen Vorgang zurueck. Verkaeufe und
 * Reservierungen gehen so nicht (`reversal_not_supported`), ein zweites Mal
 * auch nicht (`already_reversed`).
 */
export interface ReverseStockMovementRequest {
  idempotencyKey: string;
  operationId: string;
  /** Pflicht, bis 500 Zeichen; leer = `reason_required`. */
  reason: string;
}

// ---- Reservierung ---------------------------------------------------------------

/**
 * Eine Position einer Reservierung, Mengen in Tausendstel. Offen ist
 * `quantity − redeemed − released`.
 */
export interface ReservationItem {
  articleId: string;
  locationId: string;
  quantity: number;
  redeemed: number;
  released: number;
}

/**
 * Eine Reservierung, wie `getReservation`, jede schreibende Reservierungs-
 * Antwort und die Ereignisse `reservation.*` sie senden.
 */
export interface Reservation {
  id: string;
  /** `null`: ein Stand, den diese Paketversion nicht kennt, oder keiner. */
  status: ReservationStatus | (string & {}) | null;
  /** Eigene Referenz (Bestellnummer), `null` = keine. */
  reference: string | null;
  items: ReservationItem[];
  /** Ablauf, ISO 8601 UTC. */
  expiresAt: string | null;
  createdAt: string | null;
}

export interface ReservationItemInput {
  articleId: string;
  /** Tausendstel, groesser als 0. */
  quantity: number;
  /** Ohne Angabe der Standard-Standort des Kontos. */
  locationId?: string;
}

/**
 * Reservieren (Checkout): ganz oder gar nicht. Fehlt verfuegbarer Bestand an
 * einer Position, entsteht nichts und der Fehler `insufficient_available`
 * nennt die fehlenden Positionen ([inventoryShortfalls]). Nur
 * bestandsgefuehrte Artikel. Gleiche Artikel am gleichen Standort werden
 * zusammengezaehlt.
 */
export interface CreateReservationRequest {
  idempotencyKey: string;
  /** 1–50 Positionen. */
  items: ReservationItemInput[];
  /** 1–128 Zeichen; `listReservations({ reference })` findet sie damit. */
  reference?: string | null;
  /** 5 … 43 200 Minuten; ohne Angabe die Vorgabe des Kontos (7 Tage). */
  expiresInMinutes?: number | null;
}

/** Verlaengern: neuer Ablauf = jetzt + Minuten. Nur eine aktive, noch nicht faellige Reservierung (`reservation_not_active`). */
export interface ExtendReservationRequest {
  idempotencyKey: string;
  reservationId: string;
  /** 5 … 43 200 Minuten. */
  expiresInMinutes: number;
}

export interface ReleaseReservationItem {
  articleId: string;
  locationId?: string;
  /** Ohne Angabe der ganze offene Rest der Position. */
  quantity?: number;
}

/** Freigeben: ohne `items` alles, sonst je Position (ganz oder teilweise). */
export interface ReleaseReservationRequest {
  idempotencyKey: string;
  reservationId: string;
  /** Nicht leer; ganz weglassen, um alles freizugeben. */
  items?: ReleaseReservationItem[];
}

export interface ReservationListQuery {
  status?: ReservationStatus;
  /** Genau diese Referenz. */
  reference?: string;
  /** 1–200, Vorgabe des Servers 50. */
  limit?: number;
  cursor?: string;
}

/** Neueste zuerst (`createdAt` absteigend). */
export interface ReservationPage {
  reservations: Reservation[];
  nextCursor: string | null;
}

/** Eine Position, fuer die beim Reservieren der verfuegbare Bestand nicht reicht (`insufficient_available`). */
export interface InventoryShortfall {
  articleId: string;
  locationId: string;
  /** Angefragt, Tausendstel. */
  requested: number;
  /** Verfuegbar (`onHand − reserved`), Tausendstel; darf negativ sein. */
  available: number;
}

// ---- Varianten (Backend Stufe 5c, seit 1.6.0) -----------------------------------
//
// Eine Variante ist ein gewoehnlicher Artikel mit `variantGroupId` und
// `variantAttributes`: eigene Kennung, eigener Code, eigener Bestand, eigene
// Kachel an der Kasse. Die Gruppe haelt nur, was alle teilen (Name, Merkmale
// mit ihren Werten, Vorgaben fuer neue Varianten) und die Liste ihrer aktiven
// Varianten. Jede Kombination gibt es je Gruppe hoechstens einmal.

/** Ein Merkmal einer Variantengruppe mit seinen Werten, in der Reihenfolge der Gruppe. */
export interface VariantAttribute {
  /** `^[a-z0-9_]{1,32}$`, eindeutig in der Gruppe; Schluessel in `variantAttributes`. */
  key: string;
  /** Beschriftung, 1–40 Zeichen, z. B. „Größe“. */
  label: string;
  /**
   * 1–30 Werte zu je 1–30 Zeichen, eindeutig ohne Gross/Klein, getrimmt und in
   * Unicode-NFC gespeichert. Werte kommen nur dazu (`addAttributeValues`), nie weg.
   */
  values: string[];
}

/**
 * Vorgaben einer Gruppe: sie fuellen bei der **Anlage** einer Variante die
 * Felder, die die Variante nicht selbst nennt. Ein spaeteres Aendern der
 * Vorgaben aendert keine bestehende Variante (dafuer `updateArticle`).
 * Ein Feld ohne Vorgabe fehlt.
 */
export interface VariantGroupDefaults {
  unitPriceCents?: number;
  vatRate?: number;
  unit?: string;
  groupId?: string;
  /** Ohne Vorgabe gilt wie bei `createArticle` `false` (dann nicht reservierbar). */
  stockTracked?: boolean;
}

/** Eine Variante in der Liste ihrer Gruppe. */
export interface VariantGroupMember {
  articleId: string;
  /** Je Merkmal ein Wert, Schluessel nach Codepunkt sortiert. */
  variantAttributes: Record<string, string>;
}

/**
 * Eine Variantengruppe, wie `getVariantGroup`, `listVariantGroups`, die
 * schreibenden Gruppenaufrufe und die Ereignisse `variant_group.*` sie senden.
 */
export interface VariantGroup {
  id: string;
  /** 1–100 Zeichen; Standardname einer Variante: „<Gruppe> <Wert1> <Wert2>“. */
  name: string | null;
  /** 1–3 Merkmale in der Reihenfolge der Gruppe (sie bestimmt den Standardnamen). */
  attributes: VariantAttribute[];
  defaults: VariantGroupDefaults;
  /** `false` = stillgelegt: alle Varianten stillgelegt, kein `addVariant`, endgueltig. */
  active: boolean;
  /**
   * Die aktiven Varianten einer aktiven Gruppe; eine einzeln stillgelegte
   * Variante faellt heraus (ihre Kombination ist dann wieder frei). Beim
   * Stilllegen der Gruppe wird die Liste eingefroren. Die Artikel selbst
   * liest `listArticles({ variantGroupId })`.
   */
  variants: VariantGroupMember[];
  createdAt: string | null;
  updatedAt: string | null;
}

/** Vorgaben in einer Anfrage. Bei der Anlage heisst `null` „nicht angegeben“, bei einer Aenderung „leeren“. */
export interface VariantGroupDefaultsInput {
  unitPriceCents?: number | null;
  vatRate?: number | null;
  unit?: string | null;
  /** Artikelgruppe; unbekannt = `group_not_found` (bei einer Variante mit `field: 'defaults.groupId'`). */
  groupId?: string | null;
  stockTracked?: boolean | null;
}

/**
 * Eine neue Variante: ihre Merkmalswerte und die Felder eines Artikels wie bei
 * `createArticle`. Was fehlt (oder `null` ist), fuellen die Vorgaben der
 * Gruppe; ohne `name` heisst sie „<Gruppe> <Wert1> <Wert2>“ in
 * Merkmalsreihenfolge. Mit `ean` wird sie ein Fremdartikel, sonst vergibt der
 * Server den naechsten eigenen Code.
 */
export interface VariantInput extends Omit<ArticleInput, 'name'> {
  /**
   * Jedes Merkmal der Gruppe genau einmal, Wert exakt aus der Werteliste
   * (Gross/Klein und Leerraum werden nicht angeglichen), sonst
   * `invalid_variant_attributes` mit `field`.
   */
  variantAttributes: Record<string, string>;
  /** 1–200 Zeichen; ohne Angabe der Standardname. */
  name?: string | null;
}

/**
 * Legt eine Variantengruppe an, mit `createMatrix: true` samt allen
 * Kombinationen (hoechstens 100) oder mit den genannten `variants[]`
 * (hoechstens 100), nie beides. Ohne beides entsteht die Gruppe ohne Variante.
 * Die Antwort traegt die Gruppe mit `variants[]` (Kennungen und Merkmale),
 * nicht die Artikel.
 */
export interface CreateVariantGroupRequest {
  idempotencyKey: string;
  /** 1–100 Zeichen. */
  name: string;
  /** 1–3 Merkmale; ihre Reihenfolge bestimmt Standardnamen und Matrix (das erste laeuft aussen). */
  attributes: VariantAttribute[];
  defaults?: VariantGroupDefaultsInput | null;
  /** `true`: alle Kombinationen der Werte als Varianten. Schliesst `variants` aus. */
  createMatrix?: boolean;
  variants?: VariantInput[];
}

/**
 * Aendert eine aktive Gruppe: nur die genannten Felder, mindestens eines.
 * `defaults` ist ein Teil-Update (`null` je Feld leert es, `defaults: null`
 * alle). `addAttributeValues` haengt Werte an bestehende Merkmale an und
 * uebergeht still, was es schon gibt (auch in anderer Gross-/Kleinschreibung):
 * der Shop darf immer alle seine Werte senden. Werte entfernen und Merkmale
 * ergaenzen gibt es nicht.
 *
 * `active: false` legt die Gruppe und alle ihre Varianten still, steht allein
 * und ist endgueltig (`true` gibt es nicht). Eine stillgelegte Gruppe ergibt
 * bei jeder anderen Aenderung `variant_group_inactive`.
 */
export interface UpdateVariantGroupRequest {
  idempotencyKey: string;
  variantGroupId: string;
  name?: string;
  defaults?: VariantGroupDefaultsInput | null;
  /** `{ groesse: ['XL'] }`: hoechstens 30 Werte je Merkmal danach. */
  addAttributeValues?: Record<string, string[]>;
  active?: false;
}

/** Legt eine Variante in einer aktiven Gruppe an. Antwort: der Artikel wie `createArticle`. */
export interface AddVariantRequest extends VariantInput {
  idempotencyKey: string;
  variantGroupId: string;
}

export interface VariantGroupListQuery {
  active?: boolean;
  /**
   * Nur Gruppen, die seitdem geaendert wurden (inklusive). Die Liste ist nach
   * `updatedAt` aufsteigend sortiert, gleiche Zeit nach Kennung.
   */
  updatedSince?: string | Date;
  /** 1–200, Vorgabe des Servers 50. */
  limit?: number;
  cursor?: string;
}

export interface VariantGroupPage {
  variantGroups: VariantGroup[];
  /** `null` = letzte Seite. */
  nextCursor: string | null;
}

// ---- Inventur (Lager-Kern Stufe 3, seit 1.8.0) ----------------------------------
//
// Eine Inventur zaehlt den Bestand eines Standorts: anlegen (Umfang, Stichtag
// oder permanent, blind als Standard), zaehlen (mehrere Zaehlungen je Artikel
// werden addiert, eine falsche wird mit Grund storniert), pruefen (erst jetzt
// Soll und Differenz), einzelne Positionen nachzaehlen, abschliessen (bucht je
// Position eine Bewegung `stocktake`, legt das Inventurprotokoll ab) oder
// abbrechen.
//
// **Blind:** vor `review` traegt keine Antwort ein Soll, eine Differenz oder
// „pruefen“; die Felder fehlen dann ganz (nicht `null`). Werte (`…Cents`,
// `…Micros`) kommen nur mit dem Konto-Schalter `lagerApi.kosten` und fehlen
// sonst ebenso. Mengen in Tausendstel, Zeitpunkte ISO 8601 UTC.

/** Wer etwas tat: Inhaber, Kasseneck-Admin, Kassen-Benutzer oder ein API-Schluessel. */
export interface StocktakeActor {
  /** `null`: ein Wert, den diese Paketversion nicht kennt, steht als Text, sonst keiner. */
  type: StocktakeActorType | (string & {}) | null;
  id: string | null;
  /** Anzeigename (Kassen-Benutzer); `null` beim Inhaber und bei der API. */
  name: string | null;
}

/** Umfang einer Inventur, bei der Anlage eingefroren. */
export interface StocktakeScope {
  type: StocktakeScopeType | (string & {}) | null;
  /** Nur bei `groups`, sonst leer. */
  groupIds: string[];
  /** Nur bei `articles`, sonst leer. */
  articleIds: string[];
}

/** Fortschritt: Zahl der Positionen und ob Positionen zum Nachzaehlen offen sind. */
export interface StocktakeProgress {
  items: number;
  /**
   * Gezaehlte Positionen; nur `getStocktake` zaehlt sie (sonst `null`, nie 0:
   * „unbekannt“ ist nicht „keine“).
   */
  counted: number | null;
  recountOpen: boolean;
}

/** Die Pruefung: wann und von wem angestossen, ob Soll und Differenz schon gerechnet sind. */
export interface StocktakeReview {
  startedAt: string | null;
  startedBy: StocktakeActor | null;
  /** `false`: der Server rechnet noch; danach erneut `getStocktake`. */
  complete: boolean;
  /** Stand der Soll-Rechnung; `null`, solange sie nicht fertig ist. */
  expectedAsOf: string | null;
  /** Positionen, die zum Nachzaehlen offen und noch ungezaehlt sind; `null`, wenn der Server es nicht nennt. */
  recountUncounted: number | null;
}

/** Der Abschluss: er bucht in Teilen, wiederaufnehmbar. */
export interface StocktakeClosing {
  startedAt: string | null;
  startedBy: StocktakeActor | null;
  /** Ungezaehlte Positionen als 0 gebucht (sonst nicht gebucht, im Protokoll „nicht gezaehlt“). */
  uncountedAsZero: boolean;
  /** Zahl der Teile; `null`, solange der Plan noch nicht steht. */
  parts: number | null;
  /** Gebuchte Teile; `null`, wenn der Server es nicht nennt. */
  bookedParts: number | null;
  completedAt: string | null;
}

export interface StocktakeCancellation {
  reason: string | null;
  cancelledAt: string | null;
  cancelledBy: StocktakeActor | null;
}

/** Summen des Abschlusses (Anzahlen; Werte nur mit `lagerApi.kosten`). */
export interface StocktakeTotals {
  items: number;
  counted: number;
  uncounted: number;
  recounted: number;
  withDifference: number;
  needsCheck: number;
  notBooked: number;
  /** Summe der gebuchten Differenzwerte in Cent; nur mit `lagerApi.kosten`. */
  differenceValueCents?: number | null;
  /** Inventarwert in Cent; nur mit `lagerApi.kosten`. */
  inventoryValueCents?: number | null;
}

/** Ein Hinweis zur Inventur, mit der Zahl der betroffenen Positionen. */
export interface StocktakeWarning {
  code: InventoryWarningCode | (string & {});
  items: number;
  /** Menschentext (deutsch); `null` am Kopf, der nur Codes fuehrt. */
  message: string | null;
}

/**
 * Siegelstand des Lagerprotokolls beim Abschluss: Wiener Tage `YYYY-MM-DD`.
 * `verified: null` heisst „nicht fertig geprueft“, nie Bruch.
 */
export interface StocktakeSeal {
  fromDay: string | null;
  toDay: string | null;
  daysChecked: number | null;
  verified: boolean | null;
  /** Erster Tag mit gebrochenem Siegel; `null` = keiner. */
  firstBreak: string | null;
  /** Tage ohne Siegel. */
  gaps: string[];
  gapCount: number | null;
  /** `time_limit` (Frist des Laufs) oder `unavailable`; fehlt, wenn ganz geprueft. */
  notChecked?: string;
  /** Bis wohin geprueft wurde, wenn die Pruefung nicht fertig wurde. */
  checkedUntil?: string | null;
}

/** Das Inventurprotokoll: ob es da ist, und die Pruefsummen der Fassungen, die der Aufrufer sehen darf. */
export interface StocktakePdfInfo {
  available: boolean;
  /** SHA-256 der Fassung mit Werten; nur mit `lagerApi.kosten`. */
  valuesSha256?: string;
  /** SHA-256 der Fassung nur mit Mengen. */
  quantitiesSha256?: string;
}

/**
 * Eine Inventur (Kopf), wie jeder Inventur-Aufruf ausser den Listen der
 * Positionen und Zaehlungen sie sendet.
 *
 * Die Felder des Ergebnisses (`totals`, `warnings`, `seal`, `checksum`,
 * `inventoryAsOf`, `pdf`) gibt es erst nach dem Abschluss; vorher fehlen sie.
 */
export interface Stocktake {
  id: string;
  /** 1–100 Zeichen, Vorgabe „Inventur <Standort> <Tag>“. */
  name: string | null;
  locationId: string | null;
  scope: StocktakeScope | null;
  type: StocktakeType | (string & {}) | null;
  /** `YYYY-MM-DD` bei `key_date`, sonst `null`. */
  keyDate: string | null;
  /** Blind zaehlen (Vorgabe): niemand sieht vor der Pruefung ein Soll. */
  blind: boolean;
  status: StocktakeStatus | (string & {}) | null;
  progress: StocktakeProgress | null;
  createdAt: string | null;
  createdBy: StocktakeActor | null;
  source: StocktakeSource | (string & {}) | null;
  /** Letzte Aenderung des Kopfs; Grundlage von `listStocktakes({ updatedSince })`. */
  updatedAt: string | null;
  review: StocktakeReview | null;
  closing: StocktakeClosing | null;
  cancellation: StocktakeCancellation | null;
  totals?: StocktakeTotals;
  /** Hinweise des Abschlusses (`uncounted_items`, `not_booked`, `defect_capped`). */
  warnings?: StocktakeWarning[];
  seal?: StocktakeSeal;
  /** SHA-256 ueber Kopf, Positionen und Zaehlungen (kanonisches JSON), steht auch im Protokoll. */
  checksum?: string | null;
  inventoryAsOf?: StocktakeInventoryAsOf | (string & {}) | null;
  pdf?: StocktakePdfInfo;
}

/** Ein Nachzaehlen-Auftrag an einer Position. */
export interface StocktakeRecount {
  reason: string | null;
  requestedAt: string | null;
  requestedBy: StocktakeActor | null;
  /** Die Runde, die das Nachzaehlen begann. */
  round: number | null;
}

/** Was von einer Position nicht gebucht wurde, und warum. */
export interface StocktakeNotBooked {
  code: StocktakeNotBookedReason | (string & {});
  /** Nicht gebuchte Menge in Tausendstel; `null`, wenn der Server keine nennt. */
  quantity: number | null;
  /** Bei mehreren Gruenden je Grund ein Eintrag; fehlt sonst. */
  reasons?: Array<{ code: StocktakeNotBookedReason | (string & {}); quantity: number | null }>;
}

/** Eine Zeile des Inventars (nach dem Abschluss). */
export interface StocktakeInventoryLine {
  quantity: number;
  /** Aufnahmetag (Wiener Tag der Referenzzeit), `YYYY-MM-DD`. */
  countedOn: string | null;
  /** Einzelwert je Basiseinheit in Mikro-Euro; nur mit `lagerApi.kosten`. */
  unitValueMicros?: number | null;
  /** Gesamtwert in Cent; nur mit `lagerApi.kosten`. */
  valueCents?: number | null;
}

/**
 * Eine Position: ein Artikel in einem Zustand (`sellable` bzw. `defective`).
 *
 * Ab `review` (und nur dann) kommen Soll, Differenz und „pruefen“ dazu
 * (`expectedQuantity` …), nach dem Abschluss die Buchung und das Inventar.
 * Vorher fehlen diese Felder ganz.
 */
export interface StocktakeItem {
  articleId: string;
  condition: StockCondition | (string & {});
  /** Name, Nummer und Einheit, wie sie bei der Anlage galten. */
  name: string | null;
  number: string | null;
  unit: string | null;
  /** Zaehlrunde ab 1; jedes Nachzaehlen beginnt eine neue. */
  round: number;
  /** Gezaehlt (auch „0 gezaehlt“); `false` heisst ungezaehlt, nicht leer. */
  counted: boolean;
  /** Summe der aktiven Zaehlungen der Runde in Tausendstel; `null` = nicht gezaehlt. */
  quantity: number | null;
  /** Zahl der aktiven Zaehlungen der Runde. */
  counts: number;
  firstCountedAt: string | null;
  /** Referenzzeit: Serverzeit der letzten aktiven Zaehlung der Runde. */
  referenceTime: string | null;
  countedBy: StocktakeActor[];
  /**
   * Gezaehlte Seriennummern der Runde (Einzelstuecke). Nur in den Listen;
   * die Antwort von Zaehlen und Stornieren sendet die Position ohne sie, dann
   * fehlt das Feld (nicht „keine Seriennummern“).
   */
  serialNumbers?: string[];
  recountRequested: boolean;
  recount: StocktakeRecount | null;
  /** Erst beim Zaehlen aufgenommen (Umfang `all`). */
  addedLater: boolean;
  /**
   * Heutiger Buchbestand in Tausendstel, nur bei `blind: false` waehrend der
   * Zaehlung. Nie das Soll zur Referenzzeit.
   */
  bookStockNow?: number | null;
  expectedQuantity?: number | null;
  /** `quantity − expectedQuantity`; `null`, wenn ungezaehlt. */
  differenceQuantity?: number | null;
  needsCheck?: boolean;
  checkReasons?: Array<StocktakeCheckReason | (string & {})>;
  expectedAsOf?: string | null;
  /** Voraussichtlicher (in `review`) bzw. gebuchter Differenzwert in Cent; nur mit `lagerApi.kosten`. */
  differenceValueCents?: number | null;
  /** Einzelstueck: Soll-Nummern ohne Zaehlung. */
  missingSerialNumbers?: string[];
  /** Einzelstueck: gezaehlte Nummern, die nicht im Soll stehen. */
  extraSerialNumbers?: string[];
  /** Gebuchte Menge in Tausendstel (nach dem Abschluss). */
  bookedQuantity?: number | null;
  notBooked?: StocktakeNotBooked | null;
  inventory?: StocktakeInventoryLine | null;
}

/** Eine Zaehlung. */
export interface StocktakeCount {
  id: string;
  articleId: string;
  condition: StockCondition | (string & {});
  /** Tausendstel; `0` heisst „leer gezaehlt“. */
  quantity: number;
  serialNumbers: string[];
  round: number;
  countedBy: StocktakeActor | null;
  source: StocktakeSource | (string & {}) | null;
  /** Kasse, an der gezaehlt wurde; `null` im Panel und ueber die API. */
  cashregisterId: string | null;
  /** Serverzeit der Zaehlung (die Geraetezeit zaehlt nie). */
  countedAt: string | null;
  note: string | null;
  /** `null` = aktiv. */
  voided: { reason: string | null; voidedAt: string | null; voidedBy: StocktakeActor | null } | null;
}

/** Antwort von Zaehlen und Stornieren: die Zaehlung und ihre Position danach. */
export interface StocktakeCountResult {
  count: StocktakeCount;
  item: StocktakeItem;
}

export interface StocktakeScopeInput {
  type: StocktakeScopeType;
  /** Bei `groups`: 1–50 Gruppen. */
  groupIds?: string[];
  /** Bei `articles`: 1–5000 bestandsgefuehrte Artikel. */
  articleIds?: string[];
}

/**
 * Legt eine Inventur an. Je Standort hoechstens eine offene
 * (`stocktake_location_busy` mit `data.stocktakeId`); hoechstens
 * [STOCKTAKE_ITEMS_MAX] Positionen.
 */
export interface CreateStocktakeRequest {
  idempotencyKey: string;
  locationId: string;
  scope: StocktakeScopeInput;
  type: StocktakeType;
  /** Pflicht bei `key_date` (`YYYY-MM-DD`), sonst weglassen oder `null`. */
  keyDate?: string | null;
  /** Vorgabe `true`. */
  blind?: boolean;
  /** 1–100 Zeichen; ohne Angabe „Inventur <Standort> <Tag>“. */
  name?: string | null;
}

/**
 * Inventuren des Kontos. Ohne `updatedSince` zuletzt geaenderte zuerst
 * (`updatedAt` absteigend); offene stehen dabei nicht zwingend oben, dafuer
 * gibt es den Filter `status`. Mit `updatedSince` aufsteigend und inklusive:
 * ein Abgleich mit dem groessten gesehenen `updatedAt` als naechstem
 * `updatedSince` ist lueckenlos (der Eintrag an der Grenze kommt noch einmal).
 */
export interface StocktakeListQuery {
  status?: StocktakeStatus;
  locationId?: string;
  updatedSince?: string | Date;
  /** 1–200, Vorgabe des Servers 50. */
  limit?: number;
  cursor?: string;
}

export interface StocktakePage {
  stocktakes: Stocktake[];
  nextCursor: string | null;
}

/** Positionen nach Kennung; `openOnly` = ungezaehlt (in der Pruefung: zum Nachzaehlen offen). */
export interface StocktakeItemListQuery {
  stocktakeId: string;
  openOnly?: boolean;
  limit?: number;
  cursor?: string;
}

export interface StocktakeItemPage {
  items: StocktakeItem[];
  nextCursor: string | null;
}

/** Zaehlungen, neueste zuerst; mit `articleId` nur die des Artikels. */
export interface StocktakeCountListQuery {
  stocktakeId: string;
  articleId?: string;
  limit?: number;
  cursor?: string;
}

export interface StocktakeCountPage {
  counts: StocktakeCount[];
  nextCursor: string | null;
}

/**
 * Eine Zaehlung. Menge in Tausendstel (`0` = leer gezaehlt; Stueckartikel und
 * Einzelstuecke nur ganze Stueck), Einzelstueck mit je Stueck genau einer
 * Seriennummer. Mehrere Zaehlungen derselben Position werden addiert.
 */
export interface RecordStocktakeCountRequest {
  idempotencyKey: string;
  stocktakeId: string;
  articleId: string;
  /** Vorgabe `sellable`. */
  condition?: StockCondition;
  quantity: number;
  serialNumbers?: string[];
  /** Hoechstens 200 Zeichen. */
  note?: string | null;
}

/** Storniert eine Zaehlung; die Position wird neu summiert. */
export interface VoidStocktakeCountRequest {
  idempotencyKey: string;
  stocktakeId: string;
  countId: string;
  /** 1–500 Zeichen. */
  reason: string;
}

/** Pruefen: `counting` → `review` (bzw. in `review` neu rechnen, etwa nach dem Nachzaehlen). */
export interface ReviewStocktakeRequest {
  idempotencyKey: string;
  stocktakeId: string;
}

/** Nachzaehlen in `review`: je Position eine neue Runde; danach erneut pruefen. */
export interface RecountStocktakeRequest {
  idempotencyKey: string;
  stocktakeId: string;
  /** 1–200 Positionen. */
  items: Array<{ articleId: string; condition?: StockCondition }>;
  /** 1–500 Zeichen. */
  reason: string;
}

/** Abschliessen (nur aus `review`); `uncountedAsZero` bucht Ungezaehltes als 0. */
export interface CloseStocktakeRequest {
  idempotencyKey: string;
  stocktakeId: string;
  /** Vorgabe `false`: Ungezaehltes wird nicht gebucht. */
  uncountedAsZero?: boolean;
}

/**
 * Antwort von `closeStocktake`: der Kopf (meist `closing`, der Server bucht
 * im Hintergrund weiter) und Hinweise wie `recount_uncounted`.
 */
export interface CloseStocktakeResult {
  stocktake: Stocktake;
  /** Leer, wenn es keinen Hinweis gibt. */
  warnings: StocktakeWarning[];
}

/** Abbrechen (aus `counting` oder `review`); der Standort ist danach wieder frei. */
export interface CancelStocktakeRequest {
  idempotencyKey: string;
  stocktakeId: string;
  /** 1–500 Zeichen. */
  reason: string;
}

/**
 * Lese-Link auf das Inventurprotokoll, wenn es zu gross fuer die Antwort ist
 * (ueber 9 MiB). Signiert, 15 Minuten gueltig; die geladene Datei an
 * `sha256` pruefen.
 */
export interface StocktakePdfDownload {
  url: string;
  expiresAt: string;
  sizeBytes: number;
  /** SHA-256 der Datei, hexadezimal (dieselbe wie `pdf.valuesSha256` bzw. `pdf.quantitiesSha256`). */
  sha256: string;
  fileName: string | null;
  contentType: string | null;
}

/**
 * Das Inventurprotokoll: als Datei (`kind: 'pdf'`) oder, ueber 9 MiB, als
 * Lese-Link (`kind: 'download'`). Mit `lagerApi.kosten` die Fassung mit
 * Werten, sonst die nur mit Mengen.
 */
export type StocktakePdf =
  | { kind: 'pdf'; pdf: Uint8Array }
  | { kind: 'download'; download: StocktakePdfDownload };

// ---- Lieferungen (Wareneingang gegen erwartete Lieferung, seit 1.47.0) -------------

/**
 * Woher eine Lieferung kommt (`source.type`): aus einer Eingangsrechnung
 * (`invoice`), von Hand im Kundenbereich angelegt (`manual`) oder ohne
 * Rechnung gestartet (`without_invoice`; gebucht wird erst, wenn die Inhaberin
 * die Rechnung verknuepft). Der Vertrag fuehrt diese Werte nicht als Katalog;
 * das Modell laesst darum jeden Text stehen.
 */
export type InboundDeliverySourceType = 'invoice' | 'manual' | 'without_invoice';

/**
 * Woher eine Position kommt (`origin`): Zeile der Rechnung, von Hand ergaenzt
 * oder gezaehlt, ohne erwartet zu sein (`not_expected`, Position `x_<articleId>`).
 */
export type InboundDeliveryPositionOrigin = 'invoice' | 'manual' | 'not_expected';

/**
 * Art eines Abschlusses (`closings[].type`): die beiden Abschluesse aus
 * [InboundDeliveryCloseType], dazu `resolution` (Klaerung einer Abweichung)
 * und `invoice_link` (Rechnung spaeter verknuepft), beide nur im Kundenbereich.
 */
export type InboundDeliveryClosingType = InboundDeliveryCloseType | 'resolution' | 'invoice_link';

/** Preisbasis der Rechnungszeilen (`priceBasis`): netto oder brutto; ohne Rechnung `null`. */
export type InboundDeliveryPriceBasis = 'net' | 'gross';

/**
 * Ergebnis einer Zaehlung im Stapel (`results[].result`): `counted` (neu
 * gezaehlt), `repeated` (Schluessel schon da, gleicher Inhalt, nichts
 * geaendert), `not_expected` (gezaehlt, steht nicht auf der Rechnung),
 * `unknown_code` (gezaehlt als unbekannter Code, als Abweichung vermerkt) oder
 * `error` (diese Zaehlung wurde nicht geschrieben, `error` sagt warum).
 */
export type InboundDeliveryCountResultKind = 'counted' | 'repeated' | 'not_expected' | 'unknown_code' | 'error';

/** Wer handelte; dieselbe Form wie bei der Inventur (`owner`, `admin`, `register_user`, `api`). */
export type InboundDeliveryActor = StocktakeActor;

export interface InboundDeliverySource {
  type: InboundDeliverySourceType | (string & {}) | null;
  /** Journal-Eintrag der Rechnung; ohne Rechnung `null`. */
  ledgerId: string | null;
}

/** Lieferant laut Rechnung. */
export interface InboundDeliverySupplier {
  name: string | null;
  vatId: string | null;
  address: string | null;
}

/** Die Rechnung: Nummer und Datum (`YYYY-MM-DD`). */
export interface InboundDeliveryInvoice {
  number: string | null;
  date: string | null;
}

/** Nebenkosten der Rechnung (Fracht, Zoll …); nur mit `lagerApi.kosten` bzw. `stockCosts`. */
export interface InboundDeliveryLandedCost {
  type: LandedCostType | (string & {}) | null;
  /** Zeile der Rechnung; `null` bei Nebenkosten von Hand. */
  line: number | null;
  amountCents: number;
  text: string | null;
}

/**
 * Ein Hinweis am Abschluss, z. B. `booking_failed`: ein Teil wurde fachlich
 * abgewiesen und nicht gebucht. `reason` nennt den Code der Abweisung; je
 * nach Hinweis steht die Position (`positionId`, `articleId`) oder der
 * Vorgang (`operationId`).
 */
export interface InboundDeliveryWarning {
  code: InventoryWarningCode | (string & {});
  positionId: string | null;
  articleId: string | null;
  operationId: string | null;
  reason: string | null;
}

/** Was nach einem Abschluss `complete` je Position fehlt (Tausendstel). */
export interface InboundDeliveryMissing {
  positionId: string;
  quantity: number;
}

/** Ein gebuchter Vorgang des Abschlusses mit seinem Wert; nur mit Kosten-Recht. */
export interface InboundDeliveryOperationValue {
  id: string;
  valueCents: number | null;
}

/**
 * Ein Abschluss: der laufende am Kopf (`closing`, dann ohne `completedAt`) oder
 * ein fertiger in `closings[]`.
 */
export interface InboundDeliveryClosing {
  /** Laufende Nummer des Abschlusses (ab 1). */
  number: number;
  type: InboundDeliveryClosingType | (string & {}) | null;
  /** Teile des laufenden Abschlusses; an fertigen Abschluessen `null`. */
  parts: number | null;
  startedAt: string | null;
  /** `null`, solange der Abschluss laeuft. */
  completedAt: string | null;
  by: InboundDeliveryActor | null;
  /** Woher der Abschluss kam (`register`, `panel`, `api`). */
  source: StocktakeSource | (string & {}) | null;
  /** Die gebuchten Vorgaenge (Wareneingaenge); leer, solange der Abschluss laeuft oder nichts buchbar war. */
  operationIds: string[];
  /** Werte der Vorgaenge; nur mit Kosten-Recht, sonst fehlt das Feld. */
  operations?: InboundDeliveryOperationValue[];
  warnings: InboundDeliveryWarning[];
  /**
   * Nur an einem Abschluss `complete`, der die Lieferung erledigt hat: was je
   * Position fehlt. Endet `complete` wegen `booking_failed` als `partial`,
   * fehlt das Feld.
   */
  missing?: InboundDeliveryMissing[];
  /** Klaerung, die den Abschluss ausloeste (nur Kundenbereich); sonst `null`. */
  resolutionId: string | null;
}

export interface InboundDeliveryCancellation {
  reason: string | null;
  cancelledAt: string | null;
  cancelledBy: InboundDeliveryActor | null;
}

/**
 * Eine Lieferung (Kopf), wie jeder Lieferungs-Aufruf ausser den Zaehlungen sie
 * sendet. Werte (`goodsValueCents`, `landedCosts`) stehen nur mit
 * `lagerApi.kosten` bzw. `stockCosts` im Modell; ohne Recht fehlen sie ganz,
 * mit Recht koennen sie `null` sein.
 */
export interface InboundDelivery {
  id: string;
  status: InboundDeliveryStatus | (string & {}) | null;
  source: InboundDeliverySource | null;
  supplier: InboundDeliverySupplier | null;
  invoice: InboundDeliveryInvoice | null;
  locationId: string | null;
  priceBasis: InboundDeliveryPriceBasis | (string & {}) | null;
  /** Warenwert der Rechnung in Cent; nur mit Kosten-Recht. */
  goodsValueCents?: number | null;
  /** Nebenkosten der Rechnung; nur mit Kosten-Recht. */
  landedCosts?: InboundDeliveryLandedCost[];
  landedCostsBooked: boolean;
  /** Der laufende Abschluss; `null`, wenn keiner laeuft. Solange er steht, weist der Server Zaehlen und Stornieren ab. */
  closing: InboundDeliveryClosing | null;
  closings: InboundDeliveryClosing[];
  /** Offene Abweichungen (zu viel, fehlt, nicht erwartet, unbekannter Code …); geklaert wird im Kundenbereich. */
  openDeviations: number;
  note: string | null;
  createdAt: string | null;
  createdBy: InboundDeliveryActor | null;
  updatedAt: string | null;
  cancellation: InboundDeliveryCancellation | null;
  /** Zahl der Positionen; nur in den Listen. */
  positionCount?: number;
  /** Summe der offenen Mengen (Tausendstel); nur in den Listen. */
  openQuantity?: number;
}

/** Ein gelernter Code eines Artikels samt Faktor (Tausendstel der Basiseinheit je Scan, z. B. `6000` fuer einen Karton zu 6 Stueck). */
export interface ArticleAdditionalCode {
  code: string;
  factor: number;
}

/** Der Artikel an einer Position: alles, was die App zum lokalen Zuordnen eines Scans braucht. */
export interface InboundDeliveryArticle {
  name: string | null;
  number: string | null;
  ean: string | null;
  internalCode: string | null;
  unit: string | null;
  variantGroupId: string | null;
  variantGroupName: string | null;
  variantAttributes: Record<string, string> | null;
  externalIds: Record<string, string> | null;
  /** Gelernte Codes mit Faktor; leer, wenn es keine gibt. */
  additionalCodes: ArticleAdditionalCode[];
  active: boolean;
}

/**
 * Eine Position der Lieferung. Mengen in Tausendstel der Basiseinheit;
 * `openQuantity` ist `expectedQuantity − countedQuantity`, nie negativ.
 * `revision` und `changedMs` wachsen mit jeder Aenderung (Abgleich mit
 * `changedSince`).
 */
export interface InboundDeliveryPosition {
  positionId: string;
  articleId: string | null;
  origin: InboundDeliveryPositionOrigin | (string & {}) | null;
  /** Zeile der Rechnung; `null` bei Positionen von Hand und nicht erwarteten. */
  line: number | null;
  text: string | null;
  supplierArticleNumber: string | null;
  gtin: string | null;
  /** Einheit laut Rechnung („Karton“). */
  unitText: string | null;
  /** Tausendstel der Basiseinheit je Einheit der Rechnung. */
  factor: number;
  expectedQuantity: number;
  countedQuantity: number;
  bookedQuantity: number;
  openQuantity: number;
  /** Wert der Rechnungszeile in Cent; nur mit Kosten-Recht. */
  lineValueCents?: number | null;
  /** Schon gebuchter Wert in Cent; nur mit Kosten-Recht. */
  bookedValueCents?: number | null;
  revision: number;
  changedMs: number;
  /** `null`, wenn der Artikel nicht (mehr) da ist. */
  article: InboundDeliveryArticle | null;
}

/** Ein Teil einer Zaehlung: eine Zaehlung kann auf zwei Positionen fallen (ein Schluessel, zwei Teile). */
export interface InboundDeliveryCountPart {
  positionId: string;
  quantity: number;
  bookedQuantity: number;
}

/**
 * Eine Zaehlung. `quantity` in Tausendstel der Basiseinheit (bei einem
 * gelernten Packungscode schon mit dessen `factor` gerechnet). Eine Zaehlung
 * mit unbekanntem Code hat keinen Artikel (`articleId: null`, `parts: []`,
 * `unknownCode: true`). `operatorName` ist der ueber die Lager-API angegebene
 * Bediener, fuer den der Server nicht buergt.
 */
export interface InboundDeliveryCount {
  countId: string;
  parts: InboundDeliveryCountPart[];
  articleId: string | null;
  code: string | null;
  factor: number;
  quantity: number;
  batch: string | null;
  /** Ablaufdatum `YYYY-MM-DD`. */
  expiresOn: string | null;
  countedBy: InboundDeliveryActor | null;
  operatorName: string | null;
  cashregisterId: string | null;
  countedAt: string | null;
  /** Nummer des Abschlusses, der sie gebucht hat; ungebucht `null`. */
  closingNumber: number | null;
  voided: { reason: string | null; voidedAt: string | null; voidedBy: InboundDeliveryActor | null } | null;
  unknownCode: boolean;
}

/** Ergebnis einer Zaehlung im Stapel; ein Fehler gilt nur fuer diese Zaehlung. */
export interface InboundDeliveryCountOutcome {
  idempotencyKey: string;
  result: InboundDeliveryCountResultKind | (string & {});
  /** Die Zaehlung; bei `error` `null`. */
  countId: string | null;
  /** Nur bei `error`: Code und Satz des Servers (`invalid_quantity`, `invalid_expiry`, `idempotency_conflict` …); sonst `null`. */
  error: { code: InventoryErrorCode | (string & {}); message: string | null } | null;
}

export interface InboundDeliveryListQuery {
  /** Nur dieser Stand; ohne Angabe offene und teilweise gelieferte zuerst. */
  status?: InboundDeliveryStatus;
  locationId?: string;
  cursor?: string;
}

export interface InboundDeliveryPage {
  inboundDeliveries: InboundDelivery[];
  nextCursor: string | null;
}

export interface GetInboundDeliveryOptions {
  /**
   * `serverMs` der letzten Antwort: dann kommen nur Positionen und unbekannte
   * Codes, die sich seither geaendert haben (ein zweites Geraet zieht so
   * guenstig nach). Eine Zahl, nie ein Datum.
   */
  changedSince?: number;
}

/** Alles fuer das Zuordnen in einem Aufruf: Kopf, Positionen, offene Codes, Serverzeit. */
export interface InboundDeliveryDetail {
  inboundDelivery: InboundDelivery;
  positions: InboundDeliveryPosition[];
  /** Ungeklaerte Zaehlungen mit unbekanntem Code. */
  unknownCodes: InboundDeliveryCount[];
  /** Serverzeit in Millisekunden; beim naechsten Abruf als `changedSince` senden. */
  serverMs: number;
}

export interface InboundDeliveryCountListQuery {
  inboundDeliveryId: string;
  /** Nur die Zaehlungen dieser Position. */
  positionId?: string;
  cursor?: string;
}

export interface InboundDeliveryCountPage {
  /** Neueste zuerst, auch stornierte. */
  counts: InboundDeliveryCount[];
  nextCursor: string | null;
}

export interface StartInboundDeliveryRequest {
  idempotencyKey: string;
  /** Ohne Angabe der Standard-Standort. */
  locationId?: string;
  /** Hoechstens 500 Zeichen. */
  note?: string;
  /** Bediener (1–60 Zeichen), steht am Akteur als „angegeben“. */
  operatorName?: string;
}

/**
 * Eine Zaehlung im Stapel: genau eines von `positionId`, `articleId` oder
 * `code`. `quantity` in Tausendsteln der **gezaehlten Einheit**: bei `code`
 * die des Codes (ein Karton-Scan mit `quantity: 1000` zaehlt dessen Faktor),
 * sonst die Basiseinheit.
 */
export interface InboundDeliveryCountInput {
  /** Je Zaehlung ein eigener Schluessel (z. B. eine UUID); bei unklarem Ausgang denselben Stapel mit denselben Schluesseln erneut senden. */
  idempotencyKey: string;
  positionId?: string;
  articleId?: string;
  code?: string;
  quantity: number;
  /** Charge, hoechstens 40 Zeichen. */
  batch?: string | null;
  /** Ablaufdatum `YYYY-MM-DD`. */
  expiresOn?: string | null;
}

export interface RecordInboundDeliveryCountsRequest {
  inboundDeliveryId: string;
  /** 1 bis 50 Zaehlungen ([INBOUND_DELIVERY_COUNTS_MAX]). */
  counts: InboundDeliveryCountInput[];
  operatorName?: string;
}

/**
 * Antwort auf einen Stapel: je Zaehlung ein Ergebnis, dazu jede beruehrte
 * Position in derselben Form wie [InboundDeliveryDetail.positions], damit die
 * App ohne Neuladen weiterzeigt.
 */
export interface InboundDeliveryCountResult {
  results: InboundDeliveryCountOutcome[];
  positions: InboundDeliveryPosition[];
  serverMs: number;
}

export interface VoidInboundDeliveryCountRequest {
  idempotencyKey: string;
  inboundDeliveryId: string;
  countId: string;
  /** 1–200 Zeichen. */
  reason: string;
  operatorName?: string;
}

/** Antwort auf ein Storno: die Zaehlung (mit `voided`) und die beruehrten Positionen. */
export interface InboundDeliveryVoidResult {
  count: InboundDeliveryCount;
  positions: InboundDeliveryPosition[];
  serverMs: number;
}

export interface CloseInboundDeliveryRequest {
  idempotencyKey: string;
  inboundDeliveryId: string;
  type: InboundDeliveryCloseType;
  operatorName?: string;
}

/**
 * Antwort auf einen Abschluss. `warnings` traegt `booking_failed`, wenn ein
 * Teil fachlich abgewiesen wurde: dann bleiben diese Mengen offen, und ein
 * `complete` endet als `partial` (Status am Kopf).
 */
export interface InboundDeliveryCloseResult {
  inboundDelivery: InboundDelivery;
  operationIds: string[];
  warnings: InboundDeliveryWarning[];
}

export interface LearnArticleCodeRequest {
  idempotencyKey: string;
  /** 4–40 druckbare Zeichen; eine GTIN (8, 12, 13 oder 14 Ziffern) mit richtiger Pruefziffer. */
  code: string;
  articleId: string;
  /** Tausendstel der Basiseinheit je Scan; Vorgabe 1000. */
  factor?: number;
  /** Mit Lieferung haengt der Server deren ungebuchte Zaehlungen dieses Codes auf den Artikel um. */
  inboundDeliveryId?: string;
  operatorName?: string;
}

/** Der gelernte Code; `created: false`, wenn er schon so am Artikel stand. */
export interface LearnedArticleCode {
  code: string;
  factor: number;
  created: boolean;
}

/** Antwort auf `learnArticleCode`: der Code und die Positionen, die das Umhaengen beruehrt hat. */
export interface ArticleCodeLearnResult {
  code: LearnedArticleCode;
  positions: InboundDeliveryPosition[];
}

// ---- Ware ausbuchen: Abgaenge lesen und Monatsbericht (seit 1.52.0) ------------------

/**
 * Ein Abgang aus `listStockLosses`: die Bewegung wie in `listStockMovements`,
 * dazu die Umsatzsteuer der Entnahme. Werte (`…Cents`, `withdrawalValueSource`)
 * nur mit dem Recht `costs`, sonst fehlen sie ganz.
 *
 * Ein Abgang, der keine Entnahme ist, hat `taxable: false`, `taxBaseCents: 0`,
 * `vatRateBp: null`, `taxCents: 0`, `taxMonth: null`. Eine Entnahme vor dem
 * Start der Steuerrechnung (keine Steuerzeile) hat `taxable`, `taxBaseCents`,
 * `taxCents` und `taxMonth` `null`: nicht von Kasseneck gerechnet, nie „0“.
 */
export interface StockLoss extends StockMovement {
  /** `owner`, `staff:<registerUserId>`, `customer:<customerId>` oder `external:<system>:<id>`; `null` ohne Empfaenger. */
  recipientKey: string | null;
  taxable: boolean | null;
  reasonWithoutTax: StockLossReasonWithoutTax | (string & {}) | null;
  /** Bemessungsgrundlage in Cent; nur mit dem Recht `costs`. */
  taxBaseCents?: number | null;
  /** Steuersatz in Basispunkten (`1000` = 10 %). */
  vatRateBp: number | null;
  /** Steuer in Cent; `null` auch, wenn der Satz fehlt. Nur mit dem Recht `costs`. */
  taxCents?: number | null;
  /** Wiener Monat `YYYY-MM`, in dem die Steuer entsteht. */
  taxMonth: string | null;
  /** `true`: der Vorgang ist storniert (`reverseStockMovement`). */
  reversed: boolean;
}

/** Abfrage von `listStockLosses`: ein Zeitraum von hoechstens [STOCK_LOSS_PERIOD_MAX_DAYS] Tagen, neueste zuerst. */
export interface StockLossQuery {
  /** Pflicht; ein `Date` geht als ISO 8601 UTC hinaus. */
  from: string | Date;
  /** Pflicht, nicht vor `from`. */
  to: string | Date;
  reason?: StockLossReason;
  withdrawalType?: WithdrawalType;
  /**
   * Nur die Abgaenge an diesen Empfaenger (Form wie `StockLoss.recipientKey`,
   * hoechstens 200 Zeichen). `staff:<id>` findet auch die Abgaenge unter der
   * damit verknuepften externen Kennung und umgekehrt.
   */
  recipientKey?: string;
  /** 1–200. */
  limit?: number;
  cursor?: string;
}

export interface StockLossPage {
  losses: StockLoss[];
  nextCursor: string | null;
}

/** Monatsbericht als Daten ([getStockLossReport]). */
export interface StockLossReportOptions {
  /** Wiener Monat `YYYY-MM`. */
  month: string;
  /** Zeitlimit dieses Aufrufs in Millisekunden; Vorgabe [STOCK_LOSS_REPORT_TIMEOUT_MS]. */
  timeoutMs?: number;
}

/** Monatsbericht als Datei ([downloadStockLossReport]; auf dem Draht `getStockLossReport` mit `format`). */
export interface StockLossReportFileOptions extends StockLossReportOptions {
  format: StockLossReportFileFormat;
}

/** Der Monatsbericht als Datei, Bytes unveraendert (die CSV beginnt mit BOM). */
export interface StockLossReportFile {
  format: StockLossReportFileFormat;
  bytes: Uint8Array;
  /** Aus der Antwort; ohne Angabe `stock-losses-<Monat>.<format>`. */
  fileName: string;
  /** Aus der Antwort; ohne Angabe `application/pdf` bzw. `text/csv; charset=utf-8`. */
  contentType: string;
}

/** Eine Zeile der Voranmeldung (Kennzahl). Die Kennzahl 001 (Eigenverbrauch) hat keinen Satz und keine eigene Steuer (`null`). */
export interface StockLossVatReturnLine {
  /** Kennzahl des Formulars U30, z. B. `001`, `029`; `null`, wenn der Satz keine hat (Hinweis `box_missing`). */
  box: string | null;
  vatRateBp: number | null;
  taxBaseCents: number;
  taxCents: number | null;
}

/** Abschnitt 1: Voranmeldung des Monats nach heutigem Stand. */
export interface StockLossVatReturn {
  lines: StockLossVatReturnLine[];
  taxCents: number;
  /** Bemessung ohne Satz (Hinweis `vat_rate_missing`). */
  withoutRateCents: number;
  /** Bemessung ohne Kennzahl (Hinweis `box_missing`). */
  withoutBoxCents: number;
  /** Berichtigung in Kennzahl 090 (negative Summe eines Satzes). */
  correctionBox090Cents: number;
}

/** Empfaenger in der Einzelliste. */
export interface StockLossReportRecipient {
  kind: StockLossRecipientKind | (string & {}) | null;
  name: string | null;
  recipientKey: string | null;
}

/** Wer gebucht hat, in der Einzelliste. */
export interface StockLossReportPerformer {
  kind: StockLossActorKind | (string & {}) | null;
  name: string | null;
  registerUserId: string | null;
  externalSystem: string | null;
  externalId: string | null;
}

/** Abschnitt 2: ein Abgang des Monats. */
export interface StockLossReportItem {
  movementId: string;
  operationId: string | null;
  time: string | null;
  viennaDay: string | null;
  articleId: string | null;
  articleName: string | null;
  /** Tausendstel, positiv. */
  quantity: number | null;
  condition: StockCondition | (string & {}) | null;
  reason: StockLossReason | (string & {}) | null;
  withdrawalType: WithdrawalType | (string & {}) | null;
  note: string | null;
  recipient: StockLossReportRecipient | null;
  performedBy: StockLossReportPerformer | null;
  /** Lagerwert (Buchwert) in Cent. */
  stockValueCents: number | null;
  /** Entnahmewert in Cent; nur bei einer Entnahme. */
  withdrawalValueCents: number | null;
  withdrawalValueSource: WithdrawalValueSource | (string & {}) | null;
  /** `null` = vor dem Start (`beforeStart`), nicht gerechnet. */
  taxable: boolean | null;
  reasonWithoutTax: StockLossReasonWithoutTax | (string & {}) | null;
  vatRateBp: number | null;
  box: string | null;
  taxBaseCents: number | null;
  taxCents: number | null;
  /** In diesem Monat nachversteuert (Geschenkgrenze spaeter ueberschritten). */
  retaxed: boolean;
  /** Entnahmewert aus dem Lagerwert oder keiner („Preis fehlt“). */
  priceMissing: boolean;
  /** Mehr ausgebucht als im System (`missingQuantity`). */
  exceededStock: boolean;
  missingQuantity: number;
  /** Entnahme vor dem Start der Steuerrechnung. */
  beforeStart: boolean;
  reversed: boolean;
}

/** Abschnitt 3: Geschenke an einen Empfaenger, aufgelaufen im Jahr bis Monatsende. */
export interface StockLossGiftRecipient {
  recipientKey: string | null;
  name: string | null;
  monthCents: number;
  monthCount: number;
  yearToMonthEndCents: number;
  yearToMonthEndCount: number;
  /** Bis Monatsende ueber der Grenze. */
  overLimit: boolean;
  /** Stand heute (Lagerwert im Jahr). */
  currentYearCents: number;
}

export interface StockLossGiftSummary {
  year: number;
  limitCents: number;
  recipients: StockLossGiftRecipient[];
  /** Geschenke ohne Empfaenger (immer steuerpflichtig). */
  withoutRecipient: { count: number; stockValueCents: number };
}

/** Abschnitt 4: Entnahmen fuer eine Mitarbeiterin bzw. einen Mitarbeiter; `recipientKey: null` = ohne Zuordnung. */
export interface StockLossStaffMember {
  recipientKey: string | null;
  name: string | null;
  monthSalesValueCents: number;
  monthStockValueCents: number;
  monthCount: number;
  yearSalesValueCents: number;
  yearStockValueCents: number;
  yearCount: number;
  /** Verkaufswert im Jahr ueber dem Freibetrag. */
  overAllowance: boolean;
}

export interface StockLossStaffSummary {
  year: number;
  allowanceCents: number;
  people: StockLossStaffMember[];
}

/** Abschnitt 5: Summe zum Lagerwert (Verbrauch, Bruch, Schwund … und Inventurdifferenzen). */
export interface StockLossStockValue {
  byReason: { reason: StockLossReason | (string & {}) | null; count: number; stockValueCents: number }[];
  stocktake: { count: number; balanceCents: number };
  reductionCents: number;
}

/** Abschnitt 6: eine Steuerzeile, die diesen Monat betrifft und nach seinem Ende gebucht wurde. */
export interface StockLossLaterChange {
  lineId: string;
  kind: StockLossTaxLineKind | (string & {}) | null;
  bookedAt: string | null;
  movementId: string | null;
  operationId: string | null;
  articleId: string | null;
  articleName: string | null;
  withdrawalType: WithdrawalType | (string & {}) | null;
  recipientKey: string | null;
  vatRateBp: number | null;
  box: string | null;
  taxBaseCents: number;
  taxCents: number | null;
}

/**
 * Monatsbericht der Abgaenge (`getStockLossReport`, nur mit dem Recht `costs`).
 * Quelle der Voranmeldung, der Geschenke, des Personals und der nachtraeglichen
 * Aenderungen sind die Steuerzeilen; Einzelliste und Lagerwert die Bewegungen.
 * Ein laufender Monat ist `provisional`.
 */
export interface StockLossReport {
  /** Name des Betriebs; `null` = keiner hinterlegt. */
  business: string | null;
  month: string;
  country: string | null;
  createdAt: string | null;
  provisional: boolean;
  ruleVersions: number[];
  giftLimitCents: number;
  vatReturn: StockLossVatReturn;
  items: StockLossReportItem[];
  gifts: StockLossGiftSummary;
  staff: StockLossStaffSummary;
  stockValue: StockLossStockValue;
  laterChanges: StockLossLaterChange[];
  notices: (StockLossReportNotice | (string & {}))[];
  /** SHA-256 (hex) ueber den Inhalt des Berichts. */
  checksum: string;
}

/** Die Mengen an `exceeds_stock` je Position ([inventoryStockExcesses]), in Tausendstel. */
export interface InventoryStockExcess {
  articleId: string;
  locationId: string;
  requestedQuantity: number;
  /** Vorhanden; darf negativ sein. */
  availableQuantity: number;
}
