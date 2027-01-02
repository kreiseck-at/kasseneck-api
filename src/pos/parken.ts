import type { ApiCall, InternerTransport } from '../client/aufrufe.js';
import { KasseneckValidationError } from '../client/errors.js';
import { antwortfehler, liste, objekt } from '../inventory/lesen.js';
import { anfrage } from '../inventory/schreiben.js';
import { isPosError } from './errors.js';
import { _kunde, type PosCustomer } from './kunden.js';
import type { PosBusinessSettings } from './settings.js';

/**
 * Warenkorb parken (Backend parken-endpoints.js): einen Verkauf weglegen und an
 * jedem Geraet derselben Kasse weiterfuehren. Alle fuenf Aufrufe gibt es nur
 * ueber den Kassenweg `/api/v3`. Den Schalter `business.parkCarts` verlangt nur
 * das Parken eines neuen Korbs (sonst `parked_carts_disabled`), damit nach dem
 * Ausschalten nichts haengen bleibt; siehe [posParkCartsEnabled].
 *
 * Ein geparkter Korb ist kein Beleg: er hat keine Nummer und keine Signatur.
 * Nach dem Beleg meldet die Kasse [completeParkedCart].
 *
 * `holdKey` waehlt das Geraet einmal zufaellig und behaelt ihn: er sagt dem
 * Server, an welchem Geraet ein Korb gerade offen ist.
 */

export const PARKED_CART_SOURCES = Object.freeze(['register', 'phone'] as const);
export type ParkedCartSource = (typeof PARKED_CART_SOURCES)[number];
export const PARKED_CART_STATUSES = Object.freeze(['waiting', 'in_progress'] as const);
export type ParkedCartStatus = (typeof PARKED_CART_STATUSES)[number];

export type ParkedVoucherSale =
  | { type: 'multi_purpose' | 'single_purpose'; typeId: string; amountCents: number }
  | { type: 'service'; articleId: string; quantity: number };

/** Eine Position des Korbs. Preise wie an der Kasse: brutto, in Cent. */
export interface ParkedCartItem {
  name: string;
  quantity: number;
  /** Leergut (`kind: 'deposit_return'`) hat einen Preis bis 0, alles andere ab 0. */
  unitPriceCents: number;
  vatRate: number;
  articleId?: string;
  maxQuantity?: number;
  /** Zusatz: Stelle der Hauptposition in `items`, die immer davor steht. */
  addOnOf?: number;
  /** Leergut oder Personenbefoerderung; alles andere traegt keine Art. */
  kind?: 'deposit_return' | 'passenger_transport';
  /** Umsatzsteuer eines anderen Landes, nur an einer Fahrt (wie `ReceiptItem.vatCountry`). Ohne das Land kaeme sie oesterreichisch zurueck. */
  vatCountry?: string;
  /** Befreiung in diesem Land, nur neben `vatCountry`. */
  vatExemption?: string;
  depositTypeId?: string;
  depositKind?: 'single_use' | 'reusable';
  ean?: string;
  /** Gescannte Gebinde: Code -> Menge, zusammen `quantity`. */
  codes?: Record<string, number>;
  voucherSale?: ParkedVoucherSale;
}

/** Was geparkt wird. Rabatt, Trinkgeld und eingeloeste Gutscheine gehoeren nicht dazu. */
export interface ParkedCartContent {
  items: ParkedCartItem[];
  customer?: { id: string; print: boolean };
  /** Pfand, das die Kasse aus den Artikeln ableitet; nur fuer die angezeigte Summe. */
  depositCents?: number;
}

export interface ParkedCartHolder {
  /** `null`: der Inhaber oder ein Benutzer ohne Namen. */
  name: string | null;
  since: string | null;
}

/** Ein geparkter Korb in der Liste. */
export interface ParkedCart {
  id: string;
  status: ParkedCartStatus | (string & {});
  /** Name der ersten Position. */
  title: string;
  positionCount: number;
  itemCount: number;
  totalCents: number;
  customerName: string | null;
  source: ParkedCartSource | (string & {});
  parkedAt: string | null;
  parkedBy: string | null;
  /** Nur bei `in_progress`. */
  heldBy: ParkedCartHolder | null;
  /** Liegt der Korb an diesem Geraet (gleicher `holdKey`)? */
  mine: boolean;
}

export interface ParkedCartList {
  version: number;
  /** `true`: seit `since` hat sich nichts geaendert, `carts` ist leer und die gezeigte Liste gilt weiter. */
  unchanged: boolean;
  carts: ParkedCart[];
}

