import { VatRate } from '../enums/index.js';
import { readVatRateByRate, requireVatRateByRate } from './enum-payload.js';

/**
 * Belegposition — Zwilling von `KasseneckItem` in
 * kasseneck_api/lib/models/kasseneck_item.dart.
 *
 * `priceCents` ist der Einzelpreis in **Cent** (exakte Integer-Arithmetik,
 * keine Gleitkomma-Rundungsfehler). Eine Euro-Variante gibt es hier bewusst
 * nicht — anders als beim Gutschein oder Hobex-Beleg sendet die Nutzlast
 * (v2-Format) den Preis bereits als ganze Cent.
 *
 * `vat` ist beim Lesen entweder der bekannte Steuersatz (Objekt) oder — falls
 * die Nutzlast einen Satz traegt, den dieses Paket noch nicht kennt — der
 * rohe `rate`-Wert als Zahl (siehe [readVatRateByRate]). Ein Aufrufer erkennt
 * den unbekannten Fall am `typeof`: ein Objekt ist bekannt, eine Zahl nicht.
 *
 * `quantity` ist beim **Schreiben** eine ganze Menge; TypeScript kennt keinen
 * Ganzzahltyp, deshalb prueft der Schreibpfad sie zur Laufzeit (siehe
 * [receiptItemIsValid] und [toReceiptItemPayload]). Beim **Lesen** steht hier,
 * was in der Nutzlast stand — auch eine gebrochene Menge aus fremder Hand:
 * lesen tolerant, schreiben streng. `receiptItemTotalCents` liefert dann
 * folgerichtig einen gebrochenen Cent-Betrag; das ist die Wahrheit des
 * Belegs, nicht ein Fehler dieses Pakets.
 */
export interface ReceiptItem {
  name: string;
  /** Ganze Menge, > 0 zum Senden (siehe Klassenkommentar). */
  quantity: number;
  vat: VatRate | number;
  priceCents: number;
  /**
   * Trinkgeld-Position (vom Backend aus dem Parameter `tip` erzeugt, siehe
   * [ReceiptCommonOptions.tip]) oder Rabatt-Position (`verteileRabatt`).
   * Mitarbeiter-Trinkgeld ist Durchlaeufer (0 %, kein Umsatz),
   * Inhaber-Trinkgeld (`recipient.owner`) Umsatz. Rabatt-Positionen sind
   * negative Entgeltminderungen je Steuersatz; die Kennzeichnung steuert nur
   * die Bon-Darstellung (Summenzeile mit Aufteilung), nie die Beträge.
   * `voucher`/`voucher_float`: Gutschein-Position der neuen Gutscheinform,
   * setzt nur der Server (siehe [isVoucherItem], [isVoucherFloatItem]).
   * `invoice_payment`: Zahlung auf Rechnung (Zahlungsbeleg, nur vom Server; Bezug in
   * `Receipt.rechnungszahlung`), siehe [isInvoicePaymentItem].
   * `passenger_transport`: Personenbefoerderung, die einzige Art mit Steuer eines anderen Landes ([vatCountry]).
   */
  kind?: 'tip' | 'discount' | 'voucher' | 'voucher_float' | 'deposit' | 'deposit_return' | 'invoice_payment' | 'passenger_transport';
  /** Empfaenger der Trinkgeld-Position; `null` = nicht zugeordnet. */
  recipient?: TipRecipient | null;
  /** Zahlart der Trinkgeld-Position (kann von der des Belegs abweichen). */
  paymentMethod?: string;
  /**
   * Artikel-Verweis (Artikelstamm) — Grundlage der Erloesgruppen-Zuordnung
   * im Bericht. Optional; Handeingaben haben keinen.
   */
  articleId?: string;
  /**
   * Zusatz-Kacheln (0.37.0): Index der Hauptposition im selben Beleg; nur an
   * Zusatzpositionen. Intern (Draht `/api`, Firestore) `zusatzZu`.
   */
  addOnOf?: number;
  /**
   * Pfand & Leergut (0.39.0): Pfandart (Kennung aus den Kassen-Einstellungen); nur an `deposit`- und
   * `deposit_return`-Zeilen. Intern (Draht `/api`, Firestore) `pfandartId`.
   */
  depositTypeId?: string;
  /** Index der Warenposition im selben Beleg, zu der die Pfandzeile gehoert (nur `deposit`); intern `pfandZu`. */
  depositFor?: number;
  /** Art der Pfandart zum Belegzeitpunkt; intern `pfandArt` (`einweg` | `mehrweg`). */
  depositKind?: 'single_use' | 'reusable';
  /** Pfand je Stueck in Cent; intern `jeStueck`. */
  perUnit?: number;
  /** Strichcode des Gebindes (GTIN), falls bekannt. */
  gtin?: string;
  /** Strichcode des Artikels (EAN), falls bekannt. */
  ean?: string;
  /** Das Gebinde wurde im Betrieb selbst befuellt; intern `eigen`. */
  ownFilling?: boolean;
  /** Gelernte Leergut-Codes der Zeile (Code -> Menge); nur an `deposit_return`. */
  codes?: Record<string, number>;
  /**
   * Land der Umsatzsteuer (0.46.0), nur an Auslandszeilen; intern `steuerLand`. `vat` ist dann der Satz dieses Landes und
   * hat mit den oesterreichischen Steuerkategorien nichts zu tun. Gesetzt nur, wenn `Receipt.foreignTax` das Land fuehrt.
   */
  vatCountry?: string;
  /** Befreiung in diesem Land (`international_transport`), nur neben [vatCountry]; intern `befreiung`. */
  vatExemption?: string;
}

