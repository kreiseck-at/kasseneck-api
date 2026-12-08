import type { ApiCall, InternerTransport } from '../client/aufrufe.js';
import {
  abschlussPruefen,
  codePruefen,
  lieferungStornoPruefen,
  mitLieferung,
  seitPruefen,
  stapelPruefen,
} from '../inventory/lieferung.js';
import {
  codeGelernt,
  lieferung,
  lieferungAbgeschlossen,
  lieferungEinzeln,
  lieferungGezaehlt,
  lieferungStorniert,
  lieferungZaehlung,
  liste,
  naechsterCursor,
  objekt,
} from '../inventory/lesen.js';
import { anfrage, schluessel } from '../inventory/schreiben.js';
import type {
  ArticleCodeLearnResult,
  InboundDelivery,
  InboundDeliveryCloseResult,
  InboundDeliveryCountInput,
  InboundDeliveryCountPage,
  InboundDeliveryCountResult,
  InboundDeliveryDetail,
  InboundDeliveryPage,
  InboundDeliveryVoidResult,
} from '../inventory/typen.js';
import type { InboundDeliveryCloseType, InboundDeliveryStatus } from '../inventory/vertrag.js';
import { KasseneckValidationError } from '../client/errors.js';

/**
 * Wareneingang an der Kasse (Lieferungen, Backend lieferung-endpoints.js):
 * offene Lieferungen lesen, eine Lieferung samt Positionen holen, Ware im
 * Stapel zaehlen, eine Zaehlung stornieren, als Teil oder erledigt
 * abschliessen, einen unbekannten Code einem Artikel zuordnen; dazu ohne
 * Rechnung starten. Alle acht Aufrufe gibt es nur ueber den Kassenweg
 * `/api/v3`; die Lager-API hat dieselben Aufrufe ohne `My`
 * (`./inventory`).
 *
 * Rechte am Server: `stockMove` fuer alle acht (Code lernen auch mit
 * `articles`), Werte nur mit `stockCosts` (ohne fehlen sie in der Antwort
 * ganz). Ohne Recht `not_permitted`.
 *
 * Ablauf der Kasse: [getMyInboundDelivery] holt alles fuer das Zuordnen
 * (Positionen mit allen Codes samt gelernten mit Faktor); die Kasse ordnet
 * Scans lokal zu, sammelt sie und sendet sie mit
 * [recordMyInboundDeliveryCounts] im Stapel (bis 50). **Fehler je Zaehlung
 * werfen nie**: sie stehen im Ergebnis (`result: 'error'` mit Code und Satz
 * des Servers). Bei unklarem Ausgang (`outcome: 'unknown'`) denselben Stapel
 * mit **denselben** Schluesseln erneut senden; jede Zaehlung wirkt genau
 * einmal (`repeated`).
 *
 * Die Modelle sind dieselben wie in `./inventory` (`InboundDelivery`,
 * `InboundDeliveryPosition`, `InboundDeliveryCount`); Mengen in Tausendstel.
 */

export interface ListMyInboundDeliveriesOptions {
  /** Nur dieser Standort; `''` gilt wie nicht angegeben. */
  locationId?: string;
  /** Nur dieser Stand; ohne Angabe offene und teilweise gelieferte zuerst. */
  status?: InboundDeliveryStatus;
  cursor?: string;
}

export interface GetMyInboundDeliveryOptions {
  inboundDeliveryId: string;
  /** `serverMs` der letzten Antwort: dann nur, was sich seither geaendert hat. */
  changedSince?: number;
}

export interface ListMyInboundDeliveryCountsOptions {
  inboundDeliveryId: string;
  /** Nur die Zaehlungen dieser Position („Letzte Scans“ einer Zeile). */
  positionId?: string;
  cursor?: string;
}

export interface StartMyInboundDeliveryOptions {
  idempotencyKey: string;
  /** Ohne Angabe der Standard-Standort. */
  locationId?: string;
  /** Hoechstens 500 Zeichen. */
  note?: string;
}

export interface RecordMyInboundDeliveryCountsOptions {
  inboundDeliveryId: string;
  /** 1 bis 50 Zaehlungen, je mit eigenem `idempotencyKey`. */
  counts: InboundDeliveryCountInput[];
  /** Ohne Angabe gilt die Kasse der Anmeldung (`registerUserAuth`). */
  cashregisterId?: string;
}

export interface VoidMyInboundDeliveryCountOptions {
  idempotencyKey: string;
  inboundDeliveryId: string;
  countId: string;
  /** 1–200 Zeichen. */
  reason: string;
}

export interface CloseMyInboundDeliveryOptions {
  idempotencyKey: string;
  inboundDeliveryId: string;
  type: InboundDeliveryCloseType;
}

export interface LearnMyArticleCodeOptions {
  idempotencyKey: string;
  code: string;
  articleId: string;
  /** Tausendstel der Basiseinheit je Scan (Karton zu 12 Stueck: `12000`); Vorgabe 1000. */
  factor?: number;
  /** Mit Lieferung haengt der Server deren ungebuchte Zaehlungen dieses Codes auf den Artikel um. */
  inboundDeliveryId?: string;
}

