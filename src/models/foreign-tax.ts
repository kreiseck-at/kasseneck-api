/**
 * Umsatzsteuer anderer Laender am Beleg (Fahrt ueber die Grenze): je Land, wie der Betrieb die Steuer dort erklaert, und
 * unter welcher Nummer (`foreignTax` am Beleg). Das friert der Server beim Ausstellen ein.
 *
 * Nur dieser Block macht eine Position eines Belegs zur Auslandszeile, nie ihr eigenes Feld allein: die Schnittstelle nahm
 * frueher jedes Feld an der Position ungeprueft an. Ein alter Beleg mit `vatCountry` und ohne Block wurde oesterreichisch
 * signiert und bleibt es auch am Bon (Zwilling: `landDerZeile` in gemeinsam/beleg-ausland.js).
 */
export interface ForeignTax {
  /** ISO-Kennzeichen, zwei Grossbuchstaben (`DE`). */
  country: string;
  method: ForeignTaxMethod;
  /** Steuernummer bzw. Kennung in diesem Land, falls vorhanden. */
  number?: string;
}

/** Im Land registriert, ueber den One-Stop-Shop, dort Kleinunternehmer, nur befreite Fahrten, nicht bekannt. */
export type ForeignTaxMethod = 'registered' | 'oss' | 'small_business' | 'exempt' | 'unknown';

/**
 * Hinweise des Servers neben einem ausgestellten Beleg (`notices` an `createReceipt`), kein Fehler:
 * `customer_address_recommended` (ueber 250 € mit deutscher Umsatzsteuer und ohne Name und Anschrift: ein Firmenkunde
 * braucht eine Rechnung) und `customs_single_trip_taxation` (Fahrt durch Deutschland und die Schweiz ohne deutsche
 * Zulassung: der deutsche Zoll kann die Umsatzsteuer je Fahrt erheben).
 */
export const RECEIPT_NOTICE_CODES = Object.freeze(['customer_address_recommended', 'customs_single_trip_taxation'] as const);
export type ReceiptNoticeCode = (typeof RECEIPT_NOTICE_CODES)[number];

/** Ein Hinweis zum ausgestellten Beleg; `message` ist der deutsche Text des Servers zum Anzeigen. */
export interface ReceiptNotice {
  code: ReceiptNoticeCode | (string & {});
  message: string;
}

/** Liest `notices`; ohne brauchbaren Eintrag `undefined`, nie ein Wurf (der Beleg ist schon signiert). */
export function readReceiptNotices(roh: unknown): ReceiptNotice[] | undefined {
  if (!Array.isArray(roh)) return undefined;
  const raus = (roh as unknown[]).flatMap((e): ReceiptNotice[] => {
    const { code, message } = (e !== null && typeof e === 'object' ? e : {}) as Record<string, unknown>;
    return typeof code === 'string' && code !== '' ? [{ code, message: typeof message === 'string' ? message : '' }] : [];
  });
  return raus.length > 0 ? raus : undefined;
}

/** Ein Eintrag von `foreignTax` auf dem Draht. */
export interface ForeignTaxPayload {
  country: string;
  method: string;
  number?: string;
}

/** Wege, wie der Server sie nennt; ein anderer Wert gilt als `unknown`. */
const METHODEN: readonly string[] = ['registered', 'oss', 'small_business', 'exempt', 'unknown'] satisfies readonly ForeignTaxMethod[];

/** Weg eines Landes vom Draht, auch in der Tagessumme. */
export const leseWeg = (method: unknown): ForeignTaxMethod => (
  typeof method === 'string' && METHODEN.includes(method) ? (method as ForeignTaxMethod) : 'unknown');

/**
 * Liest `foreignTax`, nach Land sortiert. Ohne brauchbaren Eintrag `undefined`. Ein unbekannter Weg wird `unknown`, der
 * Eintrag bleibt: fiele das Land weg, zaehlte seine Position als oesterreichisch und der Bon wiche von der Signatur ab.
 */
export function readForeignTax(roh: unknown): ForeignTax[] | undefined {
  if (!Array.isArray(roh)) return undefined;
  const jeLand = new Map<string, ForeignTax>();
  for (const eintrag of roh as unknown[]) {
    if (eintrag === null || typeof eintrag !== 'object') continue;
    const { country, method, number } = eintrag as Record<string, unknown>;
    if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country) || country === 'AT' || jeLand.has(country)) continue;
    jeLand.set(country, {
      country,
      method: leseWeg(method),
      ...(typeof number === 'string' && number !== '' ? { number } : {}),
    });
  }
  return jeLand.size > 0 ? [...jeLand.values()].sort((a, b) => (a.country < b.country ? -1 : 1)) : undefined;
}

/** Schreibt die Drahtform (Gegenstueck zu [readForeignTax]). */
export function toForeignTaxPayload(foreignTax: readonly ForeignTax[]): ForeignTaxPayload[] {
  return foreignTax.map(({ country, method, number }) => ({ country, method, ...(number != null && number !== '' ? { number } : {}) }));
}
