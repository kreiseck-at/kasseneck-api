/**
 * Umsatzsteuer anderer Laender am Beleg (Fahrt ueber die Grenze). Je Land steht am Beleg, wie der Betrieb die Steuer dort
 * erklaert und unter welcher Nummer (innere Form `steuerAusland: { DE: { weg, nummer } }`, unter `/v3` `foreignTax`). Das
 * friert der Server beim Ausstellen ein.
 *
 * Nur dieser Block macht eine Position zur Auslandszeile, nie ihr eigenes Feld allein: die Schnittstelle nahm frueher jedes
 * Feld an der Position ungeprueft an. Ein alter Beleg mit `steuerLand` und ohne Block wurde oesterreichisch signiert und
 * bleibt es auch am Bon (Zwilling: `landDerZeile` in gemeinsam/beleg-ausland.js).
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

/** Innere Form am gespeicherten Beleg. */
export type ForeignTaxPayload = Record<string, { weg: string; nummer?: string | null }>;

const WEGE: Readonly<Record<string, ForeignTaxMethod>> = {
  registriert: 'registered', oss: 'oss', kleinunternehmer: 'small_business', befreit: 'exempt', unbekannt: 'unknown',
};

const istObjekt = (w: unknown): w is Record<string, unknown> => w !== null && typeof w === 'object' && !Array.isArray(w);

/** Liest `steuerAusland`, nach Land sortiert. Ohne brauchbaren Eintrag `undefined`, ein unbekannter Weg wird `unknown`. */
export function readForeignTax(roh: unknown): ForeignTax[] | undefined {
  if (!istObjekt(roh)) return undefined;
  const raus: ForeignTax[] = [];
  for (const country of Object.keys(roh).sort()) {
    const eintrag = roh[country];
    if (!/^[A-Z]{2}$/.test(country) || country === 'AT' || !istObjekt(eintrag)) continue;
    const weg = eintrag['weg'];
    const nummer = eintrag['nummer'];
    raus.push({
      country,
      method: (typeof weg === 'string' && Object.hasOwn(WEGE, weg) ? WEGE[weg] : undefined) ?? 'unknown',
      ...(typeof nummer === 'string' && nummer !== '' ? { number: nummer } : {}),
    });
  }
  return raus.length > 0 ? raus : undefined;
}

/** Schreibt die innere Form (Gegenstueck zu [readForeignTax]). */
export function toForeignTaxPayload(foreignTax: readonly ForeignTax[]): ForeignTaxPayload {
  return Object.fromEntries(foreignTax.map(({ country, method, number }) => [country, {
    weg: Object.keys(WEGE).find((weg) => WEGE[weg] === method) ?? 'unbekannt',
    ...(number != null && number !== '' ? { nummer: number } : {}),
  }]));
}
