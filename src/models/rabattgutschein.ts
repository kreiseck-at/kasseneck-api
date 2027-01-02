import { VatRate, VoucherAction, VoucherType } from '../enums/index.js';
import { type ReceiptItem, isDepositItem, isDepositReturnItem, isForeignTaxItem, isInvoicePaymentItem, isTipItem, receiptItemTotalCents } from './receipt-item.js';
import type { Voucher } from './voucher.js';

/**
 * Was ein eingeloester Rabattgutschein (type `promo`) an einem Beleg wirklich mindert — dieselbe Rechnung, die der Server
 * signiert (gemeinsam/beleg-toepfe.js, rabatt-verteilung.js). Zwischensumme, Gesamt und Steuertabelle am Bon kommen alle
 * aus dieser einen Stelle, sonst zeigt der Bon andere Zahlen als der QR-Code.
 */

/** Darstellung, nicht Bruchteil: 2.175 * 100 ist in Gleitkomma 217.49999999999997 und zaehlt als halber Cent. */
const CENT_TOLERANZ = 1e-6;

/** Auf ganze Cent, halbe Cent weg von der Null (Server `geld.centAusEuro`, `dezimal`). Ganze Cent bleiben, nie -0. */
export function ganzeCent(cents: number): number {
  const gerundet = Math.round(Math.abs(cents) + CENT_TOLERANZ);
  return cents < 0 && gerundet !== 0 ? -gerundet : gerundet;
}

export function satzVon(item: ReceiptItem): number {
  return typeof item.vat === 'number' ? item.vat : item.vat.rate;
}

/**
 * Gruppe der Steuertabelle: im Inland der Satz, bei einer Auslandszeile Land, Satz in Basispunkten und Befreiung
 * (`DE_1900`, `IT_0_international_transport`). Jede Gruppe rundet fuer sich. Signiert liegen alle Auslandsgruppen im
 * Feld „Null“, zusammen mit der oesterreichischen Ware zu 0 %.
 */
export type SteuerSchluessel = number | string;

export function steuerSchluessel(item: ReceiptItem): SteuerSchluessel {
  if (!isForeignTaxItem(item)) return satzVon(item);
  return [item.vatCountry, Math.round(satzVon(item) * 100), ...(item.vatExemption ? [item.vatExemption] : [])].join('_');
}

/**
 * Zaehlt die Position zum Entgelt, das ein Rabattgutschein mindert? Nicht: Trinkgeld fuer Mitarbeiter (durchlaufender
 * Posten; das des Inhabers ist Umsatz), Pfand und Leergut, Zahlungen auf Rechnungen.
 */
export function istRabattfaehig(item: ReceiptItem): boolean {
  if (isTipItem(item)) return item.recipient?.owner === true;
  return !isDepositItem(item) && !isDepositReturnItem(item) && !isInvoicePaymentItem(item);
}

function gerundetJeSatz(items: readonly ReceiptItem[]): Map<SteuerSchluessel, number> {
  const roh = new Map<SteuerSchluessel, number>();
  for (const item of items) roh.set(steuerSchluessel(item), (roh.get(steuerSchluessel(item)) ?? 0) + receiptItemTotalCents(item));
  return new Map([...roh].map(([satz, cents]) => [satz, ganzeCent(cents)]));
}

/**
 * Summe je Steuergruppe ([steuerSchluessel]) in ganzen Cent, vor dem Abzug eines Rabattgutscheins. Traegt der Beleg Gutscheine, rundet der Server
 * das Entgelt fuer sich und legt Trinkgeld, Pfand und Rechnungszahlungen (ganze Cent) danach dazu. Verschieden ist das nur
 * bei einem halben Cent mit umgekehrtem Vorzeichen: Ware 0,175 und Leergut -2,00 ergeben so -1,82, zusammen gerundet -1,83.
 */
export function centsJeSatz(items: readonly ReceiptItem[], vouchers: readonly Voucher[]): Map<SteuerSchluessel, number> {
  if (vouchers.length === 0) return gerundetJeSatz(items);
  const cents = gerundetJeSatz(items.filter(istRabattfaehig));
  for (const [satz, dazu] of gerundetJeSatz(items.filter((item) => !istRabattfaehig(item)))) cents.set(satz, (cents.get(satz) ?? 0) + dazu);
  return cents;
}

/** Reihenfolge der Steuertoepfe am Server; sie entscheidet bei gleich grossen Saetzen, wer den Rest-Cent traegt. */
const TOPF_FOLGE: readonly number[] = [VatRate.vat20.rate, VatRate.vat10.rate, VatRate.vat13.rate, VatRate.vat0.rate];
const rang = (satz: number): number => (TOPF_FOLGE.includes(satz) ? TOPF_FOLGE.indexOf(satz) : TOPF_FOLGE.length);

/**
 * `rabatt-verteilung.verteileRabatt` (Server): `rabattCents` anteilig auf `betraege`, je Satz abgerundet. Den Rest traegt
 * der groesste Satz, aber nur, bis er null ist; was darueber hinausgeht, der naechstgroesste. So geht kein Satz durch den
 * Rest unter null. `betraege` in der Reihenfolge der Steuertoepfe.
 */
