import type { ApiCall, InternerTransport } from '../client/aufrufe.js';
import { KasseneckValidationError } from '../client/errors.js';
import { antwortfehler, liste, objekt } from '../inventory/lesen.js';
import { anfrage } from '../inventory/schreiben.js';
import type { PosBusinessSettings } from './settings.js';
import type { MessageKey } from './texte.js';

/**
 * Kunden an der Kasse (Backend kasse-kunden-endpoints.js): suchen, anlegen und
 * aendern, kurze Notizen mit Datum, Firma ueber die UID nachschlagen. Es ist
 * derselbe Bestand wie im Kundenbereich. Alle sechs Aufrufe gibt es nur ueber
 * den Kassenweg `/api/v3` und nur mit dem Schalter `business.customers`
 * (sonst `customers_disabled`); siehe [posCustomersEnabled].
 *
 * Am Beleg: die Kasse schickt an `createReceipt` nur `customerId` und
 * `printCustomer`. Der Server liest den Kunden, friert ihn am Beleg ein und
 * druckt, was die Rechnung braucht (§ 11 UStG). [receiptCustomerLines] zeigt
 * vorher dieselben Zeilen, [receiptCustomerHint] sagt, was ueber 400 € fehlt.
 */

export const CUSTOMER_TYPES = Object.freeze(['private', 'company'] as const);
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

const SCHLUESSEL_MAX = 120;
/** Hoechstlaenge einer Notiz, wie am Server. */
export const CUSTOMER_NOTE_MAX = 200;

export interface CustomerLastNote {
  text: string;
  /** Wiener Tag `YYYY-MM-DD`. */
  date: string | null;
}

/** Ein Kunde, wie ihn die Kasse sieht: ohne Bankdaten, E-Mail und Bemerkung des Inhabers. */
export interface PosCustomer {
  id: string;
  /** Unbekannte Arten eines neueren Servers kommen unveraendert an und gelten wie eine Firma. */
  type: CustomerType | (string & {});
  name: string;
  phone: string | null;
  street: string | null;
  houseNumber: string | null;
  zip: string | null;
  city: string | null;
  /** ISO 3166-1, zwei Buchstaben. */
  country: string;
  vatId: string | null;
  /** Vorbelegung „Auf den Beleg“: die gemerkte Wahl, sonst Firma ja und Privatperson nein. */
  printOnReceipt: boolean;
  lastNote: CustomerLastNote | null;
}

/** Eingabe beim Speichern. `null` leert ein Feld, `undefined` geht nicht hinaus. */
export interface PosCustomerInput {
  /** Beim Anlegen Pflicht. */
  type?: CustomerType;
  /** Beim Anlegen Pflicht. */
  name?: string;
  phone?: string | null;
  street?: string | null;
  houseNumber?: string | null;
  zip?: string | null;
  city?: string | null;
  country?: string | null;
  vatId?: string | null;
  printOnReceipt?: boolean;
}

export interface CustomerNote {
  id: string;
  text: string;
  /** Wiener Tag `YYYY-MM-DD`. */
  date: string | null;
  /** Wer sie geschrieben hat; `null` beim Inhaber. */
  author: string | null;
  /** Darf die angemeldete Person sie loeschen (selbst geschrieben oder Chef)? */
  deletable: boolean;
}

export const CUSTOMER_VAT_LOOKUP_STATUSES = Object.freeze(['valid', 'invalid', 'no_answer'] as const);
export type CustomerVatLookupStatus = (typeof CUSTOMER_VAT_LOOKUP_STATUSES)[number];

export interface CustomerAddress {
  street: string;
  houseNumber: string;
  zip: string;
  city: string;
}

/**
 * Firma zur UID. `no_answer` ist kein Fehler: dann tippt man selbst. `address`
 * gibt es nur, wenn die Anschrift eindeutig zerlegbar war; sonst steht sie als
 * ganzer Text in `addressText`.
 */
export interface CustomerVatLookup {
  status: CustomerVatLookupStatus | (string & {});
  vatId: string;
  name: string | null;
  country: string;
  address: CustomerAddress | null;
  addressText: string | null;
}

