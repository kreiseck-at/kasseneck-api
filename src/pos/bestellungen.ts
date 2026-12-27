import type { ApiCall, InternerTransport } from '../client/aufrufe.js';
import { KasseneckValidationError } from '../client/errors.js';
import { antwortfehler, liste, objekt } from '../inventory/lesen.js';
import { anfrage, schluessel } from '../inventory/schreiben.js';

/**
 * Bestellungen der Lieferplattformen (Backend lieferplattform-endpoints.js): lesen, annehmen oder ablehnen, weitermelden und
 * den Kuechenbon holen. Alle Aufrufe gibt es nur ueber den Kassenweg `/api/v3`, nur mit dem Modul `lieferplattformen`
 * (sonst `module_inactive`) und dem Recht zu verkaufen.
 *
 * Dazu die reine Rechnung fuer das Kaestchen (Gruppen, Zaehler, zu spaet, Zeitvorschlag), damit Web-Kasse und Kassen-App
 * dasselbe zeigen: gemeinsame Prueffaelle in `fixtures/platform-order-cases.json`. Die Uhrzeit ist immer ein Parameter.
 */

export const PLATFORM_ORDER_STATUSES = Object.freeze([
  'pending', 'accepted', 'rejected', 'ready', 'picked_up', 'in_delivery', 'delivered', 'cancelled', 'expired', 'unknown',
] as const);
export type PlatformOrderStatus = (typeof PLATFORM_ORDER_STATUSES)[number];
export const PLATFORM_ORDER_STEPS = Object.freeze(['accept', 'reject', 'ready', 'picked_up', 'in_delivery', 'delivered'] as const);
export type PlatformOrderStep = (typeof PLATFORM_ORDER_STEPS)[number];
export type PlatformOrderFulfillment = 'delivery_by_merchant' | 'delivery_by_courier' | 'pickup' | 'dine_in' | 'unknown';
export type PlatformOrderReport = 'none' | 'pending' | 'confirmed' | 'not_applied' | 'expired';

/** Namen der Plattformen, wie sie an der Kasse stehen. Eine unbekannte heisst `labelText('orders.platform_other')`. */
export const PLATFORM_ORDER_NAMES: Readonly<Record<string, string>> = Object.freeze({
  lieferando: 'Lieferando', wolt: 'Wolt', uber_eats: 'Uber Eats', foodora: 'foodora',
});

export interface PlatformOrderItem {
  id: string | null;
  name: string;
  quantity: number;
  /** `null`: von der Plattform nicht lesbar mitgeteilt, nie 0. */
  unitPriceCents: number | null;
  totalCents: number | null;
  depositCents: number | null;
  extras: PlatformOrderItem[];
}

export interface PlatformOrderGuest {
  name: string | null;
  phone: string | null;
  company: string | null;
  address: {
    street: string | null; number: string | null; entrance: string | null; floor: string | null;
    door: string | null; zip: string | null; city: string | null;
  } | null;
  /** Notizen koennen Allergien enthalten: nur anzeigen und drucken, nie ablegen oder protokollieren. */
  kitchenNote: string | null;
  driverNote: string | null;
  itemNotes: { itemId: string | null; text: string }[];
}

export interface PlatformOrder {
  id: string;
  number: string | null;
  platform: string;
  locationId: string | null;
  status: PlatformOrderStatus | (string & {});
  /** Nur diese Schritte bietet die Plattform jetzt an. Knoepfe richten sich danach, nie nach einer festen Liste. */
  nextSteps: { step: PlatformOrderStep | (string & {}); timeChangeAllowed: boolean }[];
  fulfillment: PlatformOrderFulfillment | (string & {});
  createdAt: string | null;
  /** Ende der Annahmefrist; `null`, wenn die Plattform keine nennt (foodora) oder schon entschieden ist. */
  acceptBy: string | null;
  scheduledFor: string | null;
  readyAt: string | null;
  deliverAt: string | null;
  /** Bis wann die Kueche fertig sein soll; `null`, wenn die Fahrzeit unbekannt ist. */
  readyBy: string | null;
  items: PlatformOrderItem[];
  fees: { name: string | null; cents: number | null; tip: boolean }[];
  discounts: { name: string | null; cents: number | null }[];
  totalCents: number | null;
  payments: { method: string; payOnDelivery: boolean; cents: number | null }[];
  /** Was das Lokal noch kassiert; `null` = unbekannt, nie als 0 zeigen. */
  toCollectCents: number | null;
  report: PlatformOrderReport | (string & {});
  reportText: string | null;
  version: number;
  receiptId: string | null;
  kitchenSlip: 'none' | 'due' | 'printed' | (string & {});
  /** An dieser Kasse wird der Kuechenbon gedruckt. */
  kitchenSlipRegisterId: string | null;
  /** In der Liste nur bei offenen Bestellungen und nur mit Namen; ganz in [getPlatformOrder]. */
  guest: PlatformOrderGuest | null;
}