/** Traegt die Position Umsatzsteuer eines anderen Landes? Die eine Erkennungsstelle im Modell. */
export function isForeignTaxItem(item: ReceiptItem): boolean {
  return typeof item.vatCountry === 'string' && item.vatCountry !== '';
}

/** Pfandzeile (Pfand zum Verkauf)? Die eine Erkennungsstelle — niemand prueft `kind` selbst. */
export function isDepositItem(item: ReceiptItem | ReceiptItemPayloadRead): boolean {
  return item != null && (item as { kind?: unknown }).kind === 'deposit';
}

/** Leergutzeile (Ruecknahme, negativer Betrag)? */
export function isDepositReturnItem(item: ReceiptItem | ReceiptItemPayloadRead): boolean {
  return item != null && (item as { kind?: unknown }).kind === 'deposit_return';
}

/**
 * Zahlung auf Rechnung (Zahlungsbeleg)? Die Position zaehlt im RKSV-Feld „Null“, ist aber kein
 * steuerfreier Umsatz: die Umsatzsteuer steht auf der Rechnung. Am Bon steht sie ohne Satzkennzeichen
 * und nicht in der Steuertabelle. Ein Beleg mit einer solchen Position besteht nur aus solchen.
 */
export function isInvoicePaymentItem(item: ReceiptItem | ReceiptItemPayloadRead): boolean {
  return item != null && (item as { kind?: unknown }).kind === 'invoice_payment';
}

/** Empfaenger einer Trinkgeld-Position (Kassen-Benutzer, Snapshot des Namens). */
export interface TipRecipient {
  registerUserId: string;
  name: string;
  /** true: Inhaber — das Trinkgeld ist Umsatz mit USt. */
  owner?: boolean;
}

/** Trinkgeld-Position? Die eine Erkennungsstelle — niemand prueft `kind` selbst. */
export function isTipItem(item: ReceiptItem | ReceiptItemPayloadRead): boolean {
  return item != null && (item as { kind?: unknown }).kind === 'tip';
}

/** Rabatt-Position? Die eine Erkennungsstelle — niemand prueft `kind` selbst. */
export function isDiscountItem(item: ReceiptItem | ReceiptItemPayloadRead): boolean {
  return item != null && (item as { kind?: unknown }).kind === 'discount';
}

/**
 * Gutschein-Position (Server, neue Gutscheinform)? `voucher` ist eine
 * Einloesung oder ein Verkauf mit Umsatzsteuer-Wirkung, siehe
 * [isVoucherFloatItem] fuer den durchlaufenden Posten.
 */
export function isVoucherItem(item: ReceiptItem | ReceiptItemPayloadRead): boolean {
  return item != null && (item as { kind?: unknown }).kind === 'voucher';
}

/** Gutschein-Position als durchlaufender Posten (Mehrzweck im 0-%-Topf: Verkauf, Auszahlung)? */
export function isVoucherFloatItem(item: ReceiptItem | ReceiptItemPayloadRead): boolean {
  return item != null && (item as { kind?: unknown }).kind === 'voucher_float';
}

