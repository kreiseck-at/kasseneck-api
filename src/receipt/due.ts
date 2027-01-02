import { ReceiptType, type ReceiptTypeKey, KeckPaymentMethod, VoucherAction, VoucherType } from '../enums/index.js';
import { steuerSchluessel, vergleicheSchluessel, verteileRabatt } from '../models/rabattgutschein.js';
import { isForeignTaxItem, type ReceiptItem } from '../models/receipt-item.js';
import type { Voucher } from '../models/voucher.js';
import type { PosExternalVouchers, PosVoucherSettings, VoucherCheck } from '../pos/gutschein.js';
import { VoucherCode } from '@kreiseck/validator';
import { toViennaWallClock } from '../vienna-time.js';
import {
  centAusEuro,
  centSumme,
  deckbareImTopf,
  istPfandZeile,
  leergutCents,
  kuSaetze,
  planeGutscheine,
  topfFuerSatz,
  trinkgeldCents,
  type Gutschein,
  type Innen,
  type VoucherDueArticle,
  type VoucherDueInfo,
  type VoucherDueType,
} from './gutschein-plan.js';

export { VOUCHER_ZERO_RATE_BUCKET_FROM, type VoucherDueArticle, type VoucherDueInfo, type VoucherDueType } from './gutschein-plan.js';

/**
 * Zahlbetrag eines Belegs in ganzen Cent: Zwilling von `createReceipt` im
 * Backend (Nachtrag §8), also `beleg-toepfe.belegToepfe(...).zaehlerDeltaCents`
 * plus `zahlungen-core.wertgutscheinFlussCents`, mit den Trinkgeld-Positionen,
 * die `tip-core.buildTipItems` aus `tip` bzw. aus `payments[].tipCents` baut.
 *
 * `createReceipt` hat keinen Probelauf. Unter `/v3` ist `payments[]` Pflicht,
 * und die Summe der Zahlungen muss genau diesen Betrag treffen; wer die
 * Zahlungen baut (Kartenterminal, Rueckgeld), rechnet ihn hier vorher aus.
 * Trifft die Summe nicht, antwortet der Server mit `payments_sum_mismatch` und
 * `expectedCents`, ohne eine Belegnummer zu verbrauchen; das Paket wiederholt
 * nie selbst.
 *
 * **Bewusst dieselbe Rechnung wie der Server, nicht die exakte.** Das Backend
 * rechnet die RKSV-Toepfe in Euro-Gleitkomma (Einzelpreis `Math.round(cents)/100`,
 * je Topf `priceOne * amount` in Positionsreihenfolge, Trinkgeld-Positionen
 * hinten angehaengt) und rundet jeden Topf genau einmal, halbe Cent weg von der
 * Null (0,5 x 29 ct = 15, im Storno -15). Darum steht hier dieselbe Arithmetik,
 * Schritt fuer Schritt.
 * Eingaben und Ergebnis sind ganze Cent; die Gleitkommazahlen leben nur
 * innerhalb dieser Rechnung. Geprueft gegen die 20 Vertragsfaelle aus
 * `fixtures/v3/zahlbetrag-faelle.json` und gegen mehr als 1000 mit dem echten
 * Backend-Code erzeugte Faelle (`fixtures/receipt-due-generated.json`).
 *
 * **Trinkgeld-Empfaenger:** Ohne `recipients` bucht der Server das Trinkgeld
 * auf den angemeldeten Kassen-Benutzer, und dessen Inhaber-Kennzeichen
 * entscheidet: Inhaber-Trinkgeld ist Umsatz (anteilig auf die Saetze der Ware,
 * mitrabattiert), Personal-Trinkgeld ein durchlaufender Posten (nie
 * rabattiert). Das weiss nur die Kasse; darum ist `tipRecipient` Pflicht,
 * sobald Trinkgeld ohne `recipients` vorkommt. Ohne angemeldeten Benutzer
 * (Geraete-Schluessel) gilt `'staff'`.
 *
 * **Gutscheine der neuen Form** (Mehrzweck, Einzweck, Leistung, Aktion,
 * Auszahlung): der Server macht daraus Positionen und Eintraege
 * (`gutschein-beleg.plane`, Zwilling in `gutschein-plan.ts`). Was er dafuer
 * aus seinen Daten liest, gibt die Kasse mit: je Einloesung/Auszahlung die
 * Pruefung aus `checkVoucher` (`voucherInfo`, ueber den Code zugeordnet), fuer
 * einen Wertgutschein-Verkauf die Gutschein-Sorten (`voucherTypes`, Art, Satz,
 * Betrag; seit 1.17.0), fuer einen Leistungsgutschein-Verkauf den Artikel
 * (`voucherArticles`, Preis und Satz) und `smallBusiness` fuer ein
 * Kleinunternehmer-Konto. Was fehlt oder was der Server abwiese, wirft
 * `invalid_voucher` mit dem erwarteten Server-Code in `voucherErrorCode`.
 * Ein Beleg nur aus Auszahlungen hat einen negativen Zahlbetrag (genau eine
 * Barzahlung ueber diesen Betrag).
 *
 * **Nicht rechenbar:** jede unbrauchbare Eingabe wirft [ReceiptDueError]
 * (`code: 'receipt_due_unavailable'`, `reason` im Einzelnen), nie still eine
 * falsche Zahl. Dann ist nichts gesendet.
 */