export interface PlatformOrderLocation {
  locationId: string | null;
  name: string | null;
  automaticAcceptance: boolean;
  kitchenMinutes: number | null;
  deliveryMinutes: number | null;
}

export interface PlatformOrderList {
  /** `false`: diese Kasse gehoert zu keinem verbundenen Lokal. */
  connected: boolean;
  version: number;
  /** `true`: seit `since` ist nichts passiert, `orders` ist leer und die gezeigte Liste gilt weiter. `locations` gelten immer. */
  unchanged: boolean;
  locations: PlatformOrderLocation[];
  orders: PlatformOrder[];
}

export interface KitchenSlipItem { name: string; quantity: number; notes: string[] | null; extras: KitchenSlipItem[] }
/** Inhalt des Kuechenbons. Notizen sind `null`, wenn der Server sie nach der Loeschfrist nicht mehr hat. */
export interface KitchenSlip {
  platform: string;
  number: string | null;
  fulfillment: PlatformOrderFulfillment | (string & {});
  createdAt: string | null;
  scheduledFor: string | null;
  readyBy: string | null;
  items: KitchenSlipItem[];
  kitchenNote: string | null;
  otherNotes: string[] | null;
  reprint: boolean;
}

/** An der Kasse ist `cashregisterId` Pflicht; der Transport der Kassen-Sitzung setzt sie selbst. */
interface Ort { cashregisterId?: string; locationId?: string }
export interface PlatformOrderTimes { readyAt?: string; deliverAt?: string }
export interface DecidePlatformOrderOptions extends Ort, PlatformOrderTimes {
  id: string;
  decision: 'accept' | 'reject';
  /** Eine Kennung je Tippen (1 bis 100 Zeichen), gleich bei jedem neuen Versuch: dann zaehlt es nur einmal. */
  idempotencyKey: string;
  reason?: string;
}
export interface AdvancePlatformOrderOptions extends Ort, PlatformOrderTimes {
  id: string;
  step: Exclude<PlatformOrderStep, 'accept' | 'reject'>;
  idempotencyKey: string;
}
export interface ClaimPlatformOrderSlipOptions extends Ort {
  id: string;
  /**
   * Zufaellig je Geraet und Bon, vor dem Aufruf merken: mit demselben Schluessel kommt der Bon nach einer verlorenen Antwort
   * noch einmal. Nie aus der Bestellung ableiten, sonst bekaemen ihn zwei Geraete.
   */
  idempotencyKey: string;
  reprint?: boolean;
}

type Roh = Record<string, unknown>;
const VORGANG_MAX = 100;
const text = (w: unknown): string | null => (typeof w === 'string' && w !== '' ? w : null);
const ganz = (w: unknown): number | null => (typeof w === 'number' && Number.isSafeInteger(w) ? w : null);
const objekte = (w: unknown): Roh[] => (Array.isArray(w) ? w.map(objekt).filter((o): o is Roh => o !== null) : []);
const texte = (w: unknown): string[] => (Array.isArray(w) ? w.filter((t): t is string => typeof t === 'string' && t !== '') : []);

function version(name: string, w: unknown): number {
  const v = ganz(w);
  if (v === null) throw antwortfehler(name, 'data.version ist keine ganze Zahl');
  return v;
}

function menge(name: string, w: unknown): number {
  if (typeof w !== 'number' || !Number.isFinite(w)) throw antwortfehler(name, 'Eine Position hat keine Menge');
  return w;
}

function position(name: string, p: Roh): PlatformOrderItem {
  return {
    id: text(p.id), name: text(p.name) ?? '', quantity: menge(name, p.quantity), unitPriceCents: ganz(p.unitPriceCents),
    totalCents: ganz(p.totalCents), depositCents: ganz(p.depositCents), extras: objekte(p.extras).map((e) => position(name, e)),
  };
}

