import { isInvoicePaymentItem, type ReceiptItem } from '../models/receipt-item.js';
import type { InvoicePaymentRef } from '../models/invoice-payment-ref.js';
import type { MessageKey } from './texte.js';

/**
 * Zahlung auf Rechnung in der Belegliste: der Satz, der statt des Storno-Knopfs steht. `null` heisst: kein
 * Zahlungsbeleg oder schon ein Storno-Beleg, die uebrigen Storno-Regeln gelten. Ob das Original inzwischen ganz
 * storniert ist, steht nur in der Liste (`cancellationStatus`): dann laesst die Kasse den Satz weg.
 *
 * An der Kasse wird ein Zahlungsbeleg nie storniert, sonst stuende die Rechnung weiter als bezahlt da. Wo es geht,
 * haengt an der Rechnung: aus Kasseneck im Kundenbereich, aus fremder Software (`external`) nur dort – im
 * Kundenbereich gibt es sie nicht. Als fremd gilt ein Beleg nur, wenn jede Position einen fremden Bezug hat;
 * so entscheidet auch der Server.
 *
 * Den Storno-Knopf blendet die Kasse damit aus, bevor sie eine Karte zurueckbucht: die Absage des Servers
 * (`invoice_payment_not_cancellable`) kaeme erst danach.
 */
export function invoicePaymentCancelNotice(receipt: {
  items?: readonly ReceiptItem[] | null;
  invoicePayments?: readonly InvoicePaymentRef[] | null;
  cancellationOf?: unknown;
}): MessageKey | null {
  if (receipt.cancellationOf) return null;
  const positionen = receipt.items ?? [];
  const bezuege = receipt.invoicePayments ?? [];
  if (bezuege.length === 0 && !positionen.some((p) => isInvoicePaymentItem(p))) return null;
  const nurFremde = bezuege.length > 0 && bezuege.length === positionen.length && bezuege.every((b) => b.external === true);
  return nurFremde ? 'cancellation.external_invoice_payment_not_cancellable' : 'cancellation.invoice_payment_not_cancellable';
}
