/**
 * Zahlung auf Rechnung (`invoicePayments` am Beleg, Backend `rechnungszahlung`):
 * Ein Zahlungsbeleg nimmt in der Kasse Geld fuer eine oder mehrere Rechnungen
 * entgegen (bar oder mit Karte vor Ort) bzw. gibt es zu einer Gutschrift
 * zurueck. Seine Positionen tragen `kind: 'invoice_payment'` und zaehlen im
 * RKSV-Feld „Null“; die Umsatzsteuer steht auf der Rechnung, nicht am Beleg.
 *
 * Je Rechnung ein Bezug, in der Reihenfolge der Positionen (eine Zeile je
 * Rechnung). Der Bezug ist nicht signiert (wie `cancellationOf`), die
 * Rechnungsnummer steht zusaetzlich im Text der Position.
 *
 * Zu einer Rechnung aus Kasseneck legt nur der Server solche Belege an. Stammt die Rechnung aus fremder
 * Software ([external]), entsteht der Beleg mit `createReceipt` und `invoicePayments`
 * ([ExternalInvoicePaymentInput]); Kasseneck kennt dann weder Rechnung noch Zahlungseintrag, `invoiceId`,
 * `paymentId` und `paidOn` sind `null`, alles andere gilt gleich.
 */
export interface InvoicePaymentRef {
  /** Nur an einer Rechnung aus fremder Software, sonst fehlt das Feld. */
  external?: true;
  /** Kennung der Rechnung; `null` bei `external`. */
  invoiceId: string | null;
  /** Nummer der Rechnung bzw. Gutschrift aus ihrem Rechnungskreis (`2026-0042`). */
  invoiceNumber: string;
  /** Kennung des Zahlungseintrags an der Rechnung; `null` bei `external`. */
  paymentId: string | null;
  customerId: string | null;
  /** Betrag dieser Zeile in Cent; bei einer Rueckzahlung zu einer Gutschrift negativ. */
  amountCents: number;
  /** Teilzahlung: weniger als der Rechnungsbetrag. */
  partial: boolean;
  /** Zahlungstag `YYYY-MM-DD` (Wiener Tag), `null` wenn unbekannt. */
  paidOn: string | null;
  /**
   * Steuerhinweis unter der Position: `incl_vat` (die Rechnung weist Umsatzsteuer aus), `zero_percent`
   * (steuerfrei oder nicht steuerbar) oder `see_invoice` (Reverse Charge). Fehlt er, steht kein Hinweis.
   */
  taxNote?: InvoicePaymentTaxNote;
}

/** Werte von [InvoicePaymentRef.taxNote] (gespeichert `inkl_ust` | `null_prozent` | `siehe_rechnung`). */
export type InvoicePaymentTaxNote = 'incl_vat' | 'zero_percent' | 'see_invoice';

/**
 * Zahlung auf eine Rechnung aus fremder Software, Eingabe von `createReceipt` (`invoicePayments`, Server 2026-12).
 * Eine Rechnung, die in Kasseneck ausgestellt ist, lehnt der Server ab (`invoice_issued_in_kasseneck`): ihre Zahlung
 * gehoert an die Rechnung.
 */
export interface ExternalInvoicePaymentInput {
  /** Rechnungsnummer, wie sie auf der Rechnung steht: 1 bis 50 Zeichen, eine Zeile. */
  invoiceNumber: string;
  /** Auf diese Rechnung bezahlt, ganze Cent ab 1. Geld zurueck geht ueber `cancelReceipt`. */
  amountCents: number;
  /** `true`: am Bon steht „Teilzahlung auf Rechnung …“ statt „Zahlung auf Rechnung …“. */
  partial?: boolean;
  /** Was die Rechnung zur Umsatzsteuer sagt. Pflicht: Kasseneck kennt die Rechnung nicht und nimmt nichts an. */
  taxNote: InvoicePaymentTaxNote;
}

const STEUERHINWEISE: readonly string[] = ['incl_vat', 'zero_percent', 'see_invoice'];

const istText = (w: unknown): w is string => typeof w === 'string' && w !== '';