function gast(w: unknown): PlatformOrderGuest | null {
  const g = objekt(w);
  if (!g) return null;
  const a = objekt(g.address);
  return {
    name: text(g.name), phone: text(g.phone), company: text(g.company),
    address: a && {
      street: text(a.street), number: text(a.number), entrance: text(a.entrance), floor: text(a.floor),
      door: text(a.door), zip: text(a.zip), city: text(a.city),
    },
    kitchenNote: text(g.kitchenNote), driverNote: text(g.driverNote),
    itemNotes: objekte(g.itemNotes).flatMap((n) => { const t = text(n.text); return t === null ? [] : [{ itemId: text(n.itemId), text: t }]; }),
  };
}

function bestellung(name: string, w: unknown): PlatformOrder {
  const o = objekt(w);
  const id = text(o?.id);
  const status = text(o?.status);
  if (!o || id === null || status === null) throw antwortfehler(name, 'Antwort enthaelt keine Bestellung (id oder status fehlt)');
  return {
    id, status, number: text(o.number), platform: text(o.platform) ?? 'other', locationId: text(o.locationId),
    nextSteps: objekte(o.nextSteps).flatMap((s) => { const step = text(s.step); return step === null ? [] : [{ step, timeChangeAllowed: s.timeChangeAllowed === true }]; }),
    fulfillment: text(o.fulfillment) ?? 'unknown', createdAt: text(o.createdAt), acceptBy: text(o.acceptBy), scheduledFor: text(o.scheduledFor),
    readyAt: text(o.readyAt), deliverAt: text(o.deliverAt), readyBy: text(o.readyBy),
    items: objekte(o.items).map((p) => position(name, p)),
    fees: objekte(o.fees).map((g) => ({ name: text(g.name), cents: ganz(g.cents), tip: g.tip === true })),
    discounts: objekte(o.discounts).map((r) => ({ name: text(r.name), cents: ganz(r.cents) })),
    totalCents: ganz(o.totalCents),
    payments: objekte(o.payments).map((z) => ({ method: text(z.method) ?? 'other', payOnDelivery: z.payOnDelivery === true, cents: ganz(z.cents) })),
    toCollectCents: ganz(o.toCollectCents), report: text(o.report) ?? 'none', reportText: text(o.reportText), version: ganz(o.version) ?? 0,
    receiptId: text(o.receiptId), kitchenSlip: text(o.kitchenSlip) ?? 'none', kitchenSlipRegisterId: text(o.kitchenSlipRegisterId), guest: gast(o.guest),
  };
}

function lokal(w: Roh): PlatformOrderLocation {
  return {
    locationId: text(w.locationId), name: text(w.name), automaticAcceptance: w.automaticAcceptance === true,
    kitchenMinutes: ganz(w.kitchenMinutes), deliveryMinutes: ganz(w.deliveryMinutes),
  };
}

function mitKennung(name: ApiCall, options: unknown, { vorgang }: { vorgang: boolean }): Roh {
  const p = anfrage(name, options);
  if (text(p.id) === null) throw new KasseneckValidationError(name, 'id fehlt', 'request');
  if (vorgang) {
    schluessel(name, p, { pflicht: true });
    if ((p.idempotencyKey as string).length > VORGANG_MAX) throw new KasseneckValidationError(name, `idempotencyKey hat mehr als ${VORGANG_MAX} Zeichen`, 'request');
  }
  return p;
}

/** Offene Bestellungen und die von heute, juengste zuerst. Mit `since` (letzte `version`) kommt nur, was sich geaendert hat. */
export async function listPlatformOrders(transport: InternerTransport, options: Ort & { since?: number } = {}): Promise<PlatformOrderList> {
  const name = 'listPlatformOrders';
  const p = anfrage(name, options);
  const d = objekt(await transport(name, p));
  if (typeof d?.connected !== 'boolean') throw antwortfehler(name, 'Antwort enthaelt kein connected');
  const v = version(name, d.version);
  return {
    connected: d.connected, version: v, unchanged: d.connected && p.since === v,
    locations: objekte(d.locations).map(lokal), orders: liste(name, d, 'orders', (_ort, o) => bestellung(name, o)),
  };
}