/**
 * Nutzlast-Form, die dieses Paket **schreibt** (v2):
 * `{ name, quantity, unitPriceCents, vatRate }`.
 */
export interface ReceiptItemPayload {
  name: string;
  quantity: number;
  unitPriceCents: number;
  vatRate: number;
  /** Trinkgeld-/Rabatt-/Gutschein-Kennzeichnung, siehe [ReceiptItem.kind]. */
  kind?: 'tip' | 'discount' | 'voucher' | 'voucher_float' | 'pfand' | 'pfand_rueckgabe' | 'invoice_payment' | 'passenger_transport';
  recipient?: TipRecipient | null;
  paymentMethod?: string;
  /** Artikel-Verweis, siehe [ReceiptItem.articleId]. */
  articleId?: string;
  /** Hauptposition eines Zusatzes, siehe [ReceiptItem.addOnOf] (interner Schluessel). */
  zusatzZu?: number;
  /** Pfandzeile, interne Schluessel (siehe [ReceiptItem.depositTypeId] und die folgenden Felder). */
  pfandartId?: string;
  pfandZu?: number;
  pfandArt?: 'einweg' | 'mehrweg';
  jeStueck?: number;
  gtin?: string;
  ean?: string;
  eigen?: boolean;
  codes?: Record<string, number>;
  /** Auslandszeile, interne Schluessel (siehe [ReceiptItem.vatCountry]). */
  steuerLand?: string;
  befreiung?: string;
}

/**
 * Nutzlast-Form, die dieses Paket **liest** — v2 und v1 nebeneinander, alles
 * optional (Zwilling von `KasseneckItem.fromJson`).
 *
 * Das ist kein Entgegenkommen, sondern der Normalfall: Das Backend bildet die
 * v2-Felder am Eingang auf v1 ab und **speichert v1** (`normalizeMoneyInputs`
 * in functions/index.js — quantity->amount, vatRate->vat,
 * unitPriceCents->priceOneCents, daraus priceOne). Ein gespeicherter Beleg
 * traegt v1 also immer, v2 nur dann, wenn der erzeugende Client sie
 * mitgesendet hat. Wer hier nur v2 liest, bekommt bei Belegen von
 * Alt-Clients `undefined` in Menge, Steuersatz und Preis — ohne Fehler, aber
 * mit `NaN` in jeder Summe und mit einem Beleg, der sich nicht mehr
 * stornieren laesst.
 */
export interface ReceiptItemPayloadRead {
  name?: string | null;
  /** Trinkgeld-Position (Backend), siehe [ReceiptItem.kind]. */
  kind?: string | null;
  recipient?: TipRecipient | null;
  paymentMethod?: string | null;
  /** v2: Menge */
  quantity?: number | null;
  /** v2: Einzelpreis in Cent */
  unitPriceCents?: number | null;
  /** v2: Steuersatz */
  vatRate?: number | null;
  /** v1: Menge */
  amount?: number | null;
  /** v1: Einzelpreis in Cent */
  priceOneCents?: number | null;
  /** v1: Einzelpreis in Euro */
  priceOne?: number | null;
  /** v1: Steuersatz */
  vat?: number | null;
  /** Artikel-Verweis, siehe [ReceiptItem.articleId]. */
  articleId?: string | null;
  /** Hauptposition eines Zusatzes, siehe [ReceiptItem.addOnOf] (interner Schluessel). */
  zusatzZu?: number | null;
  /** Pfandzeile, interne Schluessel (siehe [ReceiptItem.depositTypeId]). */
  pfandartId?: string | null;
  pfandZu?: number | null;
  pfandArt?: string | null;
  jeStueck?: number | null;
  gtin?: string | null;
  ean?: string | null;
  eigen?: boolean | null;
  codes?: Record<string, number> | null;
  /** Auslandszeile, interne Schluessel; zaehlt nur mit dem Block am Beleg (siehe [ReceiptItem.vatCountry]). */
  steuerLand?: string | null;
  befreiung?: string | null;
}

