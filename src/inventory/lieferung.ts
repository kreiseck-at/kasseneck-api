/**
 * Lieferungen der Lager-API (Wareneingang gegen erwartete Lieferung): offene
 * Lieferungen lesen, eine Lieferung samt Positionen fuer das Zuordnen holen,
 * Zaehlungen im Stapel senden, eine Zaehlung stornieren, abschliessen, einen
 * Code lernen; dazu ohne Rechnung starten.
 *
 * Ablauf: `getInboundDelivery` (alles fuer das Zuordnen in einem Aufruf) →
 * `recordInboundDeliveryCounts` (Stapel bis 50 Zaehlungen, beliebig oft, auch
 * von mehreren Geraeten) → `closeInboundDelivery` als `partial` (bucht, was
 * gezaehlt ist; Weiterzaehlen geht) oder `complete` (bucht und vermerkt den
 * Rest als fehlend). Ein zweites Geraet zieht mit `changedSince` (das
 * `serverMs` der letzten Antwort) nur die Aenderungen nach.
 *
 * **Fehler je Zaehlung werfen nicht.** Ein Stapel ist ein Vorgang, aber jede
 * Zaehlung hat ihr Ergebnis (`counted`, `repeated`, `not_expected`,
 * `unknown_code`, `error` mit Code); eine abgewiesene Zaehlung haelt die
 * uebrigen nicht auf. Geworfen wird nur, was den ganzen Stapel betrifft
 * (`inbound_delivery_closed`, `inbound_delivery_closing`, `too_many_counts`,
 * `validation` …).
 *
 * **Abschluss:** ein `complete` kann als `partial` enden, wenn ein Teil
 * fachlich abgewiesen wurde (Hinweis `booking_failed` je Position, Code in
 * `reason`); diese Mengen bleiben offen und lassen sich nach der Ursache mit
 * dem naechsten Abschluss buchen. Laeuft schon ein Abschluss, setzt jeder
 * Abschluss-Aufruf ihn fort.
 *
 * Rechte: Lesen mit jedem Schluessel, alles Schreibende (auch Zaehlen und
 * Code lernen) mit dem Konto-Schalter „Lager-API schreiben“, sonst
 * `inventory_api_not_enabled`; Werte nur mit `lagerApi.kosten` (ohne fehlen
 * sie in der Antwort ganz). `operatorName` (1–60 Zeichen) nennt an jedem
 * schreibenden Aufruf den Bediener; der Server vermerkt ihn als „angegeben“.
 *
 * **Vor dem Senden geprueft wird nur, was ohne Netz sicher falsch ist:**
 * `idempotencyKey` (je Zaehlung bzw. je Aufruf, 1–120 Zeichen), fehlende
 * Kennungen (`inboundDeliveryId`, `countId`, `code`, `articleId`, `type`),
 * ein leerer Stapel, eine Menge oder ein Faktor, die keine Ganzzahl sind, ein
 * leerer Grund, `changedSince` keine Ganzzahl. Alles Fachliche (Menge 0,
 * Ablaufdatum, Pruefziffer, Ziel der Zaehlung, mehr als 50 Zaehlungen) prueft
 * der Server.
 *
 * **Wiederholen:** nach `outcome: 'unknown'` denselben Stapel mit
 * **denselben** Schluesseln erneut senden; jede Zaehlung wirkt genau einmal
 * (`repeated` bestaetigt). Neue Schluessel zaehlten die Ware ein zweites Mal.
 */

import type { ApiCall, InternerTransport } from '../client/aufrufe.js';
import { abfrage, anfragefehler, kennung, seitenweise } from './endpunkte.js';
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
} from './lesen.js';
import { anfrage, ganz, schluessel } from './schreiben.js';
import { INVENTORY_IDEMPOTENCY_KEY_MAX } from './vertrag.js';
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
} from './typen.js';

type Params = Record<string, unknown>;

const istObjekt = (w: unknown): w is Params => w !== null && typeof w === 'object' && !Array.isArray(w);

// ---- Pruefungen, geteilt mit dem Kassenweg (paketintern) ---------------------------

/** Eine Anfrage mit Pflichtkennung `inboundDeliveryId`, flach wie gesendet. */
export function mitLieferung(name: ApiCall, request: unknown): Params {
  const p = anfrage(name, request);
  kennung(name, 'inboundDeliveryId', p.inboundDeliveryId);
  return p;
}

/** `changedSince` ist das `serverMs` einer Antwort: eine Ganzzahl, nie ein Datum oder Text. */
export function seitPruefen(name: ApiCall, p: Params): void {
  if (p.changedSince === undefined) return;
  if (typeof p.changedSince !== 'number' || !Number.isSafeInteger(p.changedSince)) {
    throw anfragefehler(name, 'changedSince muss eine ganze Zahl sein (serverMs der letzten Antwort)');
  }
}