/** Eine Bestellung mit dem ganzen Gast: Anschrift, Telefon, Notizen. */
export async function getPlatformOrder(transport: InternerTransport, options: Ort & { id: string }): Promise<PlatformOrder> {
  const name = 'getPlatformOrder';
  return bestellung(name, objekt(await transport(name, mitKennung(name, options, { vorgang: false })))?.order);
}

/**
 * Annehmen oder ablehnen. `report` der Antwort sagt, ob die Plattform es uebernommen hat (`pending`: noch unterwegs). Hat schon
 * jemand entschieden, kommt `platform_order_already_decided`: dann [getPlatformOrder] lesen. Die Bestellung am Fehler ist gesiebt
 * (`details`, ohne Extras und lange Notizen) und taugt nicht zum Anzeigen.
 */
export async function decidePlatformOrder(transport: InternerTransport, options: DecidePlatformOrderOptions): Promise<PlatformOrder> {
  const name = 'decidePlatformOrder';
  return bestellung(name, objekt(await transport(name, mitKennung(name, options, { vorgang: true })))?.order);
}

/** Der naechste Schritt: fertig, abgeholt, unterwegs oder zugestellt. Nur, was in `nextSteps` steht. */
export async function advancePlatformOrder(transport: InternerTransport, options: AdvancePlatformOrderOptions): Promise<PlatformOrder> {
  const name = 'advancePlatformOrder';
  return bestellung(name, objekt(await transport(name, mitKennung(name, options, { vorgang: true })))?.order);
}

function bonZeile(name: string, w: Roh): KitchenSlipItem {
  return { name: text(w.name) ?? '', quantity: menge(name, w.quantity), notes: Array.isArray(w.notes) ? texte(w.notes) : null, extras: objekte(w.extras).map((e) => bonZeile(name, e)) };
}

/** Der Kuechenbon, genau einmal je Bestellung: `null`, wenn ihn ein anderes Geraet bekommen hat oder keiner faellig ist. */
export async function claimPlatformOrderSlip(transport: InternerTransport, options: ClaimPlatformOrderSlipOptions): Promise<KitchenSlip | null> {
  const name = 'claimPlatformOrderSlip';
  const d = objekt(await transport(name, mitKennung(name, options, { vorgang: true })));
  if (typeof d?.granted !== 'boolean') throw antwortfehler(name, 'Antwort enthaelt kein granted');
  if (!d.granted) return null;
  const s = objekt(d.slip);
  if (!s || !Array.isArray(s.items)) throw antwortfehler(name, 'Antwort enthaelt keinen Kuechenbon');
  return {
    platform: text(s.platform) ?? 'other', number: text(s.number), fulfillment: text(s.fulfillment) ?? 'unknown', createdAt: text(s.createdAt),
    scheduledFor: text(s.scheduledFor), readyBy: text(s.readyBy), items: objekte(s.items).map((p) => bonZeile(name, p)),
    kitchenNote: text(s.kitchenNote), otherNotes: Array.isArray(s.otherNotes) ? texte(s.otherNotes) : null, reprint: s.reprint === true,
  };
}

// ---- Rechnung fuer das Kaestchen --------------------------------------------------

const MINUTE = 60_000;
/** Ueber so vielen Portionen schlaegt die Kasse keine Kuechenzeit vor, sondern fragt. */
export const PLATFORM_ORDER_MAX_PORTIONS = 15;
export const PLATFORM_ORDER_KITCHEN_CHOICES = Object.freeze([20, 30, 45, 60] as const);
/** Der Server nimmt Zeiten bis drei Stunden voraus; zwei Minuten Luft fuer eine falsch gehende Uhr am Geraet. */
const SPAETESTENS = 178;
const FRUEHESTENS = 2;

const ms = (iso: string | null): number | null => {
  const t = iso === null ? NaN : Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};
/** Wo die Plattform die Zeit beim Gast erwartet (wie der Server); sonst die Zeit, zu der das Essen fertig ist. */
const zeitBeimGast = (o: PlatformOrder): boolean => o.fulfillment === 'delivery_by_merchant' || o.fulfillment === 'unknown';
/** Bis wann die Kueche fertig sein soll; ohne bekannte Fahrzeit die Zeit der Bestellung selbst. */
const fertigBis = (o: PlatformOrder): number | null => ms(o.readyBy) ?? ms(o.readyAt) ?? ms(o.deliverAt) ?? ms(o.scheduledFor);

