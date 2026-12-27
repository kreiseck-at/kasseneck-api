import { labelText, messageText, type LabelKey } from '../pos/texte.js';
import { PLATFORM_ORDER_NAMES, type KitchenSlip, type KitchenSlipItem, type PlatformOrderFulfillment } from '../pos/bestellungen.js';
import { CURRENT_LAYOUT_RULESET, type LayoutLine, type ReceiptLayout } from './layout.js';
import { paar, papier, regel, text, zeit, type ShiftReceiptLayoutOptions } from './shift-sheet.js';

/**
 * Kuechenbon einer Bestellung der Lieferplattformen (`slip` aus `claimPlatformOrderSlip`): Nummer gross, Gerichte mit
 * Zusaetzen, jede Notiz fett und nie gekuerzt (Allergien). Kein Preis, kein Gast.
 */

const WER: Readonly<Record<Exclude<PlatformOrderFulfillment, 'unknown'>, LabelKey>> = {
  delivery_by_merchant: 'orders.we_deliver',
  delivery_by_courier: 'orders.courier',
  pickup: 'orders.pickup',
  dine_in: 'orders.dine_in',
};
const eigen = <T>(o: Readonly<Record<string, T>>, k: string): T | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/** `HH:mm`, an einem anderen Wiener Tag als `tag` mit Datum davor (`25.12. 12:00`). */
function uhr(iso: string | null, tag: string | null): string | null {
  const t = zeit(iso);
  if (t === null) return null;
  return tag !== null && t.slice(0, 10) !== tag ? `${t.slice(0, 6)} ${t.slice(11)}` : t.slice(11);
}

function gericht(p: KitchenSlipItem, tiefe: number): LayoutLine[] {
  const einzug = '    '.repeat(tiefe);
  const name = tiefe === 0 ? `${p.quantity} x ${p.name}` : `${einzug}+ ${p.quantity > 1 ? `${p.quantity} x ` : ''}${p.name}`;
  return [
    text(name, 'left', tiefe === 0),
    ...p.extras.flatMap((e) => gericht(e, tiefe + 1)),
    ...(p.notes ?? []).map((n) => text(`${einzug}    ${n}`, 'left', true)),
  ];
}

export function kitchenSlipLayout(slip: KitchenSlip, options: ShiftReceiptLayoutOptions = {}): ReceiptLayout {
  const paperSize = papier('kitchenSlipLayout', options);
  const zeilen: LayoutLine[] = [text(labelText('orders.kitchen').toUpperCase(), 'center', true)];
  if (slip.reprint) zeilen.push({ kind: 'banner', text: labelText('orders.slip_reprint').toUpperCase(), tone: 'receipt_type' });
  zeilen.push({ kind: 'space', lines: 1 });
  if (slip.number !== null) zeilen.push({ kind: 'text', text: slip.number, align: 'center', bold: true, large: true });

  const tag = zeit(slip.createdAt)?.slice(0, 10) ?? null;
  const fertig = uhr(slip.readyBy, tag);
  const bereit = fertig === null ? '' : `${labelText('orders.ready_at')} ${fertig}`;
  // Mit Datum passt die Zeit nicht mehr in die halbe Zeile: dann steht sie allein.
  const allein = bereit.length > 15;
  const eingang = uhr(slip.createdAt, tag);
  const wer = eigen(WER, slip.fulfillment);
  zeilen.push({ ...paar(eigen<string>(PLATFORM_ORDER_NAMES, slip.platform) ?? labelText('orders.platform_other'), wer === undefined ? '' : labelText(wer), 6), bold: true });
  if (eingang !== null || (bereit !== '' && !allein)) {
    zeilen.push({ ...paar(eingang === null ? '' : `${labelText('orders.slip_received')} ${eingang}`, allein ? '' : bereit, 6), bold: true });
  }
  const bestellt = uhr(slip.scheduledFor, tag);
  if (bestellt !== null) zeilen.push(text(`${labelText('orders.preorder')} ${bestellt}`, 'left', true));
  if (allein) zeilen.push(text(bereit, 'left', true));

  zeilen.push(regel(), ...slip.items.flatMap((p) => gericht(p, 0)));
  const notizen = [...(slip.kitchenNote === null ? [] : [slip.kitchenNote]), ...(slip.otherNotes ?? [])];
  if (notizen.length > 0) zeilen.push(regel(), ...notizen.map((n) => text(n, 'left', true)));
  if (slip.otherNotes === null) zeilen.push(regel(), text(messageText('orders.notes_deleted'), 'left', true));
  // Rand unten: der Zettel haengt an der Leiste, ohne dass etwas verdeckt ist.
  zeilen.push({ kind: 'space', lines: 4 });
  return { lines: zeilen, paperSize, ruleset: CURRENT_LAYOUT_RULESET };
}