export interface SearchMyCustomersOptions {
  /** Name, Telefon oder UID, auch Wortanfaenge; ohne Angabe die zuletzt gewaehlten. */
  query?: string;
}

export interface SaveMyCustomerOptions {
  /** Fehlt sie, wird ein neuer Kunde angelegt. */
  customerId?: string;
  customer: PosCustomerInput;
  /**
   * Beim Anlegen: eine Kennung je geoeffnetem Formular (1 bis 120 Zeichen), gleich bei jedem neuen Versuch. Kam nur die
   * Antwort nicht an, trifft sie denselben Kunden (mit der neueren Eingabe) statt einen zweiten anzulegen.
   */
  idempotencyKey?: string;
}

export interface AddMyCustomerNoteOptions {
  customerId: string;
  text: string;
  /** Eine Kennung je Notiz, gleich bei jedem neuen Versuch: dann gibt es die Notiz nur einmal. */
  idempotencyKey?: string;
}

type Roh = Record<string, unknown>;

const text = (w: unknown): string | null => (typeof w === 'string' && w !== '' ? w : null);

function pflichtText(name: ApiCall, p: Roh, feld: string): void {
  const w = p[feld];
  if (typeof w !== 'string' || w.trim() === '') throw new KasseneckValidationError(name, `${feld} fehlt`, 'request');
}

function pruefeSchluessel(name: ApiCall, p: Roh): void {
  const w = p.idempotencyKey;
  if (w !== undefined && (typeof w !== 'string' || w === '' || w.length > SCHLUESSEL_MAX)) {
    throw new KasseneckValidationError(name, `idempotencyKey muss ein Text mit 1 bis ${SCHLUESSEL_MAX} Zeichen sein (oder weglassen)`, 'request');
  }
}

/** Ein Objekt der Antwort mit Kennung; ohne sie ist der Eintrag nicht zu gebrauchen. */
function mitKennung(name: string, pfad: string, w: unknown): Roh & { id: string } {
  const o = objekt(w);
  if (!o || text(o.id) === null) throw antwortfehler(name, `Antwort enthaelt keine Kennung (data.${pfad}.id fehlt)`);
  return o as Roh & { id: string };
}

function letzteNotiz(w: unknown): CustomerLastNote | null {
  const o = objekt(w);
  return o && typeof o.text === 'string' ? { text: o.text, date: text(o.date) } : null;
}

function kunde(name: string, pfad: string, w: unknown): PosCustomer {
  const o = mitKennung(name, pfad, w);
  return {
    id: o.id,
    type: text(o.type) ?? 'company',
    name: text(o.name) ?? '',
    phone: text(o.phone),
    street: text(o.street),
    houseNumber: text(o.houseNumber),
    zip: text(o.zip),
    city: text(o.city),
    country: text(o.country) ?? 'AT',
    vatId: text(o.vatId),
    printOnReceipt: o.printOnReceipt === true,
    lastNote: letzteNotiz(o.lastNote),
  };
}

function notiz(name: string, pfad: string, w: unknown): CustomerNote {
  const o = mitKennung(name, pfad, w);
  return { id: o.id, text: text(o.text) ?? '', date: text(o.date), author: text(o.author), deletable: o.deletable === true };
}

/** Paketintern: derselbe Kunde an einem geparkten Korb (`parken.ts`). */
export const _kunde = kunde;

/** Kunden suchen, zuletzt gewaehlte zuerst; ohne Suchwort die zuletzt gewaehlten. Hoechstens 20 Treffer. */
export async function searchMyCustomers(transport: InternerTransport, options: SearchMyCustomersOptions = {}): Promise<PosCustomer[]> {
  const name = 'searchMyCustomers';
  return liste(name, await transport(name, anfrage(name, options)), 'customers', (ort, e) => kunde(ort.name, ort.pfad, e));
}