/** Wer das Trinkgeld ohne `recipients` bekommt (Kennzeichen des angemeldeten Kassen-Benutzers). */
export type ReceiptDueTipRecipient = 'owner' | 'staff';

/** Trinkgeld wie `tip` an `sellReceipt`: Betrag, optional mit Empfaengern samt Inhaber-Kennzeichen. */
export type ReceiptDueTip = number | { cents: number; recipients?: ReadonlyArray<{ cents: number; owner: boolean }> };

export interface ReceiptDueOptions {
  /** Trinkgeld als Parameter `tip`; nie zugleich mit `payments[].tipCents` (`tip_conflict`). */
  tip?: ReceiptDueTip;
  /**
   * Die Zahlungen, soweit sie Trinkgeld tragen (`tipCents`). Der Server bucht
   * je Zahlart genau so, als waere `tip: { cents: Summe, paymentMethod }`
   * geschickt worden. Andere Felder zaehlen hier nicht.
   */
  payments?: ReadonlyArray<{ method: KeckPaymentMethod | string; tipCents?: number }>;
  /** Pflicht, sobald Trinkgeld ohne `recipients` vorkommt (siehe Modulkommentar). */
  tipRecipient?: ReceiptDueTipRecipient;
  /**
   * Je Einloesung bzw. Auszahlung der neuen Form die Pruefung aus
   * `checkVoucher`, ueber den Code zugeordnet. Fehlt sie fuer einen Code,
   * wirft die Rechnung `invalid_voucher` mit `voucherErrorCode:
   * 'voucher_not_found'` (die Kasse hat den Code nicht geprueft).
   */
  voucherInfo?: readonly VoucherDueInfo[];
  /**
   * Gutschein-Sorten der Kasse (`getKasseSettings`, `vouchers.types`, oder
   * je Verkauf die gewaehlte): ein Wertgutschein wird nur ueber eine Sorte
   * verkauft (`typeId` am Wunsch), Art und Satz kommen aus ihr. Fehlt die
   * Sorte des Wunschs hier: `voucher_type_not_found` (wie beim Server fuer
   * eine unbekannte oder inaktive); ein anderer Fixbetrag oder eine andere
   * Art am Wunsch (die Sorte wurde umgestellt): `voucher_amount_mismatch`.
   */
  voucherTypes?: readonly VoucherDueType[];
  /**
   * Alte Gutschein-Einstellung der Kasse (bis 1.16, Block `vouchers` ohne
   * Sorten). Nur noch fuer einen Wert-Verkauf ohne `typeId`: nennt sie eine
   * Art (`valueVoucherType`), rechnet der Zahlbetrag wie bisher (eine andere
   * Art: `voucher_invalid`); ohne sie oder ohne Art – so liest sich der Block
   * jedes Servers ab Gutscheine Stufe 4b – `voucher_type_required`. Der
   * Server verkauft seitdem nur ueber eine Sorte, und `createReceipt` sendet
   * einen Wert-Verkauf ohne `typeId` nicht mehr.
   */
  voucherSettings?: PosVoucherSettings;
  /**
   * Freigabe fuer Fremdgutscheine (`getKasseSettings` `vouchers.externalVouchers`). Bei `off` rechnet ein
   * Fremdgutschein nicht (`external_voucher_not_enabled`), ein fremder Einzweck nur bei `all`
   * (`external_voucher_type_not_enabled`). Ohne Angabe gilt die aus `voucherSettings`; fehlen beide, prueft
   * nur der Server die Freigabe.
   */
  externalVouchers?: PosExternalVouchers;
  /**
   * Artikel fuer den Verkauf von Dienstleistungsgutscheinen (Preis und Satz,
   * wie im Artikelstamm). Fehlt der verkaufte Artikel hier:
   * `voucher_item_mismatch`, wie beim Server fuer einen unbekannten Artikel.
   */
  voucherArticles?: readonly VoucherDueArticle[];
  /**
   * Das Konto ist Kleinunternehmer (Konto-Fakten): Einzweck/Leistung werden zu
   * 0 % verkauft, eine Einzweck-Einloesung verteilt sich anteilig auf alle
   * Saetze des Korbs. Dasselbe gilt fuer einen befreit verkauften Gutschein
   * (`VoucherCheck.exempt`) in jedem Konto, wie der Server (`kuEingefroren || ku`).
   */
  smallBusiness?: boolean;
  /**
   * Stichtag des 0-%-Topfs fuer Mehrzweck-Verkaeufe (`YYYY-MM-DD`). Vorgabe
   * [VOUCHER_ZERO_RATE_BUCKET_FROM], wie im Backend. Nur angeben, wenn der
   * Server ihn nachweislich anders fuehrt (Test-Umgebung).
   */
  zeroRateBucketFrom?: string;
  /** Wiener Tag des Belegs (`YYYY-MM-DD`); Vorgabe: heute in Wien. */
  today?: string;
}