/** Wartet auf Annehmen oder Ablehnen. */
export function platformOrderIsNew(order: PlatformOrder): boolean {
  return order.status === 'pending' && order.report === 'none';
}

/** Minuten ueber der Zeit, sonst `null`. Wir liefern: zu spaet, bis „Unterwegs“ gemeldet ist; sonst bis „Fertig“. */
export function platformOrderLateMinutes(order: PlatformOrder, nowMs: number): number | null {
  const offen = order.status === 'accepted' || (order.status === 'ready' && order.fulfillment === 'delivery_by_merchant');
  const bis = offen ? fertigBis(order) : null;
  if (bis === null || nowMs < bis + MINUTE) return null;
  return Math.floor((nowMs - bis) / MINUTE);
}

export type PlatformOrderClock =
  | { kind: 'countdown'; seconds: number }
  | { kind: 'waiting'; seconds: number }
  | { kind: 'late'; minutes: number }
  | { kind: 'time'; at: string }
  | { kind: 'none' };

/** Was oben rechts am Kaestchen steht: Rest der Annahmefrist, Wartezeit (ohne Frist), „drueber“ oder die Uhrzeit. */
export function platformOrderClock(order: PlatformOrder, nowMs: number): PlatformOrderClock {
  if (order.status === 'pending') {
    const bis = ms(order.acceptBy);
    if (bis !== null) return { kind: 'countdown', seconds: Math.max(0, Math.ceil((bis - nowMs) / 1000)) };
    const seit = ms(order.createdAt);
    return seit === null ? { kind: 'none' } : { kind: 'waiting', seconds: Math.max(0, Math.floor((nowMs - seit) / 1000)) };
  }
  const minutes = platformOrderLateMinutes(order, nowMs);
  if (minutes !== null) return { kind: 'late', minutes };
  const um = fertigBis(order);
  return um === null ? { kind: 'none' } : { kind: 'time', at: new Date(um).toISOString() };
}

export interface PlatformOrderGroups {
  /** Reiter „Offen“. */
  fresh: PlatformOrder[];
  inProgress: PlatformOrder[];
  /** Angenommene Vorbestellungen, deren Kueche noch nicht beginnen muss. */
  later: PlatformOrder[];
  /** Fertig gekocht, wartet auf Kurier, Gast oder Fahrer. */
  waiting: PlatformOrder[];
  /** Unterwegs zum Gast: noch offen, bis „Zugestellt“ gemeldet ist. */
  inDelivery: PlatformOrder[];
  /** Reiter „Erledigt“. */
  done: PlatformOrder[];
}

/**
 * Teilt die Bestellungen auf die beiden Reiter auf. Zu spaete stehen in ihrer Gruppe oben, neue nach ihrer Frist, der Rest nach
 * Zeit, erledigte juengste zuerst. `keepCancelled`: Stornos, die noch niemand weggetippt hat, bleiben in Arbeit stehen.
 */
export function platformOrderGroups(
  orders: readonly PlatformOrder[], locations: readonly PlatformOrderLocation[], nowMs: number, keepCancelled: ReadonlySet<string> = new Set(),
): PlatformOrderGroups {
  const g: PlatformOrderGroups = { fresh: [], inProgress: [], later: [], waiting: [], inDelivery: [], done: [] };
  for (const o of orders) {
    if (o.status === 'pending') g.fresh.push(o);
    else if (o.status === 'accepted' || o.status === 'unknown') {
      const bis = fertigBis(o);
      const kueche = locations.find((l) => l.locationId === o.locationId)?.kitchenMinutes ?? PLATFORM_ORDER_KITCHEN_CHOICES[0];
      (o.scheduledFor !== null && bis !== null && nowMs < bis - kueche * MINUTE ? g.later : g.inProgress).push(o);
    } else if (o.status === 'ready') g.waiting.push(o);
    else if (o.status === 'in_delivery') g.inDelivery.push(o);
    else if (o.status === 'cancelled' && keepCancelled.has(o.id)) g.inProgress.push(o);
    else g.done.push(o);
  }
  const nie = Number.MAX_SAFE_INTEGER;
  const spaet = (o: PlatformOrder): number => platformOrderLateMinutes(o, nowMs) ?? -1;
  const erstellt = (o: PlatformOrder): number => ms(o.createdAt) ?? 0;
  const nachZeit = (a: PlatformOrder, b: PlatformOrder): number =>
    spaet(b) - spaet(a) || (fertigBis(a) ?? nie) - (fertigBis(b) ?? nie) || erstellt(a) - erstellt(b);
  g.fresh.sort((a, b) => (ms(a.acceptBy) ?? nie) - (ms(b.acceptBy) ?? nie) || erstellt(a) - erstellt(b));
  for (const liste of [g.inProgress, g.later, g.waiting, g.inDelivery]) liste.sort(nachZeit);
  g.done.sort((a, b) => erstellt(b) - erstellt(a));
  return g;
}