/**
 * Kunde anlegen (ohne `customerId`, Pflicht: `type` und `name`) oder nur die
 * genannten Felder aendern. Ein Feldfehler kommt als `validation` mit
 * `errors[].field` wie `customer.vatId` ([posFieldErrors]).
 *
 * Nach einem unklaren Ausgang (`isOutcomeUnknown`) mit demselben
 * `idempotencyKey` noch einmal senden; ohne Schluessel erst suchen.
 */
export async function saveMyCustomer(transport: InternerTransport, options: SaveMyCustomerOptions): Promise<PosCustomer> {
  const name = 'saveMyCustomer';
  const p = anfrage(name, options);
  if (p.customerId !== undefined) pflichtText(name, p, 'customerId');
  pruefeSchluessel(name, p);
  if (!objekt(p.customer)) throw new KasseneckValidationError(name, 'customer fehlt', 'request');
  p.customer = anfrage(name, p.customer);
  return kunde(name, 'customer', objekt(await transport(name, p))?.customer);
}

/** Notizen eines Kunden, neueste zuerst. */
export async function listMyCustomerNotes(transport: InternerTransport, options: { customerId: string }): Promise<CustomerNote[]> {
  const name = 'listMyCustomerNotes';
  const p = anfrage(name, options);
  pflichtText(name, p, 'customerId');
  return liste(name, await transport(name, p), 'notes', (ort, e) => notiz(ort.name, ort.pfad, e));
}

/** Notiz schreiben (1 bis [CUSTOMER_NOTE_MAX] Zeichen); der Tag kommt vom Server. */
export async function addMyCustomerNote(transport: InternerTransport, options: AddMyCustomerNoteOptions): Promise<CustomerNote> {
  const name = 'addMyCustomerNote';
  const p = anfrage(name, options);
  pflichtText(name, p, 'customerId');
  pflichtText(name, p, 'text');
  pruefeSchluessel(name, p);
  if ((p.text as string).trim().length > CUSTOMER_NOTE_MAX) {
    throw new KasseneckValidationError(name, `text darf hoechstens ${CUSTOMER_NOTE_MAX} Zeichen haben`, 'request');
  }
  return notiz(name, 'note', objekt(await transport(name, p))?.note);
}

/** Notiz loeschen (`deletable`); liefert die Notiz, die jetzt die letzte ist. */
export async function deleteMyCustomerNote(
  transport: InternerTransport,
  options: { customerId: string; noteId: string },
): Promise<{ lastNote: CustomerLastNote | null }> {
  const name = 'deleteMyCustomerNote';
  const p = anfrage(name, options);
  pflichtText(name, p, 'customerId');
  pflichtText(name, p, 'noteId');
  return { lastNote: letzteNotiz(objekt(await transport(name, p))?.lastNote) };
}

/** Firmenname und Anschrift zu einer UID (VIES). Falsche Form: `validation`; zu oft am Tag: `vat_lookup_limit`. */
export async function lookupMyCustomerVatId(transport: InternerTransport, options: { vatId: string }): Promise<CustomerVatLookup> {
  const name = 'lookupMyCustomerVatId';
  const p = anfrage(name, options);
  pflichtText(name, p, 'vatId');
  const d = objekt(await transport(name, p));
  const status = text(d?.status);
  if (!d || status === null) throw antwortfehler(name, 'Antwort enthaelt keinen Stand (data.status fehlt)');
  const a = objekt(d.address);
  const teile = a && [text(a.street), text(a.houseNumber), text(a.zip), text(a.city)];
  return {
    status,
    vatId: text(d.vatId) ?? options.vatId,
    name: text(d.name),
    country: text(d.country) ?? 'AT',
    // Nur ganz oder gar nicht: eine halbe Anschrift waere keine Hilfe.
    address: teile && teile.every((t) => t !== null)
      ? { street: teile[0] as string, houseNumber: teile[1] as string, zip: teile[2] as string, city: teile[3] as string }
      : null,
    addressText: text(d.addressText),
  };
}

// --- Am Beleg (rein, Zwilling von kasse-kunden-core.empfaengerAmBeleg) ------------------