export interface ParkCartInput {
  cart: ParkedCartContent;
  /** Eine Kennung je Parken (1 bis 120 Zeichen), gleich bei jedem neuen Versuch: dann entsteht der Korb nur einmal. */
  idempotencyKey: string;
  source?: ParkedCartSource;
  /** Der Korb war schon geparkt und geht an seinen Platz zurueck. */
  cartId?: string;
}

export interface ParkCartOptions extends ParkCartInput { holdKey: string }
export interface ParkCartResult {
  version: number;
  /** `null`: der Verkauf dieses Vorgangs ist inzwischen erledigt. */
  parked: ParkedCart | null;
}

export interface FetchParkedCartOptions {
  holdKey: string;
  cartId: string;
  /** Tausch: der jetzige Korb wird im selben Schritt geparkt. */
  park?: ParkCartInput;
  /** Einen Korb uebernehmen, der an einem anderen Geraet offen ist; nur nach Rueckfrage. */
  takeOver?: boolean;
}

export interface FetchParkedCartResult {
  version: number;
  id: string;
  cart: ParkedCartContent;
  /** Der Kunde von jetzt; `null` ohne Kunde, geloescht oder bei ausgeschalteten Kunden. */
  customer: PosCustomer | null;
  parked: ParkedCart | null;
}

type Roh = Record<string, unknown>;
const HALTE_SCHLUESSEL = /^[A-Za-z0-9_-]{16,64}$/;
const VORGANG_MAX = 120;

const text = (w: unknown): string | null => (typeof w === 'string' && w !== '' ? w : null);

function pruefeHalter(name: ApiCall, p: Roh): void {
  if (typeof p.holdKey !== 'string' || !HALTE_SCHLUESSEL.test(p.holdKey)) {
    throw new KasseneckValidationError(name, 'holdKey muss 16 bis 64 Zeichen haben (A-Z, a-z, 0-9, _ und -)', 'request');
  }
}

function pruefeKorbId(name: ApiCall, p: Roh): void {
  if (typeof p.cartId !== 'string' || p.cartId === '') throw new KasseneckValidationError(name, 'cartId fehlt', 'request');
}

function pruefeParken(name: ApiCall, p: Roh): void {
  const v = p.idempotencyKey;
  if (typeof v !== 'string' || v === '' || v.length > VORGANG_MAX) {
    throw new KasseneckValidationError(name, `idempotencyKey muss ein Text mit 1 bis ${VORGANG_MAX} Zeichen sein`, 'request');
  }
  const positionen = objekt(p.cart)?.items;
  if (!Array.isArray(positionen) || positionen.length === 0) throw new KasseneckValidationError(name, 'cart.items ist leer', 'request');
  if (p.cartId !== undefined) pruefeKorbId(name, p);
}

/** Eine Zahl der Antwort: ein Ersatzwert waere eine falsche Summe am Tresen. */
function ganz(name: string, pfad: string, w: unknown): number {
  if (typeof w !== 'number' || !Number.isSafeInteger(w)) throw antwortfehler(name, `data.${pfad} ist keine ganze Zahl`);
  return w;
}

function halter(w: unknown): ParkedCartHolder | null {
  const o = objekt(w);
  return o ? { name: text(o.name), since: text(o.since) } : null;
}

function kaertchen(name: string, pfad: string, w: unknown): ParkedCart {
  const o = objekt(w);
  const id = text(o?.id);
  const status = text(o?.status);
  if (!o || id === null || status === null) throw antwortfehler(name, `Antwort enthaelt keinen geparkten Korb (data.${pfad}.id oder status fehlt)`);
  return {
    id,
    status,
    title: text(o.title) ?? '',
    positionCount: ganz(name, `${pfad}.positionCount`, o.positionCount),
    itemCount: ganz(name, `${pfad}.itemCount`, o.itemCount),
    totalCents: ganz(name, `${pfad}.totalCents`, o.totalCents),
    customerName: text(o.customerName),
    source: text(o.source) ?? 'register',
    parkedAt: text(o.parkedAt),
    parkedBy: text(o.parkedBy),
    heldBy: halter(o.heldBy),
    mine: o.mine === true,
  };
}

const geparkt = (name: string, w: unknown): ParkedCart | null => (w === null || w === undefined ? null : kaertchen(name, 'parked', w));

/** Der Korb, wie er geparkt wurde. Fehlt Name, Menge, Preis oder Satz, wirft es: nie still eine Position weglassen. */
function inhalt(name: string, w: unknown): ParkedCartContent {
  const o = objekt(w);
  if (!o || !Array.isArray(o.items) || o.items.length === 0) throw antwortfehler(name, 'Antwort enthaelt keinen Warenkorb (data.cart.items fehlt)');
  o.items.forEach((e, i) => {
    const p = objekt(e);
    const pfad = `cart.items[${i}]`;
    if (!p || text(p.name) === null || typeof p.vatRate !== 'number') throw antwortfehler(name, `data.${pfad} ist keine Position`);
    ganz(name, `${pfad}.quantity`, p.quantity);
    ganz(name, `${pfad}.unitPriceCents`, p.unitPriceCents);
  });
  return o as unknown as ParkedCartContent;
}