type Params = Record<string, unknown>;

/** Schreibende Anfrage mit Lieferung: Kennung und Schluessel geprueft, flach wie gesendet. */
function schreibend(name: ApiCall, options: unknown): Params {
  const p = mitLieferung(name, options);
  schluessel(name, p, { pflicht: true });
  return p;
}

/** Lieferungen des Standorts, offene und teilweise gelieferte zuerst. */
export async function listMyInboundDeliveries(transport: InternerTransport, options: ListMyInboundDeliveriesOptions = {}): Promise<InboundDeliveryPage> {
  const name = 'listMyInboundDeliveries';
  const p = anfrage(name, options);
  if (p.locationId === '') delete p.locationId;
  const daten = await transport(name, p);
  return { inboundDeliveries: liste(name, daten, 'inboundDeliveries', lieferung), nextCursor: naechsterCursor(name, daten) };
}

/** Kopf, Positionen (mit Artikel und allen Codes), offene unbekannte Codes und `serverMs`. */
export async function getMyInboundDelivery(transport: InternerTransport, options: GetMyInboundDeliveryOptions): Promise<InboundDeliveryDetail> {
  const name = 'getMyInboundDelivery';
  const p = mitLieferung(name, options);
  seitPruefen(name, p);
  return lieferungEinzeln(name, await transport(name, p));
}

/** Zaehlungen einer Lieferung, neueste zuerst, auch stornierte; mit `positionId` nur die einer Position. */
export async function listMyInboundDeliveryCounts(
  transport: InternerTransport,
  options: ListMyInboundDeliveryCountsOptions,
): Promise<InboundDeliveryCountPage> {
  const name = 'listMyInboundDeliveryCounts';
  const daten = await transport(name, mitLieferung(name, options));
  return { counts: liste(name, daten, 'counts', lieferungZaehlung), nextCursor: naechsterCursor(name, daten) };
}

/** Lieferung ohne Rechnung starten; Antwort ist der Kopf (`source.type: 'without_invoice'`). */
export async function startMyInboundDelivery(transport: InternerTransport, options: StartMyInboundDeliveryOptions): Promise<InboundDelivery> {
  const name = 'startMyInboundDelivery';
  const p = anfrage(name, options);
  schluessel(name, p, { pflicht: true });
  const daten = await transport(name, p);
  return lieferung({ name, pfad: 'inboundDelivery' }, objekt(daten)?.inboundDelivery);
}

/** Ein Stapel Zaehlungen; Fehler je Zaehlung stehen im Ergebnis und werfen nie. */
export async function recordMyInboundDeliveryCounts(
  transport: InternerTransport,
  options: RecordMyInboundDeliveryCountsOptions,
): Promise<InboundDeliveryCountResult> {
  const name = 'recordMyInboundDeliveryCounts';
  const p = mitLieferung(name, options);
  stapelPruefen(name, p.counts);
  if (p.cashregisterId !== undefined && (typeof p.cashregisterId !== 'string' || p.cashregisterId.trim() === '')) {
    throw new KasseneckValidationError(name, 'cashregisterId fehlt', 'request');
  }
  return lieferungGezaehlt(name, await transport(name, p));
}

/** Storniert eine ungebuchte Zaehlung mit Grund (`count_already_booked`, `count_already_voided`). */
export async function voidMyInboundDeliveryCount(
  transport: InternerTransport,
  options: VoidMyInboundDeliveryCountOptions,
): Promise<InboundDeliveryVoidResult> {
  const name = 'voidMyInboundDeliveryCount';
  const p = schreibend(name, options);
  lieferungStornoPruefen(name, p);
  return lieferungStorniert(name, await transport(name, p));
}

/**
 * Abschluss als `partial` (bucht, was gezaehlt ist) oder `complete` (bucht und
 * vermerkt den Rest als fehlend). Ein `complete` kann als `partial` enden:
 * dann traegt `warnings` je abgewiesenem Teil `booking_failed`.
 */
export async function closeMyInboundDelivery(
  transport: InternerTransport,
  options: CloseMyInboundDeliveryOptions,
): Promise<InboundDeliveryCloseResult> {
  const name = 'closeMyInboundDelivery';
  const p = schreibend(name, options);
  abschlussPruefen(name, p);
  return lieferungAbgeschlossen(name, await transport(name, p));
}

/** Ordnet einen Code einem Artikel zu (nie ueber einen vorhandenen: `code_taken`). */
export async function learnMyArticleCode(transport: InternerTransport, options: LearnMyArticleCodeOptions): Promise<ArticleCodeLearnResult> {
  const name = 'learnMyArticleCode';
  const p = anfrage(name, options);
  schluessel(name, p, { pflicht: true });
  codePruefen(name, p);
  return codeGelernt(name, await transport(name, p));
}