const STUFE_STAND: Readonly<Record<string, number>> = { accepted: 0, ready: 1, in_delivery: 2 };
const STUFE_SCHRITT: Readonly<Record<string, number>> = { ready: 1, picked_up: 2, in_delivery: 2, delivered: 3 };
const stufe = (o: Readonly<Record<string, number>>, k: string): number | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/**
 * Was als Naechstes dran ist: von den Schritten, die der Server anbietet, nur der erste nach dem jetzigen Stand. Zwei nur, wenn
 * niemand weiss, wer liefert („Abgeholt“ oder „Losgefahren“).
 */
export function platformOrderNextSteps(order: Pick<PlatformOrder, 'status' | 'nextSteps'>): PlatformOrder['nextSteps'] {
  const stand = stufe(STUFE_STAND, order.status);
  if (stand === undefined) return [];
  const weiter = order.nextSteps.filter((s) => (stufe(STUFE_SCHRITT, s.step) ?? 0) > stand);
  const naechste = Math.min(...weiter.map((s) => stufe(STUFE_SCHRITT, s.step)!));
  return weiter.filter((s) => stufe(STUFE_SCHRITT, s.step) === naechste);
}

export interface PlatformOrderTimeProposal {
  /** `true`: die Zeit steht fest (Vorbestellung oder von der Plattform nicht aenderbar) und wird nur gezeigt. */
  fixed: boolean;
  /** `null`: die Kasse fragt mit `choices`. */
  kitchenMinutes: number | null;
  choices: readonly number[];
  /** Nur wenn wir liefern. */
  deliveryMinutes: number | null;
}

/** Vorschlag beim Annehmen. */
export function platformOrderTimeProposal(order: PlatformOrder, location: PlatformOrderLocation | null): PlatformOrderTimeProposal {
  const fixed = order.scheduledFor !== null || !order.nextSteps.some((s) => s.step === 'accept' && s.timeChangeAllowed);
  if (fixed) return { fixed, kitchenMinutes: null, choices: [], deliveryMinutes: null };
  const portionen = order.items.reduce((s, p) => s + p.quantity, 0);
  return {
    fixed, choices: PLATFORM_ORDER_KITCHEN_CHOICES,
    kitchenMinutes: portionen > PLATFORM_ORDER_MAX_PORTIONS ? null : location?.kitchenMinutes ?? null,
    deliveryMinutes: zeitBeimGast(order) ? location?.deliveryMinutes ?? null : null,
  };
}

/** Kueche und Fahrt zur Zeit, die beim Annehmen hinausgeht; leer, wenn die Zeit feststeht oder die Kueche fehlt. */
export function platformOrderTimes(
  order: PlatformOrder, choice: { kitchenMinutes: number | null; deliveryMinutes: number | null }, nowMs: number,
): PlatformOrderTimes {
  if (choice.kitchenMinutes === null || platformOrderTimeProposal(order, null).fixed) return {};
  const beimGast = zeitBeimGast(order);
  // Ohne Fahrzeit waere „beim Gast“ geraten: dann bleibt die Zeit der Plattform.
  if (beimGast && choice.deliveryMinutes === null) return {};
  const minuten = choice.kitchenMinutes + (beimGast ? choice.deliveryMinutes ?? 0 : 0);
  const um = new Date(nowMs + Math.min(SPAETESTENS, Math.max(FRUEHESTENS, minuten)) * MINUTE).toISOString();
  return beimGast ? { deliverAt: um } : { readyAt: um };
}
