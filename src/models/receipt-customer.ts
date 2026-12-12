/**
 * Der Kunde am Beleg, wie ihn der Server beim Erstellen eingefroren hat
 * (Backend-Spec 2026-12-12-kasse-kunden): spaetere Aenderungen am Kunden
 * aendern keinen Beleg. `null`-Felder gibt es nicht, was nicht gedruckt
 * wurde, fehlt. Gedruckt wird es aus [Receipt.customerDetails]; dieses Objekt
 * ist zum Anzeigen und Zuordnen da.
 */
export interface ReceiptCustomer {
  id: string;
  /** Stand der Kunde auf dem Beleg? `false`: dann gibt es nur die Kennung. */
  printed: boolean;
  type?: 'private' | 'company' | (string & {});
  name?: string;
  street?: string;
  houseNumber?: string;
  zip?: string;
  city?: string;
  /** ISO 3166-1, zwei Buchstaben. */
  country?: string;
  vatId?: string;
}

const TEXTFELDER = ['type', 'name', 'street', 'houseNumber', 'zip', 'city', 'country', 'vatId'] as const;

/** Den Kunden lesen; ohne Kennung `undefined` (kein Kunde, unlesbar). */
export function readReceiptCustomer(roh: unknown): ReceiptCustomer | undefined {
  if (roh === null || typeof roh !== 'object' || Array.isArray(roh)) return undefined;
  const o = roh as Record<string, unknown>;
  if (typeof o['id'] !== 'string' || o['id'] === '') return undefined;
  const kunde: ReceiptCustomer = { id: o['id'], printed: o['printed'] === true };
  for (const feld of TEXTFELDER) {
    const w = o[feld];
    if (typeof w === 'string' && w !== '') kunde[feld] = w;
  }
  return kunde;
}