/** Bis zu diesem Betrag braucht die Rechnung keinen Empfaenger (§ 11 Abs 6 UStG). */
const OHNE_EMPFAENGER_BIS_CENTS = 40_000;
/** Darueber braucht die Rechnung an einen Unternehmer auch dessen UID (§ 11 Abs 1 Z 3 lit b UStG). */
const OHNE_UID_BIS_CENTS = 1_000_000;

const zeile = (w: unknown): string | null => (typeof w === 'string' ? w.replace(/[\s\p{Cc}]+/gu, ' ').trim() || null : null);

type AmBeleg = Pick<PosCustomer, 'type' | 'name'> & Partial<Pick<PosCustomer, 'street' | 'houseNumber' | 'zip' | 'city' | 'country' | 'vatId'>>;

export interface ReceiptCustomerOptions {
  /** Wahl „Auf den Beleg“ (`printCustomer`). */
  print: boolean;
  /**
   * Rechnungsbetrag in Cent: Summe der Positionen nach Rabatt, ohne Trinkgeld fuer Mitarbeiter. Ein eingeloester
   * Wertgutschein mindert ihn nicht (er ist Zahlung).
   */
  amountCents: number;
  /** Land ausgeschrieben („Ungarn“), wie der Server es druckt; ohne Angabe steht der Code. */
  countryName?: (code: string) => string;
}

/** Die Zeilen des Kunden am Beleg, wie der Server sie druckt; leer, wenn nichts gedruckt wird. */
export function receiptCustomerLines(customer: Readonly<AmBeleg>, options: ReceiptCustomerOptions): string[] {
  const name = zeile(customer.name);
  if (options.print !== true || name === null) return [];
  const privat = customer.type === 'private';
  const zeilen = [name];
  if (!privat || options.amountCents > OHNE_EMPFAENGER_BIS_CENTS) {
    const strasse = [zeile(customer.street), zeile(customer.houseNumber)].filter(Boolean).join(' ');
    const ort = [zeile(customer.zip), zeile(customer.city)].filter(Boolean).join(' ');
    if (strasse) zeilen.push(strasse);
    if (ort) zeilen.push(ort);
    const land = (zeile(customer.country) ?? 'AT').toUpperCase();
    if ((strasse || ort) && land !== 'AT') zeilen.push(options.countryName?.(land) ?? land);
  }
  const uid = privat ? null : zeile(customer.vatId);
  if (uid) zeilen.push(`UID: ${uid}`);
  return zeilen;
}

/** Was fuer eine vollstaendige Rechnung noch fehlt. Immer nur ein Hinweis, nie eine Sperre. */
export type ReceiptCustomerHint = 'ask_customer' | 'address_missing' | 'vat_id_missing';

/** Hinweis -> Satz in [MESSAGES]. */
export const RECEIPT_CUSTOMER_HINT_MESSAGES = Object.freeze({
  ask_customer: 'customer.hint_ask',
  address_missing: 'customer.hint_address_missing',
  vat_id_missing: 'customer.hint_vat_id_missing',
} as const satisfies Record<ReceiptCustomerHint, MessageKey>);

/**
 * Der Hinweis ueber 400 €: kein Kunde am Beleg, Anschrift unvollstaendig oder
 * (Firma, ueber 10.000 €) UID fehlt. `null`, wenn nichts zu sagen ist.
 */
export function receiptCustomerHint(options: ReceiptCustomerOptions & { customer: Readonly<AmBeleg> | null }): ReceiptCustomerHint | null {
  const { customer, print, amountCents } = options;
  if (!(amountCents > OHNE_EMPFAENGER_BIS_CENTS)) return null;
  if (!customer || print !== true) return 'ask_customer';
  if (!zeile(customer.street) || !zeile(customer.zip) || !zeile(customer.city)) return 'address_missing';
  if (customer.type !== 'private' && amountCents > OHNE_UID_BIS_CENTS && !zeile(customer.vatId)) return 'vat_id_missing';
  return null;
}

/** Ist „Kunden an der Kasse“ eingeschaltet? Fehlt die Einstellung, gilt nein. */
export function posCustomersEnabled(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): boolean {
  return !!business && business.customers === true;
}