/**
 * Liest `invoicePayments` vom Draht. Ein Eintrag ohne Rechnungs-ID, Nummer,
 * Zahlungs-ID oder ganzzahligen Betrag faellt weg (lesen tolerant, der Beleg
 * bleibt anzeigbar); bei `external: true` genuegen Nummer und Betrag, Kennungen
 * zaehlen dort nicht. Ohne brauchbaren Eintrag gibt es keinen Bezug
 * (`undefined`). Ein unbekannter oder fehlender `taxNote` ergibt keinen
 * Hinweis: ein Beleg behauptet nie eine Steuer, die er nicht kennt.
 */
export function readInvoicePaymentRefs(roh: unknown): InvoicePaymentRef[] | undefined {
  if (!Array.isArray(roh)) return undefined;
  const raus: InvoicePaymentRef[] = [];
  for (const e of roh) {
    if (e === null || typeof e !== 'object' || Array.isArray(e)) continue;
    const o = e as Record<string, unknown>;
    if (!istText(o['invoiceNumber']) || !Number.isSafeInteger(o['amountCents'])) continue;
    const external = o['external'] === true;
    const invoiceId = !external && istText(o['invoiceId']) ? o['invoiceId'] : null;
    const paymentId = !external && istText(o['paymentId']) ? o['paymentId'] : null;
    if (!external && (invoiceId === null || paymentId === null)) continue;
    const hinweis = o['taxNote'];
    raus.push({
      ...(external ? { external: true as const } : {}),
      invoiceId,
      invoiceNumber: o['invoiceNumber'],
      paymentId,
      customerId: istText(o['customerId']) ? o['customerId'] : null,
      amountCents: o['amountCents'] as number,
      partial: o['partial'] === true,
      paidOn: istText(o['paidOn']) ? o['paidOn'] : null,
      ...(typeof hinweis === 'string' && STEUERHINWEISE.includes(hinweis) ? { taxNote: hinweis as InvoicePaymentTaxNote } : {}),
    });
  }
  return raus.length > 0 ? raus : undefined;
}

/** Hoechstens so viele Rechnungen an einem Beleg, und so lang darf eine Nummer sein (wie am Server). */
const MAX_RECHNUNGEN = 20;
const MAX_NUMMER = 50;

/**
 * Prueft die Eingabe `invoicePayments` von `createReceipt` mit den Regeln des Servers und gibt die Nutzlast zurueck,
 * oder den Grund als Text. Leerraum um die Nummer faellt weg wie am Server.
 */
export function _externalInvoicePayments(roh: unknown): { payload: ExternalInvoicePaymentInput[] } | { fehler: string } {
  if (!Array.isArray(roh) || roh.length < 1 || roh.length > MAX_RECHNUNGEN) return { fehler: `invoicePayments braucht 1 bis ${MAX_RECHNUNGEN} Rechnungen.` };
  const payload: ExternalInvoicePaymentInput[] = [];
  for (const [i, e] of (roh as unknown[]).entries()) {
    const wo = `invoicePayments[${i}]`;
    if (e === null || typeof e !== 'object' || Array.isArray(e)) return { fehler: `${wo} ist kein Eintrag.` };
    const o = e as Record<string, unknown>;
    const nummer = typeof o['invoiceNumber'] === 'string' ? o['invoiceNumber'].trim() : '';
    if (nummer === '' || nummer.length > MAX_NUMMER || /[\r\n]/.test(nummer)) return { fehler: `${wo}.invoiceNumber braucht 1 bis ${MAX_NUMMER} Zeichen in einer Zeile.` };
    if (!Number.isSafeInteger(o['amountCents']) || (o['amountCents'] as number) < 1) return { fehler: `${wo}.amountCents muss ein ganzer Betrag ab 1 Cent sein.` };
    if (o['partial'] !== undefined && typeof o['partial'] !== 'boolean') return { fehler: `${wo}.partial muss true oder false sein (oder weglassen).` };
    if (typeof o['taxNote'] !== 'string' || !STEUERHINWEISE.includes(o['taxNote'])) return { fehler: `${wo}.taxNote fehlt oder ist unbekannt (incl_vat, zero_percent, see_invoice).` };
    if (payload.some((p) => p.invoiceNumber === nummer)) return { fehler: `${wo}: jede Rechnung nur einmal.` };
    payload.push({
      invoiceNumber: nummer, amountCents: o['amountCents'] as number,
      ...(o['partial'] === undefined ? {} : { partial: o['partial'] as boolean }), taxNote: o['taxNote'] as InvoicePaymentTaxNote,
    });
  }
  return { payload };
}