/** Die sechs RKSV-Toepfe in Cent, Namen wie am Beleg des Backends. */
export interface ReceiptDueBuckets {
  amountRateStandard: number;
  amountRateReduced1: number;
  amountRateReduced2: number;
  amountRateZero: number;
  amountRateSpecial: number;
  amountRatOthers: number;
}

export interface ReceiptDueBreakdown {
  /** Was die Zahlungen zusammen ergeben muessen. */
  dueCents: number;
  /** Delta des Umsatzzaehlers (Summe der Toepfe). */
  counterDeltaCents: number;
  /** Anteil der Wertgutscheine am Zahlbetrag. */
  valueVoucherFlowCents: number;
  /** Toepfe je auf Cent gerundet; `null` bei Start- und Nullbeleg. */
  bucketsCents: ReceiptDueBuckets | null;
  /**
   * `'deposit'`: der negative Zahlbetrag ist eine Leergut-Auszahlung (Beleg mit Leergut, Betrag hoechstens die
   * Leergutsumme): genau eine Barzahlung ueber den Betrag, ohne Trinkgeld und ohne `tendered`. Ware fuehrt nie zu
   * einer Auszahlung. Fehlt sonst.
   */
  payout?: 'deposit';
}

/**
 * Warum sich der Zahlbetrag nicht rechnen laesst. Fest wie ein Backend-Code;
 * dieselbe Liste im Dart-Zwilling und in `fixtures/receipt-due-errors.json`.
 */
export const RECEIPT_DUE_ERROR_REASONS = Object.freeze([
  'unknown_receipt_type',
  'tip_not_allowed',
  'invalid_item',
  'invalid_voucher',
  'invalid_tip',
  'unknown_payment_method',
  'tip_conflict',
  'tip_recipient_missing',
  'tip_without_goods',
] as const);
export type ReceiptDueErrorReason = (typeof RECEIPT_DUE_ERROR_REASONS)[number];

/**
 * Der Zahlbetrag laesst sich aus dieser Eingabe nicht rechnen, etwa
 * Trinkgeld mit Betrag ohne Ware (`reason: 'tip_without_goods'`).
 *
 * Eindeutig **nicht gesendet**: die Rechnung laeuft ganz im Paket, vor jedem
 * Aufruf. `outcome` ist darum immer `'rejected'`; nichts ist geschehen, keine
 * Belegnummer verbraucht, keine Karte belastet. Die Kasse sagt das dem
 * Kassier, bevor sie ein Terminal anspricht. Entscheiden am `code` bzw.
 * `reason`, nie an `message` (die ist fuers Protokoll).
 *
 * Bis 1.0.0-rc.4 warf die Rechnung hier einen `RangeError` ohne Code.
 */
export class ReceiptDueError extends Error {
  readonly name = 'ReceiptDueError';
  /** Stabiler Code fuer jede Ursache. */
  readonly code = 'receipt_due_unavailable' as const;
  /** Die Ursache im Einzelnen. */
  readonly reason: ReceiptDueErrorReason;
  /** Immer `'rejected'`: es ging nichts hinaus. */
  readonly outcome = 'rejected' as const;
  /**
   * Nur bei `invalid_voucher`: der Gutschein-Code, mit dem der Server
   * denselben Beleg abwiese (`voucher_rate_mismatch`, `voucher_exceeds_total`,
   * `voucher_not_found` …), fuer die Meldung an der Kasse.
   */
  readonly voucherErrorCode?: string;

  constructor(reason: ReceiptDueErrorReason, message: string, voucherErrorCode?: string) {
    super(`Zahlbetrag: ${message}`);
    this.reason = reason;
    if (voucherErrorCode !== undefined) this.voucherErrorCode = voucherErrorCode;
  }
}

export function isReceiptDueError(error: unknown): error is ReceiptDueError {
  return error instanceof ReceiptDueError;
}

type BelegArt = ReceiptType | ReceiptTypeKey | string;

const UMSATZ = new Set(['standard', 'cancellation', 'training']);
const TRINKGELD_ERLAUBT = new Set(['standard', 'training']);
const ZAHLARTEN = new Set(['cash', 'creditCard', 'online', 'uberApp', 'uberCard', 'uberCash', 'boltApp', 'boltCard', 'boltCash']);

/** Zahlbetrag in Cent, siehe Modulkommentar. */
export function receiptDueCents(items: readonly ReceiptItem[], vouchers: readonly Voucher[], receiptType: BelegArt, options: ReceiptDueOptions = {}): number {
  return receiptDueBreakdown(items, vouchers, receiptType, options).dueCents;
}

/** Wie [receiptDueCents], dazu Zaehler-Delta, Wertgutschein-Anteil und Toepfe. */
export function receiptDueBreakdown(
  items: readonly ReceiptItem[],
  vouchers: readonly Voucher[],
  receiptType: BelegArt,
  options: ReceiptDueOptions = {},
): ReceiptDueBreakdown {
  return rechne(items, vouchers, receiptType, options).ergebnis;
}

interface Rechnung {
  ergebnis: ReceiptDueBreakdown;
  /** Ware und Trinkgeld in innerer Form (ohne Gutscheinzeilen). */
  kunde: Innen[];
  /** Summe der Einloese-Minuszeilen je Topf. */
  minusJeTopf: Map<string, number>;
  /** Summe der Auszahlungen in Cent. */
  auszahlungCents: number;
}

