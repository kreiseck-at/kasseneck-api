/**
 * Eingehende Konto-Webhooks der Lager-API: Signatur pruefen, Ereignis lesen.
 *
 * Dasselbe Verfahren wie bei Partner-Webhooks (Backend
 * `gemeinsam/webhook-core.js`, `signaturKopf`/`pruefeSignatur`): Kopf
 * `X-Kasseneck-Signature: t=<unix-sekunden>,v1=<hex>` mit
 * `v1 = HMAC-SHA256(secret, "<t>.<roher Rumpf>")`, Zeitfenster 300 Sekunden in
 * beide Richtungen, zeitkonstanter Vergleich, mehrere `v1=`-Anteile erlaubt.
 * Die Pruefung selbst liegt in `partner/webhook-signatur.ts` und wird hier nur
 * mit der Form `(secret, kopf, rumpf, optionen)` angeboten.
 *
 * Reihenfolge im Empfaenger: **erst pruefen, dann lesen**, und dabei den
 * **rohen** Rumpf nehmen (in Express `express.raw({ type: '*\/*' })` vor jedem
 * JSON-Parser).
 */

import { KasseneckValidationError } from '../client/errors.js';
import { verifyWebhookSignature as pruefeSignatur } from '../partner/webhook-signatur.js';
import { artikel, bestandGeaendert, objekt, reservierung, unterMindestbestand, variantengruppe } from './lesen.js';
import { INVENTORY_WEBHOOK_EVENTS, type InventoryWebhookEventType } from './vertrag.js';
import type { InventoryWebhookEvent, ReceiptCancelledEventData, ReceiptCreatedEventData } from './typen.js';
import { vollerBeleg } from '../client/list-receipts.js';

export {
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_EVENT_HEADER,
  WEBHOOK_DELIVERY_HEADER,
  WEBHOOK_TOLERANCE_SEC,
} from '../partner/webhook-signatur.js';

export interface VerifyInventoryWebhookOptions {
  /** Erlaubte Abweichung des Zeitstempels in Sekunden, in beide Richtungen; Vorgabe 300. */
  toleranceSec?: number;
  /** Jetzt: ein `Date` oder Millisekunden seit 1970 (wie `Date.now()`). Vorgabe: die Systemuhr. */
  now?: Date | number;
}

/**
 * Prueft die Signatur einer Zustellung. `true` nur, wenn Kopf, Zeitfenster
 * und HMAC stimmen; jede schlechte Eingabe und jede Ausnahme ist `false`,
 * nie ein Wurf.
 *
 * **Asynchron**, weil die Pruefung WebCrypto (`crypto.subtle`) benutzt: das
 * Paket hat keine Laufzeitabhaengigkeit und laeuft auch im Browser.
 *
 * @param secret  das Secret aus `createWebhook`/`rotateWebhookSecret`; eine
 *                Liste erlaubt den Wechsel (es reicht, wenn eines passt)
 * @param header  der Wert von `X-Kasseneck-Signature`, unveraendert
 * @param rawBody der **rohe** Rumpf (Text oder Bytes), nicht `JSON.parse` + `stringify`
 */