export function toReceiptItemPayload(item: ReceiptItem): ReceiptItemPayload {
  // Schreibpfad bleibt streng: ein unaufgeloester (unbekannter) Steuersatz
  // darf nicht unbesehen wieder hinausgehen.
  // Der Satz eines anderen Landes ist keiner der oesterreichischen und geht als Zahl hinaus.
  const vat = typeof item.vat === 'number' ? (isForeignTaxItem(item) ? { rate: item.vat } : requireVatRateByRate(item.vat)) : item.vat;
  pruefeMenge(item.quantity);
  const nutzlast: ReceiptItemPayload = {
    name: item.name,
    quantity: item.quantity,
    unitPriceCents: item.priceCents,
    vatRate: vat.rate,
  };
  // Trinkgeld-Kennzeichnung reist mit — sonst wuerde ein Storno dieser
  // Position am Backend als Warenzeile ankommen und aus den Trinkgeld-
  // Aggregaten nicht wieder herausgerechnet.
  if (item.kind === 'tip') {
    nutzlast.kind = 'tip';
    nutzlast.recipient = item.recipient ?? null;
    if (item.paymentMethod != null) nutzlast.paymentMethod = item.paymentMethod;
  }
  // Rabatt-Kennzeichnung reist mit — sonst kaeme ein Storno dieser Position
  // am Bon wieder als gewoehnliche Warenzeile mit "1 x" an.
  if (item.kind === 'discount') nutzlast.kind = 'discount';
  // Gutschein-Positionen (vom Server) reisen mit: ein gelesener Beleg geht so
  // wieder hinaus, wie er war; ein Wunsch an den Server traegt sie nie
  // (createReceipt weist sie als voucher_invalid ab).
  if (item.kind === 'voucher' || item.kind === 'voucher_float') nutzlast.kind = item.kind;
  // Zahlung auf Rechnung (vom Server): reist mit wie die Gutschein-Positionen; ein Wunsch an den Server
  // traegt sie nie (createReceipt weist sie ausser beim Selbstaufruf ab).
  if (item.kind === 'invoice_payment') nutzlast.kind = 'invoice_payment';
  if (item.kind === 'passenger_transport') nutzlast.kind = 'passenger_transport';
  if (isForeignTaxItem(item)) {
    nutzlast.steuerLand = item.vatCountry!;
    if (item.vatExemption != null && item.vatExemption !== '') nutzlast.befreiung = item.vatExemption;
  }
  // Pfand & Leergut: Kennzeichen und Felder reisen mit, in der inneren Form.
  if (item.kind === 'deposit' || item.kind === 'deposit_return') {
    nutzlast.kind = item.kind === 'deposit' ? 'pfand' : 'pfand_rueckgabe';
    if (typeof item.depositTypeId === 'string' && item.depositTypeId !== '') nutzlast.pfandartId = item.depositTypeId;
    if (istIndex(item.depositFor)) nutzlast.pfandZu = item.depositFor;
    if (item.depositKind === 'single_use') nutzlast.pfandArt = 'einweg';
    else if (item.depositKind === 'reusable') nutzlast.pfandArt = 'mehrweg';
    if (typeof item.perUnit === 'number' && Number.isFinite(item.perUnit)) nutzlast.jeStueck = item.perUnit;
    if (typeof item.gtin === 'string' && item.gtin !== '') nutzlast.gtin = item.gtin;
    if (typeof item.ean === 'string' && item.ean !== '') nutzlast.ean = item.ean;
    if (typeof item.ownFilling === 'boolean') nutzlast.eigen = item.ownFilling;
    const codes = leergutCodes(item.codes);
    if (codes != null) nutzlast.codes = codes;
  }
  // Artikel-Verweis reist mit (Erloesgruppen im Bericht); leere Werte nicht.
  if (item.articleId != null && item.articleId !== '') nutzlast.articleId = item.articleId;
  // Zusatz-Kacheln: Verweis auf die Hauptposition nur, wenn gesetzt.
  if (istIndex(item.addOnOf)) nutzlast.zusatzZu = item.addOnOf;
  return nutzlast;
}

/**
 * Positionen fuer einen Aufruf dieses Pakets. Die Wege der 0.x-Linie (`/v1`, `/api`) kennen kein Land: der Server wuerde
 * eine Auslandszeile mit dem oesterreichischen Satz gleicher Hoehe signieren. Darum geht sie gar nicht erst hinaus.
 */