function rechne(items: readonly ReceiptItem[], vouchers: readonly Voucher[], receiptType: BelegArt, options: ReceiptDueOptions): Rechnung {
  const art = belegArt(receiptType);
  const trinkgelder = trinkgeldAuftraege(options);
  if (trinkgelder.length > 0 && !TRINKGELD_ERLAUBT.has(art)) {
    throw new ReceiptDueError('tip_not_allowed', `Trinkgeld gibt es nur bei standard und training, nicht bei "${art}".`);
  }
  if (!UMSATZ.has(art)) {
    return { ergebnis: { dueCents: 0, counterDeltaCents: 0, valueVoucherFlowCents: 0, bucketsCents: null }, kunde: [], minusJeTopf: new Map(), auszahlungCents: 0 };
  }

  const positionen = items.map(innen);
  // index.js createReceipt: erst `tip`, dann je Zahlart aus payments[].tipCents;
  // jede Runde haengt ihre Positionen hinten an (die Basis bleibt die Ware).
  for (const auftrag of trinkgelder) positionen.push(...trinkgeldPositionen(auftrag, positionen, options.tipRecipient));

  // Danach der Gutschein-Plan (gutschein-beleg.plane): seine Positionen stehen hinter Ware und Trinkgeld.
  const plan = planeGutscheine(positionen, vouchers, art, {
    voucherInfo: options.voucherInfo,
    voucherSettings: options.voucherSettings,
    ...(options.externalVouchers !== undefined ? { externalVouchers: options.externalVouchers } : {}),
    voucherTypes: options.voucherTypes,
    voucherArticles: options.voucherArticles,
    smallBusiness: options.smallBusiness,
    zeroRateBucketFrom: options.zeroRateBucketFrom,
    today: options.today ?? wienerTag(),
  });
  if ('fehler' in plan) throw new ReceiptDueError('invalid_voucher', plan.text, plan.fehler);
  const kunde = positionen.slice();
  positionen.push(...plan.zusatz);
  // gutschein-beleg.zahlbetrag: nur Wert und Rabatt, ohne Mehrzweck-Verkaeufe im 0-%-Topf.
  const gutscheine = plan.gutscheine.filter((g) => !(g.action === VoucherAction.sell && g.imNullTopf === true));

  const t = belegToepfe(positionen, gutscheine);
  const fluss = wertgutscheinFlussCents(gutscheine, art);
  const dueCents = t.zaehlerDeltaCents + fluss;
  // Ohne Auszahlungen darf der Zahlbetrag nicht negativ werden (Einloesung hoeher als die Summe).
  // Leergut ist nie deckbar und darf als Barauszahlung hinausgehen: es zaehlt in diesen Pruefungen nicht mit.
  const leergut = leergutCents(kunde);
  const nachGutscheinen = dueCents + plan.auszahlungCents - leergut;
  if (plan.mitPlan && nachGutscheinen < 0) {
    throw new ReceiptDueError('invalid_voucher', 'die Gutscheine uebersteigen die Summe des Belegs.', 'voucher_exceeds_total');
  }
  // Ein Gutschein deckt nie das Trinkgeld (Personal wie Inhaber): der Zahlbetrag nach den Gutscheinen
  // muss die Trinkgeldzeilen tragen. Storno ausgenommen (dort gibt es keinen Plan).
  const trinkgeld = trinkgeldCents(kunde);
  if (plan.mitPlan && art !== 'cancellation' && trinkgeld > 0 && nachGutscheinen < trinkgeld) {
    throw new ReceiptDueError('invalid_voucher', 'die Gutscheine decken das Trinkgeld.', 'voucher_exceeds_total');
  }
  // pfand-core.istLeergutAuszahlung: negativer Zahlbetrag eines Verkaufs mit Leergut, hoechstens die Leergutsumme.
  const leergutAuszahlung = art !== 'cancellation' && leergut < 0 && dueCents < 0 && dueCents >= leergut;
  return {
    ergebnis: {
      dueCents,
      counterDeltaCents: t.zaehlerDeltaCents,
      valueVoucherFlowCents: fluss,
      bucketsCents: {
        amountRateStandard: centAusEuro(t.amountRateStandard),
        amountRateReduced1: centAusEuro(t.amountRateReduced1),
        amountRateReduced2: centAusEuro(t.amountRateReduced2),
        amountRateZero: centAusEuro(t.amountRateZero),
        amountRateSpecial: centAusEuro(t.amountRateSpecial),
        amountRatOthers: centAusEuro(t.amountRatOthers),
      },
      ...(leergutAuszahlung ? { payout: 'deposit' as const } : {}),
    },
    kunde,
    minusJeTopf: plan.minusJeTopf,
    auszahlungCents: plan.auszahlungCents,
  };
}

/** Schon gewaehlte Gutscheine und Optionen des Belegs, vor dem Gutschein, der vorbelegt wird. */
export interface VoucherRedeemContext {
  vouchers?: readonly Voucher[];
  options?: ReceiptDueOptions;
}