/**
 * Ein Stapel vor dem Senden: nicht leer, jede Zaehlung ein Objekt mit eigenem
 * `idempotencyKey` und ganzzahliger `quantity`. Ziel, Menge > 0, Ablaufdatum
 * und Groesse des Stapels prueft der Server.
 */
export function stapelPruefen(name: ApiCall, counts: unknown): void {
  if (!Array.isArray(counts) || counts.length === 0) throw anfragefehler(name, 'counts fehlt oder ist leer (mindestens eine Zaehlung)');
  counts.forEach((z, i) => {
    if (!istObjekt(z)) throw anfragefehler(name, `counts[${i}] muss ein Objekt sein`);
    const k = z.idempotencyKey;
    if (typeof k !== 'string' || k.trim() === '') {
      throw anfragefehler(name, `counts[${i}].idempotencyKey fehlt (je Zaehlung ein eigener Schluessel; bei einer Wiederholung derselbe)`);
    }
    if (k.length > INVENTORY_IDEMPOTENCY_KEY_MAX) {
      throw anfragefehler(name, `counts[${i}].idempotencyKey ist laenger als ${INVENTORY_IDEMPOTENCY_KEY_MAX} Zeichen`);
    }
    ganz(name, `counts[${i}].quantity`, z.quantity, { pflicht: true });
  });
}

/** Storno vor dem Senden: Zaehlung genannt, Grund nicht leer (die Laenge prueft der Server). */
export function lieferungStornoPruefen(name: ApiCall, p: Params): void {
  kennung(name, 'countId', p.countId);
  if (typeof p.reason !== 'string' || p.reason.trim() === '') throw anfragefehler(name, 'reason fehlt (Grund mit 1 bis 200 Zeichen)');
}

/** Abschluss vor dem Senden: Art genannt (welche, prueft der Server). */
export function abschlussPruefen(name: ApiCall, p: Params): void {
  kennung(name, 'type', p.type);
}

/** Code lernen vor dem Senden: Code und Artikel genannt, Faktor eine Ganzzahl. */
export function codePruefen(name: ApiCall, p: Params): void {
  kennung(name, 'code', p.code);
  kennung(name, 'articleId', p.articleId);
  ganz(name, 'factor', p.factor);
  if (p.inboundDeliveryId !== undefined) kennung(name, 'inboundDeliveryId', p.inboundDeliveryId);
}

/** Schreibende Anfrage mit Lieferung: Schluessel und Kennung geprueft. */
function schreibend(name: ApiCall, request: unknown): Params {
  const p = mitLieferung(name, request);
  schluessel(name, p, { pflicht: true });
  return p;
}

const kopfAus = (name: ApiCall, daten: unknown): InboundDelivery => lieferung({ name, pfad: 'inboundDelivery' }, objekt(daten)?.inboundDelivery);

// ---- Lesen -------------------------------------------------------------------------

/**
 * Lieferungen des Kontos, offene und teilweise gelieferte zuerst, dann die
 * neuesten; je Lieferung Kopf, Zahl der Positionen und offene Menge. Filter
 * `status` und `locationId`.
 */
export async function listInboundDeliveries(transport: InternerTransport, query?: InboundDeliveryListQuery): Promise<InboundDeliveryPage> {
  const name = 'listInboundDeliveries';
  const daten = await transport(name, abfrage(name, query));
  return { inboundDeliveries: liste(name, daten, 'inboundDeliveries', lieferung), nextCursor: naechsterCursor(name, daten) };
}

/** Alle Lieferungen der Abfrage, Seite fuer Seite. */
export function iterateInboundDeliveries(
  transport: InternerTransport,
  query?: InboundDeliveryListQuery,
): AsyncGenerator<InboundDelivery, void, undefined> {
  const { cursor, ...rest } = query ?? {};
  return seitenweise('listInboundDeliveries', cursor, async (c) => {
    const s = await listInboundDeliveries(transport, { ...rest, cursor: c });
    return { eintraege: s.inboundDeliveries, nextCursor: s.nextCursor };
  });
}

/**
 * Eine Lieferung mit allem fuer das Zuordnen: Kopf, Positionen (mit Artikel,
 * Variante, allen Codes samt gelernten mit Faktor), offene unbekannte Codes
 * und `serverMs`. Mit `changedSince` (dem `serverMs` der letzten Antwort) nur
 * Positionen und Codes, die sich seither geaendert haben.
 */