export function toSendableItemPayload(item: ReceiptItem): ReceiptItemPayload {
  if (isForeignTaxItem(item)) throw new Error(`Umsatzsteuer eines anderen Landes (${item.vatCountry}) nimmt nur die Schnittstelle /v3 an`);
  return toReceiptItemPayload(item);
}

/**
 * Liest beide Nutzlast-Formen (siehe [ReceiptItemPayloadRead]). Reihenfolge
 * wie im Dart-Vorbild: v2 vor v1, Cent-Angabe vor Euro-Angabe (exakt vor
 * gerundet); die Euro-Angabe wird genau einmal auf Cent gerundet.
 *
 * Land und Befreiung einer Auslandszeile liest erst `fromReceiptPayload`: ob sie gelten, sagt nur der Beleg.
 */
export function fromReceiptItemPayload(payload: ReceiptItemPayloadRead): ReceiptItem {
  const cents = ersteZahl(payload.unitPriceCents, payload.priceOneCents);
  const euro = ersteZahl(payload.priceOne);
  const menge = ersteZahl(payload.quantity, payload.amount);
  const satz = ersteZahl(payload.vatRate, payload.vat);
  return {
    name: payload.name ?? '',
    // Die Menge kommt herein, wie sie in der Nutzlast steht — auch eine
    // gebrochene. Sie abzuschneiden (das Dart-Vorbild tut es mit `toInt()`)
    // waere hier falsch: dort erzwingt es das `int`-Modell der Sprache, hier
    // gaebe es lautlos einen anderen Betrag als den signierten. Am HTTP-API
    // haengt auch fremde Software, und das Backend prueft bei den Positionen
    // allein `unitPriceCents` auf Ganzzahligkeit — ein solcher Beleg ist also
    // ausstellbar. Er muss sich dann anzeigen und drucken lassen, wie er
    // signiert wurde. Streng ist stattdessen der Schreibpfad (siehe
    // [pruefeMenge]): aus diesem Paket geht keine gebrochene Menge hinaus.
    quantity: menge ?? 0,
    // Fehlt der Steuersatz voellig, gibt es keinen rohen Wert zum Erhalten;
    // dann gilt wie im Dart-Vorbild 0 % (das Backend prueft `vat` als Pflicht,
    // der Fall entsteht also nur bei einer kaputten Nutzlast).
    vat: satz != null ? readVatRateByRate(satz) : VatRate.vat0,
    priceCents: cents != null ? Math.round(cents) : euro != null ? Math.round(euro * 100) : 0,
    // Trinkgeld-Felder nur, wenn es wirklich eine Tip-Position ist: eine
    // Warenzeile bleibt so schlank wie bisher (Golden-Belege, deepEqual).
    ...(payload.kind === 'tip'
      ? {
          kind: 'tip' as const,
          recipient: payload.recipient ?? null,
          ...(payload.paymentMethod != null ? { paymentMethod: payload.paymentMethod } : {}),
        }
      : payload.kind === 'discount'
        ? { kind: 'discount' as const }
        : payload.kind === 'voucher' || payload.kind === 'voucher_float' || payload.kind === 'invoice_payment' || payload.kind === 'passenger_transport'
          ? { kind: payload.kind }
          : payload.kind === 'pfand' || payload.kind === 'pfand_rueckgabe'
            ? {
                kind: payload.kind === 'pfand' ? ('deposit' as const) : ('deposit_return' as const),
                ...(typeof payload.pfandartId === 'string' && payload.pfandartId !== '' ? { depositTypeId: payload.pfandartId } : {}),
                ...(istIndex(payload.pfandZu) ? { depositFor: payload.pfandZu } : {}),
                ...(payload.pfandArt === 'einweg' ? { depositKind: 'single_use' as const } : payload.pfandArt === 'mehrweg' ? { depositKind: 'reusable' as const } : {}),
                ...(typeof payload.jeStueck === 'number' && Number.isFinite(payload.jeStueck) ? { perUnit: payload.jeStueck } : {}),
                ...(typeof payload.gtin === 'string' && payload.gtin !== '' ? { gtin: payload.gtin } : {}),
                ...(typeof payload.ean === 'string' && payload.ean !== '' ? { ean: payload.ean } : {}),
                ...(typeof payload.eigen === 'boolean' ? { ownFilling: payload.eigen } : {}),
                ...(leergutCodes(payload.codes) != null ? { codes: leergutCodes(payload.codes)! } : {}),
              }
            : {}),
    // Artikel-Verweis erhalten (Storno-Spiegelung schreibt ihn wieder mit).
    ...(typeof payload.articleId === 'string' && payload.articleId !== '' ? { articleId: payload.articleId } : {}),
    // Zusatz-Kacheln: Verweis auf die Hauptposition (nur eine ganze Zahl >= 0).
    ...(istIndex(payload.zusatzZu) ? { addOnOf: payload.zusatzZu } : {}),
  };
}