/**
 * Hoechstbetrag zum Vorbelegen einer Einloesung an der Kasse, in Cent, nie
 * negativ: der groesste Betrag, den der Server fuer diesen Gutschein annimmt.
 *
 * Obergrenze: Saldo, offener Betrag ohne Trinkgeld (ein Gutschein deckt nie
 * das Trinkgeld, Personal wie Inhaber); bei Einzweck die deckbaren Positionen im
 * Topf seines Satzes abzueglich der schon gewaehlten Einloesungen dort. Befreit
 * verkauft bzw. als Kleinunternehmer verteilt der Server anteilig auf alle
 * Saetze (`kuTeile`); dann begrenzt jeder Topf: sein Anteil plus die schon
 * gewaehlten Einloesungen dort darf seine Positionen nicht uebersteigen.
 *
 * Unter dieser Grenze wird jeder Kandidat mit genau der Rechnung von
 * [receiptDueCents] geprueft (Rundung halber Cent, groesster Rest), zuerst
 * Cent fuer Cent abwaerts (64 Schritte). Findet das nichts, sucht eine
 * Bisektion ueber [1, Grenze] und prueft danach 16 Cent aufwaerts: am Rand
 * des groessten Rests ist die Annahme nicht monoton. Leistung (wird ueber
 * Positionen eingeloest), Aktion (Rabatt rechnet der Server) und jeder nicht
 * aktive Gutschein: 0. Wirft nie [ReceiptDueError]: ist der Beleg ohne den
 * Gutschein nicht rechenbar (etwa `tip_without_goods`), ist das Ergebnis 0.
 */
export function voucherRedeemMaxCents(items: readonly ReceiptItem[], voucher: VoucherCheck, before: VoucherRedeemContext = {}): number {
  if (voucher.status !== 'active') return 0;
  if (voucher.type !== 'multi_purpose' && voucher.type !== 'single_purpose') return 0;
  const saldo = Number.isInteger(voucher.balanceCents) ? (voucher.balanceCents as number) : 0;
  const options = before.options ?? {};
  const vorher = before.vouchers ?? [];
  let r: Rechnung;
  try {
    r = rechne(items, vorher, 'standard', options);
  } catch (fehler) {
    // Nicht rechenbar (etwa Trinkgeld ohne Ware): nichts vorbelegen, die Kasse meldet es beim Zahlbetrag.
    if (fehler instanceof ReceiptDueError) return 0;
    throw fehler;
  }
  // Rundung je Topf: hoechstens ein halber Cent je Topf ueber dem offenen Betrag. Das Trinkgeld deckt nie ein Gutschein.
  let oben = Math.min(saldo, r.ergebnis.dueCents + r.auszahlungCents - trinkgeldCents(r.kunde) + 6, HOECHSTBETRAG_CENTS);
  if (voucher.type === 'single_purpose') {
    const topfBasis = (topf: string) => centSumme(deckbareImTopf(r.kunde, topf));
    if (voucher.exempt === true || options.smallBusiness === true) {
      oben = Math.min(oben, kuGrenze(r.kunde, topfBasis, r.minusJeTopf));
    } else {
      if (!Number.isInteger(voucher.vatRateBp)) return 0;
      const topf = topfFuerSatz((voucher.vatRateBp as number) / 100);
      oben = Math.min(oben, topfBasis(topf) - (r.minusJeTopf.get(topf) ?? 0));
    }
  }
  if (oben <= 0) return 0;
  const code = probeCode(vorher);
  const info = [...(options.voucherInfo ?? []), { code, check: voucher }];
  const passt = (cents: number): boolean => {
    try {
      rechne(items, [...vorher, { action: 'redeem', type: voucher.type, code, amountCents: cents }], 'standard', { ...options, voucherInfo: info });
      return true;
    } catch (fehler) {
      if (fehler instanceof ReceiptDueError) return false;
      throw fehler;
    }
  };
  return groessterBetrag(oben, passt);
}

/** Schritte der linearen Suche, bevor die Bisektion uebernimmt. */
const LINEAR_SCHRITTE = 64;
/** Cent, die nach der Bisektion aufwaerts geprueft werden (nicht monotoner Rand). */
const NACHPRUEFEN = 16;

/** Groesster Betrag in [1, oben], den `passt` annimmt; 0, wenn keiner gefunden wird. */
function groessterBetrag(oben: number, passt: (cents: number) => boolean): number {
  const untenLinear = Math.max(0, oben - LINEAR_SCHRITTE);
  for (let cents = oben; cents > untenLinear; cents--) {
    if (passt(cents)) return cents;
  }
  // Bisektion ueber [1, untenLinear]: `ja` angenommen (0 gilt als angenommen), `nein` abgewiesen.
  let ja = 0;
  let nein = untenLinear + 1;
  while (nein - ja > 1) {
    const mitte = ja + Math.floor((nein - ja) / 2);
    if (passt(mitte)) ja = mitte;
    else nein = mitte;
  }
  let bester = ja;
  for (let cents = ja + 1; cents <= Math.min(untenLinear, ja + NACHPRUEFEN); cents++) {
    if (passt(cents)) bester = cents;
  }
  return bester;
}