export function verteileRabatt(betraege: readonly number[], rabattCents: number): number[] {
  const gesamt = betraege.reduce((s, c) => s + c, 0);
  if (!(gesamt > 0) || !(rabattCents > 0)) return betraege.map(() => 0);
  const anteile = betraege.map((c) => Math.floor((rabattCents * c) / gesamt));
  let rest = rabattCents - anteile.reduce((s, c) => s + c, 0);
  for (const i of betraege.map((_, k) => k).sort((a, b) => betraege[b]! - betraege[a]!)) {
    const dazu = Math.min(rest, Math.max(0, betraege[i]! - anteile[i]!));
    anteile[i] = anteile[i]! + dazu;
    rest -= dazu;
  }
  return anteile;
}

/** [verteileRabatt] auf benannte Betraege, in der Reihenfolge der Liste. */
function verteile<K>(basis: ReadonlyArray<readonly [K, number]>, rabattCents: number): Map<K, number> {
  const anteile = verteileRabatt(basis.map(([, cents]) => cents), rabattCents);
  return new Map(basis.map(([k], i) => [k, anteile[i]!]));
}

const NULL_SATZ = VatRate.vat0.rate;

/** Feste Reihenfolge im Feld „Null“: oesterreichische Ware zu 0 %, dann Land, Satz absteigend, steuerpflichtig vor befreit. */
export function vergleicheSchluessel(a: SteuerSchluessel, b: SteuerSchluessel): number {
  if (typeof a !== 'string' || typeof b !== 'string') return Number(typeof a === 'string') - Number(typeof b === 'string');
  const [landA = '', satzA, freiA = ''] = teileVon(a);
  const [landB = '', satzB, freiB = ''] = teileVon(b);
  const text = (x: string, y: string): number => (x < y ? -1 : Number(x > y));
  return text(landA, landB) || Number(satzB) - Number(satzA) || text(freiA, freiB);
}
const teileVon = (schluessel: string): string[] => /^([^_]*)_(-?\d+)(?:_(.*))?$/.exec(schluessel)?.slice(1).map((t) => t ?? '') ?? [];

/**
 * Anteil je Steuergruppe in zwei Stufen, wie am Server: zuerst auf die signierten Felder (die Auslandsgruppen zaehlen
 * zusammen mit der Ware zu 0 %), dann der Anteil des Feldes „Null“ auf seine Gruppen. Ein Feld „Null“ unter null (Rabattzeile
 * groesser als die Ware) spiegelt dieselbe Rechnung.
 */
function verteileAufGruppen(basis: ReadonlyMap<SteuerSchluessel, number>, rabattCents: number): Map<SteuerSchluessel, number> {
  const nullGruppen = [...basis].filter(([k]) => typeof k === 'string' || k === NULL_SATZ).sort(([a], [b]) => vergleicheSchluessel(a, b));
  const felder = new Map<number, number>([...basis].filter((e): e is [number, number] => typeof e[0] === 'number'));
  if (nullGruppen.length > 0) felder.set(NULL_SATZ, nullGruppen.reduce((s, [, c]) => s + c, 0));
  const anteile = new Map<SteuerSchluessel, number>(verteile([...felder].sort(([a], [b]) => rang(a) - rang(b)), rabattCents));
  const anteilNull = anteile.get(NULL_SATZ) ?? 0;
  // Der Anteil gehoert ab hier den Gruppen: bliebe er unter 0 % stehen, traefe er ohne AT-Ware zu 0 % das Trinkgeld.
  anteile.delete(NULL_SATZ);
  const vz = anteilNull < 0 ? -1 : 1;
  for (const [k, cents] of verteile(nullGruppen.map(([k, c]) => [k, vz * c] as const), vz * anteilNull)) anteile.set(k, vz * cents || 0);
  return anteile;
}

const istEingeloesterRabatt = (v: Voucher): boolean =>
  v.zeroRateBucket !== true && v.action === VoucherAction.redeem && v.type === VoucherType.promo;

export interface Rabattwirkung {
  /** Geminderter Betrag, hoechstens die rabattfaehige Summe. */
  gesamtCents: number;
  /** Davon je Steuergruppe ([steuerSchluessel]). */
  jeSatz: ReadonlyMap<SteuerSchluessel, number>;
  /** Davon je Gutschein, in Reihenfolge der Eintraege: der letzte zaehlt nur noch mit dem, was uebrig ist. */
  jeGutschein: ReadonlyMap<Voucher, number>;
}

/** `storno`: dort steht der Gutschein nur als Bezug, den Rabatt nimmt die Position „Gutschein-Ausgleich“ zurueck. */
export function rabattwirkung(items: readonly ReceiptItem[], vouchers: readonly Voucher[], storno: boolean): Rabattwirkung {
  const jeGutschein = new Map<Voucher, number>();
  const eingeloest = storno ? [] : vouchers.filter(istEingeloesterRabatt);
  if (eingeloest.length === 0) return { gesamtCents: 0, jeSatz: new Map(), jeGutschein };
  const basis = gerundetJeSatz(items.filter(istRabattfaehig));
  let frei = Math.max(0, [...basis.values()].reduce((s, c) => s + c, 0));
  let gesamtCents = 0;
  for (const v of eingeloest) {
    const cents = Math.min(frei, Math.max(0, v.valueCents ?? 0));
    jeGutschein.set(v, cents);
    frei -= cents;
    gesamtCents += cents;
  }
  return { gesamtCents, jeSatz: verteileAufGruppen(basis, gesamtCents), jeGutschein };
}