/** Gelernte Codes (Code -> ganze Menge >= 1); ohne brauchbaren Eintrag `undefined`. */
function leergutCodes(wert: unknown): Record<string, number> | undefined {
  if (wert === null || typeof wert !== 'object' || Array.isArray(wert)) return undefined;
  const raus: Record<string, number> = {};
  for (const [code, menge] of Object.entries(wert as Record<string, unknown>)) {
    if (code !== '' && Number.isInteger(menge) && (menge as number) >= 1) raus[code] = menge as number;
  }
  return Object.keys(raus).length > 0 ? raus : undefined;
}

function istIndex(wert: unknown): wert is number {
  return Number.isInteger(wert) && (wert as number) >= 0;
}

/** Erster brauchbarer Zahlenwert der Reihe; `null`/`undefined`/NaN zaehlen nicht. */
function ersteZahl(...werte: Array<number | null | undefined>): number | undefined {
  for (const wert of werte) {
    if (typeof wert === 'number' && Number.isFinite(wert)) {
      return wert;
    }
  }
  return undefined;
}

/**
 * Zeilensumme in Cent. Bei einer selbst erzeugten Position ist sie exakt:
 * ganze Menge mal ganze Cent. Bei einem fremd erzeugten Beleg mit gebrochener
 * Menge ist sie folgerichtig gebrochen — das ist der signierte Betrag, und ihn
 * zu runden hiesse, einen anderen zu drucken.
 */
export function receiptItemTotalCents(item: ReceiptItem): number {
  return item.priceCents * item.quantity;
}

/**
 * Ist die Position an das Backend sendbar? Zwilling von `KasseneckItem.isValid`
 * im Flutter-Vorbild: ein Name muss da sein und die Menge positiv **und ganz**.
 * Der Preis darf negativ sein — genau das ist eine Stornoposition.
 *
 * Zur Ganzzahligkeit siehe [pruefeMenge]: im Dart-Vorbild ist `quantity` ein
 * `int`, hier traegt der Typ das nicht, also muss es die Laufzeit tun.
 */
export function receiptItemIsValid(item: ReceiptItem): boolean {
  return item.name.length > 0 && Number.isInteger(item.quantity) && item.quantity > 0;
}

/**
 * Wirft, wenn die Menge keine ganze Zahl ist.
 *
 * Der Grund ist keine Formstrenge, sondern die Belegwahrheit: Das Backend
 * prueft **nur** `unitPriceCents` auf Ganzzahligkeit (`checkItemsIsValid` in
 * functions/index.js), eine gebrochene Menge kaeme also durch und wuerde
 * mitsigniert. Der gedruckte Beleg wiese dann einen anderen Betrag aus als der
 * signierte, und ein Storno darauf traegt eine Menge, die es nie gab. Deshalb
 * faellt die Menge hier, vor dem Senden, und nicht spaeter still.
 *
 * Der Lesepfad tut das ausdruecklich **nicht** (siehe
 * [fromReceiptItemPayload]): ein fremd erzeugter Beleg muss sich anzeigen
 * lassen, wie er signiert wurde.
 *
 * `Number.isInteger` faengt Bruchteile, NaN und Unendlich in einem.
 */
function pruefeMenge(quantity: number): void {
  if (!Number.isInteger(quantity)) {
    throw new Error(`Menge: "${quantity}" ist keine ganze Zahl`);
  }
}

/**
 * Stornoposition zu dieser Position — Zwilling von `KasseneckItem.negative`:
 * gleicher Name, gleiche Menge, gleicher Steuersatz, **negierter** Einzelpreis.
 * Die Menge bleibt positiv; das Vorzeichen sitzt ausschliesslich im Preis.
 */
export function negateReceiptItem(item: ReceiptItem): ReceiptItem {
  return { ...item, priceCents: -item.priceCents };
}