/**
 * Obergrenze fuer eine anteilige Einloesung (`kuTeile`): je Satz ist der Anteil
 * mindestens `floor(c * basis / summe)`, je Topf also mehr als
 * `c * basisTopf / summe - saetzeImTopf`. Mit dem freien Rest des Topfs
 * (Positionen minus schon gewaehlte Einloesungen) folgt
 * `c <= (frei + saetzeImTopf) * summe / basisTopf`.
 */
function kuGrenze(kunde: readonly Innen[], topfBasis: (topf: string) => number, minusJeTopf: Map<string, number>): number {
  const saetze = kuSaetze(kunde);
  const summe = saetze.reduce((a, x) => a + x.basis, 0);
  let grenze = summe;
  const jeTopf = new Map<string, { basis: number; anzahl: number }>();
  for (const x of saetze) {
    const topf = topfFuerSatz(x.satzBp / 100);
    const t = jeTopf.get(topf) ?? { basis: 0, anzahl: 0 };
    t.basis += x.basis;
    t.anzahl += 1;
    jeTopf.set(topf, t);
  }
  for (const [topf, t] of jeTopf) {
    const frei = topfBasis(topf) - (minusJeTopf.get(topf) ?? 0);
    grenze = Math.min(grenze, Math.floor(((frei + t.anzahl) * summe) / t.basis));
  }
  return Math.max(0, grenze);
}

const HOECHSTBETRAG_CENTS = 1_000_000;

/** Ein gueltiger Code, der unter den schon gewaehlten Gutscheinen nicht vorkommt (nur fuer die Probe-Rechnung). */
function probeCode(vorher: readonly Voucher[]): string {
  const belegt = new Set(vorher.map((v) => {
    const g = typeof v.code === 'string' ? VoucherCode.validate(v.code) : null;
    return g && g.ok ? g.normalized : null;
  }));
  for (let i = 0; ; i++) {
    const code = VoucherCode.generate(Uint8Array.from({ length: 11 }, (_, k) => (i + k * 7) & 31));
    if (!belegt.has(code)) return code;
  }
}

/** Heute in Wien als `YYYY-MM-DD`. */
function wienerTag(): string {
  const w = toViennaWallClock(new Date());
  return `${w.year}-${String(w.month).padStart(2, '0')}-${String(w.day).padStart(2, '0')}`;
}

function belegArt(wert: BelegArt): string {
  const text = typeof wert === 'object' && wert !== null ? wert.value : wert;
  if (typeof text !== 'string' || !Object.prototype.hasOwnProperty.call(ReceiptType, text)) {
    throw new ReceiptDueError('unknown_receipt_type', `unbekannter Belegtyp "${String(text)}".`);
  }
  return text;
}

/** Position in die innere Form: Einzelpreis `Math.round(cents) / 100` wie `interneForm`. */
function innen(item: ReceiptItem, i: number): Innen {
  const satz = typeof item.vat === 'number' ? item.vat : item.vat?.rate;
  if (typeof satz !== 'number' || !Number.isFinite(satz)) throw new ReceiptDueError('invalid_item', `Position ${i + 1} ohne Steuersatz.`);
  if (!Number.isSafeInteger(item.priceCents)) throw new ReceiptDueError('invalid_item', `Position ${i + 1} hat keinen ganzen Cent-Preis.`);
  if (typeof item.quantity !== 'number' || !Number.isFinite(item.quantity)) throw new ReceiptDueError('invalid_item', `Position ${i + 1} hat keine gueltige Menge.`);
  const tip = item.kind === 'tip' ? (item.recipient?.owner === true ? 'owner' : 'staff') : null;
  return {
    amount: item.quantity,
    priceOne: Math.round(item.priceCents) / 100,
    vat: satz,
    tip,
    // `kind: null` ist wie keines (der Server prueft `!it.kind`).
    ...(item.kind != null ? { kind: item.kind } : {}),
    ...(item.articleId != null ? { articleId: item.articleId } : {}),
    ...(isForeignTaxItem(item) ? { ausland: String(steuerSchluessel(item)) } : {}),
  };
}

interface Auftrag {
  empfaenger: Array<{ cents: number; owner: boolean | null }>;
}