/** Die offenen Koerbe der Kasse, in fester Reihenfolge. Mit `since` (letzte `version`) antwortet der Server kurz, wenn sich nichts geaendert hat. */
export async function listParkedCarts(transport: InternerTransport, options: { holdKey: string; since?: number }): Promise<ParkedCartList> {
  const name = 'listParkedCarts';
  const p = anfrage(name, options);
  pruefeHalter(name, p);
  const d = objekt(await transport(name, p));
  return {
    version: ganz(name, 'version', d?.version),
    unchanged: d?.unchanged === true,
    carts: liste(name, d, 'carts', (ort, e) => kaertchen(ort.name, ort.pfad, e)),
  };
}

/** Parkt den Korb. Nach einem unklaren Ausgang (`isOutcomeUnknown`) mit demselben `idempotencyKey` noch einmal senden. */
export async function parkCart(transport: InternerTransport, options: ParkCartOptions): Promise<ParkCartResult> {
  const name = 'parkCart';
  const p = anfrage(name, options);
  pruefeHalter(name, p);
  pruefeParken(name, p);
  const d = objekt(await transport(name, p));
  return { version: ganz(name, 'version', d?.version), parked: geparkt(name, d?.parked) };
}

/**
 * Holt einen Korb an dieses Geraet, mit `park` im Tausch gegen den jetzigen.
 * Ist er an einem anderen Geraet offen, kommt `parked_cart_in_use` (mit
 * [parkedCartHolder] sagt die Kasse, bei wem). Noch einmal senden ist sicher.
 */
export async function fetchParkedCart(transport: InternerTransport, options: FetchParkedCartOptions): Promise<FetchParkedCartResult> {
  const name = 'fetchParkedCart';
  const p = anfrage(name, options);
  pruefeHalter(name, p);
  pruefeKorbId(name, p);
  if (p.park !== undefined) {
    p.park = anfrage(name, p.park);
    pruefeParken(name, p.park as Roh);
  }
  const d = objekt(await transport(name, p));
  const id = text(d?.id);
  if (!d || id === null) throw antwortfehler(name, 'Antwort enthaelt keine Kennung (data.id fehlt)');
  return {
    version: ganz(name, 'version', d.version),
    id,
    cart: inhalt(name, d.cart),
    customer: d.customer === null || d.customer === undefined ? null : _kunde(name, 'customer', d.customer),
    parked: geparkt(name, d.parked),
  };
}

async function erledigt(name: 'completeParkedCart' | 'discardParkedCart', transport: InternerTransport, options: { holdKey: string; cartId: string }): Promise<{ version: number }> {
  const p = anfrage(name, options);
  pruefeHalter(name, p);
  pruefeKorbId(name, p);
  return { version: ganz(name, 'version', objekt(await transport(name, p))?.version) };
}

/** Der Beleg zu diesem Korb steht: er verschwindet aus der Liste. Mehrmals senden ist sicher. */
export const completeParkedCart = (transport: InternerTransport, options: { holdKey: string; cartId: string }): Promise<{ version: number }> => erledigt('completeParkedCart', transport, options);

/** Verwirft den Korb, der an diesem Geraet offen ist; es steht danach im Kassen-Protokoll. */
export const discardParkedCart = (transport: InternerTransport, options: { holdKey: string; cartId: string }): Promise<{ version: number }> => erledigt('discardParkedCart', transport, options);

/** Bei wem der Korb offen ist: aus einem Fehler `parked_cart_in_use`, sonst `null`. */
export function parkedCartHolder(error: unknown): ParkedCartHolder | null {
  return isPosError(error, 'parked_cart_in_use') ? halter(error.details['heldBy']) : null;
}

/** Summe eines Korbs in Cent, wie der Server sie am Kaertchen zeigt (Leergut mindert). */
export function parkedCartTotalCents(cart: Readonly<ParkedCartContent>): number {
  return cart.items.reduce((s, p) => s + p.quantity * p.unitPriceCents, cart.depositCents ?? 0);
}

/** Stueck Ware im Korb; Leergut zaehlt nicht. */
export function parkedCartItemCount(cart: Readonly<ParkedCartContent>): number {
  return cart.items.reduce((s, p) => s + (p.kind === 'deposit_return' ? 0 : p.quantity), 0);
}

/** Ist „Warenkorb parken“ eingeschaltet? Fehlt die Einstellung, gilt nein. */
export function posParkCartsEnabled(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): boolean {
  return !!business && business.parkCarts === true;
}