export async function getInboundDelivery(
  transport: InternerTransport,
  inboundDeliveryId: string,
  options?: GetInboundDeliveryOptions,
): Promise<InboundDeliveryDetail> {
  const name = 'getInboundDelivery';
  const p: Params = { inboundDeliveryId: kennung(name, 'inboundDeliveryId', inboundDeliveryId) };
  if (options !== undefined && options !== null) Object.assign(p, anfrage(name, options));
  seitPruefen(name, p);
  return lieferungEinzeln(name, await transport(name, p));
}

/** Zaehlungen einer Lieferung, neueste zuerst, auch stornierte; mit `positionId` nur die der Position. */
export async function listInboundDeliveryCounts(
  transport: InternerTransport,
  query: InboundDeliveryCountListQuery,
): Promise<InboundDeliveryCountPage> {
  const name = 'listInboundDeliveryCounts';
  if (!istObjekt(query)) throw anfragefehler(name, 'Abfrage mit inboundDeliveryId erwartet');
  const p = abfrage(name, query);
  kennung(name, 'inboundDeliveryId', p.inboundDeliveryId);
  const daten = await transport(name, p);
  return { counts: liste(name, daten, 'counts', lieferungZaehlung), nextCursor: naechsterCursor(name, daten) };
}

export function iterateInboundDeliveryCounts(
  transport: InternerTransport,
  query: InboundDeliveryCountListQuery,
): AsyncGenerator<InboundDeliveryCount, void, undefined> {
  const { cursor, ...rest } = query;
  return seitenweise('listInboundDeliveryCounts', cursor, async (c) => {
    const s = await listInboundDeliveryCounts(transport, { ...rest, cursor: c });
    return { eintraege: s.counts, nextCursor: s.nextCursor };
  });
}

// ---- Schreiben ---------------------------------------------------------------------

/**
 * Eine Lieferung ohne Rechnung (die Ware kommt, die Rechnung spaeter). Jede
 * Zaehlung landet in einer Position `not_expected`; abschliessen nur als
 * `partial`, gebucht wird erst, wenn die Inhaberin die Rechnung verknuepft.
 */
export async function startInboundDelivery(transport: InternerTransport, request: StartInboundDeliveryRequest): Promise<InboundDelivery> {
  const name = 'startInboundDelivery';
  const p = anfrage(name, request);
  schluessel(name, p, { pflicht: true });
  return kopfAus(name, await transport(name, p));
}

/**
 * Ein Stapel Zaehlungen (1 bis 50). Je Zaehlung genau eines von
 * `positionId`, `articleId` oder `code`; ein Code ohne Artikel wird als
 * `unknown_code` festgehalten. Fehler je Zaehlung stehen im Ergebnis und
 * werfen nicht. Der Stapel selbst traegt keinen Schluessel.
 */
export async function recordInboundDeliveryCounts(
  transport: InternerTransport,
  request: RecordInboundDeliveryCountsRequest,
): Promise<InboundDeliveryCountResult> {
  const name = 'recordInboundDeliveryCounts';
  const p = mitLieferung(name, request);
  stapelPruefen(name, p.counts);
  return lieferungGezaehlt(name, await transport(name, p));
}

/** Storniert eine ungebuchte Zaehlung mit Grund (`count_already_booked`, `count_already_voided`). */
export async function voidInboundDeliveryCount(
  transport: InternerTransport,
  request: VoidInboundDeliveryCountRequest,
): Promise<InboundDeliveryVoidResult> {
  const name = 'voidInboundDeliveryCount';
  const p = schreibend(name, request);
  lieferungStornoPruefen(name, p);
  return lieferungStorniert(name, await transport(name, p));
}

/**
 * Abschluss als `partial` oder `complete`; bucht ueber den Wareneingang des
 * Lagers. Die Antwort traegt die Vorgaenge und Hinweise; `booking_failed`
 * heisst: dieser Teil blieb offen (ein `complete` endet dann als `partial`).
 */
export async function closeInboundDelivery(
  transport: InternerTransport,
  request: CloseInboundDeliveryRequest,
): Promise<InboundDeliveryCloseResult> {
  const name = 'closeInboundDelivery';
  const p = schreibend(name, request);
  abschlussPruefen(name, p);
  return lieferungAbgeschlossen(name, await transport(name, p));
}

/**
 * Ordnet einen Code einem Artikel zu und lernt ihn (nie ueber einen
 * vorhandenen Code: `code_taken` mit `articleId`). Mit `inboundDeliveryId`
 * haengt der Server die ungebuchten Zaehlungen dieses Codes dort auf den
 * Artikel um und liefert die beruehrten Positionen.
 */
export async function learnArticleCode(transport: InternerTransport, request: LearnArticleCodeRequest): Promise<ArticleCodeLearnResult> {
  const name = 'learnArticleCode';
  const p = anfrage(name, request);
  schluessel(name, p, { pflicht: true });
  codePruefen(name, p);
  return codeGelernt(name, await transport(name, p));
}