/** Trinkgeld-Auftraege in der Reihenfolge des Servers: `tip`, dann je Zahlart die Summe der `tipCents`. */
function trinkgeldAuftraege(options: ReceiptDueOptions): Auftrag[] {
  const raus: Auftrag[] = [];
  const tipCents = (options.payments ?? []).some((z) => z != null && z.tipCents !== undefined);
  if (options.tip != null && tipCents) {
    throw new ReceiptDueError('tip_conflict', 'tip und payments[].tipCents gehen nicht zugleich (tip_conflict).');
  }
  if (options.tip != null) {
    const tip = options.tip;
    const cents = typeof tip === 'number' ? tip : tip.cents;
    pruefeCent(cents, 'Trinkgeld');
    const recipients = typeof tip === 'number' ? undefined : tip.recipients;
    if (recipients != null) {
      if (recipients.length === 0) throw new ReceiptDueError('invalid_tip', 'recipients darf nicht leer sein.');
      for (const r of recipients) {
        pruefeCent(r.cents, 'Trinkgeld-Anteil');
        if (typeof r.owner !== 'boolean') throw new ReceiptDueError('invalid_tip', 'recipients[].owner muss true oder false sein.');
      }
      if (recipients.reduce((s, r) => s + r.cents, 0) !== cents) {
        throw new ReceiptDueError('invalid_tip', 'die Anteile des Trinkgelds ergeben nicht den Betrag.');
      }
      raus.push({ empfaenger: recipients.map((r) => ({ cents: r.cents, owner: r.owner })) });
    } else {
      raus.push({ empfaenger: [{ cents, owner: null }] });
    }
  }
  // zahlungen-core.tipsJeZahlart: Summe je bekannter Zahlart, Reihenfolge des ersten Auftretens.
  const je = new Map<string, number>();
  for (const z of options.payments ?? []) {
    if (z == null || z.tipCents === undefined) continue;
    pruefeCent(z.tipCents, 'tipCents');
    const methode = typeof z.method === 'object' && z.method !== null ? z.method.value : z.method;
    if (typeof methode !== 'string' || !ZAHLARTEN.has(methode)) throw new ReceiptDueError('unknown_payment_method', `unbekannte Zahlart "${String(methode)}".`);
    je.set(methode, (je.get(methode) ?? 0) + z.tipCents);
  }
  for (const cents of je.values()) raus.push({ empfaenger: [{ cents, owner: null }] });
  return raus;
}

function pruefeCent(wert: unknown, was: string): void {
  if (typeof wert !== 'number' || !Number.isInteger(wert) || wert <= 0) {
    throw new ReceiptDueError('invalid_tip', `${was} muss eine ganze Zahl in Cent > 0 sein.`);
  }
}

/**
 * `tip-core.buildTipItems`: Personal in den Null-%-Satz, Inhaber anteilig auf die Gruppen der Ware. Das Trinkgeld des
 * Inhabers gehoert zum Entgelt der Leistung und folgt ihr auch in ein anderes Land.
 */
function trinkgeldPositionen(auftrag: Auftrag, positionen: readonly Innen[], standard: ReceiptDueTipRecipient | undefined): Innen[] {
  const basis = tipGruppen(positionen);
  const summe = basis.reduce((s, g) => s + g.basis, 0);
  if (summe <= 0) throw new ReceiptDueError('tip_without_goods', 'Trinkgeld braucht mindestens eine Position mit Betrag.');
  const raus: Innen[] = [];
  for (const e of auftrag.empfaenger) {
    let owner = e.owner;
    if (owner == null) {
      if (standard !== 'owner' && standard !== 'staff') {
        throw new ReceiptDueError('tip_recipient_missing', "tipRecipient fehlt ('owner' oder 'staff', wie der angemeldete Kassen-Benutzer).");
      }
      owner = standard === 'owner';
    }
    if (!owner) {
      raus.push({ amount: 1, priceOne: e.cents / 100, vat: 0, tip: 'staff' });
      continue;
    }
    const teile = verteileTrinkgeld(e.cents, basis);
    if (teile.length === 0) throw new ReceiptDueError('tip_without_goods', 'Inhaber-Trinkgeld braucht mindestens eine Position mit Betrag.');
    for (const { vat, cents, ausland } of teile) {
      if (cents !== 0) raus.push({ amount: 1, priceOne: cents / 100, vat, tip: 'owner', ...(ausland !== undefined ? { ausland } : {}) });
    }
  }
  return raus;
}

/** Warenwert einer Steuergruppe: ein oesterreichischer Satz oder Land, Satz und Befreiung (`ausland`). */
interface TipGruppe {
  vat: number;
  basis: number;
  ausland?: string;
}

/** `tip-core.tipGruppen`: oesterreichische Saetze, danach die Gruppen anderer Laender in fester Reihenfolge. */
function tipGruppen(positionen: readonly Innen[]): TipGruppe[] {
  const ware = positionen.filter((p) => p.tip == null);
  // `tip-core.warenCentsJeSatz`: Summe je Satz in Euro, dann einmal runden.
  const roh: Record<string, number> = {};
  for (const p of ware) if (p.ausland === undefined) roh[p.vat] = (roh[p.vat] ?? 0) + p.amount * p.priceOne;
  const inland = Object.entries(roh).map(([vat, wert]) => ({ vat: Number(vat), basis: Math.round(wert * 100) }));
  const ausland = [...auslandsgruppen(ware)].map(([gruppe, zeilen]) => ({
    vat: zeilen[0]!.vat, basis: Math.round(zeilen.reduce((s, p) => s + p.amount * p.priceOne, 0) * 100), ausland: gruppe,
  }));
  return [...inland, ...ausland];
}

/** Positionen mit Umsatzsteuer eines anderen Landes je Gruppe, in fester Reihenfolge (`beleg-ausland.trenne`). */
function auslandsgruppen(positionen: readonly Innen[]): Map<string, Innen[]> {
  const gruppen = new Map<string, Innen[]>();
  for (const p of positionen) {
    if (p.ausland !== undefined) gruppen.set(p.ausland, [...(gruppen.get(p.ausland) ?? []), p]);
  }
  return new Map([...gruppen].sort(([a], [b]) => vergleicheSchluessel(a, b)));
}