export async function verifyInventoryWebhookSignature(
  secret: string | readonly string[],
  header: string | null | undefined,
  rawBody: string | Uint8Array,
  options: VerifyInventoryWebhookOptions = {},
): Promise<boolean> {
  try {
    const jetzt = options.now instanceof Date ? options.now.getTime() : options.now;
    const nowSec = typeof jetzt === 'number' && Number.isFinite(jetzt) ? Math.floor(jetzt / 1000) : undefined;
    const r = await pruefeSignatur({
      secret,
      signatureHeader: header,
      body: rawBody,
      ...(nowSec === undefined ? {} : { nowSec }),
      ...(options.toleranceSec === undefined ? {} : { toleranceSec: options.toleranceSec }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

const BEKANNT: ReadonlySet<string> = new Set(INVENTORY_WEBHOOK_EVENTS);

function kaputt(grund: string): KasseneckValidationError {
  return new KasseneckValidationError('parseInventoryWebhookEvent', grund, 'response');
}

/**
 * Liest eine Zustellung als typisiertes Ereignis. Vorher die Signatur pruefen
 * ([verifyInventoryWebhookSignature]).
 *
 * - Ein Ereignis, das diese Paketversion nicht kennt (eines einer spaeteren
 *   Stufe), ergibt `null`: mit 2xx antworten und uebergehen.
 * - `reservation.expired|released|redeemed` tragen die Reservierung wie
 *   `getReservation`, mit dem Status nach dem Vorgang (seit 1.5.0).
 * - `variant_group.created|updated` tragen die Gruppe wie `getVariantGroup`
 *   (seit 1.6.0). Zwei Zustellungen koennen sich ueberholen: den Stand nur
 *   uebernehmen, wenn `data.updatedAt` neuer ist als der gespeicherte.
 * - `receipt.created|cancelled` (Beleg-Webhooks) tragen den Beleg wie
 *   `listReceipts` mit `view: 'full'` ([ReceiptCreatedEventData],
 *   [ReceiptCancelledEventData]).
 * - Ein Rumpf, der keine Huelle ist, oder eine Bruchzahl in einer Menge wirft
 *   `KasseneckValidationError` (`scope: 'response'`).
 *
 * **Entdoppeln** auf `event.id`; **Stand statt Aenderung**: einen gespeicherten
 * Bestand nur ueberschreiben, wenn `data.sequence` groesser ist.
 */
export function parseInventoryWebhookEvent(rawBody: string | Uint8Array): InventoryWebhookEvent | null {
  const text = typeof rawBody === 'string' ? rawBody : new TextDecoder('utf-8').decode(rawBody);
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    throw kaputt('Rumpf ist kein JSON');
  }
  const e = objekt(roh);
  if (!e) throw kaputt('Rumpf ist kein Ereignis (kein Objekt)');
  const { id, type, createdAt, accountId, data } = e;
  if (typeof id !== 'string' || id === '' || typeof type !== 'string' || type === '') throw kaputt('Ereignis ohne id oder type');
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) throw kaputt('Ereignis ohne createdAt');
  if (typeof accountId !== 'string' || accountId === '') throw kaputt('Ereignis ohne accountId');
  if (!BEKANNT.has(type)) return null;
  const ort = { name: 'parseInventoryWebhookEvent', pfad: 'data' };
  if (!objekt(data)) throw kaputt('Ereignis ohne data');
  // Nur ein ausdrueckliches `true` ist eine Probe; im Zweifel der Ernstfall.
  const huelle = { id, type: type as InventoryWebhookEventType, createdAt, accountId, test: e.test === true };
  switch (huelle.type) {
    case 'stock.changed':
      return { ...huelle, type: huelle.type, data: bestandGeaendert(ort, data) };
    case 'stock.below_minimum':
      return { ...huelle, type: huelle.type, data: unterMindestbestand(ort, data) };
    case 'reservation.expired':
    case 'reservation.released':
    case 'reservation.redeemed':
      return { ...huelle, type: huelle.type, data: reservierung(ort, data) };
    case 'variant_group.created':
    case 'variant_group.updated':
      return { ...huelle, type: huelle.type, data: variantengruppe(ort, data) };
    case 'receipt.created':
      return { ...huelle, type: huelle.type, data: belegDaten(data as Record<string, unknown>) };
    case 'receipt.cancelled':
      return { ...huelle, type: huelle.type, data: stornoDaten(data as Record<string, unknown>) };
    default:
      return { ...huelle, type: huelle.type, data: artikel(ort, data) };
  }
}

/** `data` von `receipt.created`: der Beleg der vollen Ansicht, bei einer gekuerzten Zustellung mit Hinweis. */
function belegDaten(data: Record<string, unknown>): ReceiptCreatedEventData {
  const beleg = objekt(data['receipt']);
  if (!beleg) throw kaputt('Ereignis ohne data.receipt');
  return {
    receipt: vollerBeleg(beleg),
    ...(data['truncated'] === true ? { truncated: true as const } : {}),
    ...(typeof data['hint'] === 'string' ? { hint: data['hint'] } : {}),
  };
}

const ganzOderNull = (w: unknown): number | null => (typeof w === 'number' && Number.isInteger(w) ? w : null);
const textOderNull = (w: unknown): string | null => (typeof w === 'string' && w !== '' ? w : null);

/** `data` von `receipt.cancelled`: dazu Bezug, stornierte Positionen und Rueckzahlungen aus dem Storno-Beleg. */
function stornoDaten(data: Record<string, unknown>): ReceiptCancelledEventData {
  const { cancellationOf, cancelledItems, refunds } = data;
  if (cancellationOf !== null && typeof cancellationOf !== 'string') throw kaputt('data.cancellationOf ist weder Text noch null');
  if (!Array.isArray(cancelledItems) || cancelledItems.some((x) => !objekt(x))) throw kaputt('data.cancelledItems ist keine Liste von Positionen');
  if (!Array.isArray(refunds) || refunds.some((x) => !objekt(x))) throw kaputt('data.refunds ist keine Liste von Rueckzahlungen');
  return {
    ...belegDaten(data),
    cancellationOf: cancellationOf === '' ? null : cancellationOf,
    cancelledItems: (cancelledItems as Record<string, unknown>[]).map((p) => ({
      index: ganzOderNull(p['index']), quantity: ganzOderNull(p['quantity']),
      ...(ganzOderNull(p['amountCents']) !== null ? { amountCents: p['amountCents'] as number } : {}),
    })),
    refunds: (refunds as Record<string, unknown>[]).map((r) => ({
      refundOf: textOderNull(r['refundOf']), amountCents: ganzOderNull(r['amountCents']), method: textOderNull(r['method']),
    })),
  };
}