/** `tip-core.verteileAufGruppen`; gleich hohe Saetze bleiben in der Reihenfolge der Eingabe (Oesterreich zuerst). */
function verteileTrinkgeld(cents: number, gruppen: readonly TipGruppe[]): Array<TipGruppe & { cents: number }> {
  const saetze = gruppen.filter((s) => Number.isFinite(s.vat) && s.basis > 0).sort((a, b) => b.vat - a.vat);
  const basis = saetze.reduce((s, x) => s + x.basis, 0);
  if (basis <= 0) return [];
  let vergeben = 0;
  const verteilt = saetze.map((s) => {
    const exakt = (cents * s.basis) / basis;
    const anteil = Math.floor(exakt);
    vergeben += anteil;
    return { ...s, cents: anteil, frac: exakt - anteil };
  });
  const rest = cents - vergeben;
  if (rest > 0) {
    let bester = verteilt[0]!;
    for (const e of verteilt) if (e.frac > bester.frac || (e.frac === bester.frac && e.vat > bester.vat)) bester = e;
    bester.cents += rest;
  }
  return verteilt;
}

type TopfName = ReturnType<typeof topfFuerSatz>;
const FUENF = ['amountRateStandard', 'amountRateReduced1', 'amountRateReduced2', 'amountRateZero', 'amountRateSpecial'] as const;

/** `beleg-toepfe.belegToepfe`, Schritt fuer Schritt. */
function belegToepfe(positionen: readonly Innen[], gutscheine: readonly Gutschein[]): Record<TopfName, number> & { zaehlerDeltaCents: number } {
  const t: Record<TopfName, number> = { amountRateStandard: 0, amountRateReduced1: 0, amountRateReduced2: 0, amountRateZero: 0, amountRateSpecial: 0, amountRatOthers: 0 };
  // Durchlaufende Posten (beleg-toepfe.durchlaufUndRest): Personal-Trinkgeld im 0-%-Topf, Pfand und Leergut im Topf ihres
  // Satzes (Einweg hat 0 %, also Null). Sie liegen ungekuerzt im Topf, nach dem Rabatt, und zaehlen nicht in dessen Deckel.
  const durchlauf: Record<TopfName, number> = { amountRateStandard: 0, amountRateReduced1: 0, amountRateReduced2: 0, amountRateZero: 0, amountRateSpecial: 0, amountRatOthers: 0 };
  for (const p of positionen) {
    if (p.tip === 'staff') durchlauf.amountRateZero += p.amount * p.priceOne;
    else if (istPfandZeile(p)) durchlauf[topfFuerSatz(p.vat)] += p.amount * p.priceOne;
    else if (p.ausland === undefined) t[topfFuerSatz(p.vat)] += p.priceOne * p.amount;
  }
  // Umsatzsteuer anderer Laender liegt im 0-%-Topf, gleich mit welchem Satz; jede Gruppe rundet fuer sich.
  let auslandCents = [...auslandsgruppen(positionen).values()].reduce((s, zeilen) => s + centSumme(zeilen), 0);

  if (gutscheine.length > 0) {
    let rabatt = 0;
    for (const v of gutscheine) if (v.action === VoucherAction.redeem && v.type === VoucherType.promo) rabatt += v.value;
    const cents = FUENF.map((n) => centAusEuro(t[n]) + (n === 'amountRateZero' ? auslandCents : 0));
    const basis = cents.reduce((s, c) => s + c, 0);
    // Deckel auf die gerundeten Toepfe: sonst bliebe bei Bruchmengen ein Cent offen oder ginge unter null.
    const nutzbarCents = Math.min(centAusEuro(rabatt), basis);
    const anteil = verteileRabatt(cents, nutzbarCents);
    FUENF.forEach((n, i) => {
      t[n] = (cents[i]! - anteil[i]!) / 100;
    });
    auslandCents = 0; // steckt jetzt im 0-%-Topf
  }
  for (const n of [...FUENF, 'amountRatOthers'] as const) t[n] += durchlauf[n];
  if (auslandCents !== 0) t.amountRateZero = (centAusEuro(t.amountRateZero) + auslandCents) / 100;
  const zaehlerDeltaCents =
    centAusEuro(t.amountRateStandard) + centAusEuro(t.amountRateReduced1) + centAusEuro(t.amountRateReduced2) +
    centAusEuro(t.amountRateZero) + centAusEuro(t.amountRateSpecial) + centAusEuro(t.amountRatOthers);
  return { ...t, zaehlerDeltaCents };
}

/**
 * `zahlungen-core.wertgutscheinFlussCents`: Eintraege im 0-%-Topf
 * (`imNullTopf`) stehen schon als Position; eine Auszahlung ohne
 * Topf-Position mindert den Zahlbetrag.
 */
function wertgutscheinFlussCents(gutscheine: readonly Gutschein[], art: string): number {
  const vz = art === 'cancellation' ? -1 : 1;
  let cents = 0;
  for (const v of gutscheine) {
    if (v.type !== VoucherType.value || v.imNullTopf === true || !Number.isFinite(v.value)) continue;
    const c = centAusEuro(v.value);
    if (v.action === VoucherAction.sell) cents += c;
    else if (v.action === VoucherAction.redeem || v.action === VoucherAction.payout) cents -= c;
  }
  return vz * cents + 0;
}
