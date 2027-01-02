# Änderungen

Was vor 0.7.0 geschah, steht in der Commit-Historie (`git log`); ab hier wird
es hier geführt. Ein Eintrag nennt die Änderung **und ihren Grund** —
nur der Grund überlebt den nächsten Umbau.

## 1.66.0 - 2027-01-02

VAT of other countries on a receipt (backend spec 2026-12-31-ust-ausland-nachbarlaender). Reason: a ride across the border is taxed in each country for the distance driven there, so one receipt can carry 10 % from Austria and 10 % from Italy. Every calculation that grouped by rate alone would have mixed the two. Additive: a receipt without `vatCountry` is sent, read, calculated and printed exactly as before. The server still has this switched off and answers `vat_country_not_supported`.

- **`ReceiptItem.vatCountry`, `vatExemption`, `kind: 'passenger_transport'`:** sent as given, with the rate of that country as a number.
- **`Receipt.foreignTax`** (`ForeignTax`: `country`, `method`, `number`): an item is foreign only when this list names its country, `isForeignTaxItem(item)` tells. A method this version does not know is read as `unknown`, so the item never turns Austrian.
- **Layout:** VAT table per country ("DE 19%", "AT 10%"), notices below the total. Tips for employees show "0%" without a country, they are no revenue anywhere. Receipts without foreign VAT keep every byte.
- **Calculations per country, rate and exemption:** `receiptDueCents`, `receiptDueBreakdown`, `distributeDiscount`, `proratedDiscountCents`, `cancellationRefund`, `refundableAmountsCents`, `remainingQuantities`. The owner's tip follows the ride into its country. `voucherRedeemMaxCents`: single-purpose and service vouchers never cover a foreign item. 628 cases calculated with the server code in `fixtures/foreign-tax-generated.json`.
- **`ReceiptWithCompany.notices`** (`RECEIPT_NOTICE_CODES`), **`daySummary.foreignRevenue`** and `foreignTax` in the rows of `listReceipts`.
- **`RECEIPT_ERROR_CODES`:** `foreign_vat_customer_liable`, `foreign_vat_kind_not_supported`, `vat_country_not_registered`, `vat_country_not_supported`, `vat_exemption_not_available`, `vat_exemption_unknown`, `vat_rate_date_not_covered`, `vat_rate_not_in_country`.
- **`createStripeLink`** rejects foreign items before sending: the server knows no country there and would use the Austrian rate of the same height.
- **Parked carts** keep `kind: 'passenger_transport'`, `vatCountry` and `vatExemption`. **`./stored`** reads the stored form of all of this.
- **Contract:** `fixtures/v3` follows the server. New `fixtures/stored/foreign-tax-cases.json`.

## 1.65.0 - 2027-01-01

Rides from a platform (backend spec 2027-01-01-fahrtplattformen). Reason: the payment methods `uberCash`, `boltCard` and so on mix two things, where the ride came from and how it was paid. Cash from a platform ride was therefore missing in the drawer, and every new platform would have needed three more payment methods. Now the platform stands beside the payment. Additive: a call without `platform` sends the same body as before.

- **`createReceipt` / `sellReceipt` with `platform`:** `uber`, `bolt` or `freenow` (`RIDE_PLATFORMS`, type `RidePlatform`), paid as usual with `payments` in cash or by card. Only on a sale or a training receipt. The package rejects an empty text only; which values and payment methods are allowed is decided by the server.
- **`Receipt.platform`:** the platform of the ride, on a cancellation that of the original. Any text is read, so a platform added later does not break an older version. Not printed on the receipt and not signed.
- **The old payment methods** `uberApp`, `uberCash`, `uberCard`, `boltApp`, `boltCash`, `boltCard` stay valid, for reading and for selling. They cannot be combined with `platform`.
- **`RECEIPT_ERROR_CODES`:** `invalid_platform`, `platform_not_allowed`, `platform_payment_method_conflict`.
- **Contract:** `fixtures/v3` follows the server. VAT of neighbouring countries brings `foreign_vat_customer_liable` and `vat_exemption_not_available` in `INVOICE_ERROR_CODES`, `einvoice_skipped` and `customs_single_trip_taxation` in `INVOICE_NOTICE_CODES`.

## 1.64.1 - 2027-01-01

Monthly and annual receipts name the period they close. Reason: the server closes a month shortly after midnight on the 1st, and the line under the title took month and year from that timestamp. The annual receipt for 2026 therefore said "Nullbeleg 2027", every monthly receipt the month after. Only this printed line was wrong; signature, data record and the check at FinanzOnline are not affected. A reprint of an existing receipt shows the right period.

- **Monthly receipt:** "Nullbeleg 11/2026" for a receipt of 1 December 2026, as in the example of the ministry (BMF FAQ on the RKSV, question 74). Up to the 24th the receipt belongs to the month before, from the 25th on to its own month.
- **Annual receipt:** "Nullbeleg 2026" and below it "zugleich Monatsbeleg 12/2026", because the annual receipt is also the monthly receipt for December. Issued in January it belongs to the year before, otherwise to its own year. "Prüfung mit BMF-App" is gone: Kasseneck sends the receipt to FinanzOnline, which checks it.
- **Replacement annual receipt:** "Nullbeleg 2026 (Ersatzbeleg)".
- **Contract:** shared cases in `fixtures/zero-receipt-period-cases.json`; of the existing goldens only `zero-annual` changes.

## 1.64.0 - 2026-12-31

The register names the right place for a payment on an invoice. Reason: such a receipt is never cancelled at the register, and the sentence shown there always pointed to the customer area. An invoice from other software (`external`, since 1.63.0) does not exist there, so nobody could follow it. Additive: every existing call, result and golden stays.

- **`invoicePaymentCancelNotice(receipt)` (`./pos`):** the message key a register shows instead of the cancel button, `null` for every other receipt and for the cancellation receipt itself. An invoice from other software only when every line has an external reference, the same rule as on the server. Shared cases in `fixtures/invoice-payment-cancel-cases.json`.
- **Sentence `cancellation.external_invoice_payment_not_cancellable`:** "Diese Zahlung gehört zu einer Rechnung aus einem anderen Programm. Bitte dort stornieren." The error code and its sentence stay as they are.

## 1.63.0 - 2026-12-31

Payment on an invoice from other software (backend spec 2026-12-31-zahlung-fremde-rechnung). Reason: a workshop or hotel issues its invoices in its own program and takes the money in cash or by card at the cash register. That needs a signed receipt but is no second revenue; so far the only way was a 0 % line of your own, which the reports count as revenue.

- **`createReceipt` / `sellReceipt` with `invoicePayments`** (`ExternalInvoicePaymentInput`: `invoiceNumber`, `amountCents`, `partial?`, `taxNote`) instead of `items`. The server writes the lines. Only through `https://api.kasseneck.at/v3`, not on the register route. The package checks the entries by the rules of the server before anything goes out; `invoice_payment_mixed` and `invalid_invoice_payment` are in the message.
- **`InvoicePaymentRef.external`**: `true` on an invoice from other software. **`invoiceId` and `paymentId` are now `string | null`** (`null` only with `external`); code that passes them on needs a check. Older versions of this package read such a receipt without the reference: number and amount are printed, the line "inkl. USt" is missing.
- **`cancelReceipt`** takes such a receipt back in full, per invoice or as an amount. New code `refund_as_voucher_invoice_payment`.
- **Contract:** `fixtures/v3` follows the server. New inventory code `too_many_clarifications`. The billing calls (recurring orders, one-off items) and the owner's taxi management are in the contract but have no call in this package.

## 1.62.0 - 2026-12-27

Orders with a clear state. Reason: on the first register with real kitchen use, "on the way" looked finished and three buttons stood side by side where only one made sense.

- **`platformOrderGroups`: new group `inDelivery`.** Orders on the way were part of `waiting`; they stay open until "delivered" is reported.
- **`platformOrderNextSteps(order)`:** of the steps the server offers only the one that comes next, so a register shows one button.
- **Labels:** `orders.tab_finished` "Erledigt", `orders.group_in_progress` "In der Küche", `orders.group_waiting` "Fertig gekocht", `orders.ready` "Essen fertig", `orders.in_delivery` "Losgefahren"; new `orders.stage_ordered`, `orders.group_on_the_way`.
- **`kitchenSlipLayout`:** four empty lines at the end, so a slip hangs on the rail without covering a line.

## 1.61.0 - 2026-12-25

Orders from delivery platforms (backend spec 2026-12-15-lieferplattformen). Reason: a kitchen that sells on Lieferando, Wolt, Uber Eats or foodora works through one tablet per platform; the register now takes these orders in one list. Additive: every existing call, result and golden stays.

- **`listPlatformOrders`, `getPlatformOrder`, `decidePlatformOrder`, `advancePlatformOrder`, `claimPlatformOrderSlip` (`./pos`, register route `/api/v3` only):** read, accept or reject, report the next step, fetch the kitchen slip exactly once. An amount the platform does not state is `null`, never 0.
- **`platformOrderGroups`, `platformOrderClock`, `platformOrderTimeProposal`, `platformOrderTimes`:** order, clock and times of the list, the same in browser register and app; shared cases in `fixtures/platform-order-cases.json`.
- **`countPlatformOrdersForDevice` (`./register`):** how many orders wait, for a register nobody is signed in to. Number and time only.
- **Outcome:** `server_error` on the three writing calls is `outcome: 'unknown'`; send again with the same `idempotencyKey`.
- **`kitchenSlipLayout(slip)`:** the kitchen slip as line model, notes bold and never shortened, no price, no address. New optional `large` on a text line (double size); no receipt uses it, receipt bytes are unchanged. Shared cases in `fixtures/kitchen-slip-cases.json`.
- **Labels and sentences** `orders.*`, `settings.order_sound`.

## 1.60.0 - 2026-12-24

Parked carts (backend spec 2026-12-24-warenkorb-parken). Reason: a customer goes back for one more thing while the next one waits, or a colleague collects the goods with a phone and pays at the main register; so far a cart lived in one device only. Additive: every existing call, result and golden behaves as before.

- **`listParkedCarts`, `parkCart`, `fetchParkedCart`, `completeParkedCart`, `discardParkedCart` (`./pos`, register route `/api/v3` only):** put a cart aside and go on with it on any device of the same cash register. `fetchParkedCart` with `park` swaps the current cart in the same step. A parked cart is not a receipt: no number, no signature.
- **`parkedCartHolder(error)`:** who has the cart open when the server answers `parked_cart_in_use`. **`parkedCartTotalCents`, `parkedCartItemCount`:** the same figures as on the server, shared cases in `fixtures/parked-cart-cases.json`.
- **`business.parkCarts`, `posParkCartsEnabled`:** the switch, off unless set. Labels and sentences `parking.*`, `settings.park_carts`.
- **Receipt e-mail:** three more codes (`own_address_only`, `email_confirmation_required`, `trial_quota_reached`) with their sentences, for accounts that are not live yet. Before, the register showed the general sentence.
- **Contract:** `fixtures/v3` follows the server. Without the right `costs` a stock loss preview no longer says whether tax applies (`taxable`, `reasonWithoutTax`, `giftLimit` are `null`).

## 1.59.0 - 2026-12-21

Smaller receipt QR (owner's decision 2026-12-21); twin of the same change in Dart. Reason: karteck has printed its receipt QR on 58 mm with 4 dots per module since October 2026 and it scans well; a larger code brings nothing on a receipt. The BMF specification sets no size, only that the code must still read under real conditions (Detailfragen RKSV, 4.2).

- **`QR_MODULE_SIZE_CAP.auto`:** 4 dots per module instead of 6, the same as `small`, on 58 and 80 mm. A receipt QR with 57 modules is about 33 mm wide with its quiet zone, before about 41 mm on 58 mm and 49 mm on 80 mm. Every print path that takes its width from this cap follows: native ESC/POS command, image, ePOS, the receipt sheet and HTML.
- **Back to the old size:** `qrModuleSize: 'medium'` prints byte for byte what the default printed before; `large` stays 8.
- **Fixtures:** all goldens with a QR are drawn anew; only the module size of the QR command, the QR image and the QR width on the sheet change. Checked receipt by receipt against a build with the old cap: 3,360 outputs differ only in the QR, 816 are unchanged, none differs elsewhere.

## 1.58.1 - 2026-12-20

Discount voucher on the receipt as signed (backend spec 2026-12-20-rabattgutschein-verteilung). Reason: the server takes staff tips, deposits and invoice payments out before it applies a discount voucher (`promo`) and caps it at what is left; the receipt calculated with the whole total. The tax table differed from the QR code, and a voucher above the value of the goods printed a wrong, sometimes negative total. What was signed was always right. Carried over from 0.44.0.

- **Receipt, `receiptSubSumCents`, `receiptSumCents`:** a discount voucher reduces goods, services and the tip of the owner, never a staff tip, a deposit or an invoice payment, and never more than that sum. 40.00 plus 5.00 staff tip with 4.00 off: 36.00 at 20 % and 5.00 at 0 % (was 36.44 and 4.56).
- **Voucher line:** shows what the voucher really takes off. 40.00 of goods with a voucher of 45.00 prints -40.00.
- **Remaining cent:** goes to the largest VAT rate only until that rate is zero, then to the next largest; `receiptDueBreakdown` follows the same rule, as the server does. No rate drops below zero because of it. The amount due never changes.
- **Fixtures:** four new golden receipts `promo-voucher-tip`, `-over-goods`, `-deposit`, `-remainder`; all existing goldens stay. One generated due case (`gen_voucher_134`) changes: it had a rate at -0.01.

## 1.58.0 - 2026-12-20

Discount on a partial cancellation (backend spec 2026-12-20-storno-rabatt). Reason: a discount is a line of its own on the receipt, so cancelling one of three items gave back its full price and left the whole discount on the rest; taken to the end, more went back than had been paid. Additive: every existing call, result and golden behaves as before.

- **`cancelReceipt`, `prorateDiscount: true`:** the server takes back the share of the discount lines that belongs to the cancelled goods. 3 x 10.00 with 6.00 off: one item returns 8.00. Discount lines in `items` do not count then. Anything but a boolean throws `KasseneckValidationError` before sending. Without the field exactly what `items` names goes back; the server now refuses (`cancellation_refund_exceeds_payment`) when that would be more than was paid for the receipt.
- **`proratedDiscountCents(receipt, items?, nowMs?)`:** the same share, per line in cents, for a register that shows the amount and refunds a card before the cancellation receipt exists. Same rule as the server, shared cases in `fixtures/cancellation-discount-cases.json`.
- **`cancellationRefund(receipt, items?, nowMs?)`:** what the cancellation pays back with `prorateDiscount: true`, per line and in total, also after refunds by amount. Vouchers are not included.
- **`refundableAmountsCents(receipt, nowMs?)`:** per line, the highest amount `items[].amountCents` can still refund; the same numbers as `remainingCents`, before the first call. A register needs it to refund a card before the cancellation receipt exists. `remainingQuantities` now follows the same rule and returns 0 for every line of a VAT rate that amounts have used up.
- **Reading:** `cancellations[].items[]` carries `discountCents` on a discount line (positive, its `quantity` is 0 while some discount is still open); the discount line on the cancellation receipt names its original in `partialRefundOf`. `./stored` reads the same field from stored receipts.
- **Texts for registers:** the catalog gains the words for a refund by amount, for the share of a discount and for a cancellation written on paper (`cancellation.scope_amount`, `cancellation.discount_share`, `cancellation.paper_*`, `manual_receipt.*`), so that every register says the same.
- **Exports:** `ManualReceipt`, `ManualReceiptReason`, `MANUAL_RECEIPT_REASONS`, `MANUAL_RECEIPT_ERROR_CODES`, `ManualReceiptErrorCode` and `isManualReceiptErrorCode` are now exported by the package root; 1.57.0 named them in this file but left them out, so a caller could not check the codes of `manualReceipt`.
- **Half cents in the amount due:** `receiptDueCents` rounds each VAT rate once and away from zero, as the server does since 2026-12-20 (backend spec 2026-12-20-beleg-rundung), so a full cancellation gives back exactly what was sold. Only fractional quantities can land on half a cent; whole quantities give the same cent as before.
- **Contract:** the vendored `/v3` export gains the five new cases; the print goldens gain their server layouts, all others stay.

## 1.57.0 - 2026-12-20

Refund of a free amount and cancellations written on paper (backend specs 2026-12-19-storno-teilbetrag and the addendum in 2026-10-30-nacherfassung-handbeleg). Reason: a business that sells a service as one line could only refund whole quantities, so giving back part of a price meant booking the sale in cents from the start; and a cancellation handwritten during an outage could not be recorded, only the sale. Additive: every existing call, result and golden behaves as before.

- **`cancelReceipt`, `items[]`:** a line takes either `quantity` or the new `amountCents` (`CancellationAmountItem`). An amount needs `idempotencyKey`, because unlike a quantity a repeated amount would go through twice. Amounts that are not whole cents from 1, an amount next to `quantity` or `returnDisposition`, and a missing key throw `KasseneckValidationError` before anything is sent.
- **Result:** `remainingCents` (what can still be refunded per line), only when an amount has been refunded on the original.
- **`cancelReceipt`, `manualReceipt`:** the paper of the cancellation, passed on as it is; the server checks it (`MANUAL_RECEIPT_ERROR_CODES`).
- **Error codes:** `CANCELLATION_ERROR_CODES` adds `invalid_refund_amount`, `amount_exceeds_remaining` and `amount_not_allowed`.
- **Reading:** `cancellations[].items[]` is now `CancellationEntryItem` with `amountCents` and `alreadyRefundedCents`; the entry carries the `idempotencyKey` it was sent with, so after an unclear outcome the original shows whether the cancellation was booked; `ReceiptItem.partialRefundOf` names the original line on the cancellation receipt and is never sent. `remainingQuantities` returns 0 for a line whose value has been refunded completely by amounts. `./stored` reads the same fields from stored receipts.
- **Webhook `receipt.cancelled`:** `cancelledItems[]` carries `amountCents` on lines of such a refund; their `quantity` is 0.
- **Contract:** the vendored `/v3` export also brings the six calls of the taxi app (`checkTaxiPin`, `openTaxiSession`, `activateTaxiSession`, `getTaxiContext`, `unpairTaxiDevice`, `reportTaxiDuty`). They are left out here on purpose: the taxi app is a Flutter app, only the Dart package calls them. The contract tests name them as the exception. The print goldens gain the six server layouts of the new cases; all others stay.

## 1.56.0 - 2026-12-17

Brand mark on 80 mm as large as on 58 mm (backend spec 2026-12-17-marke-80mm-nachtrag). Reason: the brand mark at the end of the receipt took 61 % of the print width (352 × 51 dots on 80 mm, 234 × 34 on 58 mm), while the text has the same dot size on both papers (font A, 12 × 24). Measured against the text, the mark on 80 mm was one and a half times as large as on 58 mm and looked too big. It now has the same 234 × 34 dots on both papers.

- **Raster:** `BRAND_MARK_RASTERS.mm80` carries the same width, height and bits as `mm58`; `brandMarkImage('mm80')` returns 234 × 34. The shape of the data is unchanged. `scripts/marke-raster.mjs` rasters both papers at 234 dots; the 58 mm raster came out bit-identical to before.
- **What changes:** only output on 80 mm (48 characters) with the brand mark: the ESC/POS and ePOS bytes, the receipt sheet's `brandMark` block (`width`/`height` 234/34) and its HTML. 58 mm and everything without the mark stay byte-identical.
- **Contract:** the 96 `fixtures/expected/*.sheet48.json` change only in the `brandMark` block, `fixtures/manifest.json` only in their `sheet48` checksums. In the print goldens exactly the five variants with the mark on 80 mm (`escpos.mm80.marke`, `escpos.mm80.logo`, `epos.48.logo`, `blatt.48`, `html.blatt.48`) are drawn anew in all 158 entries; the twin digest "80 mm mit Marke" is new, the other three stay. The Dart twin takes the same values.
- **Screens:** the React sheet computes the size from the sheet block and follows on its own.

## 1.55.0 - 2026-12-15

Vouchers with the API key (backend spec 2026-12-15-gutscheine-api-schluessel). Reason: a cash register of a business's own that runs with its API key could sell and redeem Kasseneck vouchers, but not read the voucher types, check a code, print a label again or refund a cancellation as a voucher; it had to know type and balance already. The server now opens these calls under `/v3`; this version gives them to the API-key facade. Additive: every existing call, result shape, golden and text behaves as before.

- **`listVoucherTypes()`** (`createKasseneckApi`, only `/v3`, no `cashregisterToken` needed): the `vouchers` block of the register settings, read with the same `posVoucherSettingsFromWire` as at the register. `types` is what can be sold now, `returnType` the type for refunds as a voucher. Nothing to sell is not an error (`typeSale: false`). Unlike the settings, a missing block or one that is not an object throws `KasseneckValidationError` (scope `response`): this call has no other purpose, and an empty result would wrongly say the business sells no vouchers.
- **`checkVoucher(code)`** and **`reprintVoucherLabel(id)`** on the facade: the same functions as in `./pos`, with the same checks (check character before sending, the code blanked in every error) and readers; only the transport differs. With the API key they go to `api.kasseneck.at/v3`, with a register user to `kasse.kasseneck.at/api/v3` as before. Both are now in `PUBLIC_CALLS` and no longer register-only.
- **Changed host for one case:** the two functions from `./pos` called with an `apiKeyAuth` transport went to `kasse.kasseneck.at/api/v3` until 1.54.0; now they go to the public base (`baseUrl`) like every other public call, and a custom `posBaseUrl` no longer applies to them. Both hosts answer the same way; a register user is not affected. The reprint reader still returns only `{ code }` (the answer also carries `voucher` and `label`; reading them would be additive).
- **Sale:** `sellReceiptWithCompany` returns `issuedVouchers` (`IssuedVoucher[]`) when the answer carries them: the plain code of each sold voucher, once, for the label. An entry without `id` or `code` is dropped and never costs the receipt; without the field in the answer the result has no such key, as before. `sellReceipt` keeps its return type. The codes never sit on the `Receipt`. Do not persist or log a `sellReceiptWithCompany` result as a whole: it now carries the plain codes.
- **Refund as a voucher:** `cancelReceipt` with `refundAs: 'voucher'` works with the API key too (server since keck#1200); only the documentation changes. `refund_as_voucher_not_available` now only means that voucher sale is switched off for the business.
- **Contract:** the vendored `/v3` export comes from backend main with keck#1200 (byte-identical to the backend's `functions/vertrag/v3`). It also brings the stored field `tagesFehlversuche` of register devices (keck#1191); the stored vocabulary follows the new hash. `PUBLIC_CALLS` 134 → 137, register-only calls 74 → 72, register calls that are also public 11 → 13.

## 1.54.0 - 2026-12-12

Texts for "Drucker findet sich" (backend spec 2026-12-11-drucker-findet-sich-design). Reason: the POS finds a receipt printer on its own, proposes it, and only keeps it after the cashier has typed the number from a check receipt; both surfaces need the same words for the proposal band, the check question and the takeover from the previous device. Additive; every existing text is unchanged. Both surfaces (no `only`).

- **Labels:** `devices.connect_printer` ("Verbinden"), `devices.suggestion_off` ("Nicht mehr fragen"), `devices.manual_setup` ("Von Hand einrichten"), `devices.no_receipt_came` ("Kein Bon gekommen"), `devices.printer_found_at` ("Drucker gefunden · {address}"), `settings.printer_suggestion` ("Drucker vorschlagen") and `printer.check_title` (headline of the check receipt).
- **Messages:** `print.check_number_question`, `print.check_number_wrong`, `print.printer_connected`, `print.printer_inherited` and `print.printer_new_address` ("Drucker gefunden · neue Adresse?", for the app).

Check receipt for connecting a printer. Reason: the POS only keeps a found printer after the cashier has typed the number from a check receipt, and the web POS and the app have to print exactly the same bytes, so the sheet lives in the package. Additive.

- **Receipt:** `printerCheckSheet(input)` returns the sheet in the line model of the receipt sheet, `printerCheckSheetBytes(input)` the ESC/POS bytes of the same lines. `PrinterCheckSheetInput`: `number` (an integer from 10 to 99; anything else throws `RangeError`), `paperSize`, `codePage`, `model` (`null` or empty leaves the line out) and `checkLine`. Order: headline (`printer.check_title`), blank line, the number centered in bold and double width and height (`doubleSizeLead`, `GS ! 0x11`), blank line, the check line `Ä Ö Ü ä ö ü ß €` in the printer's code page, model, and with `checkLine` the ruler `|---|` over the full width with its hint (`print.test_ruler_hint`), cut.
- **Code page:** `codePage` is required and has no default. It takes a `CodeTableId` or the names the registers carry, mapped explicitly: `'CP1252'` → `wpc1252` and `'CP437'` → `pc437`, as in the device setting `codePage` (`PosCodePage`) and the printer catalog; the `PosCodeTable` of the web register (from `bonZeichensatz`) by the same meaning. Anything else, `'cp437'` in lower case too, throws `RangeError` and never falls back to `wpc1252` silently. Reason: `codeTableFromSetting` only knows the lower-case names and turns `'CP437'` into `wpc1252`; a printer would then get the wrong table without any error.
- **Text on paper:** only the check line is in the printer's code page; headline, hint and model go out as ASCII with one byte per character. All three go through `escPosPrintableText(text, 'replacement')` ("Kasseneck - Drucker verbinden", "waehlen"), the model is then folded to ASCII completely (every character above `0x7E` becomes `?`, "Café" prints as "Caf?"), and only then is anything wrapped. Reason: the en dash of the headline turned into `?` in five of the six tables, and on a printer whose real table differs from the chosen one, `0x96` and `ä` came out garbled; with one byte per character, npm and Dart also wrap exactly the same lines. The screens of the register keep the catalog text.
- **Model:** control characters (`0x00` to `0x1F`, `0x7F`) become spaces before anything else; after it is made printable and ASCII, at most 64 characters are printed (64 × "ß" prints 64 × "s", not 128). Reason: the model comes from the device, and `"TM\nT20\x1bp"` would have reached the printer as a line feed and `ESC p` (drawer kick).
- **Number:** `nextPrinterCheckNumber(previous, random?)` is uniform over 10 to 99 and never the previous one; a `previous` outside 10 to 99 excludes nothing. A `random` value below 0 or from 1 on is clamped to the range; one that is not finite throws `RangeError`.
- **Contract:** `fixtures/expected/printer-check-sheet.mm80.hex` (80 mm with ruler), `printer-check-sheet.mm58.hex` (58 mm without), `printer-check-sheet.mm58-umbruch.hex` (long model, wraps), `printer-check-sheet.mm58-pc437.hex` (PC437, a model as wide as the line that grows when made printable) and `printer-check-sheet.lines.json` with all four cases (`npm run fixtures:pruefbon`); the Dart twin checks against the same files.

Contract refresh. Reason: since keck#1184 a register user without the right `sell` may not search, read or change customers, and the backend's `/v3` export lists `not_permitted` for `searchMyCustomers`, `saveMyCustomer`, `listMyCustomerNotes`, `addMyCustomerNote` and `lookupMyCustomerVatId`. The vendored `/v3` export comes from backend main with keck#1184 (byte-identical to the backend's `functions/vertrag/v3`); the stored vocabulary follows its new hash. `not_permitted` is already in `POS_ERROR_CODES`, so no code changes.

## 1.53.0 - 2026-12-12

Customers at the register (backend spec 2026-12-12-kasse-kunden). Reason: hairdressers keep short notes per customer (colour, mixture, time), and a business customer needs name, address and VAT id on the receipt once it counts as an invoice over 400 €; until now neither was possible at the register. Additive and only under `/api/v3` and `/v3`; every existing call, golden and text behaves as before.

- **`./pos`:** `searchMyCustomers`, `saveMyCustomer`, `listMyCustomerNotes`, `addMyCustomerNote`, `deleteMyCustomerNote` and `lookupMyCustomerVatId` with the models `PosCustomer`, `CustomerNote` and `CustomerVatLookup`. The register sees no bank data, e-mail or the owner's remark. Saving and adding a note take an `idempotencyKey`: after a lost answer the same key hits the same customer (with the newer input) or the same note, so bad reception never creates a second one. Checked before sending is only what is certainly wrong (missing ids, an empty or too long note, an unusable key); field errors come from the server (`posFieldErrors`, e.g. `customer.vatId`).
- **Receipt:** `sellReceipt` and `createReceipt` take `customerId` and `printCustomer` (only `standard` and `training`, not together with `customerDetails`). `Receipt.customer` (`ReceiptCustomer`) is the customer frozen at creation; fields that were not printed are absent, and receipts without a customer have no such key. `./stored` reads it from the stored receipt. New in `RECEIPT_ERROR_CODES`: `customer_not_found`, `customer_details_conflict`, `customer_not_allowed`.
- **Same lines, same hint in both registers:** `receiptCustomerLines` gives the lines the server prints, `receiptCustomerHint` says what an invoice still lacks (`ask_customer` and `address_missing` above 400 €, `vat_id_missing` for companies above 10.000 €, § 11 UStG). It is a hint, never a block. The cases are in `fixtures/customer-on-receipt-cases.json`, the lines taken from the backend fixture.
- **Setting:** `customers` in `POS_BUSINESS_OPTIONAL_FIELDS`, `posCustomersEnabled(business)` gives `false` when it is missing.
- **Codes and texts:** `POS_ERROR_CODES` gains `customers_disabled`, `customer_not_found`, `note_not_found` and `vat_lookup_limit`; the catalogue gains `customer.*` (messages and labels) for the browser register and the app.
- **Contract:** the vendored `/v3` export comes from the backend branch `feature/kasse-kunden` (byte-identical to the backend's `functions/vertrag/v3`). `POS_CALLS` 79 → 85, register-only calls 68 → 74.

## 1.52.0 - 2026-12-12

Writing off stock with a recipient, its VAT and a monthly report, through the inventory API (backend spec 2026-12-11-ware-ausbuchen-design, stage 1). Reason: shops take goods out of stock without a sale (used in the business, broken, missing, taken privately, given away, handed to staff); some of these are taxable withdrawals, and until now the API could book the loss but not say who received the goods, who booked it, what tax it causes or what a month adds up to. Kasseneck now computes the VAT and the gift limit itself; a connected app only books, shows and shares the report. Additive and only under `/v3` (`./inventory`); every existing call, golden and text behaves as before.

- **`recordStockLoss`** takes `recipient` (`StockLossRecipientInput`: `kind` `owner`/`staff`/`customer`/`other`, `registerUserId`, `customerId`, `externalSystem` with `externalId`, `name`), `performedBy` (`StockLossPerformerInput`: `externalSystem`, `externalId`, `name`, `registerUserId`) and `allowNegativeStock`, and the new reason `internal_use` (used in the business, appended to `STOCK_LOSS_REASONS`). Without `allowNegativeStock` a loss still never overdraws (`exceeds_stock`); with it the server books the rest as a missing quantity and warns `exceeded_stock` (`InventoryWarning.missingQuantity`). A gift or staff withdrawal without a recipient is booked with the warning `recipient_missing`; `recipient_link_conflict` reports a register user already linked to another external id. Checked before sending only the shape (an object with `kind`, `externalSystem` and `externalId` together, `performedBy` with both ids, `allowNegativeStock` a boolean); which kind fits which withdrawal, and whether an id belongs to the account, stays with the server (`recipient_not_allowed`, `recipient_kind_mismatch`, `recipient_id_required`, `customer_not_found`, `register_user_not_found`).
- **`previewStockLoss`** sends `recordStockLoss` with `dryRun: true` and returns `StockLossPreview`: per line the available quantity, `exceedsStock`, `taxable`, `reasonWithoutTax`, `vatRateBp` and, with the `costs` right, value, withdrawal value with its source, tax base and tax; for a gift `giftLimit` (`exceeded`, `retroMonths`, amounts with `costs`). The key is optional and nothing is written; a timeout stays `rejected`. `recordStockLoss` with `dryRun: true` is refused before sending, because the answer is a preview and not an operation (same as `receiveGoods` / `previewGoodsReceipt`).
- **`listStockLosses`** (and `iterateStockLosses`): the losses of a period (`from` and `to` required, at most `STOCK_LOSS_PERIOD_MAX_DAYS` = 366 days, checked by the server), filtered by `reason`, `withdrawalType`, `recipientKey`, newest first. `StockLoss` is the movement plus `recipientKey`, `taxable`, `reasonWithoutTax`, `vatRateBp`, `taxMonth`, `reversed` and, with `costs`, `taxBaseCents`, `taxCents`. A withdrawal before the start of the tax calculation carries `null` there, never 0.
- **`getStockLossReport`** returns the monthly report as data (`StockLossReport`: VAT return lines by box, item list, gifts per recipient against the gift limit, staff against the allowance, stock value by reason with the stocktake balance, later changes to the month, notices, checksum); **`downloadStockLossReport`** returns it as PDF or CSV (`StockLossReportFile`, bytes unchanged, the CSV starts with a BOM). Only with the `costs` right. Both have their own timeout per call (`timeoutMs`, default `STOCK_LOSS_REPORT_TIMEOUT_MS` = 130 s), because the server computes the whole month at once and may take up to 120 s; the client's general timeout does not apply.
- **`listStockMovements`:** `StockMovement` gains `reason`, `withdrawalType`, `note`, `recipient`, `performedBy`, `exceededStock`, `missingQuantity` and, with `costs`, `withdrawalValueCents` and `withdrawalValueSource`. An older server without these fields reads as `null`, `false` and `0`.
- **`inventoryStockExcesses(error)`** reads the quantities `exceeds_stock` now carries (`InventoryStockExcess`: article, location, requested, available), like `inventoryShortfalls` for `insufficient_available`.
- **Catalogs:** `STOCK_LOSS_RECIPIENT_KINDS`, `WITHDRAWAL_VALUE_SOURCES`, `STOCK_LOSS_REASONS_WITHOUT_TAX`, `STOCK_LOSS_TAX_LINE_KINDS`, `STOCK_LOSS_ACTOR_KINDS`, `STOCK_LOSS_REPORT_NOTICES`, `STOCK_LOSS_REPORT_FILE_FORMATS`, each equal to the backend catalog. `INVENTORY_ENDPOINTS` 52 → 54, `INVENTORY_ERROR_CODES` gains six codes before `code_not_found` in contract order, `INVENTORY_WARNING_CODES` gains three. Both calls join `ALL_CALLS` and `PUBLIC_CALLS` (134) as `read`.
- **File-or-data transport:** `createFileOrDataTransport` now takes `Content-Disposition: inline` as a file as well as `attachment`. Reason: the inventory API sends its report files `inline`; an envelope never carries the header, so the DEP export behaves as before.
- **Contract export:** the vendored `/v3` export is refreshed from the backend branch `feature/ware-ausbuchen` (byte-identical to the backend's `functions/vertrag/v3`); the stored vocabulary follows its new hash. Several earlier inventory cases moved because the recorded backend run books five more operations (among them an overdrawn staff withdrawal that is reversed again); the tests follow the new ids and quantities, and the real overdrawn case pins the warning `exceeded_stock`.

Printer finds itself (backend spec 2026-12-11-drucker-findet-sich, keck#1178). Reason: every pairing created a new device that started without a printer, so a business that re-paired its tablet stopped printing; and a network printer that got a new address by DHCP had to be set up again by hand. The backend now carries the printer over when a device is paired and lets the register report a printer's new address; this release brings the contract part of it. Additive; `/api` stays byte-identical, every existing golden and text is unchanged. Not in this release: the network printer search and the texts for suggesting a printer (spec 2.2–2.5), which follow with the register apps.

- **`pairRegisterDevice`** takes `installationId` (optional, a UUID v4 that the register creates once per installation and keeps across re-pairing; not a secret, sent as given, left out when missing). The server checks its form and silently ignores one that is not a UUID v4; pairing then works without that takeover. The result gains `inherited` (`PairingInherited | null`, values `PAIRING_INHERITED = ['printer', 'all']`, only under `/api/v3`): `printer` = the printer of an earlier device of the same register and kind, `all` = the same installation came back and got its device settings again (without card terminal and card provider), `null` = nothing was taken over. A missing or unreadable value reads as `null` and never fails the pairing, because the code is already used up; an unknown text comes through.
- **`reportMyPrinterAddress`** (subpath `./register`, cash-register path `/api/v3` only, device credentials like `reportMyTerminalAddress`, no register session): reports `serial`, `host` and `port` of the network printer the register found again and returns `ReportedPrinterAddress { changed, devices }`. The server writes only IP and port, never the serial, and only if a switched-on network printer with this serial (compared without spaces and case) is stored at the device; other active devices of the same register with the same printer move along. `devices` counts the reporting device too (two devices at the printer, both moved: `2`; nothing changed: `0`). Codes `printer_serial_mismatch`, `invalid_printer_address`, `too_many_changes` (at most 20 changes per device and Vienna day), plus `device_not_paired` and `server_error`; the first two join `REGISTER_ERROR_CODES`. Checked before sending is only the form, as for the terminal: credentials, `serial` and `host` not empty, `port` an integer from 1 to 65535 (so the contract case with port 70000 is refused by the package before it reaches the server). The device secret goes to the transport as a secret and never into an error. The call joins `ALL_CALLS` and `POS_CALLS` as `repeatable` (the same address again answers `changed: false`).
- **Settings:** device settings `printerModel` and `printerSerial` (printable ASCII, 0 to 64 characters, `''` resets; list `POS_DEVICE_OPTIONAL_TEXTS`) and `printerIdentitySource` (`PRINTER_IDENTITY_SOURCE = ['escpos', 'mdns']`, optional like `keepScreenOn` in `POS_DEVICE_OPTIONAL_CHOICES`, no catalog: inside and outside the same values); business setting `printerSuggestionOff` (boolean in `POS_BUSINESS_OPTIONAL_FIELDS`, `posPrinterSuggestionOff(business)` gives `false` when it is missing). All four are sent by the server only when stored, are read only in their form and are checked before sending; `./stored` reads `druckerModell`, `druckerSerie`, `druckerKennungQuelle` and `druckerVorschlagAus` like the server (twin of `kasse-settings-core.js`, backend comparison and source hash renewed).
- **Contract:** the vendored `/v3` export now comes from the backend branch `feature/ware-ausbuchen` on top of main with keck#1178 (byte-identical to the backend's `functions/vertrag/v3`). `POS_CALLS` 78 → 79, register-only calls 67 → 68.

## 1.51.0 - 2026-12-12

Texts for printers on the computer (backend spec 2026-12-11-connect-usb-drucker, Kasseneck Connect 1.6.0). Reason: cheap USB receipt printers are common in small shops; Connect 1.6.0 prints them through the print queue of Windows or macOS (`kind: "system"`), and the browser POS needs the words for the list, the address row, the status line and the errors. Browser only (`only: ['web']`); the app and every existing text are unchanged.

- **Messages:** `connect.raw_unsupported` (the Windows driver takes no receipt data, new Connect error `raw_unsupported`), `connect.system_printer_offline` with `connect.system_printer_offline_mac`, and `connect.system_printer_gone`, each the same sentence Connect itself sends.
- **Labels:** `devices.system_printer` and `devices.system_printer_usb` (addition in the list of found printers, "am PC" / "am PC · USB"), `devices.system_printers_more` and `devices.system_printers_hint` (the collapsed group of printers that do not look like receipt printers), `devices.system_printers_none` (empty list) and `devices.system_queue` (the row instead of the address); on a Mac the `_mac` variants ("am Mac", "Weitere Drucker am Mac", "… unter „Drucker & Scanner“ hinzugefügt?"). `devices.system_printers_update` asks to update Connect when it is older than 1.6.0 on Windows or macOS. `printer.usb_via_connect` goes under the old print path when it is USB.

## 1.50.0 - 2026-12-11

Department and attention line on customers (backend spec 2026-12-11-rechnung-sprache-empfaenger). Reason: invoices to larger companies often have to name a department or a person ("z. H." / "Attn."), and until now that only fitted into the name or a free-text note, where it ended up in the wrong place on the sheet and in the e-invoice. Additive and only under `/v3`; every existing call, golden and text behaves as before.

- **Customer:** `createCustomer` and `updateCustomer` take `department` and `attention` (each text up to 100 characters; a leading "z. H." or "Attn." in `attention` is dropped by the server). `null` or an empty text clears the field when updating. `Customer` always carries both (`null` without one).
- **Invoice:** every new invoice takes both from the customer, including the SEPA run and the billing basket; a credit note carries those of its invoice. `InvoiceRecipient` (the `customer` of `InvoiceDetail`) always carries `department` and `attention`, frozen at issue. The sheet prints them under the name, `attention` as "z. H. …" or "Attn. …" in the language of the invoice.
- **Contract:** `RECIPIENT_ADDITION_FIELD` equals the backend field; `Field` gains `nullable` for text, and the JSON schema writes those as `type: ['string', 'null']`, because `null` clears the field rather than meaning "missing". New error code `invalid_recipient` (with `errors` per field), appended at the end of `INVOICE_ERROR_CODES`.
- **Contract export:** the vendored `/v3` export is refreshed from the backend (byte-identical to the backend's `functions/vertrag/v3`); the stored vocabulary follows its new hash.

## 1.49.0 - 2026-12-10

Delivery addresses on customers and invoices (backend spec 2026-12-10-lieferadresse-design, keck#1164). Reason: goods often go to a building site or branch rather than to the billing address, and the invoice has to say where; until now that only fitted into a free-text note. Additive and only under `/v3`; every existing call, golden and text behaves as before.

- **Invoice:** `issueInvoice` takes `deliveryAddress` (`DeliveryAddressInput`: `name`, `street`, `houseNumber`, `zip`, `city`, `country`). Without it the server uses the customer's default; `null` means none. An address equal to the billing address is dropped by the server. `Invoice`, `InvoiceDetail` and `InvoicePreview` carry `deliveryAddress` (`DeliveryAddress`, missing subfields as `null`, or `null` without one); a credit note carries the one of its invoice.
- **Customer:** `createCustomer` and `updateCustomer` take `deliveryAddresses` (`CustomerDeliveryAddressInput[]`, at most 50, each with an optional `id` and `isDefault`, at most one default). The list replaces the stored one; `null` or `[]` clears it, leaving it out keeps it. `Customer.deliveryAddresses` is always a list (`CustomerDeliveryAddress` with `id` and `isDefault`). Reason for the whole list instead of add/remove calls: the server keeps one list per customer, and the customer area edits it the same way.
- **Contract:** `DELIVERY_ADDRESS_FIELD` and `DELIVERY_ADDRESSES_FIELD` equal the backend fields field by field; `Field` gains `nullable` for objects and lists, and the JSON schema writes those as `type: ['object', 'null']` and `['array', 'null']`, because `null` is a value of its own there, not "missing". New error code `invalid_delivery_address` (with `errors` per subfield), appended at the end of `INVOICE_ERROR_CODES`.
- **Contract export:** the vendored `/v3` export is refreshed from the backend after keck#1164 (new `inputsSha256`; byte-identical to the backend's `functions/vertrag/v3`). Invoice answers there carry `deliveryAddress: null`; the filled form is pinned by its own case.
- **Twin watch:** the recorded hash of the backend's `functions-kasse/kasse-settings-core.js` is renewed (changed by keck#1155, keep the screen on); the comparison against the backend (`stored-backend`) was green before.

## 1.48.0 - 2026-12-09

The register on a bad network (backend spec 2026-12-08-kasse-sitzung-netz). Reason: a register with a weak connection lost its session after 90 seconds without contact and threw the staff out, although nobody else had taken the seat; there was also no record of what the connection looked like on site. Additive; `/api` stays byte-identical, every existing golden and text is unchanged.

- **Resume a session:** `renewRegisterSession(transport, { resume: true })` (and `api.renewRegisterSession({ resume: true })`) sends `resume: true`. Under `/api/v3` the server then continues a session that only expired, as long as nobody took it over, the seat is free and the last renewal is at most 12 hours old; the answer carries `resumed: true`. Otherwise the usual codes: `session_expired`, `session_ended`, or `cashregister_in_use` with `deviceLabel` and `takeoverAllowed` as at login. Without the option nothing is sent and the call behaves as before. `renewRegisterSession` still returns only the expiry; `renewRegisterSessionResult(transport, { resume })` (subpath `./register`, type `RegisterSessionRenewal`) returns `{ expiresAt, resumed }`, where `resumed` is `true` only if the server sent exactly `true` – a missing or odd value never fails the renewal.
- **Connection log:** `reportRegisterConnectionLog(transport, report)` (cash-register path only, register session) sends a `ConnectionLogReport` (`appVersion`, `platform`, `osVersion`, `model`, 1 to 200 `events`) and returns `{ accepted, dropped }`. Types `ConnectionLogEvent`, `ConnectionLogKind`, `ConnectionErrorClass`, `ConnectionLogResult`. The server drops invalid events one by one and stores the rest per device for 30 days; content is technical only (no customer data, no amounts, no IP). The call is `repeatable`: a retry after a lost answer shows events at most twice and books nothing.
- **`connectionErrorClass(error)`** gives the log's `errorClass` from an error of this package, reading only kind and code: `timeout`, `dns` (`ENOTFOUND`, `EAI_AGAIN`), `tls` (certificate and TLS codes), `no_connection`, `http_<status>`, `token` (the token or session provider threw), `edge` (a code of the server's edge or `route_missing`), otherwise `other`.
- **Keep the screen on:** device setting `keepScreenOn` with `KEEP_SCREEN_ON = ['always', 'signed_in', 'never']`, optional like `cartWidth` (`POS_DEVICE_OPTIONAL_CHOICES`); `posKeepScreenOn(device)` gives `signed_in` when it is missing or unknown. Reason: the owner wants the register awake while someone is signed in, switchable per device.
- **Texts:** message `network.offline_retrying` ("Keine Verbindung – die Kasse versucht es weiter.") for the hint line while the register keeps trying, labels `settings.keep_screen_on` and its three values.
- **Contract:** the vendored `/v3` export is refreshed from the backend branch `feature/kasse-sitzung-netz` (new `inputsSha256`; byte-identical to the backend's `functions/vertrag/v3`). `POS_CALLS` 77 → 78, register-only calls 66 → 67.

## 1.47.0 - 2026-12-08

Inbound deliveries: receiving goods against the expected delivery of a purchase invoice, at the register and through the inventory API (backend spec 2026-12-07-lager-einkauf-design, keck#1149). Reason: goods used to be booked by hand from the invoice without anyone checking what actually arrived; now the delivery is counted against the invoice lines, deviations are recorded, and closing books the counted goods through the stock ledger. Additive; every existing call, golden and text behaves as before.

- **Inventory API, 8 calls** (`./inventory`, also on `InventoryClient`): `listInboundDeliveries`, `getInboundDelivery(id, { changedSince })`, `listInboundDeliveryCounts`, `startInboundDelivery`, `recordInboundDeliveryCounts`, `voidInboundDeliveryCount`, `closeInboundDelivery`, `learnArticleCode`, plus `iterateInboundDeliveries` and `iterateInboundDeliveryCounts`. Models `InboundDelivery`, `InboundDeliveryPosition` (with `article`, including learned codes with their factor), `InboundDeliveryCount`, `InboundDeliveryClosing`, `InboundDeliveryWarning` and the answer types; request types carry the optional `operatorName`. Constants `INBOUND_DELIVERY_STATUSES`, `INBOUND_DELIVERY_CLOSE_TYPES`, `INBOUND_DELIVERY_COUNTS_MAX` (50, checked by the server, not before sending).
- **Register, 8 calls** (`./pos`): the same flow as `listMyInboundDeliveries`, `getMyInboundDelivery`, `listMyInboundDeliveryCounts`, `startMyInboundDelivery`, `recordMyInboundDeliveryCounts`, `voidMyInboundDeliveryCount`, `closeMyInboundDelivery`, `learnMyArticleCode` (register path only), with the same models.
- **Errors of one count never throw.** A batch of counts is one call, but each count has its own result (`counted`, `repeated`, `not_expected`, `unknown_code`, `error` with code and the server's sentence). Reason: one bad scan must not stop the other 49; the register shows the sentence next to that scan. The batch itself carries no key: each count has its own `idempotencyKey`, and after `outcome: 'unknown'` the same batch with the same keys counts every item once.
- **`complete` can end as `partial`.** When the stock ledger refuses a part, the closing answer carries `booking_failed` (new in `INVENTORY_WARNING_CODES`) with the position and the reason code, and those quantities stay open. Reason: a refused part must neither vanish nor block the rest of the delivery.
- **Values only with the cost permission** (`costs` on the API, `stockCosts` at the register): `goodsValueCents`, `landedCosts`, `lineValueCents`, `bookedValueCents` and the values of the booked operations are absent without it, and may be `null` with it.
- **Checked before sending** only what is certainly wrong without the network: a missing id, key or close type, an empty batch, a count without its own key, a quantity or factor that is not an integer, an empty void reason, a `changedSince` that is not an integer (it is the `serverMs` of the last answer, never a date). Everything else (quantity 0, expiry date, check digit, target of the count, more than 50 counts) is the server's.
- **Lists:** `INVENTORY_ENDPOINTS` 44 → 52, `INVENTORY_ERROR_CODES` gains the 18 codes of `errorCodes.inventory` for deliveries, `POS_ERROR_CODES` gains `code_taken`, `count_already_booked`, `inbound_delivery_closed`, `inbound_delivery_closing`, `inbound_delivery_not_found`, `invalid_code`, `invoice_missing`, `position_not_found`, `serial_articles_not_supported`, `too_many_codes`. The 16 call names join `ALL_CALLS`, `PUBLIC_CALLS` / `POS_CALLS`; the writing ten are unknown-outcome calls, the reading six are `read`.
- **Texts:** 14 messages and 21 labels under `delivery.*` for the receiving screen, on both sides. The error codes of the calls get no own sentence: the server's sentences are written for people and pass through.
- **Contract:** the vendored `/v3` export is refreshed from the backend after keck#1149 (provenance `backendPackage@0.43.0`, new `inputsSha256`; byte-identical to the backend's `functions/vertrag/v3`). Every existing case is unchanged; the stored vocabulary gains `additionalCodes` on the article.
- **Stored articles** (`./stored`): an article document with learned codes (`zusatzCodes`) now reads like `listMyArticles` after keck#1149: `additionalCodes` with only `code` and `factor` per entry, anything that is not an object dropped. Reason: the backend added this step to its outward article, and the twin must give the same wire; checked against the backend (`stored-backend.test.ts`, two new cases) and the source guard re-recorded.

## 1.46.0 - 2026-12-05

Trade name on the receipt header. Some businesses trade under another name than their legal one ("Massage am Bach" for "Mirela Weinzierl"); the receipt must still name the business with its legal name and address (Registrierkassenerlass section 4.6.1), so the trade name is shown in addition, never instead (backend spec 2026-12-04-beleg-geschaeftsname).

- **Model:** `ReceiptCompany.tradeName` (optional), read from the wire field `trade_name` that `/v3` and `/api/v3` deliver when a business has one; empty or `null` gives no field. `fromStoredCompany` reads `tradeName` from a stored header version.
- **Layout:** with a trade name it stands bold above the company name, which is then set in normal weight. Without one, when it equals the company name (case and spaces ignored) and on zero receipts of every kind, the header stays byte-identical.
- **Contract:** the vendored `/v3` export gains `sale_with_trade_name` and `get_receipt_with_trade_name` in both channels (provenance `backendPackage@0.43.0`); every existing case is unchanged.
- **Fixtures:** `trade-name`, `trade-name-long` (wraps on 58 mm), `trade-name-equal`, `trade-name-zero`; all existing goldens unchanged.

## 1.45.0 - 2026-12-04

The full contract refresh promised in 1.44.0: the vendored `/v3` vocabulary is refreshed from the current backend export (provenance `backendPackage@0.42.0`; the contract's identity stays its hashes, not that number), and the package's hand-kept lists follow it. Additive; `/api` and `/api/v3` behave as before, every existing golden and text is unchanged except where a new code appears.

- **`getCardSdkToken`** is a new cash-register call: the typed method `getCardSdkToken(transport, { deviceId })` returns `CardSdkToken` (`accessToken`, `expiresAt`, `merchantCode`), and the name joins `POS_CALLS` and `ALL_CALLS` (cash-register path only). It is `repeatable` in `CALLS_WITHOUT_EFFECT`: it books nothing, but each call ticks a daily counter on the device (`card_sdk_token_limit` once the day is full), so fetching again is safe and only the limit applies. `POS_ERROR_CODES` gains `card_sdk_token_limit` and `card_sdk_token_unavailable`; `cardSdkTokenReason(error)` reads the `method` / `device` / `disabled` reason off a `card_sdk_token_unavailable`. Reason: the Tap to Pay reader shipped in 1.44.0 needs the token at runtime, and the refresh is the first version whose contract carries the call.
- **USt anderer Laender je Position**: the invoice error list gains `vat_country_not_supported`, `vat_country_not_registered`, `vat_rate_date_not_covered`, `vat_exemption_unknown`, `foreign_vat_kind_not_supported`, `mixed_tax_scheme` and `customer_address_required` (backend spec 2026-11-27-ust-ausland-design). Reason: an invoice line may now carry a foreign `vatCountry`, and the caller must be able to recognise why the server rejected it.
- **`terms_acceptance_required`** joins the login gate of every authenticated endpoint (`errorCodes.auth`, between `action_confirmation_required` and `mfa_required` there; the per-endpoint lists and `PAYMENT_CALL_REJECTED_CODES` keep their own order): the business has not yet accepted the current contract set, so the handler is refused before it runs. Reason: the gate is a universal authentication outcome, like the other login refusals on the money paths.
- **`copy_not_stored`** joins `PARTNER_ERROR_CODES` with its sentence: the copy of a contract confirmation could not be stored just now, nothing was confirmed, and calling again usually succeeds. Reason: the partner contract path can fail at storage, and the twin keeps both languages in step.

## 1.44.0 - 2026-12-04

SumUp Tap to Pay: the reader path (backend spec 2026-11-27-sumup-paket-tap-to-pay-design). Additive; every existing call, golden and text behaves as before. The contract is not refreshed here, so the `getCardSdkToken` call and its codes come in a later version together with the full contract refresh.

- **`CARD_READER_TAP_TO_PAY = 'tap_to_pay'`** (`src/pos/kartenleser.ts`), exported like `CARD_READER_BLUETOOTH`: the `deviceReader` value for "Tap to Pay on the device itself" (`setDeviceCardReader`). Reason: the device, not the account, carries this reader, so the register needs a stable name for it.
- **`cardReaderFor` learns `tap_to_pay`**: a device set to `tap_to_pay` chooses `{ kind: 'tap_to_pay' }` first, before the connection is even checked, exactly as the Bluetooth reader does, because Tap to Pay does not depend on the cloud connection. New `CardReaderChoice` variant `{ kind: 'tap_to_pay' }`; cases in `fixtures/card-reader-choice-cases.json`. Reason: both sides (Dart and TypeScript) must choose the same reader; the browser register cannot use it and maps the kind to an external reader.
- **Printing of a Tap to Pay payment**: the receipt prints the card payment like a reader payment (card type, last digits); the `channel` on the payment's provider data does not change the printed block. Reason: the customer sees the same receipt whichever reader took the payment.

## 1.43.0 - 2026-11-23

SumUp Solo: the 13 card reader calls of the register (backend spec 2026-11-18-sumup-solo-cloud-design, keck#1010) with types, the choice of the reader, sentences and printing. Additive; every existing call, golden and text behaves as before. Contract pulled from the deployed backend (keck#1010).

- **13 card reader calls in `./pos`** (`src/pos/kartenleser.ts`) with request and answer types, each classified as read, repeatable or unknown outcome in the contract (money routes `GELDWEGE` unchanged, with the reason). New POS error codes for the card reader. Reason: the register must never guess whether a payment or refund went through; a call with an unknown outcome is not repeated blindly.
- **Outcome of start and refund**: for exactly `startCardReaderPayment` and `refundCardReaderPayment`, `server_error` and an error without a code give `outcome: 'unknown'` (every other code stays `'rejected'`). Reason: the backend answers `server_error` for any unexpected exception, also after the card was charged or the refund went out. On an unknown outcome the register asks `getCardReaderPayment` / `getCardReaderRefund` with the SAME reference, never a new one. A success answer that cannot be read, or that names another reference (or another payment), is `response_unreadable` with unknown outcome, for start, cancel, resolve and refund.
- **`receiptPayment` is a complete payment entry**: the package adds `method: 'creditCard'` and `amountCents` (the amount of the payment), so `payments.push(payment.receiptPayment)` passes the payment check of `createReceipt` as it is. Reason: the server sends only provider, id and provider data.
- **`cardReaderChoices` returns `{ readerId, name }[]`** (type `CardReaderChoiceOption`), exactly what the server sends, no invented reader fields. Reason: on `card_reader_choice_needed` the register reloads `getCardReaderSetup` and chooses with `cardReaderFor`; the options are only a fallback list.
- **`cardReaderBusyDevice`, `isCardReaderFinal`**: helpers to name the device that holds a reader and to tell a final state from an open one. Reason: app and browser register decide the same way instead of each reading the status strings themselves.
- **`cardReaderMessageKey(kind, { status, reason })`** with cases in `fixtures/card-reader-message-cases.json`: the sentence `solo.*` to show for a payment or refund status. Reason: both sides (Dart and TypeScript) show the same sentence for the same state; the cases are the contract between them. New sentence `solo.refund_not_sent` for a refund that never went out.
- **Amount limits**: the package checks payment 100 to 1,000,000 cents and refund 1 to 1,000,000 cents itself (a refund from 1 cent, the server checks the rest of the payment). Reason: the backend accepts 100 to 1,000,000 cents for a payment; a partial refund can be any amount.
- **`setDeviceCardReader` sends an explicit `null`** for "no assignment (automatic choice)". A missing `readerId` is a `validation` error. Reason: the server needs the field to be present, so an automatic choice is a `null` that really arrives.
- **`newCardReaderReference` and `cardReaderFor`** with test cases in `fixtures/card-reader-choice-cases.json`: the reference of a payment (one per attempt; `random` must be six characters of `a-z0-9`, `nowMs` a whole number from 0, else a validation error) and the choice of the reader for a device. The Bluetooth reader of the device is chosen first, also when the account is not connected, because the Air reader does not depend on the cloud connection. Reason: both sides (Dart and TypeScript) must choose the same reader; the cases are the contract between them.
- **Sentences `solo.*`** (app and browser register) and 12 error-code rules for the card reader. Reason: short action sentences without legal language, the same words on every device. `solo.declined` is worded for both a declined card and a payment cancelled on the Solo itself, because SumUp reports both as `failed`.
- **Printing of cloud payments**: a payment through the cloud API prints like a payment through the SDK, without the line "Zahlungstyp" and without any line whose value is missing (never "n/a"). A cloud payment with neither a transaction code nor card digits (manual receipt for an unresolved Solo payment, refund row on a cancellation receipt) prints no SumUp block at all. Receipts of the SDK stay as they were. Reason: the customer sees the same receipt whichever reader took the payment, and nothing is printed that the receipt cannot know.
- **Solo wording instead of terminal wording** (both registers): messages `solo.cancelling` („Die Zahlung am Solo wird abgebrochen …“, instead of `card_payment.terminal_cancelling` after „Abbrechen“), `solo.clarify_charged` („SumUp meldet: bezahlt. Die Zahlung wurde übernommen.“, instead of `split.clarify_charged`) and `solo.unclear_short` („Kartenzahlung {amount} unklar – bitte klären. Solo „{name}“ · {time}.“, instead of `card_payment.unclear_short`); labels `solo.amount_on_reader` („Betrag steht am Solo“, instead of `card_payment.amount_on_terminal`), `solo.payment_label` („Solo „{name}“ · {time}“, the unclear card in the payment list) and `solo.loading` („Wird geladen …“, the quiet line while the Solo settings load). `{time}` is the Vienna time (HH:MM) at which the register stored the payment. Reason: in a manual test the Solo payment spoke of a terminal the business does not have, and the long reference of the register (`kk-…`) stood in the corner and the list where nobody can use it; it now stands only in the clarify window, for support. The terminal and Hobex sentences stay as they were.
- **Solo wording, second round** (both registers): messages `solo.waiting_for_reader` („Bitte am Solo fortfahren …“, instead of `card_payment.waiting_for_terminal` while a Solo payment or refund holds the device), `solo.card_reverse_running`, `solo.card_reversed` and `solo.external_reverse` (a Solo card part reversed before the receipt: „… auf die Karte zurückgebucht …“, „… bei SumUp auf die Karte zurückbuchen …“), `solo.refund_cards`, `solo.cards_not_checked` and `solo.outcome_unknown_cards` (cancellation with Solo cards refunded by hand: „bei SumUp zurückbuchen“), `solo.unpair_card_charged` and `solo.unpair_open_cards` (re-pair with charged Solo cards: „von Hand bei SumUp …“) and `solo.unpair_unclear_cards` (re-pair with unresolved Solo cards: first resolve them in the SumUp app, refund only if charged); label `solo.reversed_on_card` („Auf die Karte zurückgebucht“, instead of `split.reversed_on_terminal`). Reason: a refund of a Solo payment goes through SumUp, not through a device at the register (the Solo itself cannot refund); the sentences no longer send the cashier to a terminal the business does not have, and an unresolved card is never described as charged. The terminal and Hobex sentences stay as they were.

## 1.42.0 - 2026-11-22

Monthly report as a receipt (backend spec 2026-11-21-monatsbericht-bon) and the contract pulled from the deployed backend. Additive; every existing call behaves as before.

- **`getCashregisterReportReceipt({ year, month, paperSize? })`**: the monthly report of a closed month as a receipt (`getCashregisterReport` with `format: 'receipt'`, backend spec 2026-11-21-monatsbericht-bon). Returns `{ layout, reportNumber, recalculated }`; `layout` prints like any receipt layout. `reportNumber` is the check number of the stored PDF (first eight characters of its SHA-256) or `null` when a month from before the receipt was recalculated and differs from its PDF (the receipt says so itself). Reason: taxi businesses that only have the card terminal want the short summary for their accountant on paper. Not a cash register receipt.
- **Partner webhook events `cashregister.reported` and `cashregister.report_failed`** in `PARTNER_WEBHOOK_EVENTS`, in the order of the backend catalog. The backend sends them since 14.11.2026, when a register goes live before FinanzOnline is reported and the report follows later (`report_failed` carries the `CashregisterFailedEventData` payload). Reason: the contract (`fixtures/v3`) is now pulled from the deployed backend; a receiver should not need `(string & {})` for events the backend already offers.

## 1.41.0 - 2026-11-16

"Mein Trinkgeld" with the open amount large (owner 16.11.2026). Additive; every existing text stays.

- **Labels `my_tips.open_for_you`** („für dich offen“), **`my_tips.open_for_you_here`** („für dich offen an dieser Lade“, only when another drawer also holds an open amount), **`my_tips.open_for_you_total`** („für dich offen, alle Laden“, claim per person) under the large amount, and **`my_tips.received_today`** („heute schon bekommen: {amount}“), shown small and only above 0. The pay-out button takes the existing `tip_payout.pay_amount` („{amount} auszahlen“). Reason: with "always leave open" the line „Heute genommen 0,00 €“ stood there all day and read like money already taken; the employee wants to see one number. `my_tips.open_here`, `my_tips.open_total` and `my_tips.kept_today` stay for older registers.
- **Label `my_tips.other_drawer_extra`** („dazu {amount} an der Lade „{drawer}““) for an open amount at another drawer (claim per drawer). Reason: „Bar: 1,50 € offen“ (`my_tips.other_drawer`) read like cash when a drawer is called „Bar“; the word „Lade“ now always stands with the name. `my_tips.other_drawer` stays for older registers.

## 1.40.0 - 2026-11-15

SumUp in the register app (backend spec 2026-11-14-sumup-kasse, stage 1: Android only) and a fix in the SumUp block of the receipt. Additive; every existing call and text behaves as before.

- **Card provider `sumup`** in `CARD_PROVIDER` and the contract. Only the register app on Android connects it (SumUp SDK); the browser register and iOS take it like `external`.
- **`business.sumupMerchantCode`** (optional, `POS_BUSINESS_OPTIONAL_IDS`): the SumUp merchant code the business is bound to. Missing until one is bound. `setMyPosSettings` takes 4 to 20 letters or digits or `null` (release the binding) and rejects anything else before sending; the server rejects a different code while one is bound (`sumup_merchant_already_bound`). Reason: a device logged in to another SumUp account must never take payments for this business.
- **Block `cardTerminal`** in the register settings (`PosSettings.cardTerminal`, `posCardTerminalFromWire`): `{ sumup: { affiliateKey } }`, only for a device whose card provider is `sumup`; missing otherwise.
- **Sentences `sumup.*`** (app only): not set up, not logged in, not bound, other account, bind and release questions, currency, login failed, not carried out (without the raw SDK reason; SumUp shows it on its own screen), amount differs, below 1,00 €, look in the SumUp app, optional transaction code, refund hint, iOS takes it like external, login status, and six location sentences (`sumup.location_question`, `.location_hint`, `.location_denied`, `.location_denied_hint`, `.location_off`, `.location_missing`): the register asks for the location itself before the SumUp login, because the SumUp SDK refuses to log in without it on Android 12 and later. Labels for the sheets of these questions and of the binding (`sumup.location_title`, `.location_allow`, `.location_denied_title`, `.open_app_settings`, `.location_off_title`, `.location_turn_on`, `.bind_title`, `.bind`, `.unbind_title`, `.unbind`, `.reader_change`; app only) and the status line `sumup.reader_ready` („Leser {name} ist eingerichtet.“) once SumUp has set up a reader.
- **Fix SumUp amount:** `amount` in the SumUp block is euros, as SumUp returns it and as it is stored on the receipt (`25`, `14.09`). A whole number used to be read as cents (25 € → „0,25 EUR“). Strings with a dot (`"25.00"`) are read, anything else gives „-“. The SumUp test receipts now carry euros, the goldens stay byte-identical.

## 1.39.0 - 2026-11-14

Texts for the device operation of both registers (printer, paper, terminal, lock screen), an address callback in the HPS Connect client, a call to report a new terminal address, a call to report the running register version and the device switch `printerHint` (backend spec 2026-11-09-connect-betrieb, stage 2). Additive; every existing call, golden and text behaves as before.

- **`onEndpoint(endpoint)` in `createHpsConnectClient`** (type `HpsConnectEndpoint`: `host`, `port`, `relocated`): called with the address Kasseneck Connect really used, but only from an answer with `ok: true` that carries a complete `endpoint` (Connect 1.5.0 and later). An error envelope never calls it, not even when it carries an `endpoint`; neither does an answer of Connect 1.4.2 (no field) or an incomplete address. A throw in the callback leaves the payment untouched. Reason: the register adopts a new terminal address only from a successful answer, and an old Connect must behave exactly as before.
- **Printer and paper sentences** (both registers): `printer.paper_out`, `printer.cover_open`, `printer.not_ready`, `printer.paper_near_end`, `printer.unreachable`, `printer.none`, and the new `printer.no_status_answer` („Drucker antwortet nicht – Deckel und Papier prüfen.“) for a printer that stays silent on the status query – a hint only, the receipt is printed anyway. Label `printer.hint_setting` („Warnen, wenn der Drucker nicht antwortet“) for the switch that hides that hint. `printer.warn_unreachable` and `printer.warn_none` are unchanged.
- **Terminal and lock screen sentences** (both registers): `terminal.unreachable`, `terminal.tid_mismatch`, `terminal.tid_hint`, `manager.ask`, `print.test_ruler_hint` and the five lock screen lines `lock_screen.card_payment_unclear`, `.receipt_unclear`, `.payout_unclear`, `.reversal_unclear`, `.split_open` („… bitte anmelden und prüfen.“).
- **Connect sentences** (`only: ['web']`): `connect.browser_blocks`, `connect.updating`, `connect.other_installation`, `connect.other_installation_hint`. `connect.not_responding` is unchanged.
- **Sentences that stood in the code of the browser register** (`only: ['web']`, wording unchanged): the rest of the Connect error messages (`connect.pair_invalid`, `.pair_request_throttled`, `.print_in_progress`, `.printer_timeout`, `.printer_refused`, `.bad_request`, `.unreadable_answer`, `.error_generic`), the success sentences `connect.unpaired_done` and `connect.switched_over` plus the label `connect.code_prompt` (no explanatory hints of the settings: spec 2.1 of the Connect operation spec; the composed search and pairing sentences of the browser register are built from the labels below and are not in the catalogue).
- **Labels and buttons** `devices.*` (61 entries, both registers): status lines („Bondrucker bereit“, „Kartenterminal bereit“, „Verbunden“ …), field names („Papierbreite“, „Zeichensatz“, „Kassenlade“ …), placeholders `{n}`, `{width}`, `{count}`, `{tid}`, `{ip}`, `{port}`, and buttons („Nochmal prüfen“, „Nicht jetzt“, „Neu suchen“ …). Among them the short labels of the device settings `devices.check` („prüfen“), `devices.searching` („Sucht …“), `devices.search` („Suchen“), `devices.none` („keiner“), `devices.yes` („ja“), `devices.no` („nein“) and `devices.test_print_paper` („Testdruck auf Papier ({width}, {count} Zeichen)“). Existing buttons are reused, not duplicated: `common.cancel`, `nav.settings`, `printer.set_up`, `receipts.open` („Öffnen“), `codetable.print_again`, `codetable.apply` („Übernehmen“), `split.remove` („Entfernen“), `cancellation.tip_refund_yes` („Ja“), `cancellation.tip_refund_no` („Nein“).
- **Titles of the device settings** (labels, both registers, wording unchanged from the browser register; no explanatory sentences, spec 2.1 of the Connect operation spec, apart from `terminal.tid_hint`): `printer.section_title` („Drucker & Lade“), `connect.status_title`, `.install_title`, `.name`, `.switch_title`, `printer.use`, `.bluetooth_title`, `.print_qr`, `.old_way_title`, `.cut_title`, `.bon_texts_title`, `.test_page_print`, `.drawer_title`, `.drawer_auto_title`, `.drawer_open_now`, `terminal.card_terminal`, `.tid_title`, `.search_title`, `.ip_title`, `.port_title`, the hint `terminal.change_in_panel` („Im Panel ändern“) and, browser register only, the buttons `connect.pair` („Koppeln“), `.unpair` („Entkoppeln“), `.unpair_yes` („Ja, entkoppeln“).
- **`reportMyTerminalAddress({ ownerUid, deviceId, deviceSecret, tid, host, port })`** (`./register`, `POS_CALLS` now 54; only on the register path, device credentials like `listRegisterUsersForDevice`, no session of a person): the register reports silently that the card terminal answers under a new address. The server writes only the two fields `terminalIp`/`terminalPort`, and only when the TID matches the device's setup; every change is entered in the register log. Answer `{ changed }` (`false` = the address was already stored). The form is checked before sending (`KasseneckValidationError`, `scope: 'request'`: credentials, `tid` and `host` non-empty, `port` a whole number from 1 to 65535); the device secret goes as `secretParams`, never into a log or error. After a timeout the outcome stays `rejected` (repeatable: the same address again is `changed: false`). The register shows nothing about it. New error codes in `REGISTER_ERROR_CODES`: `terminal_id_mismatch`, `invalid_terminal_address`, `too_many_changes` (changed too often today), and `server_error`. Because `isRegisterError` looks only at the code, never at the call, `isRegisterError(e)` without a code is now also `true` for the `server_error` of every register call (before: `false`); a branch that used it to tell sign-in errors from the rest decides at the code instead.
- **`reportMyRegisterClient({ ownerUid, deviceId, deviceSecret, app })`** (`./register`, `POS_CALLS` now 55; register path only, device credentials like `reportMyTerminalAddress`, no session of a person): the register reports silently which version of it runs on this device (`app` is the build identifier: `1.39.0/2026-11-13T18:20Z` in the browser, `kasse-app/1.0.3+34` in the app). The server stores it with the time of the report and writes only when the identifier changed or the last report is at least 10 minutes old; answer `{ written }` (`false` = nothing to write, no error). Meant for the start, after sign-in and a beat of about 15 minutes. The form is checked before sending (`KasseneckValidationError`, `scope: 'request'`: credentials and `app` non-empty); the device secret goes as `secretParams`. After a timeout the outcome stays `rejected` (repeatable). No new error codes (`device_not_paired`, `server_error`). The register shows nothing about it. Reason: the admin shows per device which version runs and whether it is outdated.
- **Version texts** (`version.line` label, both registers: „Fassung {version} · {time}“, the quiet line in the settings and on the PIN screen; `version.updated` message, `only: ['web']`: „Kasse aktualisiert auf {version}.“, shown once after the browser register reloaded itself).
- **Device setting `printerHint`** (optional switch, `PosDeviceSettings.printerHint?`, `POS_DEVICE_OPTIONAL_SWITCHES`, `posPrinterHint(device)`): shows or hides the "printer does not answer" hint at the print buttons. No default value, the server sends it only when stored; absent means on. Written with `true`/`false` through `setMyRegisterDeviceSettings`, read through `posSettingsFromWire`/`./stored`.
- `fixtures/pos-texts.json`, `surface.json`, `invoice-texts.json`, `invoice-api.schema.json` and `hobex-hps-codes.json` regenerated for the version.

## 1.38.0 - 2026-11-12

Payment on invoices: when an invoice is paid in cash or by card on site, the server writes a payment receipt ("Zahlung auf Rechnung") into the cash register the money goes into. This version reads, prints and explains such receipts. Additive; every existing call, receipt and golden behaves as before (all existing goldens are byte-identical, eight new ones are added).

- **Position kind `invoice_payment`** (`ReceiptItem.kind`, `isInvoicePaymentItem`): a position of a payment receipt. It counts in the RKSV field "Null", but it is not tax-free revenue, the VAT is on the invoice. The receipt layout prints it without quantity and without tax category ("Zahlung auf Rechnung 2026-0042 | 1569,60"), leaves it out of the VAT table (a receipt with only such positions has no table) and never shows "0 %" for it. Below the position it prints the tax note of the invoice (`taxNote`, see below): `inkl. USt`, `0 % USt` or `Steuerangaben siehe Rechnung`, none without a note; "0 %" never stands at the position itself, only as that note, and a small business gets the note `0 % USt` but not the small-business notice; and a recorded handwritten payment receipt gets no "USt: Duplikat …" line. The kind travels with `toReceiptItemPayload`; a request from a till never carries it (only the server creates payment receipts). Reason: one number on the invoice, the other in the cash register, and the VAT counted once, on the invoice.
- **`Receipt.invoicePayments`** (type `InvoicePaymentRef`: `invoiceId`, `invoiceNumber`, `paymentId`, `customerId`, `amountCents`, `partial`, `paidOn`, `taxNote`; reader `readInvoicePaymentRefs`): one reference per invoice, in the order of the positions (the n-th `invoice_payment` position belongs to the n-th reference). Not signed, like `cancellationOf`. An entry without invoice id, number, payment id or integer amount is dropped; `taxNote` (`InvoicePaymentTaxNote`) is optional and has three values: `incl_vat` (the invoice shows VAT), `zero_percent` (no VAT because exempt or not taxable, also small business) and `see_invoice` (reverse charge); an unknown or missing value means no note.
- **`receiptNotes(receipt, { testCashregister?, testSignature? })`** (`./receipt`, types `ReceiptNote`, `ReceiptNoteKind`, `ReceiptNotesOptions`): the notes of a receipt as `{ kind, title, lines }` in a fixed order: `test_cashregister`, `test_signature`, `training`, `cancellation`, `manual_receipt`, `signature_outage`. Same building blocks and words as the receipt layout (module `vermerke.ts`), so the cash-register section on an A4 invoice or payment confirmation arranges the same notes without rules of its own. The note of a recorded handwritten receipt has no "USt: Duplikat …" line (that depends on the business and stays in the layout). An unknown or old German option (`testKasse`) throws `KasseneckValidationError` (scope `request`), so a test receipt never looks valid.
- **Cancellation code `invoice_payment_not_cancellable`** in `CANCELLATION_ERROR_CODES` (after `idempotency_key_required`): a payment receipt is cancelled only at its invoice in the customer area, never from a till. The code is part of the taken-over contract export now (`fixtures/v3/`, backend package 0.40.0); the temporary allowance `VOR_DEM_VERTRAG` in `test/receipts-v3.test.ts` is gone.
- **Till texts** (`fixtures/pos-texts.json`, `fixtures/pos-message-cases.json`): message `cancellation.invoice_payment_not_cancellable` "Diese Zahlung gehört zu einer Rechnung. Storniere sie im Kundenbereich bei der Rechnung." with a code rule in `ERROR_CODE_RULES` and its case; `cancellationErrorMessage` also applies a code rule whose key is a `cancellation.*` message (only this one so far). Label `shift_receipt.invoice_payments` "Zahlungen auf Rechnungen".
- **Shift:** `ShiftRunningTotals.invoicePaymentCents` and `ShiftSummaryReceipt.invoicePaymentCents` (optional, read as sent, integer): payments on invoices of the shift, cash and non-cash, information only (the money is already in cash sales or non-cash). The Z and X receipt print "Zahlungen auf Rechnungen" with the amount at the start of the information block; without the field or with 0 the receipt stays as before.
- **Invoice texts** (`fixtures/invoice-texts.json`, de and en): `pdf.paid.text` is short now, "Diese Rechnung ist beglichen." / "This invoice has been paid." (the sentence "Es ist nichts weiter zu tun." is dropped for every paid invoice). New: `pdf.title.payment_confirmation`, `pdf.title.refund_confirmation`, `pdf.cash_register.header` ("REGISTRIERKASSE"), `pdf.cash_register.receipt_number`, `pdf.cash_register.date`, `pdf.confirmation.intro`, `pdf.confirmation.not_invoice` and the columns `pdf.confirmation.table.invoice`, `.amount`, `.paid_so_far`, `.received_today`, `.still_open` for the cash-register section and the payment confirmation.
- **Contract taken over** (`node scripts/v3-vertrag-holen.mjs`, then `npm run fixtures:stored`): besides the cancellation code the contract carries the receipt field `invoicePayments` and the error codes `invoice_payment_server_only`, `invoice_payment_mixed`, `invalid_invoice_payment`. `./stored` reads a stored `rechnungszahlung` into `invoicePayments` (all eight keys; `nummer` becomes `invoiceNumber`, `kundeId` `customerId`, `teil` `partial`, `zahlungVom` `paidOn`, `steuerhinweis` `taxNote` with `inkl_ust`/`null_prozent`/`siehe_rechnung` becoming `incl_vat`/`zero_percent`/`see_invoice`; since the contract was taken over again the vocabulary export knows the rename and the value catalogue, the hand mapping in `./stored` stays on purpose and accepts German and English values).
- **Tax note texts** (`pdf.cash_register.tax.incl_vat`, `.zero_percent`, `.see_invoice`, de and en): "inkl. USt" / "incl. VAT", "0 % USt" / "0 % VAT", "Steuerangaben siehe Rechnung" / "Tax details see invoice" for the cash register part on the A4 page, in the language of the invoice. On the receipt the notes stay German. New golden receipts `invoice-payment-zero-percent` and `invoice-payment-see-invoice`; `invoice-payment-without-vat` (small business) now prints `0 % USt`, all other goldens are unchanged.
- **Short paid texts** (`pdf.paid.cash`, `pdf.paid.card`, de and en): "Bar bezahlt am {date}." / "Paid in cash on {date}." and "Mit Karte bezahlt am {date}." / "Paid by card on {date}." for an invoice paid on site.
- **Invoice code `cash_receipt_pending`** (appended to `INVOICE_ERROR_CODES`, after `invalid_deposit`; `fixtures/invoice-api.schema.json` and `fixtures/surface.json` regenerated): the invoice was paid in cash, the cash receipt of the payment is not finished yet, so the invoice PDF cannot be issued; call again shortly. The contract was taken over again from the backend (`node scripts/v3-vertrag-holen.mjs`, `npm run fixtures:stored`); besides the new code only the fingerprints changed.
- **Contract taken over again** (rename `inklUst`/`includesVat` to `steuerhinweis`/`taxNote`): the export carries the field `taxNote` and the catalogue `RECHNUNGSZAHLUNG_STEUERHINWEIS` (`inkl_ust` becomes `incl_vat`, `null_prozent` `zero_percent`, `siehe_rechnung` `see_invoice`); `src/stored/vokabular.ts`, the stored twins and the generated amount-due fixtures were regenerated against the backend (source hashes only), otherwise only fingerprints changed.
- **Contract taken over again (only one's own tips):** without `cashView` and `cashMove` the backend returns only the caller's own entry in `getMyDrawerState` `tips` and `tipClaims`; in the case `success_cashier_tip_taken` the entry of `ru_chef` is gone. The package reads both lists as before, only the fixture and its test changed.
- **Goldens:** `invoice-payment-normal`, `-partial`, `-without-vat`, `-refund`, `-cancellation`, `-outage`, `-training`, `-manual-receipt` (lines, grids, sheets, print digests).
- `fixtures/surface.json`, `pos-texts.json`, `invoice-texts.json`, `hobex-hps-codes.json` and `invoice-api.schema.json` regenerated for the version.


## 1.37.0 - 2026-11-12

Late terminal query for a card payment with an open outcome (`HpsPayments.clarifyPayment` in `./payments`). Additive; `pay`, `refund` and `cancel` behave as before. Card tips at the register (backend spec 2026-11-11-kartentrinkgeld, stages 1 and 2). Additive; every existing call, golden and text behaves as before, except the wording changes named below.

- **`clarifyPayment({ transactionId, previous })`:** asks the terminal LATER whether a payment went through – when the cashier clarifies an unclear card, possibly minutes after the payment or after a page reload. Read-only: only status queries, never an abort, never a reversal, never a new transaction. Budget a sixth of `resolveBudgetMs` (15 s by default); two answers without a statement in a row end it as `unresolved` at once (the payment is long finished, the terminal will not know later either). What an answer may decide depends on `previous` – the `unresolved` result of `pay` (only `reason` counts), `'beforeResolve'` when the clarification of `pay` never started (the page died during the card flow, so no reversal was sent), or `null` when the history is unknown: after a host fault (`hostFault`, `hostTimeout`, `internalError`, `approvedWithCondition`) a reversal may have been sent, so `'0'` never means "charged" there; `9011` means "nothing charged" only without a host fault or when a reversal was surely attempted (every code with that reason carries `sendReversal`, computed from the table); any other conclusive decline decides only without a host fault; with unknown history nothing decides and the cashier decides by the terminal receipt as before. Reason: until now the register could only offer two blind buttons ("was charged" / "not charged") – the terminal knows better, and a wrong click costs a double charge or a receipt without money.
- `HpsClarifyOptions` exported from `./payments`.
- **Texts for a new version of the browser register** (`only: ['web']`): the message `version.new_available` („Neue Fassung verfügbar – bei Gelegenheit neu laden.“) and the label `version.reload` („Neu laden“). The browser register shows the line when the deploy delivers a different build than the open tab runs, and only while nothing is running at the register; it never reloads by itself. Reason: a register tab stays open all day and otherwise keeps running the old bundle until someone reloads.
- **Short texts for clarifying an unclear card payment** (both sides): the clarify window shows the label `split.clarify_title` („Karte klären · {amount}“), one line on the state – `split.clarify_asking` („Das Terminal wird gefragt …“), `split.clarify_open` („Das Terminal weiß es nicht. hobex kann die Zahlung nachsehen.“), `split.clarify_not_asked` („Das Terminal konnte nicht gefragt werden ({reason}). Bitte später erneut klären.“), the new `split.clarify_busy` („Das Terminal ist gerade belegt. Bitte gleich erneut klären.“) and `split.clarify_no_answer` („Das Terminal hat nicht geantwortet. Bitte später erneut klären.“) or the new `split.clarify_manual` („Das Terminal kann es nicht sicher sagen. hobex kann die Zahlung nachsehen.“) when the terminal was not asked at all – and the full reference as the label `split.clarify_reference` („Kennung {reference}“); `split.clarify_charged` and `split.clarify_not_charged` report the terminal's answer. New message `card_payment.unclear_short` („Kartenzahlung {amount} unklar – bitte klären. Kennung {reference}.“) for a card that already stands in the list to be clarified (warning corner, a new payment blocked by it); the reference may be shortened there, the window and the list carry it in full. `card_payment.unknown` and `card_payment.unknown_with_id` are unchanged and remain the sentence for a card that is not in such a list. Reason: the long sentence stood in the window, in the warning corner and in the blocking message at once; the owner chose „short with reference“ (11.11.2026).
- **Reason line in the clarify window** (both sides): one short message per reason with a fault at or after the hobex host (`isHostUncertainReason`; key = reason in snake_case) – `split.clarify_reason_host_fault` („Grund: Störung zwischen Terminal und hobex.“), `split.clarify_reason_host_timeout`, `split.clarify_reason_internal_error`, `split.clarify_reason_approved_with_condition` – and `split.clarify_reason_terminal` („Grund: Das Terminal meldete „{text}“ (Code {code}).“) for a code without a fixed meaning. The register shows it as a grey line under the state line; the warning corner keeps only `card_payment.unclear_short`. Reason: the owner chose one sentence for the corner, but the cashier must not lose why the outcome stayed open.
- **hobex support** (`./payments`): `HOBEX_SUPPORT` (`phone` `+43 662 2255-88`, `display` `0662 2255-88`, `availability` `24/7`; the owner's statement of 11.11.2026, extension 88 of the hobex head office +43 662 2255-0) and the labels `hobex_help.*` (both sides) for a window of its own: the number to tap with its availability („24/7“ from `HOBEX_SUPPORT.availability`), and under „Das fragt hobex“ what hobex asks on the phone – TID, reference, amount, time, message, protocol, address, serial number (only what the register knows; a row without a value is left out) – plus „Angaben kopieren“. Meant only where hobex can help (fault at the hobex host, terminal not in operation, wrong TID, the terminal answered and does not know the outcome), never for errors in the own network or at Kasseneck Connect. Reason: the owner wanted the number in a clean window with the data support asks for, not as a bare line (12.11.2026).
- **HPS texts without the terminal receipt** (both sides): the hobex HPS terminal prints no receipt the cashier could check (owner, 12.11.2026). New messages `card_payment.unknown_hps`, `card_payment.unknown_with_id_hps` („… Die Karte kann belastet sein: erst klären, dann neu kassieren.“), `split.card_reverse_failed_hps`, `split.card_reverse_unknown_hps`, `split.card_already_reversed_hps` say what to do instead of where to look; the clarify lines above name hobex or a later retry. `HPS_REASON_HINTS.approvedWithCondition` now says „weiß hobex“ instead of the terminal receipt. The texts without `_hps` stay for other terminals and keep their 1.0 wording (rename guard).
- **Card tips in three stages:** `PosBusinessSettings.tipCardKeptMode` (`ask` | `always` | `never`, optional like `tipKeptMode`), `tipCardKeptByDefault` (the switch's default at stage `ask`) and `tipSelfPayout` (emergency off switch, missing = on). Readers `posTipCardKeptMode`, `posTipCardKeptByDefault`, `posTipSelfPayout`; `tipKeptFor(business, wanted, method)` takes a third argument `'cash' | 'card'` (default `'cash'`, unchanged behaviour) and decides the card stage from the card fields. "Kept" means for a card tip: the employee takes the amount in cash out of the drawer. The settings only take effect at accounts the backend has switched to card tips via the register (`cashregister.cardTips` at login). Reason: the owner chose the same three stages for card tips as for cash tips; the register says in one line what happens to the money.
- **`tipStatus(method, kept)`** (`./pos`): the one line at checkout and on the done page, keyed by payment kind and outcome (`tip.line_cash_kept` "{amount} gleich einstecken", `tip.line_cash_open` "{amount} in der Lade lassen", `tip.line_card_kept` "{amount} aus der Lade nehmen", `tip.line_card_open` "{amount} später auszahlen"); the text comes from `labelText(key, { amount })`. Reason: both registers must say the same words, and the line says what really happens, not the stage.
- **`getMyTipBalance({ drawerId? | cashregisterId? })`** (register path `/api/v3`, read without effect): "Mein Trinkgeld" of the logged-in person — `openCents` (negative when paid out too much), `keptTodayCents`, `claimScope` (`per_drawer` | `per_person`, `TIP_CLAIM_SCOPES`), `currency` and `otherDrawers[]`; type `TipBalance`. Only a personal login; a shared device login or the owner gets `not_a_person_login` (appended to `POS_ERROR_CODES`). Reason: every employee sees her own stand and pays herself out.
- **`ShiftTipTotals.cardTipsTakenCents`** (optional, sent only when not 0, part of `paidOutCents`), `shiftTipLines` prints the line `shift_receipt.tip_card_taken` "davon Kartentrinkgeld" after "schon genommen", `EXPECTED_PART_KEYS` gains `card_tips_taken` (`shift.part_card_tips_taken` "Kartentrinkgeld bar genommen", expected = … − card tips taken) and the Z-/X-receipt data carry `cardTipsTakenCents` (sum) when there is any. Shared cases in `fixtures/shift-cases.json` (two new) and the new contract file `fixtures/stored/card-tip-cases.json` (drawer arithmetic per receipt, replayed by the backend; here `tipLines` and `tipStatus`). Reason: the drawer's expected cash drops by the card tips taken in cash, and the receipt must show why.
- **Texts** for the done page (`done.tip_*`), "Mein Trinkgeld" (`my_tips.*`), the cancellation line `cancellation.tip_deducted` "{amount} Trinkgeld werden vom Guthaben von {name} abgezogen", the settings (`tip_card_kept_mode.title`, `tip.card_kept_setting`, `tip_self_payout.title`) and the hints `tip.card_kept_setting_hint`, `tip.self_payout_hint`, `tip.overpaid_hint`, `tip.terminal_hint`. Same wording as the backend spec.
- **Z-/X-receipt line for card tips taken:** `shiftReceiptLayout` prints `shift.part_card_tips_taken` "Kartentrinkgeld bar genommen" with the negative sum (`ShiftSummaryReceipt.cardTipsTakenCents`) right after "Bar aus Verkäufen", also blind (like the movements); without the field or with 0 the receipt stays byte-identical (all existing goldens unchanged). The per-person line `shift_receipt.tip_card_taken` is shortened to "davon Kartentrinkgeld" so it fits one line on 80 mm. New goldens `expected/shift-{interim,close}-card-tips.*` with their own manifest `fixtures/shift-receipts-card-tips.json` (contract case + shallow `overlay`), so `shift-receipts.json` stays byte-identical. New label `tip_payout.nothing_open` "nichts offen" (instead of "erledigt" at accounts with card tips through the register). `tip.card_kept_setting_hint` now says when "kept" works for a card tip at all (open shift, enough cash in the drawer, employee sees the drawer balance; otherwise it stays open). Reason: start + cash + movements must add up to the expected cash on the receipt, too.
- **Stage 3 (register surfaces):** `RegisterDeviceUsers.cashregister.cardTips` (`true` only when the account runs card tips through the register; missing otherwise, then the register stays exactly as before). `TIP_CLAIM_SCOPE_LABELS` (`per_drawer` | `per_person` -> `tip_claim_scope.*`, also in `fixtures/pos-texts.json` as `tipClaimScopeLabels`) with the title `tip_claim_scope.title` and the hint `tip_claim_scope.hint` for the customer area, and `my_tips.payout_not_allowed` for "Mein Trinkgeld" without the right to pay out. Reason: the register needs to know whether the account is switched over before it shows the card stage, the done-page line and "Mein Trinkgeld"; the customer area sets where the open claim is kept (F2).
- **Contract:** `fixtures/v3/*` taken over from the backend (vocabulary entries `getMyTipBalance`, `tipCardKeptMode`, `tipCardKeptByDefault`, `tipSelfPayout`, catalogs `KASSE_BETRIEB_WERTE.tipCardKeptMode`, `TRINKGELD_ANSPRUCH`, expected part `card_tips_taken`, error code `not_a_person_login`), `fixtures/surface.json` lists the call.
- **„genommen“ instead of „schon genommen“** (both sides, owner 12.11.2026): `shift_receipt.tip_paid_out` (X/Z receipt, cash status) now reads „genommen“, `my_tips.kept_today` „Heute genommen“, and the two keep-setting hints say „gilt als genommen“. Shorter, and the same word on the receipt, in the register, the panel and the shift PDF. Shift receipt fixtures, print goldens and the two twin byte digests of the Z receipt with take-out are redrawn; the Dart twin pulls them with the texts.
- `fixtures/surface.json`, `pos-texts.json`, `invoice-texts.json`, `hobex-hps-codes.json` and `invoice-api.schema.json` regenerated for the version.


## 1.36.0 - 2026-11-11

Deposit on invoice and credit-note positions, and the EWP report (single-use deposit report) through the API key. Additive; every existing call, invoice and golden behaves as before.

- **`items[].deposit` on `issueInvoice` and `createCreditNote`:** a position that carries `deposit` is a deposit line for the position `depositFor` (index in `items`, 0 to 499). Types `InvoiceItemDepositInput` (`depositTypeId`, `depositFor`, optional `gtin` of 8 to 14 digits, optional `ownFilling`) at `IssueInvoiceItemInput.deposit` and `CreditNoteItemInput.deposit`; `InvoiceItemDeposit` (the same plus `depositKind`, `single_use | reusable`, set by the server) at `InvoiceItem.deposit`, read with `getInvoice` and absent on every position without deposit. The contract field `DEPOSIT_ITEM_FIELD` (`./invoice`) equals the backend field field by field; the string field type of the contract knows `pattern` now (the GTIN), written to `fixtures/invoice-api.schema.json` as `pattern`. The five error codes `deposit_not_enabled`, `deposit_type_not_found`, `deposit_set_by_server`, `invalid_deposit_quantity` and `invalid_deposit` are appended to `INVOICE_ERROR_CODES`; the existing order is unchanged. New examples `issue-invoice-deposit.json` and `issue-error-deposit.json`. Reason: a merchandise system that invoices beverages must be able to bill the deposit as its own lines, and the server prints and reports them.
- **Texts for the invoice with single-use deposit** (`fixtures/invoice-texts.json`, de and en): `pdf.totals.single_use_deposit`, `pdf.totals.head_rate`, `pdf.totals.head_net`, `pdf.totals.head_vat` (head of the tax table, which gets a 0 % row for single-use deposit) and `einvoice.exemption.single_use_deposit` (UStR Rz 8). Same wording as the backend.
- **EWP report** (`/v3`, API key, only for businesses with the filler role; no cash-register token needed): `getEwpReport({ month })` returns the report of a month `YYYY-MM` (`dueDate`, `provisional`, `test`, `lines[]` per GTIN with `domestic`, `foreign` and `sources` of the quantity, `warnings[]`, `extraQuantities[]`, `downloadedAt`); `downloadEwpReport({ month })` returns the CSV for the upload (`{ csv, filename, contentType }`, calls `getEwpReport` with `format: 'csv'`; a closed month counts as downloaded afterwards); `setEwpExtraQuantities({ month, extraQuantities })` replaces the extra quantities of the month (own consumption, sampling, donation ...; an empty list clears them) and returns the new report. Types `EwpReport`, `EwpLine`, `EwpWarning` (`code`: `gtin_not_registered`, `foreign_not_reportable`, `master_data_missing`, `negative_quantity`, `invalid_posting`; `country` is `null` for an extra quantity without a country), `EwpExtraQuantity` (`by` is the uid of the login or `'api'`), `EwpExtraQuantityInput`, and the lists `EWP_REASONS` (`own_consumption`, `sampling`, `donation`, `theft`, `free_goods`, `stocktake`, `return`, `external_system`, `other`) and `EWP_WARNING_CODES`. An answer that is not a report throws `KasseneckValidationError` (scope `response`), an empty or missing month and an `extraQuantities` that is not a list throw before sending (scope `request`). Both calls are repeatable (`CALLS_WITHOUT_EFFECT`, `'repeatable'`), not "unknown outcome". Reason: the report is due on the 5th of the following month, and a merchandise system that fills the beverages itself reports from its own data.
- **`apiKeyAuth` needs no cash-register token for calls without a register (listDepositTypes, EWP report):** `cashregisterToken` is optional; without it the header `cashregister-token` is not sent, an empty or blank text still throws `KasseneckAuthError`, and a call that needs a cash register answers `cashregister_token_missing`. Reason: an integrator with only an API key and no register must be able to use the deposit and EWP calls. A token that is passed behaves as before.
- **Corrections of doc comments (no change of behavior):** The server derives deposit from the articles only when `autoDeposits` is `true`, not by default (the comment said the opposite). `listDepositTypes` and `apiKeyAuth` say that those calls need no cash-register token.
- **Contract:** `fixtures/v3/*` taken over from the backend (vocabulary entries `getEwpReport`, `setEwpExtraQuantities`, the five deposit error codes), `fixtures/surface.json` lists both calls. In the tests, the deposit types of `listDepositTypes` have the shape the server sends (`active`, no container type and rate 0 for single-use).
- `fixtures/surface.json`, `pos-texts.json`, `invoice-texts.json`, `hobex-hps-codes.json` and `invoice-api.schema.json` regenerated for the version.

## 1.35.1 - 2026-11-10

Fixes in the hobex HPS card payment through Kasseneck Connect (`./payments`). The first two were measured at the test terminal 3600335 (HPS 1.14.4, firmware 7.3.6, `tecstest.hobex.at`) on 10.11.2026; the reversal fix follows from the same lesson.

- **An accepted abort no longer means "nothing charged".** Until now the clarification of a payment or refund without an answer (transport error, timeout, an answer without a decision) read `responseCode '0'` on `POST /api/transaction/abort` as proof that the transaction was still abortable and returned `declined` with reason `aborted`, without asking the status. Measured: an abort sent four seconds into a contactless payment of 0.01 EUR was answered with `'0'` "Authorized" after 0.18 s, and the running payment still ended **approved**; the status query afterwards said approved as well. Read as `declined`, the till would have said "nothing charged, try again" for a charged card. Now the answer to the abort decides nothing and only goes into `steps` (the entry starts with "Abbruch angenommen (0)" and says that this does not tell whether the card was charged); the status query always follows: `'0'` -> `approved` with the status answer as `response`, a conclusive code (e.g. `9011` canceled) -> `declined`, `9027` -> keep asking, and only after an answer with a code to the payment the two-`9027` rule makes it `declined`. A payment without any answer, an accepted abort and a status that stays `9027` now ends as `unresolved` instead of `declined`: while a payment runs the status also answers `9027`, and how long an approval can still arrive after an accepted abort is not measured. When the till aborts a running payment itself (its own `abort` call while `pay()` still waits), the answer to the payment decides, as before; `pay()` never reads that abort's answer. Reason `aborted` now only comes from a terminal code (`100002`).
- **A confirmed reversal after a host fault no longer means "nothing charged" either, and it now reverses the tip too.** After a host code that asks for a reversal (`sendReversal`, e.g. `9908`), `pay()` used to return `declined` with reason `voidedAfterHostFault` as soon as the void answered `'0'`, without asking the status. Like the abort, that answer alone proves nothing. Now the status query always follows: `9011` (canceled) -> `declined`, with reason `voidedAfterHostFault` if the void may have worked, `canceled` if it provably did not (then something else canceled the payment, and `steps` says so instead of "the reversal took effect"). Unless the void was provably not executed, a `'0'` in the status is no statement either (the void may still be on its way or may not have taken effect); it counts as "nothing new" like `9027`, and two of those end as `unresolved`. "Provably not executed" is an explicit positive list: not sent (`HpsPreflightError`, Connect refused it before the terminal; the trail now says so instead of "whether it worked is open"), not accepted (HTTP 409), or refused with a conclusive code that rejects the request itself (`rejectsRequest`, e.g. `9002`, the only one measured on a void, 27.08.2026), denies the cancellation (`cancelDenied`: `9023`, `9222`) or refuses the amount (`amountInvalid`). Everything else may have worked, explicitly codes that themselves mean "reversed" or "canceled" (`8009`, `100029`, `3053`-`3063`, `9032`, `9011`), abort codes (`100002`, `17`, `8004`), host declines and unknown codes. The reversal amount is now what the terminal charged, `amountCents + tipCents` (as the till's own refund does), not `amountCents` alone. Not measured at the device: the reversal after a host fault and a reversal amount with tip.
- **TID without leading zero.** The TID printed on the receipt and shown on the device has eight digits with a leading zero (`03600335`); the HPS only accepts it without (`3600335`) and answers diagnosis and payment with `100108 "Invalid TID"` otherwise (`003600335`, `0360033` and `36003350` as well). The Connect client now writes the TID once, for every call (payment, status, abort, refund, cancel, diagnosis), without surrounding white space and leading zeros (`normalizeHpsTid` in `connect-client.ts`, not exported from `./payments`). Only a TID of digits with at least one digit other than `0` is rewritten; anything else, the probe TID `0` and a TID of zeros only go out unchanged (Connect refuses a TID that is not digits only with `bad_request`, the HPS an unknown one with `100108`; in both cases nothing is charged). White space means ASCII only (space, tab, LF, CR, VT, FF), the same fixed list as in Dart, because JavaScript and Dart trim Unicode white space differently (U+0085). A TID that is not a string (a caller without type checks passing a number) also goes out unchanged, so Connect refuses it before the terminal (`HpsPreflightError`) instead of a throw inside the payment turning into an open outcome. The caller's target object is not changed. The doc comment that claimed leading zeros were tolerated is corrected.
- **Contract:** new file `fixtures/hobex-hps-cases.json` with the TID cases, receipt cases (`hobexReceiptFromHps` + `hobexReceiptToCardPaymentData` on the full measured payment answer and on a status answer in the v2 form from the shortened 10.11. notes: `aid`, `cvm` as number, `currency: null`; whether `transactionId` is missing there is assumed, not measured, so it is checked with and without) and the clarification cases built from the measured answers, among them the reversal cases (and `reversalAnswers`: every listed answer to the void, once with an approval and once with `9011` in the status), a later approval after two `9027`, a till abort answered with `100002` and an abort answered with HTTP 404; the Dart twin computes the same cases. Card data in the contract and in the tests is a test card (`541333******0021`, expiry `2912`); the real card data of the test terminal (number, expiry, cryptogram, VU) is removed from `fixtures/` and `test/`, in `fixtures/receipts/card-hobex-hps.json` the expiry only (the printed bon and all goldens are unchanged, only its input hash in `manifest.json` moves); real approval and receipt numbers of the test terminal in the tests and doc comments are replaced by invented ones or dropped.
- `fixtures/surface.json`, `pos-texts.json`, `invoice-texts.json`, `hobex-hps-codes.json` and `invoice-api.schema.json` regenerated for the version.

## 1.35.0 - 2026-11-10

Printer catalog for setting up a receipt printer through Kasseneck Connect with one click. Additive; every existing call, receipt and golden behaves as before.

- **`printerCatalogEntry(model: string | null | undefined)`** (`./pos`) returns the approved catalog entry for a model name as Connect reports it (mDNS, `GS I`), or `null` for an unknown model; `undefined` is allowed because Connect leaves `model` out of a find it cannot name. **`printerCatalogSettings(entry)`** returns what the entry proposes for the first setup: `device` (`paperSize`, `codePage`, `cut`, `qrMode`, `drawerEnabled`), sendable as it is with `setMyRegisterDeviceSettings`, and `paperSizeNeedsCheck`. Reason: the boss should set up a known printer without knowing paper width, code page or QR mode; an unknown model only asks for the paper width.
- **Paper width:** an entry lists the paper size settings that fit the model (`paperSizes`; another roll needs the paper guide and a printer setting) and its factory setting (`values.paperSize`), plus `nativeCharsPerLine`, the font A columns the printer has at its factory setting (data sheet). No size in `paperSizes` may lay out more characters than that. When there is more than one, `paperSizeNeedsCheck` is `true`: the proposed width is only the factory setting, and the till confirms it with a test print at the first setup. `drawerEnabled` (from `drawerKick`) is only a proposal for the first setup as well; the till never overrides a choice the boss made.
- **Only approved entries count.** An entry that is not approved behaves like an unknown model. Approval needs a complete device test: date, Connect version, printer firmware, who tested, every value field checked (`checked`, the code page with € and umlauts) and a print at every paper width (`checkedPaperSizes`).
- **Starting stock**, not approved yet, so `printerCatalogEntry` answers `null` for every model until a device test approves an entry in a later version: Epson TM-m30III, TM-m30II and TM-T20III (80 mm and 48 characters by default, 58 mm with the paper guide according to the Epson data sheet), TM-m10 (58 mm only, 32 characters) and TM-T88VI, TM-T88VII; all with drawer port, QR from the printer, CP1252. The TM-T88 models print at 180 dpi (512 dots on 80 mm, font A 42 columns), so 48 characters do not fit: they get the till's 32-character layout (`paperSize: 'mm58'`, the 384 dots of `GS W` fit into their 512) even with 80 mm paper, never propose `mm80` and need no width confirmation, until there is a 42-character setting.
- **Model names are normalized** before matching: `a-z` to upper case (ASCII only), any other character outside ASCII that is neither punctuation nor white space (`Ï`, `ı`, `é`, `®`, `ﬀ`) makes the name unknown, every run of other characters than `A-Z`/`0-9` becomes one `-`, none at the edges, and one leading manufacturer of the catalog (`EPSON-`, the longest first) is dropped. `TM-m30III`, `EPSON TM-m30III`, `tm m30iii` and `(EPSON TM-m30III)` find the same entry. Separators stay as one `-` instead of disappearing, because `TM-T20II-i` is a model of its own and would otherwise match `TM-T20III`; written without the hyphen (`TM-T20IIi`) it cannot be told apart. Matching is exact: `TM-m30III-H`, `TM-T88V` or `TM-m30` are unknown.
- **Values only from the device settings:** `cut` is `partial` or `none` (what the till offers), `qrMode` `escpos` or `raster` (`auto` means "not decided" and says nothing about a model), and `charsPerLine` must match the factory paper size (`CHARS_PER_PAPER_SIZE`: 32 for `mm58`, 48 for `mm80`).
- **Contract:** new file `fixtures/printer-catalog.json` with the entries, the value sets and the test cases (normalization, lookup with the shipped catalog, with every entry approved, with some approved and with a catalog of its own with overlapping manufacturers, proposals, catalog problems such as a match name in two entries, a paper size wider than the printer or an incomplete device test). The Dart twin computes the same cases. The catalog itself is checked only by the tests; at run time nothing is repaired or dropped silently.

## 1.34.0 - 2026-11-09

Read the deposit types of a business with the API key: new `listDepositTypes()` on the API client (`/v3` only, right `read`, no effect). Additive; every existing call, receipt and golden behaves as before.

- **`listDepositTypes(): Promise<DepositSettings | null>`** returns the `deposit` block of `getKasseSettings` (`singleUse`, `reusable`, `depositTypes[]` with `id`, `kind`, `name`, `type`, `amounts[{ from, cents }]`, `returnRate`, `used`), read with `posDepositSettingsFromWire`. Deposit switched off is not an error: the answer is `null`, which tells a merchandise system that it must not send deposit lines. An answer where `deposit` is missing or neither `null` nor an object throws `KasseneckValidationError` (scope `response`), never a silent `null`. Reason: a third-party merchandise system needs the deposit types of the business to send correct deposit lines.
- **Contract:** `unfixTerminal` and the codes `terminal_fixed`, `terminal_device_fixed` (fixed TID per device) are known by name (call lists, `TERMINAL_ERROR_CODES`); a typed method follows. `listDepositTypes` needs no till token.
- `fixtures/v3/*` taken over from the backend (vocabulary entry `listDepositTypes`), `fixtures/surface.json` lists the call.

## 1.33.0 - 2026-11-09

Card terminal and the browser till on a Mac (Chrome as an installed app, Hobex HPS and printer through Kasseneck Connect). Additive; receipts, bons and every existing call behave as before (all goldens unchanged).

- **`terminal_unreachable` is "nothing sent":** new list `TERMINAL_UNREACHABLE_CONNECT_CODES` (`./payments`) next to `PREFLIGHT_CONNECT_CODES`. Connect sends the code only when the TCP connection to the terminal never came up (refused, no route, timeout while connecting), before any byte; the HPS client now throws `HpsPreflightError` (`connectCode: 'terminal_unreachable'`) for it on payment, refund and cancel, without abort or status polling. Reason: the till can say "nothing charged, try again" instead of "unclear, check the terminal receipt" when the terminal is simply off or in another network. Older Connect versions never send it; their `terminal_offline` stays `HpsConnectTerminalError` (unclear: the connection may also have dropped after sending), and any unknown code stays unclear (positive list). During clarification (abort, status) the code says nothing about the payment and is treated like any other failed call.
- **HPS card data on the receipt:** `hobexReceiptFromHps` (terminal response -> `HobexReceipt` with provider `hobexHps`, `cvm` as number, `null` fields as empty text) is now exported from `./payments`; before it was only reachable inside the package, and the browser till used `fromHobexReceiptPayload`, whose fixed provider `hobexCloudApi` dropped `approvalCode`, `cardExpiry`, `cardIssuer`, `amount` and `currency` from `hobexReceiptToCardPaymentData` on every HPS receipt. `fromHobexReceiptPayload(payload, provider?)` takes the provider as an optional second argument (default `hobexCloudApi`, unchanged); its doc points HPS callers to `hobexReceiptFromHps`. The printed bon does not use these fields, so it stays byte for byte the same.
- **Texts (browser till only):** message `connect.local_network_blocked` (Chrome's "Local network access" denied for the till: the till finds no Connect, and installing does not help; the sentence gives the way to allow it), messages `terminal.several_found` (placeholder `hosts`) and `terminal.tid_not_found` (`hosts`, `tid`) for a terminal search with several hits where no single one confirms the TID of the device.
- `fixtures/surface.json`, `pos-texts.json`, `invoice-texts.json`, `hobex-hps-codes.json` and `invoice-api.schema.json` regenerated for the version.

## 1.32.1 - 2026-11-09

Fix: a deposit payout (a receipt whose amount due is negative because of returned empties) is no longer refused before sending. `sellReceipt`/`createReceipt` accept one negative cash payment when the items contain a `deposit_return` line, with no `tenderedCents` and no `tipCents`, and at most the sum of the return lines. Reason: the server allows this payout (`istLeergutAuszahlung`) but the client check demanded `amountCents > 0` unless the receipt was a voucher payout. Without empties a negative payment is still refused; empties with a positive amount stay an ordinary sale.

Fix: an article marked as external voucher with a non-empty deposit list is refused (`article_external_voucher_invalid`, reason `deposit`), like the backend; an empty or missing list stays allowed. Reason: the client check did not know the deposit rule of `pruefeArtikel`.

## 1.32.0 - 2026-11-09

Deposit and returnable empties at the till (backend November 2026): the server adds the deposit lines, the till previews them, takes empties back, and the bon prints them. Additive; articles, groups, settings and receipts without the new fields read, send and print exactly as before (all existing goldens unchanged).

- **Receipt lines** `ReceiptItem.kind` `'deposit'` / `'deposit_return'` (stored `pfand` / `pfand_rueckgabe`), with `depositTypeId` (`pfandartId`), `depositFor` (`pfandZu`), `depositKind` (`pfandArt`, `single_use | reusable` from `einweg | mehrweg`), `perUnit` (`jeStueck`), `gtin`, `ean`, `ownFilling` (`eigen`), `codes`; `isDepositItem`, `isDepositReturnItem`. A deposit line sent with an `articleId` is refused (`invalid_deposit`); a deposit without `articleId` and a return line are allowed. Read deposit lines carry `perUnit` and `depositKind`, which the server sets: do not send them back as a wish to `createReceipt`. Reason: the deposit belongs to the article and the server books it; the till only shows it.
- **Create options** `autoDeposits?` and `onPremises?` (booleans, sent only when given). Receipt level `Receipt.onPremises` (`vorOrt`) and `Receipt.sharedReturnPoint` `{ name, address }` (`pfandStelle`).
- **Deposit data** (`./pos`): lists and types `DEPOSIT_KINDS` / `DepositKind` (`single_use | reusable`), `DEPOSIT_TYPES` / `DepositContainerType`, `DEPOSIT_RETURN_MODES` / `DepositReturnMode`, `DEPOSIT_ON_PREMISES_DEFAULTS` / `DepositOnPremisesDefault`; types `DepositAmount`, `DepositType`, `DepositSettings`, `DepositEntry`, `DepositSharedReturnPoint`, `CashRegisterDeposit`; readers `posDepositSettingsFromWire`, `depositEntriesFromWire`, `cashRegisterDepositFromWire`. `PosArticle.deposits` and `ArticleGroup.deposits` (`DepositEntry[] | null`, always set by the reader), `PosSettings.deposit` (absent without block), `cashregister.deposit` from `listRegisterUsersForDevice`. Permission `RegisterUserPerms.depositReturn` and `depositReturnOf(perms)` (root and `./pos`; missing = allowed, only an explicit `false` blocks).
- **Preview like the server** (`./pos`): `depositsFor(article, group)` (article before group, `[]` = no deposit, external voucher articles none), `depositAmountOn(type, day)`, `viennaDay(nowMs)`, `withDepositLines(items, input)` (same floating-point steps as the server; result `DepositPreviewResult`: `{ ok: true, items }` or `{ ok: false, code }` with `DepositPreviewErrorCode`), `depositReturnLine(type, quantity, options)`; types `DepositPreviewInput`, `DepositPreviewItem`, `DepositPreviewLine`, `DepositPreviewArticle`. Cases `fixtures/deposit-cases.json`: byte for byte the backend's `deposit-cases.json`.
- **Return codes** (`./pos`): `learnReturnCode(transport, { gtin, depositTypeId })` (`learnMyLeergutCode`), `listReturnCodes(transport)` (`listMyLeergutCodes`), `matchReturnCode(code, input)` -> `ReturnCodeMatch` (`{ entries: ReturnCodeEntry[] }` or `{ unknown: true }`) with `ReturnCodeInput` (`articles: ReturnCodeArticle[]`, `groups: ReturnCodeGroup[]`, learned `ReturnCode[]`, deposit types); order: learned, GTIN at a deposit entry, article `ean`/`number`/`internalCode`, else unknown. Cases `fixtures/return-code-cases.json` belong to this package (invented, check-digit-correct GTINs).
- **Till calls:** `learnMyLeergutCode` and `listMyLeergutCodes` join `ALL_CALLS` and `POS_CALLS` (the till way only, for register users with the permission `depositReturn`); `learnMyLeergutCode` is in `UNKNOWN_OUTCOME_CALLS`, `listMyLeergutCodes` is read-only in `CALLS_WITHOUT_EFFECT`.
- **Amount due:** `receiptDueCents` / `receiptDueBreakdown` keep deposit and empties out of discount and voucher cover, put them unreduced into the bucket of their rate (single-use at 0 % = zero) after the promo step; `distributeDiscount` skips them; vouchers never cover deposit or return lines. `ReceiptDueBreakdown.payout?: 'deposit'` marks a pure empties payout. Reason: deposit is a pass-through, no discount base and no voucher currency.
- **Bon:** deposit as a sub line (`  + `) below its item and add-ons, empties as an own line with a negative amount, line „Pfand, nicht steuerbar“ below the tax table (only with single-use at 0 %), footer „Leergut-Rückgabe: <name>, <address>“, a pure empties receipt titled „Leergut-Rückgabe“ and „Bar ausgezahlt“. New goldens `deposit` and `deposit-return`.
- **Errors:** `RECEIPT_ERROR_CODES` gains `deposit_not_enabled`, `deposit_return_not_offered`, `deposit_set_by_server`, `deposit_type_not_found`, `deposit_type_not_issued`, `invalid_deposit`, `invalid_deposit_quantity`, `invalid_item_kind`; `POS_ERROR_CODES` gains `deposit_follows_item`, `deposit_not_enabled`, `deposit_return_not_offered`, `deposit_set_by_server`, `deposit_type_in_use`, `deposit_type_not_found`, `deposit_type_not_issued`, `filler_role_required`, `invalid_deposit`, `invalid_deposit_quantity`, `invalid_item_kind`, `too_many_deposit_types`. `deposit_follows_item` (cancellation) is not in `CANCELLATION_ERROR_CODES`, yet `depositErrorMessage` knows it. Stored vocabulary `deposit`/`deposit_return`, `single_use`/`reusable` and the field names above in `./stored`.
- **Texts:** `DEPOSIT_ERROR_MESSAGES` (code -> message key) / `depositErrorMessage(code)` (returns the message key, `undefined` for any other code; resolve it with `messageText`; eight codes, short sentences without legal language; also `depositErrors` in `pos-texts.json`), message `deposit.changed`, labels `deposit.return`, `.payout`, `.offset`, `.unknown_code`, `.over_usual`, `.on_premises`, `.takeaway`, `.sum`.
- Contract `v3` re-fetched (deposit blocks, fields, catalogs and codes), `fixtures/surface.json`, `pos-texts.json`, `invoice-texts.json` and `hobex-hps-codes.json` regenerated for the version.

## 1.31.0 - 2026-11-08

External vouchers at the till: a tile sells an external voucher, the payment screen redeems one through the same code field, the payout sheet switches between own and external, the cancellation flow warns. Additive; articles, groups and receipts without the new field read, print and send exactly as before (all existing goldens unchanged).

- **`PosArticle.externalVoucher`** (`'multi_purpose' | 'single_purpose' | null`, type `ArticleExternalVoucher`, stored `fremdgutschein` = `mehrzweck | einzweck`): the article is a tile for an external voucher. The till asks for the voucher number (and the amount without a price) and sends a `vouchers[]` entry `{ source: 'external', action: 'sell', type, number, amountCents, vatRateBp? }` instead of an item. The reader always sets it; an unknown value becomes `null` (as on the server's `/v3` edge, also in `./stored`). Reason: a business with its own voucher system sells its vouchers at the till; the tile replaces typing the kind every time.
- **Article rules** `checkExternalVoucherArticle` / `checkExternalVoucherValue`, twin of the backend's `fremdgutschein-artikel-core` (`pruefeArtikel`/`pruefeWert`): reasons `EXTERNAL_VOUCHER_ARTICLE_REASONS` in the server's order (`invalid_type`, `service_voucher`, `add_ons`, `stock_tracked`, `reference`, `asks_quantity`, `rate_required`, `invalid_rate`, `price_required`) – the `data.grund` of `article_external_voucher_invalid` (`ARTICLE_EXTERNAL_VOUCHER_INVALID`). Single-purpose needs a rate of the till (`ARTICLE_EXTERNAL_VOUCHER_VAT_RATES`, percent: 20, 13, 10, 4.9, 0, 19; 0 = sold exempt). Contract cases `fixtures/external-voucher-article-cases.json`, byte for byte the backend's `fremdgutschein-artikel-faelle.json` (for the article editor of the customer area and the Dart package). Saving articles stays in the customer area (`createMyArticle`/`updateMyArticle` with the inner name, no `/v3` edge); the inventory API `createArticle`/`updateArticle` does not carry the field, the server refuses it there.
- **Tile lock** `externalVoucherTileBlock(article, externalVouchers)`: `not_enabled` (release `off` or unknown) or `type_not_enabled` (single-purpose without `all`), the same rule the server applies to the receipt; sentences in `EXTERNAL_VOUCHER_TILE_MESSAGES`.
- **Own code look-alikes** `ownVoucherCodeShape(text)` -> `'valid' | 'checksum' | 'length' | 'none'` (`OWN_VOUCHER_CODE_SHAPES`, type `OwnVoucherCodeShape`, root and `./pos`): read like `checkExternalVoucherNumber` (edge trimmed, `.`, `_`, `/` as `-`, then the normalisation of `VoucherCode`). `checksum` = 12 characters of the code alphabet with a wrong check symbol, `length` = pattern `4-4-x` with real hyphens (never `.`, `_`, `/`: `WEIN.2026/7` asks nothing) but not 12 characters. Reason: a twelve-digit web shop number looks like an own code; the till asks („Sieht aus wie ein Kasseneck-Code, ist aber keiner. Als fremden Gutschein verwenden?“, `external_voucher.looks_like_own_code`, button `external_voucher.use_as_external`) instead of refusing it. Only `valid` is refused by the server (`external_voucher_number_is_own_code`).
- **Add-on tiles:** `isSelectableAddOn` gains the reason `external_voucher` (`ADD_ON_BLOCK_REASONS`): an external voucher article is never an add-on (it would be booked as a normal line). `fixtures/add-on-cases.json` re-copied from the backend's `zusatz-faelle.json` (article `fremd`).
- **Texts:** messages `external_voucher.not_enabled`, `external_voucher.type_not_enabled`, `external_voucher.looks_like_own_code`, `cancellation.external_voucher_check`, `settings.external_vouchers_hint`, `external_voucher_article.*` (one per reason plus `invalid`, mapped in `EXTERNAL_VOUCHER_ARTICLE_MESSAGES`, `externalVoucherArticleErrorMessage(code, reason)`); labels `external_voucher.number`, `.title`, `.kind`, `.kind_value`, `.kind_service`, `.rate`, `.taxed_with`, `.line_name`, `.use_as_external`, `voucher.payout_source_own`, `voucher.payout_source_external`, `settings.external_vouchers` with its three stages (`EXTERNAL_VOUCHERS_LABELS`), `article.external_voucher`; kind labels in `EXTERNAL_VOUCHER_KIND_LABELS`. Amount and reason reuse `tile_prompt.amount`, `voucher.amount` and `voucher.reason`. `fixtures/pos-texts.json` carries the four new mappings.
- **Tip kept in three modes:** optional `business.tipKeptMode` (`ask | always | never`, `TIP_KEPT_MODE`, type `PosTipKeptMode`, stored `tgDirektModus` = `fragen | immer | nie`; in `POS_BUSINESS_OPTIONAL_CHOICES`, missing or unknown = `ask`). `posTipKeptMode(business)` and the one rule for both tills `tipKeptFor(business, wanted?)` -> `{ showSwitch, kept }` (`TipKeptDecision`): `ask` shows the switch, preset `tipKeptByDefault`, a switch choice wins; `always`/`never` show no switch and keep / leave open. `kept` goes to the receipt as before (the server does not enforce the mode). Labels `tip_kept_mode.title`, `.always`, `.never`, `.ask` (`TIP_KEPT_MODE_LABELS`, also in `pos-texts.json` as `tipKeptModeLabels`), messages `tip.kept_hint` and `tip.open_hint` (the hints both tills had hard-coded). `stored-backend` now compares settings through `mischeBetrieb`/`mischeGeraet`, the merge `getKasseSettings` actually uses.
- **Discount presets (named discount chips):** optional `business.discountPresets` (`PosDiscountPreset` = `{ name, kind: 'percent' | 'amount', percentBp?, amountCents? }`, kinds in `DISCOUNT_PRESET_KIND`, type `PosDiscountPresetKind`; stored `rabattVorlagen` with `art` = `prozent | betrag`, `prozentBp`, `betragCents`; listed in `POS_BUSINESS_OPTIONAL_LISTS`). Present (even empty) the presets are the source of the chips and `discountChips` mirrors their percentages for older tills (`discountChipsFromPresets`: percentages in order, equal values once, amounts dropped); missing = `discountChips` as before. The reader keeps the entries that have the shape of a preset and drops a preset with an unknown kind. `posDiscountPresets(business)` is the effective list (stored presets, else the chips as unnamed percent presets), `discountPresetChipText(preset)` the chip text (`Stammkunde 5,00 €`, `Mitarbeiter-Rabatt 20 %`, `10,5 %`). `checkDiscountPresets(list)` -> `{ ok, value } | { ok: false, code: 'invalid_discount_preset', errors: [{ index, field, reason, message }] }` is the server's rule (at most 5, name 1-24 characters after trimming without control characters, unique ignoring case, percent 0.1-100 in steps of 0.1, amount 0.01-1,000,000.00 EUR, only the value field of the kind); `setMyPosSettings` runs it before sending. Error code `invalid_discount_preset` in `POS_ERROR_CODES`. `./stored` reads the stored list like the server (an invalid list is missing without a note, English kind or field names are unknown inside) and lets the chips follow the presets.
- **Discounts on the shift bon:** `ShiftRunningTotals.discounts` and `ShiftSummaryReceipt.discounts` (`ShiftDiscount` = `{ name, cents, count }`, display only, sent from the first discount on). `shiftReceiptLayout` prints the block `Rabatte` after the non-cash lines (`<name> (n×)`, the amount negative, from two entries on `Rabatte gesamt`, an empty name reads `Rabatt`, a name with amount 0 (fully cancelled) is left out like in the server's list; `discountBlockLines`); without discounts the bon is byte for byte the same. Cases `fixtures/discount-preset-cases.json` (effective list, chip text, mirror, check, bon block) are the backend's `discount-preset-cases.json`, byte for byte.
- **Texts:** labels `discount_presets.*` (title, name, percent, amount, add, remove, limit), `shift_receipt.discounts`, `.discounts_total`, `.discount_line`, `.discount_unnamed`; messages `discount_preset.*` (one per reason, `DISCOUNT_PRESET_MESSAGES`) and `discount.preset_over_total` (an amount chip above the discountable total).
- **Custom discount at the till:** optional `business.customDiscountAllowed` (boolean, stored `rabattFrei`; in `POS_BUSINESS_OPTIONAL_FIELDS`, sent only when stored, missing = `true`). `false` = the till offers only the discount chips, no free amount or percent field; `posCustomDiscountAllowed(business)` (`./pos`) returns the effective value. UI only, the server does not check receipts against it (older tills do not know the switch).
- Contract `v3` re-fetched (`externalVoucher` on articles, catalog `ARTIKEL_FREMDGUTSCHEIN`, `business.tipKeptMode`, `business.discountPresets`, `business.customDiscountAllowed`), `receipt-due-voucher-generated.json` re-generated (only `_source` changed), stored twin hashes re-pinned against the backend.

## 1.30.0 - 2026-11-07

External vouchers and receipt webhooks (backend November 2026). Additive; receipts, requests and settings without the new fields read, send and print exactly as before (all existing goldens unchanged, the generated voucher due cases byte for byte the same).

- **External vouchers** (`Voucher.source: 'external'`, `Voucher.number`): a voucher of another system (merchandise management, web shop) sold, redeemed or paid out at the till. Wish `{ source: 'external', action: 'sell' | 'redeem' | 'payout', type: 'multi_purpose' | 'single_purpose', number, amountCents }`, single-purpose with `vatRateBp` (`EXTERNAL_VOUCHER_VAT_RATES_BP`: the till's rates, `0` = sold exempt), optional `taxedWith` on redeem/payout (1 to 40 characters), payout with `reason`. No balance, no check, no code: the business states kind, rate and amount. Reason: a brewery with its own merchandise management sells and redeems its vouchers at the till; tax must be right and its system books the balance from `receipt.created`.
- **Number rule** `normalizeExternalVoucherNumber` / `checkExternalVoucherNumber`, twin of `gutschein-core.normiereFremdnummer`/`istEigenerCode`: trim a fixed set of white space (ASCII, U+00A0, U+1680, U+2000–U+200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF; not U+0085), no Unicode normalisation, then `^[A-Za-z0-9\-_./]{1,40}$`; a valid own voucher code is refused first (`external_voucher_number_is_own_code`), also with `.`, `_` or `/` between its groups (`7148.FGQA.935K`; only the check reads them as `-`, the number keeps its spelling); look-alikes such as the Kelvin sign U+212A are never folded and make the number invalid. `EXTERNAL_VOUCHER_NUMBER_MAX`, `EXTERNAL_VOUCHER_TAXED_WITH_MAX`, `VOUCHER_SOURCES`, `isExternalVoucher`, `externalVoucherIsValid`.
- **Own wishes** (`voucherIsValid`, `wunschFormGueltig`): `number`, `taxedWith`, `vatRateBp` and `source` are refused when present at all, also as `null` (the server answers `voucher_invalid`); before only a non-null `taxedWith`/`vatRateBp` was.
- **Amount due** (`receiptDueCents`, `receiptDueBreakdown`): external vouchers go through the same tax path as own ones (multi-purpose as flow, single-purpose as minus line in its rate, exempt or small business spread over the basket, payout in its bucket), without balance. New option `externalVouchers` (else `voucherSettings.externalVouchers`; without either only the server checks the release): `off` → `external_voucher_not_enabled`, single-purpose without `all` → `external_voucher_type_not_enabled`, plus `external_voucher_number_invalid`, `external_voucher_number_is_own_code`, `external_voucher_duplicate` in the order of the server.
- **Receipt layout** (bon, PDF, mail): `Gutschein Nr. <number>` instead of the mask; redemption of a single-purpose voucher with the hint `  Einzweck, versteuert mit <taxedWith>` (only with `taxedWith`), multi-purpose after „Zwischensumme“, payout `Auszahlung Gutschein Nr. …` with its reason; never „Rest am Gutschein“. Sale lines come from the server (`Gutschein Nr. W-77 (Mehrzweckgutschein)`, `(Einzweckgutschein 20 %)`). New goldens `voucher-external-redeem` (the example of the spec) and `voucher-external-sale`.
- **Settings:** `PosVoucherSettings.externalVouchers` (`off | multi_purpose | all`, `EXTERNAL_VOUCHERS`, type `PosExternalVouchers`): always set by the reader, missing or unknown is `off` (closes only the external voucher, never the block).
- **Texts:** messages `voucher_error.external_not_enabled`, `.external_type_not_enabled`, `.external_number_invalid`, `.external_number_is_own_code`, `.external_duplicate` (words of the backend), mapped by code in `VOUCHER_ERROR_MESSAGES`.
- **Receipt webhooks:** `INVENTORY_WEBHOOK_EVENTS` gains `receipt.created` and `receipt.cancelled` (`RECEIPT_WEBHOOK_EVENTS`); `parseInventoryWebhookEvent` reads them into `ReceiptCreatedEventData` (`receipt` as `listReceipts` `view: 'full'`, optional `truncated`/`hint`) and `ReceiptCancelledEventData` (`cancellationOf`, `cancelledItems[] { index, quantity }`, `refunds[] { refundOf, amountCents, method }`). Signature check unchanged. `INVENTORY_ERROR_CODES` gains `webhook_event_not_available` (after `server_error`, where the contract has it): an event whose module the account lacks.
- **Deprecated:** the value voucher of the old form with a freely typed code, at wish level only (new type `LegacyValueVoucherWish`, `@deprecated`; `VoucherType.value` stays undeprecated, receipts carry it for every multi-purpose entry); the server still accepts it and answers with `deprecation`, now read into `ReceiptWithCompany.deprecation`.
- `./stored`: voucher entries translate `quelle`/`nummer` to `source` (`external`)/`number` (`ZUSATZ_KATALOGE.GUTSCHEIN_QUELLE`, generated from the contract).
- Contract cases `fixtures/stored/voucher-cases.json`: byte for byte the backend's `gutschein-faelle.json` (inner form); amount due, buckets, rejection code and bon lines of every external case are tested against it. Contract `v3` re-fetched (`GUTSCHEIN_QUELLE`, `externalVouchers`, `deprecation`, receipt events, the six codes), `receipt-due-voucher-generated.json` re-generated (only `_source` changed).

## 1.29.0 - 2026-11-07

Card terminal on the phone: Kasseneck keeps the terminal app's accounts, the terminal IDs (TID) of each business and the code the provider mails when a TID moves to another device. Any app gets access, TID and code over `/v3`; nobody at the device types e-mail, password or TID. Additive.

- **Seven calls** (root and `createKasseneckApi`, only on `/v3`, `PUBLIC_CALLS` now 120; not on the register path yet): `registerTerminalDevice({ label, platform, app, requestedBy? })` -> `{ deviceId, deviceSecret }` (the secret only in this answer); `getTerminalAccess({ deviceId, deviceSecret, platform?, app?, label? })` -> `TerminalAccess` (`available: true`, `username`, `password`, `terminalId`, `terminalName`, `accountId`, `autoCode`, `codeFormat { length, labels }`, `setup { state, since }`, `updatedAt`) or `{ available: false, reason: 'no_free_terminal', terminals[] }` with the TIDs of the own business; `claimTerminal({ …, terminalId, label? })` -> `TerminalAccess`; `requestTerminalCode({ …, platform, requestedBy? })` -> `{ status }`; `getTerminalCode({ deviceId, deviceSecret })` -> `{ status, code?, source?, validUntil?, setup }`; `reportTerminalLogin({ …, terminalId, success, newOnDevice })` and `reportTerminalReady({ … })` answer nothing. Sign-in is the business's `api_key` alone; the `cashregister-token` of `apiKeyAuth` is ignored, an app without a register can use `inventoryKeyAuth`. Reason: three apps share one terminal account and moved TIDs by typing credentials and asking support for the code.
- **Secrets:** `deviceSecret`, `password` and `code` never appear in an error of this package (the device secret goes to the transport as a secret parameter, response checks name only the missing field). Callers must never log them and keep `deviceSecret` in the device's secure storage.
- **Form checked before sending** (`KasseneckValidationError`, `scope: 'request'`): `label` 1-60, `app` 1-40, `requestedBy` 1-80 characters (spaces at the edges do not count, as on the server), `platform` `android|ios`, `deviceId`/`deviceSecret`/`terminalId` not empty, `success`/`newOnDevice` booleans; only set optional fields go out. A later setup state, code status or source arrives unchanged (`(string & {})`).
- **Outcome after a timeout:** only `registerTerminalDevice` (a retry registers another device) and `getTerminalCode` (on Android the answer consumes the code) report `outcome: 'unknown'`. The other five are repeatable and stay `'rejected'`: `getTerminalAccess` (a retry returns the same assignment), `claimTerminal` (claiming the same TID again changes nothing), `requestTerminalCode` (an open request younger than 6 minutes stays, no new one) and `reportTerminalLogin`/`reportTerminalReady` (the same state written again). Same classification as the Dart package.
- **`TERMINAL_ERROR_CODES`** equal to `errorCodes.terminal` of the contract (order included, pinned by a test): `terminal_not_enabled`, `terminal_test_environment`, `terminal_device_unknown`, `terminal_device_blocked`, `invalid_terminal_device`, `too_many_terminal_devices`, `terminal_not_in_business`, `terminal_code_manual`, `terminal_code_rate_limited`, `terminal_not_assigned`, `server_error`. Lists `TERMINAL_PLATFORMS`, `TERMINAL_SETUP_STATES`, `TERMINAL_CODE_STATUSES`, `TERMINAL_CODE_SOURCES`.
- Contract `v3` re-fetched from the backend (the seven endpoints, `errorCodes.terminal`).

## 1.28.0 - 2026-11-07

Shift flow of the till: start a shift, count in between, close in steps, tip kinds, column width. Additive; every field below is sent by the server only when it applies, a reader without them behaves as before (all existing goldens unchanged).

- **`recordMyShiftCount`** (`/api/v3`, till path, in `POS_CALLS`): an interim count without closing the shift. Request `shiftId`, `countedCents`, optional `denominations`/`comment`, `idempotencyKey` (same key = same answer, no second entry); answer `count { expectedCents, countedCents, differenceCents }`. Listed among the calls with effect (`UNKNOWN_OUTCOME_CALLS`).
- **`CloseMyShiftOptions.countedBeforePayout`**: the count is the drawer **before** the tip payouts of the same request. The shift then carries `countedBeforePayoutCents`; `countedCents` stays the content after the payout. Reason: the cashier counts first and pays out afterwards; the raw count belongs on the Z receipt.
- **`DrawerState.lastShift`** (`{ number, closedAt, closedByName }`, `null` = none) for the card „Letzte Schicht“; **`Shift`**: `openingCounted`, `expectedParts` (`opening | cash_sales | cash_tips | cancellations | cash_in | cash_out | interim_difference`, sum = expected), `cashTipsInDrawerCents`, `interimCounts`, `interimDifferenceCents`, `differenceParts` (`interim | closing`, with time), `countedBeforePayoutCents`. Movement type `interim_difference` (set by the server) in `MOVEMENT_TYPES`.
- **Z receipt** (`shiftReceiptLayout`): new lines only when the data carries them — „Zwischenzählung“ in the cash block (difference of the interim counts ≠ 0), „Gezählt“ with its denominations before „Ist“ (count before payout), „davon Zwischenzählung HH:mm“ / „davon Abschluss“ after „Differenz“, and „Anfang übernommen, nicht gezählt“ when `openingCounted` is `false`. Receipts without these fields print byte for byte as before.
- **Settings:** `business.tipKinds` (`percent | round_up | total`, a non-empty subset, as stored) and `business.tipStart`, `device.cartWidth` (`narrow | medium | wide`). All three are optional like `tipKeptByDefault` (the server sends them only when stored); effective values through `posTipKinds`, `posTipStart`, `posCartWidth` (all three kinds, start `percent`, `narrow`). Lists `TIP_KINDS`, `TIP_START`, `CART_WIDTH`, `POS_BUSINESS_OPTIONAL_CHOICES`, `POS_DEVICE_OPTIONAL_CHOICES`.
- **Texts:** 61 new labels and 4 new messages for the flow (start, band, count, close steps, breakdown, tip payout, tip kinds, column width, Z receipt lines). `shift.close_title` and `shift.running_since` keep their wording; the numbered variants are `shift.close_title_numbered` and `shift.running_since_drawer`. `tip.remainder_is_tip` is „Rest ist Trinkgeld“.
- Z receipts with a start taken over without counting now carry `openingCounted: false` in the contract, so they print the line „Anfang übernommen, nicht gezählt“ (the other Z receipt lines are unchanged). Goldens of the shift receipts (`shift-close*`, `shift-interim`, duplicate `shift-close`, print digests, twin digests of the Z receipt with take-out) are drawn anew for that one line.
- **Texts, addendum:** 15 more labels for the flow (`shift.state_closing`, `shift.state_interim`, `shift.tips_paid_out`, `shift.difference_none`, `shift.start_new`, `shift.drawer_from_to`, `shift.running_since_by`, `shift.z_receipt_printed`, `shift.count_now`, `shift.interim_entry`, `drawer.open`, `time.today_at`, `tip.summary_percent`, `settings.tip_kinds`, `settings.tip_start`). The band titles carry no full stop, like `shift.state_closed`.
- **Texts, inspection page:** labels `zero_receipt.done_title` „Nullbeleg erstellt“, `zero_receipt.back` „Zurück zur Prüfung“, `dep.export` „DEP exportieren“, `dep.period_question` „Welcher Zeitraum?“, `common.close` „Schließen“, `shift.band_cash` „Zum Verkaufen auf die Kacheln tippen.“ (band over the greyed tiles while the cash state stands in the side column), message `shift.finish_step_first` „Erst den Schritt rechts abschließen oder abbrechen.“ (header ways locked during an interim count or a close), labels `tip.revenue_title` „Als Umsatz erfasst“, `tip.revenue_badge` „Umsatz“, `tip.unassigned` „Nicht zugeordnet“ and messages `tip.revenue_hint`, `tip.unassigned_hint` (same words as the customer area). The till shows a zero receipt like a sale receipt and prints it right away (no question about the register info any more); the DEP asks for the period only after „DEP exportieren“. `inspection.print_question`, `inspection.print_yes` and `inspection.print_no` stay for older apps.
- **`ShiftRunningTotals.ownerTips`** (`ShiftOwnerTip { registerUserId, name, cents }`) and **`unassignedTipCents`**: tips to register users with taxable tips (owner) and tips without a recipient, display only — they count as revenue, never as a claim, never in „offen“, the expected amount is unchanged. Read as sent: the server sends them only when there is something, absent means none.
- Contract `v3` re-fetched from the backend (`recordMyShiftCount`, catalogs `SCHICHT_SOLL_TEIL`, `KASSE_BETRIEB_WERTE.tipKinds[]`/`tipStart`, `KASSE_GERAET_WERTE.cartWidth`).

## 1.27.0 - 2026-11-05

Add-on tiles: tapping a main service opens a sheet with its add-ons (nail art, repair per nail, hand massage …); each add-on becomes its own receipt line pointing at its main line. Additive; articles, groups and receipts without the new fields read, print and send exactly as before (all existing goldens unchanged).

- **`ArticleGroup.addOns`** and **`PosArticle.addOns`** (`string[] | null`, stored `zusaetze`): the group's list in sheet order; on the article `null` = as the group, `[]` = none, otherwise its own list. The reader always sets both. Reason: a nail studio sells many add-ons that otherwise sit in their own group and have to be searched for at the till.
- **`ReceiptItem.addOnOf`** (stored `zusatzZu`): index of the main line in the same receipt, read and written only as a whole number ≥ 0. The server checks it (`invalid_add_on_reference`, now in `RECEIPT_ERROR_CODES`); it never touches totals, counter or signature.
- **Helpers** `addOnsFor` (effective list: the article itself, unknown, inactive and non-selectable articles and duplicates drop out silently), `isSelectableAddOn` (reason `inactive|own_list|asks_price|reference|asks_quantity|no_price|service_voucher`: an add-on is booked without prompts and opens no sheet of its own), `addOnReferencesValid`, `addOnsOfItem` (cancellation pre-selects a main line's add-ons), `addOnRemap`, `addOnDisplayOrder`, `orderAddOnLines` (cart lines with the parent's line id -> receipt order and index), `ADD_ONS_MAX` (30). Contract cases `fixtures/add-on-cases.json`, the same as the backend (`zusatz-faelle.json`) and the Dart package.
- **Receipt layout:** add-ons stand directly under their main line (stable, also when the receipt lists them later), indented with „+ “; a wrapped name continues under the quantity. The grid applies the same hanging indent to a left column that starts with spaces (as it already did for text lines). New golden `add-ons`.
- **Texts:** labels `addons.title` „Zusätze zu {name}“, `addons.none` „Ohne Zusatz“, `addons.done` „Fertig“, `addons.open` „Zusätze“.
- Contract `v3` re-fetched from the backend (`addOns` on articles and groups, `addOnOf` on receipt items).

## 1.26.0 - 2026-11-04

Tile with amount and reference: a tile can ask, when tapped, for the amount and/or a reference (fee note, order number). Additive; articles without the new fields read as before.

- **`PosArticle.askPrice`** (wire `askPrice`, stored `preisFragen`) and **`PosArticle.reference`** (`PosReference`: `mode` `optional|required`, `label`, `hint`, `pattern`, `patternStrict`; stored `referenz`). The reader always sets both (`false`/`null`); a malformed `reference` reads as `null`. Reason: a law office takes cash for fee notes; the receipt line „Honorarnote 2026/0123“ refers to the invoice without the client's name.
- **Helpers** `checkReference` (`ok`/`empty`/`warning`/`error` plus the cleaned value: no control characters (no NFC, so JS and Dart agree), whitespace collapsed, at most 40 characters), `isValidReferencePattern` (whole-input match; lookbehind, named groups, backreferences and inline flags are refused so JS and Dart agree), `isDigitsOnlyPattern` (numeric keyboard), `referenceLineName`, `isBookableArticle` (without a price only with `askPrice`), `tilePrompts`, `REFERENCE_PATTERN_TEMPLATES`. Contract cases `fixtures/reference-cases.json`, the same as the backend (`referenz-faelle.json`) and the Dart package.
- **Texts:** `reference.missing` „Bitte „{name}“ eingeben.“, `reference.format_invalid`, `reference.format_warning`; labels `tile_prompt.amount`, `tile_prompt.quantity`, `tile_prompt.apply`, `tile_prompt.apply_anyway`.
- `./stored`: `fromStoredArticle` reads `preisFragen`/`referenz`. Contract `v3` re-fetched from the backend (`askPrice`, `reference`, catalog `REFERENZ_STUFE`).

## 1.25.1 - 2026-11-04

Texts for the cancellation sheet; no API change.

- **Refund line under „wie bezahlt“:** `cancellation.refund_cash` „{amount} bar“, `cancellation.refund_card` „{amount} auf die Karte“ (every method with a card), `cancellation.refund_other` „{amount} per {method}“, joined with „ · “ into `cancellation.refund_line` „{refunds} zurückgeben“ or, when only the server knows the exact amount, `cancellation.refund_line_estimated` „voraussichtlich {refunds} zurückgeben“. Reason: the cashier sees before confirming where the money goes, in one line; web register and app build it the same way.
- **`cancellation.voucher_tip_cash`** „{amount} Trinkgeld bar zurückgeben“: with „Als Gutschein“ the employee tip goes back in cash, never onto the voucher; the register now says so below the voucher line.

## 1.25.0 - 2026-11-03

Return as voucher on cancellation (backend November 2026): instead of money, the customer gets a new multi-purpose voucher of the account's return type; the cancellation receipt stays the same as a cash cancellation. Additive; without `refundAs` requests and answers stay byte for byte as before.

- **`cancelReceipt` gains `refundAs?: 'voucher'` and `idempotencyKey?: string`.** `refundAs` needs a key (1 to 120 characters, checked before sending) and never goes together with `payments` (the server builds the refund itself; an employee tip goes back in cash). Only on the register path with a register user; the register shows the choice only when `getKasseSettings` carries `vouchers.returnType`. Reason: without a key a retried partial cancellation could create a second receipt and a second voucher.
- **`CancelReceiptResult.issuedVouchers?: ReturnIssuedVoucher[]`** and **`replayed?: true`**: the new voucher with its plain code exactly once (`fromReturn: true`); a retry with the same key returns the same receipt, the voucher without `code` and with `reprintRequired: true`. New type `ReturnIssuedVoucher`; `IssuedVoucher` gains `fromReturn?: true`.
- **`PosVoucherSettings.returnType?: PosVoucherReturnType`** (`{ typeId, typeName }`, read from `getKasseSettings` `vouchers.returnType`): present only when the return as voucher is possible (switch on, a fitting type); a malformed block leaves it out. The register shows „Als Gutschein“ only with it.
- **`Voucher.fromReturn`** (read only, a server field): the entry of the new voucher on the cancellation receipt (`action: redeem`, multi-purpose).
- **Receipt layout:** a cancellation with such an entry shows „Gesamt: -24,90 €“ like a cash cancellation and below it „Gutschein ····-2D9A -24,90 €“ instead of the payment method; a cash tip refund follows as „Barzahlung -2,00 €“. No „Zwischensumme“, no „Rest am Gutschein“. Golden receipts `voucher-return` and `voucher-return-tip` (lines, grid 32/48, sheet, print digests); all other goldens unchanged. Reason: the old rendering read like a redemption („Gutschein 24,90 €“, „Gesamt: 0,00 €“).
- **`CANCELLATION_ERROR_CODES`** gains `refund_as_invalid`, `refund_as_conflict`, `refund_as_voucher_not_available`, `refund_as_voucher_reason`, `refund_as_voucher_with_voucher`, `refund_as_voucher_no_type`, `refund_as_voucher_amount`, `idempotency_key_required` (after the tip codes, as in the contract).
- **Texts:** `cancellation.as_voucher` „Als Gutschein“, `cancellation.voucher_confirm` „{amount} als Gutschein zurückgeben“, six messages for a refusal (`cancellation.voucher_*`), mapped by code in `CANCELLATION_PAYMENT_ERROR_MESSAGES` (the invalid-input codes and `idempotency_conflict` map to `cancellation.input_rejected`).
- Contract `v3` re-fetched from the backend (refund codes in `errorCodes.cancellation`, `getKasseSettings` `vouchers.returnType`, vocabulary `refundAs`, `issuedVouchers`, `fromReturn`, `returnTypeId`, `return_issue`); `./stored` vocabulary regenerated.

## 1.24.0 - 2026-11-02

Kasseneck Connect inventory: the register reports which Connect version runs at which register device, so Kasseneck can see who still runs an old Connect before setting a minimum version. Additive.

- **`POS_CALLS` gains `reportConnectState`** (now 49; only on the register path), classified as unknown outcome on a timeout like `logReceiptOutputs`. `reportConnectState(transport, report)` (`./pos`) sends exactly `deviceId`, `version`, `os`, `osVersion`, `arch`, `features`, `httpsTrusted` and `bluetooth` (`ConnectStateReport`); `osVersion`, `arch`, `httpsTrusted` and `bluetooth` may be `null`, `features` may be empty (older Connect versions know none of them). The form is checked before sending (`KasseneckValidationError`, `scope: 'request'`; an unknown field is rejected, so nothing that names the computer or a person slips in); what the server does not accept it rejects with `invalid_connect_report`. Answer: nothing. Reason: Connect itself never talks to Kasseneck; the register knows account and device and reads Connect's status anyway.
- **`getKasseSettings`** (`/v3`) now carries `connect { minimumVersion, deadline }` (both `null` without a requirement); read by the register to show the update hint. Contract v3 fetched again from the backend.

## 1.23.0 - 2026-11-01

The tab *Prüfung* at the register (*Kassennachschau*, stage 2b): the register info for the inspector on screen and as a printout, the words of the tab (register info, zero receipt, DEP) and two DEP sentences without legal wording. Additive.

- **`POS_CALLS` gains `getRegisterInspectionInfo`** (now 48; 37 only on the register path, still eleven also public). `getRegisterInspectionInfo(transport)` (`./pos`) returns `RegisterInspectionInfo`: `cashregisterId`, `product { name, cloudBased }`, `manufacturer { name, vatId }`, `signature` (`provider` `a_trust`, `serialHex`, `serialDecimal` as text because a serial can exceed 2^53, `holder`, `issuer`, `validFrom`/`validTo` as ISO 8601 UTC, `holderChecked`, `testCard`, `status` `active|outage`, `outageSince`) or `null`, `closings { monthlyDay, monthlyTime, timeZone, annualIsDecember }` and `contactEmail`. Every register user may read it (a cashier too, unlike the DEP export), also a device with an API key; classified `read`. Read by a positive list: a field with the wrong type is left out, so is an unknown `status`; `testCard` is `false` when missing; anything else in the answer is not read. A body that is no object throws `KasseneckValidationError` (`scope: 'response'`). Reason: the inspector asks for these facts at the register, and the contact address comes from the server, so it can change without a new register version.
- **`inspectionInfoRows(info)`** (`./pos`): the rows for the screen, `{ key, section, label, value: string[] }` in print order; `section` is `register`, `signature` (shown under the heading „Signatur“) or `operation`; the product row has an empty `label` and spans the full width; the certificate has two value lines (hex and decimal). **`inspectionInfoLines(info, { width, printedAt })`**: the same text as plain lines for the receipt printer, without receipt header or number (it is no receipt): headings in capitals, labels in a column of 13 characters, values wrapped word by word in the value column (continuation lines with an empty label column), one blank line between the blocks, the paragraph „So arbeitet die Kasse:“ and at the end „Gedruckt TT.MM.JJJJ, HH:MM“. Dates and times in Vienna time (`toViennaWallClock`). No line is ever wider than `width` (an integer from 24, usually 32, 42 or 48, checked before anything is computed: `KasseneckValidationError`, `scope: 'request'`); the UID with its number, a serial with its „(hex)“/„(dezimal)“ and a date with its time stay together where they fit, a word longer than the value column is split hard, control characters in server values become spaces. A row without value is left out, never „unbekannt“; without `signature` the whole part *Signatur* is left out. Rules: the product line says „{name} – cloudbasierte Registrierkasse“ only with `cloudBased`; `testCard` shows „Testkarte“ and no line *Betrieb*, `provider: 'a_trust'` shows „Signaturkarte von A-Trust“ and „im Signier-Server von Kasseneck“; *Abgleich* only with `holderChecked: true`; *Status* „in Betrieb“ or „ausgefallen seit TT.MM.JJJJ, HH:MM“ (just „ausgefallen“ without a start); *Abschlüsse* „am Monatsersten um {time}“ for day 1, otherwise „am {n}. jedes Monats um {time}“, plus „der Dezember-Beleg ist der Jahresbeleg“ only with `annualIsDecember`. Cases in `fixtures/inspection-info-cases.json` (14, widths 32, 42 and 48; also used by the Dart twin), written by `npm run fixtures:kasseninfo`. The approved text was set by hand: its labelled rows match a width of 48 exactly, its paragraph a width of 42; at 42 the rows *Hersteller*, *Betrieb*, *DEP* and *Abschlüsse* wrap once more. Reason: web register and app show and print the same text.
- **Words of the tab *Prüfung*** in `LABELS`: `nav.inspection` „Prüfung“, the three parts `inspection.part_inspector` „Für den Prüfer“, `inspection.part_zero_receipt` „Nullbeleg“, `inspection.part_dep` „DEP“, every heading, label and value of the register info (`inspection.title`, `inspection.signature`, `inspection.manufacturer` to `inspection.printed_at`), `inspection.print` „Kasseninfo drucken“, `inspection.print_yes` „Drucken“, `inspection.print_no` „Nein“, `zero_receipt.create` „Nullbeleg erstellen“ and `zero_receipt.created` „Nullbeleg {number} erstellt, {time}“; in `MESSAGES` `inspection.how_it_works_text` (the paragraph), `inspection.print_question` „Kasseninfo für den Prüfer auch drucken?“, `inspection.load_failed` and `zero_receipt.check_first` (the lock after a zero receipt with an unknown outcome: „Der letzte Nullbeleg ging unklar aus und kann schon erstellt sein. Erst unter „Belege“ die Liste neu laden und nachsehen, dann ist ein neuer möglich.“, so far written into the web register and the app by hand). A failed zero receipt keeps `completion.zero_receipt_failed`. `nav.dep` stays for registers that still show the old entry. New placeholders `from` and `to` (`inspection.valid_range`).
- **`dep.manager_only`** is now „Den Export macht der Chef.“ and **`dep.offline`** „Ohne Internet geht der Export nicht.“ Reason: no deadlines, authorities or paragraphs at the register (decision E2b-5); same keys, so neither register needs a code change.
- **Paper cut pinned for the twins:** new contract file `fixtures/print-cut-cases.json` with the bytes under `expected/print-cut.<name>.hex` (8 cases, 58 and 80 mm): `escPosLayoutBytes` with `cut` missing, `true` or `'full'` (five empty lines, then `GS V 0`), `'partial'` (`GS V 1`) and `false` (neither; the bytes end with the last line). Written by `npm run fixtures:schnitt`; the bytes of `escPosLayoutBytes` do not change. Reason: the Dart twin gains the same choice in 11.15.0, so the register app no longer strips the trailing cut itself, and both registers are pinned to the same bytes.
- `zeroReceipt` is unchanged: on the register path a cashier with the permission `sell` may create a zero receipt (contract case `createReceipt/zero_receipt_cashier`).
- Contract `v3` re-fetched from the backend: the new endpoint in `endpoints.register` and `registerInternal`, its register-path cases (cashier, manager, outage, without card, device), the zero receipt of a cashier; in the invoice cases the document ids are numbered anew (the backend's Firestore fake now numbers `add()` like Firestore), without a change of shape.

## 1.22.0 - 2026-10-31

Idempotent sales: `createReceipt` can carry an `idempotencyKey` (the backend evaluates it under `/v3` since 26.10.2026). Additive; without a key the request stays byte for byte as before.

- **`idempotencyKey?: string` on `sellReceipt`, `sellReceiptWithCompany` and `createReceipt`** (in `ReceiptCommonOptions`, so also on `createKasseneckApi().sellReceipt…`), sent as `params.idempotencyKey`. Per register: the same request with the same key returns the receipt already signed (no second receipt, no counter step; the plain codes of newly sold vouchers only the first time); the same key with other content is rejected with `idempotency_conflict` and nothing is written. Use a stable id of your own transaction (order number, number of the paper replacement receipt), never one made up per attempt. When recording a paper receipt (`manualReceipt`) the server also refuses the same paper number on the same day with `manual_receipt_duplicate`, a second, independent lock. Reason: after a lost answer (`outcome: 'unknown'`) a sale could only be looked up, never resent; with a key the same request can go out again unchanged.
- **Checked before sending like the server** (`beleg-idempotenz-core`): a string of 1 to 120 characters (`String.length`), not only whitespace. Empty, whitespace, longer or not a string throws `KasseneckValidationError` (`scope: 'request'`) before anything is sent; the key is never shortened or trimmed, because the server recognises the repeat by the key as it arrives. Missing or `null` sends no field.
- **`ReceiptWithCompany.replayed?: true`**: set by `sellReceiptWithCompany` when the server answered with `replayed: true` (the receipt of the first attempt). Missing otherwise, also on the first sale with a key, so the result keeps its shape. `sellReceipt` returns the `Receipt` alone and does not show it.
- `cancelReceipt` takes no key: the backend's cancellation endpoint does not evaluate one; after `cancellation_outcome_unknown` look the original up as before. `zeroReceipt` is unchanged.

## 1.21.1 - 2026-10-31

Paying out a voucher that is no longer active names its status (twin of the backend rule `gutschein-core.darfAuszahlen`, keck, same day). Nothing else changes.

- **A payout checks `cancelled` and `blocked` first.** `receiptDueCents` and `receiptDueBreakdown` with a `payout` wish reject a cancelled voucher with `voucher_cancelled` and a blocked one with `voucher_blocked`, before the balance and before `payout: 'never'`. Reason: cancelling a voucher sale sets its balance to 0, so the register told the cashier "already used up" (`voucher_used_up`) for a cancelled voucher. Used up and paid out stay `voucher_used_up`.
- `fixtures/receipt-due-voucher-generated.json` regenerated from the backend with that rule (486 cases): four fixed payout cases at the end (`gen_voucher_482` to `485`: cancelled, cancelled with `never`, blocked with `never`, used up). The generator now maps the stored status into the check (`STATUS`); the random cases stay `active` and keep their bytes.

## 1.21.0 - 2026-10-31

DEP export at the cash register (*Kassennachschau*, stage 2): the five DEP calls now also run on the register path, for the manager only, plus the words and the folder name both registers use. Additive.

- **`POS_CALLS` gains `createDepExport`, `getDepExport`, `getDepExportFile`, `createDepHandoverLink` and `revokeDepHandoverLink`** (now 47, eleven of them also public). Signed in with `registerUserAuth` they go to `https://kasse.kasseneck.at/api/v3/<name>` (the web register: `/api/v3`), with `apiKeyAuth` they stay on the public base as before. Reason: the web register and the register app export the DEP during an inspection themselves instead of sending the owner to the customer area.
- **New error code `manager_only`** in `DEP_EXPORT_ERROR_CODES` (contract `errorCodes.depExport`): on the register path only the manager exports, that is the owner or a register user with the permission `layout` (the one both registers call *Kassen-Chef*). A device with an API key is not affected.
- **Words of the screen *Prüfung (DEP)*** in `LABELS` (`nav.dep`, `dep.*`: title, period choice, create, save to USB stick, link for the inspector, code, valid until, revoke, checksum) and `MESSAGES` (`dep.*`: manager only, offline with the two working days, creating, running, failed, daily limit, period invalid, USB hint, saved, save failed, ZIP fallback in the browser, code shown once, revoked). `ERROR_CODE_RULES` map `manager_only`, `export_running` and `too_many_exports` to the register's own sentence; deliberately not `export_failed` (also a code of the payment paths, where the outcome can be unknown) and not `too_many_links` (the backend's sentence names the limit). Reason: web register and app say the same.
- **`depFolderName(cashregisterId, from?, to?)`** (`./pos`): the folder on the USB stick, `DEP_<cash register id>_<from>_<to>`, `DEP_<id>_alles` without a period, `bis_`/`ab_` with one end only; characters FAT32 or exFAT refuse become `_`. Cases in `fixtures/dep-folder-cases.json` (also used by the Dart twin).
- Contract `v3` re-fetched from the backend (the five calls in `endpoints.register`, `manager_only`, register-path cases).

## 1.20.0 - 2026-10-30

DEP export for the cash register inspection (*Kassennachschau*): `createDepExport`, `getDepExport`, `waitForDepExport`, `getDepExportFile`, `createDepHandoverLink` and `revokeDepHandoverLink` for the five new public endpoints (`/v3` only). Additive.

- **`createDepExport({ from?, to?, requestId? })`** (root and `createKasseneckApi`, `apiKeyAuth` with `cashregister-token` like `listReceipts`) queues an export of the data capture log (§ 19 para. 2 RKSV) and answers at once with `{ exportId, status, from, to }`. `from`/`to` are real calendar days `YYYY-MM-DD`, `to` not before `from`; `requestId` at most 64 characters of `A-Z a-z 0-9 _ -`; all checked before sending (`KasseneckValidationError`, `scope: 'request'`). Classified `repeatable` (not in `UNKNOWN_OUTCOME_CALLS`, outcome `rejected` after a lost answer): with `requestId` the call is idempotent, without it a repeat only starts a second export (limit 20 a day, no booking); resend with the **same** `requestId` and period to get the first, with its current `status` (also `done` or `failed`). The same `requestId` with another period is rejected with `idempotency_conflict`; `export_running` names the running export in `details.exportId`. Reason: an export runs minutes in the background and the hosting redirect cuts requests after 60 s, so creating and fetching are separate calls.
- **`getDepExport({ exportId })`** returns `DepExport`: `status` `running|done|failed`, `from`/`to`, `createdAt`/`finishedAt` (ISO 8601 UTC), `receiptCount`, `counterFrom`/`counterTo`, `sha256`/`size` of the DEP file, `findings` (`DepExportFindings`: `gaps [{ from, to }]`, `chainBreaks` with at most the first break, `withoutCounter` and `withoutSignature` as receipt ids), `items` (`rowCount`, `sha256`, `size`; `null` for exports from before item lines), `handoverLinks` (`DepHandoverLinkInfo`, never address or code) and, when failed, `error` `export_failed|export_stalled`. A body without `exportId`, with an unknown `status` or without `handoverLinks` throws `KasseneckValidationError` (`scope: 'response'`).
- **`waitForDepExport({ exportId, timeoutMs = 600000 })`** polls `getDepExport`: the first query at once, then after 2 s, every wait 1.5 times longer, at most 15 s (`DEP_EXPORT_POLL_*`); the last wait is shortened to the deadline, so the last query lies on it. `done` returns the export, `failed` throws `KasseneckApiError` with `code` `export_failed` or `export_stalled` (`details.exportId`; both in the type `DepExportErrorCode`), the deadline throws the new `DepExportTimeoutError` (`exportId`, `timeoutMs`, `lastStatus`; no `KasseneckApiError`, because the export keeps running and must be looked up, not queued again). A failing query (also a network error) ends the wait with its own error; the export keeps running, follow it with `getDepExport` (README). Reason: callers should not each write the same loop with their own back-off.
- **`getDepExportFile({ exportId, file, sha256?, downloadTimeoutMs? })`**, `file` `dep|protocol|items|zip` (`DEP_EXPORT_FILES`), returns `{ bytes, fileName, contentType, sha256 }`. The server answers up to 9 MiB with the file itself and above with JSON `{ download: { url, expiresAt, size, sha256, fileName, contentType } }`; the package follows the link (`GET`, no sign-in headers, https only, `http` only for localhost) and checks size and SHA-256 against the server's values. `downloadTimeoutMs` (default 600000 = 10 minutes, checked before sending) limits the call itself and the download over the link, each; the client's general `timeoutMs` (30 s) does not apply to this call. Reason: the server reads and checks a direct file of up to 9 MiB before it answers, which can take longer than 30 s. With `sha256` (for example `DepExport.sha256` or `items.sha256`) it checks a direct file as well; the sum is a client-side check and not sent. A mismatch throws `DepExportChecksumError` (a `KasseneckValidationError` with `scope: 'response'`, `expected`, `actual`). Errors while loading the link (`KasseneckHttpError`, `KasseneckNetworkError`) and the messages never contain the signed address. Reason: a download link carries the permission, and a file that does not match its checksum must not be handed on.
- **New transport entry `createFileOrDataTransport`** (root and `./client`, types `FileOrData`, `FileOrDataCallOptions`, `KasseneckFileOrDataTransport`): takes an optional per-call `{ timeoutMs }` (otherwise the transport's), reads the answer as bytes and decides on `Content-Disposition: attachment` between `{ file: { bytes, fileName, contentType } }` and the `data` of a success envelope (an error envelope gives the usual `KasseneckApiError`). The existing `createPdfOrDataTransport` decides on `%PDF` and cannot tell DEP JSON, CSV or ZIP from an envelope. The file name from the header is reduced to its last path part and stripped of control characters.
- **`createDepHandoverLink({ exportId })`** returns `{ linkId, url, code, expiresAt }` (valid 14 days; `url` and the 6-digit `code`, a string with leading zeros, only in this answer), **`revokeDepHandoverLink({ linkId })`** returns `{ linkId, revokedAt }`. Both are `repeatable` like `createDepExport`: a repeated `createDepHandoverLink` makes a second link (the first stays in `getDepExport().handoverLinks` and can be revoked; the price is at most `too_many_links`), `revokeDepHandoverLink` is idempotent. `getDepExport` and `getDepExportFile` are reads.
- **`DEP_EXPORT_ERROR_CODES`** equal to `errorCodes.depExport` of the contract (order included, every code in `errorCodes.all`; pinned by a test): `validation`, `invalid_period`, `idempotency_conflict`, `export_running`, `too_many_exports`, `export_not_found`, `export_not_ready`, `export_failed`, `invalid_file`, `file_not_available`, `too_many_links`, `link_not_found` (unknown or of another cash register; revoking twice is no error), `server_error` (plus the codes of sign-in and edge). **`DEP_EXPORT_FAILURES`** (`export_failed`, `export_stalled`) equal to the values of the contract catalogue `DEP_EXPORT_FEHLER`. Type `DepExportErrorCode` covers both lists.
- `PUBLIC_CALLS` is now 113 and `ALL_CALLS`, `CALLS_WITHOUT_EFFECT` know the five calls (two reads, three `repeatable`; `UNKNOWN_OUTCOME_CALLS` unchanged). Contract `v3` re-fetched from the backend (the five endpoints in `endpoints.public`, `v3Routed` and the effect lists; their schemas are empty; `errorCodes.depExport` and `catalogs.DEP_EXPORT_FEHLER`).

## 1.19.0 - 2026-10-30

The full view of `listReceipts` delivers what `getReceipt` delivers (backend 30.10.2026, spec `list-receipts-voll`). Additive for reading.

- **Page of the full view: `headers`, `testCashregister`, `logoScale`.** `headers` (`ListReceiptsHeader`: `headerVersionId`, `company`) has one entry per header version of the page; each receipt's `headerVersionId` names its entry, also for old receipts without a stored id. `metadata` stays (today's company data). Reason: reprinting an old receipt from `metadata` printed today's address and footer.
- **Receipts of the full view: `ListedFullReceipt`** (`Receipt` plus `testSignature`); `registrationInfo` on zero receipts. No server `layout` in the list: it is the main cost driver of a page (about 2.7 times the size) and only needed for the receipt someone opens or prints, so it stays with `getReceiptWithCompany`. New helper `listedReceiptWithCompany(page, receipt)` returns the `ReceiptWithCompany` of `getReceiptWithCompany` without `outputs` and with `layout: null`; `receiptLayoutFromResult` builds the layout from it. Reason: one way to print and show a receipt, single or from the list.
- **Provider data follow the caller, not the channel.** The backend now returns `payments[].providerPaymentId`/`providerData` (and `cardPaymentId`/`cardPaymentData` on old card receipts) to the business itself on both channels, in `getReceipt`, `createReceipt`, `cancelReceipt`, `getReportV2` and `listReceipts`; a partner access never. No API change here (the fields were already optional); `cardRefundReference` and the card-refund check now name that rule in their messages. Reason: the restriction to the register channel stopped nobody holding the API key and pushed integrations into the register channel.
- Contract re-fetched from the backend: provider data now in the `/v3` cases of `belege.json` and `storno.json`, schema of `listReceipts` with the new fields; other files change only `_quelle`.

## 1.18.0 - 2026-10-30

Recording handwritten receipts (Nacherfassung). After a register outage or a sale outside the premises the business
writes paper receipts and records them in the register later; the receipt now carries the reference. Additive.

- **`manualReceipt` on `createReceipt`/`sellReceipt` and on `Receipt`, `ReceiptSummary` and the `listReceipts` summary:**
  `number` (the paper pad's own number range, never the next register number), optional `numberTo` and `count` (daily
  summary receipt, only after an outage), `date` (`YYYY-MM-DD`, Vienna day), optional `time` (`HH:MM`), `reason`
  (`MANUAL_RECEIPT_REASONS`: `network_outage`, `power_outage`, `device_failure`, `system_outage`, `other` with `note`,
  `outside_premises`). Only on `standard`; the package throws before sending otherwise. The server checks everything
  else. The receipt's own `timeStamp` stays the time of recording (no backdating). `readManualReceipt` reads the field.
- **Error codes `MANUAL_RECEIPT_ERROR_CODES`** (contract `errorCodes.manualReceipt`): `invalid_manual_receipt`,
  `manual_receipt_not_allowed`, `manual_receipt_date_in_future`, `manual_receipt_range_not_allowed`,
  `manual_receipt_duplicate` (same number or overlapping range on the same day and register; `details.receiptId`
  names the receipt that already recorded it), with `isManualReceiptErrorCode`.
- **Receipt block „NACHERFASSUNG“** below the business header: kind (after a register outage / sale outside the
  premises), reason, number and day of the paper receipt or range and count of the daily summary, and
  „USt: Duplikat …“ (BMF cash register decree, 3.3 and 2.4.11; not for small businesses). 23 new golden receipts `manual-receipt-*`.
- **Zero receipt after a signature outage** (`zeroKind: outage_end`) prints start and end of the outage from
  `legalMessage` before the QR code; the decree (3.6.1) requires them on the receipt. New golden `zero-outage-end-period`,
  all existing goldens unchanged.
- Contract re-fetched from the backend (vendored package 0.36.0): new cases `sale_manual_receipt` and
  `error_manual_receipt_duplicate`, catalog `HANDBELEG_GRUND`; print digests of the two new server layouts recorded.

## 1.17.1 - 2026-10-29

- **Contract `v3` gains `fixtures/v3/antworten/berichte.json`** (backend keck#798): `getCashregisterReport` as a binary path, generated from the real handler. A case with `file` is the PDF (HTTP 200, `Content-Type: application/pdf`, the bytes start with `file.startsWith`); every rejection also comes with HTTP 200, as an envelope with a code (`period_not_closed` for the current month and today, `period_in_future`, `invalid_period`). New test `test/v3-berichte-vertrag.test.ts` replays the file through `createBinaryTransport`: the PDF arrives byte for byte, each rejection is a `KasseneckApiError` with the code of the contract and outcome `rejected`. No behaviour change: the binary path always decided on the first bytes. Reason: the Dart twin returned such an envelope as PDF bytes up to 11.8.0 (fixed in 11.8.1); with the case in the contract both packages and the backend are pinned to the same answer, and the Dart twin replays this file too.
- The other contract files change only `_quelle` (new inputs on the backend side).

## 1.17.0 - 2026-10-29

Vouchers at the register, stage 4b: voucher types (Gutschein-Sorten). A business names any number of voucher types (multi- or single-purpose, free or fixed amount, validity, payout, label template); the register shows one tile per type in a tab "Gutscheine" and sells a value voucher only through a type. Additive for reading, with three behaviour changes for selling (see the items on `typeId` and the due amount).

- **Voucher types in the register settings: `PosVoucherSettings.typeSale`, `types`, `serviceArticles`, `labelDefault`.** `typeSale` shows the tab (server switch and at least one sellable type or service article), `types` are the sellable types in tile order (`PosVoucherType`: `id`, `name`, `kind`, `vatRateBp`, `amount` free or fixed, `validity` unlimited or years, `payout`, `label`, `order`, `active`, `soldCount`), `serviceArticles` adds the fixed tile "Leistungsgutschein", `labelDefault` is the business's standard label template. The four fields are optional in the type so existing literals still compile; `posVoucherSettingsFromWire` always sets them (an older server: off, empty, `null`). Fail-closed as before: a malformed `typeSale`, `serviceArticles` or `types` closes the whole block, a malformed type is dropped on its own (unknown kind, rate not matching the kind, fixed amount outside 1.00-10,000.00 €, years outside 1-30, payout `never` with a limited validity, inactive, reserved id), and `typeSale` is off when no type and no service article is left. An unusable label template becomes `null` and never closes anything (a sale never fails on the label). The old field `label` (registers before 1.17) is not read. Reason: from stage 4b the server sells value vouchers only through a voucher type and keeps `sale` always `false`, so registers before 1.17 never offer a sale it would reject.
- **New types and lists in `./pos`:** `PosVoucherType`, `VoucherLabelTemplate` (passed through as a copy; the package does not draw labels), `VoucherPayout`, `VoucherTypeKind`, `VOUCHER_TYPE_KINDS`, `VOUCHER_AMOUNT_MODES`, `VOUCHER_TYPE_VALIDITY_PATTERNS`, `VOUCHER_PAYOUTS` (equal to the `/v3` catalogues, also in `fixtures/surface.json`). Reason: web register and app read the same model.
- **A value voucher is sold only with `typeId`:** `Voucher.typeId` carries the voucher type, the wish is `{ action: 'sell', type: kind, typeId, amountCents }` (with a fixed amount exactly `amount.cents`). `type` may be left out on the wire (the kind then comes from the type); a wish read that way goes out without `type`. Behaviour change: `voucherIsValid` is `false` for a multi- or single-purpose sale without `typeId`, and `createReceipt` rejects it before sending (message starts with `voucher_type_required`); `typeId` on any other action or kind is rejected as `voucher_invalid`, and so are `typeName` and `payout` on a wish (server fields, `GUTSCHEIN_SERVERFELDER`). Reason: the server answers a value sale without type `voucher_type_required`; nothing is sent that it would refuse.
- **Due amount with voucher types: `ReceiptDueOptions.voucherTypes` (`VoucherDueType` = `id`, `kind`, `vatRateBp`, `amount` of a `PosVoucherType`).** A sale through a type takes kind and rate from the type (multi-purpose as value flow, from the zero-rate date in the 0 % bucket; single-purpose as an item at the rate of the type, 0 % for a small business). A type the register does not pass (or one the server would not sell) throws `voucher_type_not_found`, a different fixed amount `voucher_amount_mismatch`, and so does a `type` other than the kind of the type (the owner switched the kind after the register loaded its types; the register reloads them on this code), a reserved id `voucher_type_not_found`. Behaviour change: a value sale without `typeId` still computes with a `voucherSettings` that names a kind exactly as in 1.16 (for existing callers), but without `voucherSettings` or with one naming no kind (`valueVoucherType: null`, as every stage-4b server sends) it now throws `voucher_type_required` instead of `voucher_settings_missing`. Reason: the register computes the amount to charge before the card terminal, with the same rules and codes as the server's `gutschein-beleg.plane`.
- **Payout locked per voucher:** `VoucherCheck.payout` (`allowed`/`never`, frozen at sale) and `VoucherCheck.typeName` from `checkVoucher`; a payout of a `never` voucher throws `voucher_payout_not_allowed` in the due amount (also when expired). An unknown payout value reads as `never` without throwing, because redeeming must not fail on a new value. Reason: a business may exclude payouts for unlimited voucher types; the server refuses them.
- **Validity in years:** `VoucherValidity.redeemableYears` (1-30) from `checkVoucher`, also in `IssuedVoucher.validity`. The patterns stay `unlimited`, `1+3`, `custom`; the type's own pattern `years` never appears on a voucher. A voucher of a type with N years comes as `1+3` for every N, with the explicit dates (`redeemableUntil` = sale + N years, `refundableUntil` = sale + N + 3 years) and `redeemableYears` = N; read N from `redeemableYears`, never from the pattern. Reason: registers before 1.17 keep redeeming such vouchers and print "einlösbar bis <date>" from `redeemableUntil` on a reprint (with `custom` and no `validUntil` they printed no validity line at all).
- **Service vouchers only for approved articles: `PosArticle.serviceVoucher`** (only an explicit `true` counts; the reader always sets it, also `fromStoredArticle` from `gutscheinLeistung`), and `VoucherDueArticle.serviceVoucher`: `false` throws `voucher_service_not_allowed`, absent computes as before. Reason: the tile "Leistungsgutschein" offers only approved articles, the server sells no other.
- **Receipt entries of a sale through a type** read and write back `typeId`, `typeName` and `payout`; `IssuedVoucher` gains `typeId` and `typeName`; the `./stored` twin maps `sorteId`, `sorteName` and `auszahlung` (`erlaubt`/`nie`) like the server. Reason: the receipt and the label show the type name, and a cached receipt must write back unchanged.
- **5 labels and 5 sentences:** `voucher.tab` (Gutscheine), `voucher.enter_amount` (Betrag eingeben), `voucher.service_tile` (Leistungsgutschein), `voucher.kind_multi_short` (Mehrzweck), `voucher.kind_single_short` (Einzweck {rate} %); `VOUCHER_ERROR_MESSAGES` maps the new register codes to `voucher_error.type_required`, `type_not_found`, `amount_mismatch`, `service_not_allowed`, `payout_not_allowed` (also in `fixtures/pos-texts.json`). The codes of the customer area (`invalid_voucher_type`, `voucher_type_in_use`, `too_many_voucher_types`) are not register codes and get no sentence here. Reason: web register and app say the same words for the same tile and error.
- **One sentence of the register itself: `voucher.type_changed`** ("Diese Gutschein-Sorte hat sich geändert. Bitte die Zeile entfernen und die Kachel neu antippen.", also in `fixtures/pos-texts.json`). The register shows it on a voucher sale line in the cart that no longer matches the reloaded types (type changed, deactivated or deleted); the sentences after a server rejection stay `voucher_error.type_not_found` and `voucher_error.amount_mismatch`. Reason: those say "Die Kasse lädt die Sorten neu", which is over once the types are reloaded; the line blocks payment until it is removed and the tile tapped again, and the cashier must be told so.
- Contract re-fetched from the backend (stage 4b): the server names the position of a single-purpose sale with the type name, so the print digests of `sale_single_purpose_voucher` (both channels) are redrawn; the generated due cases (`fixtures/receipt-due-voucher-generated.json`, seed 20261027) now sell through types, with and without `type`, free and fixed, and cover the rejections above.

## 1.16.0 - 2026-10-28

Header data for the full view of `listReceipts`, and the new upper limit of `getReportV2`. Additive.

- **`ListReceiptsPage.metadata`** (only with `view: 'full'`): the business data for the receipt header, the same `ReportV2Metadata` as `getReportV2().metadata` (`companyName`, address, `taxNumber`, `vatId`, footers, logo, `label` of the cash register); missing on the summary view. A `metadata` that is not an object is a response error. Reason: an app that prints a receipt again needs the header, and moving from `getReportV2` to `listReceipts` must not lose it.
- **`getReportV2`: the server now refuses more than 62 calendar days between `start` and `end`** with `range_too_long` (`KasseneckApiError`), without reading any receipt. The package does not check this before sending. Reason: one call could load an unbounded number of receipts; lists belong to `listReceipts`.
- Contract `v3` from the backend after keck#790.

## 1.15.0 - 2026-10-28

Receipt lists page by page: `listReceipts` and `listAllReceipts` for the new public endpoint `listReceipts` (`/v3` only). Additive.

- **`listReceipts(options)`** (root and `createKasseneckApi`, `apiKeyAuth` with `cashregister-token` like `getReportV2`) returns one page `{ receipts, hasMore, nextCursor, daySummary? }` (`ListReceiptsPage`). Window: exactly one of `date` (`YYYY-MM-DD`, one Vienna day) or `from` (inclusive) + `to` (exclusive), each `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm:ss` Vienna wall clock, at most 31 calendar days (`LIST_RECEIPTS_DAYS_MAX`); `limit` 1-500 (`LIST_RECEIPTS_LIMIT_MAX`, default 100), `order` `desc`|`asc` (`LIST_RECEIPTS_ORDERS`), `view` `summary`|`full` (`LIST_RECEIPTS_VIEWS`), `cursor` = `nextCursor` of the previous page (same window, order and view; limit may change). Reason: `getReportV2` returns every receipt of any period in one answer, without a limit; a list needs pages with bounded cost per call.
- **Checked before sending, by the server's rules:** one window form, the date formats (impossible dates such as `2026-02-30`, no zone, no fractions), `to` after `from`, 31 calendar days counted without time zone (also across the change of summer time), `limit` an integer 1-500 (never capped silently), `order`/`view` values, a non-empty `cursor`. A violation throws `KasseneckValidationError` (`scope: 'request'`) and nothing goes out. Reason: a partner should notice a wrong request at once, not after a round trip, and the package rejects what the server rejects.
- **Separate types per view:** `view: 'summary'` (default) gives `ListReceiptsSummary` rows (`receiptId`, `counter`, `receiptType`, `zeroKind`, `timeStamp`, `totalCents`, `grossByRateCents { standard, reduced1, reduced2, zero, special }`, `paymentMethod`, `payments?`, `tipCents?`, `operator { name } | null`, `cancellationOf { receiptId, timeStamp } | null`, `cancellationReason`, `cancellationStatus`, `signatureOk`, `customProjectId`, `fullReceiptId`), amounts in whole cents; `view: 'full'` gives `Receipt`, the same shape and reader as `getReportV2`. The page type follows `view` (`ListReceiptsPage<'full'>`, `ListedReceipt<V>`). Read leniently like the other lists: an unknown receipt type or payment method stays readable as sent, an unknown `cancellationStatus` reads as `'unknown'` (offer no cancellation then). The name is `ListReceiptsSummary` because `ReceiptSummary` already is the row of `listMyReceipts` (register path, other fields).
- **`daySummary`** (`ListReceiptsDaySummary`: `date`, `receiptCount`, `revenueCents`, `revenueByRate [{ rateBp, grossCents }]`) only with `date` and only on the first page, `null` when the day has no statistics, absent on later pages. It is not the sum of the list (the count covers every receipt of the day, the revenue only standard and cancellation receipts, without employee tips, after promotion discounts).
- **`listAllReceipts(options)`**: an `AsyncGenerator` that fetches page after page with the same window, order and view and yields each receipt once, in the server's order; without `limit` it asks for pages of 500, with `cursor` it resumes there. An error on a page ends the loop (receipts already yielded stay valid). After `LIST_ALL_RECEIPTS_MAX_PAGES` (100) pages, or when the server names the same cursor twice, it throws `KasseneckValidationError` (`scope: 'response'`). Reason: a cursor that never ends must not turn into an endless loop of paid reads.
- **Answer checks:** a page without `receipts`, without boolean `hasMore`, with `hasMore` but no cursor (or a cursor without `hasMore`), or with a `daySummary` that is neither object nor `null` throws `KasseneckValidationError` (`scope: 'response'`).
- **`LIST_RECEIPTS_ERROR_CODES`**: `invalid_date`, `invalid_range`, `range_too_long`, `invalid_limit`, `invalid_order`, `invalid_view`, `invalid_cursor`, `server_error` (plus the codes of sign-in and edge). `listReceipts` is a read (`outcome: 'rejected'` after a timeout), in `PUBLIC_CALLS` (now 108) and in the contract `surface.json`.
- Contract re-fetched from the backend (`listReceipts` in `endpoints.public`, schema with `cancellationStatus`/`cancellationReason` catalogues). Also from it: `idempotency_conflict` in `RECEIPT_ERROR_CODES` (readable only; this package sends no `idempotencyKey` on receipts yet), `invoice_number_taken` at the end of `INVOICE_ERROR_CODES` (`fixtures/invoice-api.schema.json` rewritten), and the old settings field `vouchers.label`, which the package does not read (registers before voucher stage 4b).

## 1.14.0 - 2026-10-24

Vouchers at the register, catch-up: the receipt rules of the voucher form, words for the register navigation, the drawer reason of a voucher payout and three shortcut actions; in addition the line `Duplikat am:` on every reprint (`markAsDuplicate`) and the receipt outputs (`logReceiptOutputs`, `outputs` from `getReceipt`, words for the receipt detail). Additive, with one type narrowing (see below).

- **Tip rule: a voucher never covers the tip.** The pre-filled voucher amount and the due amount leave the tip out (also after a promotion discount; never negative); a single-purpose voucher that covers only goods keeps its pre-fill above 0. Reason: the tip is paid in cash or by card, never by voucher; the server rejects the other case. Eight contract cases from the server (staff and owner tip, `payments[].tipCents`, promotion plus voucher, single-purpose, the boundary 20.00 accepted and 20.01 rejected) now check `receiptDueCents` and `voucherRedeemMaxCents` against the server's answer, and the tests fail on any contract case they do not know.
- **Receipt rules of the voucher form (rule set of the vendored server package 0.35.0):** a single mask `····-{suffix}` in the item name and in the entry, the printed word changes from Promotionsgutschein to Aktionsgutschein, the rest at the voucher with the euro sign, the promotional voucher as its own line, no payment-type line when vouchers cover the whole receipt (it stays when cash is above 0), the cancellation of a covered receipt mirrors this, and old receipts (item name with `×`, long mask in `vouchers[].code`) still print without error. The server hands the receipt to the package unchanged; the preparation step of the older server is gone. Reason: both sides must set the same receipt line by line.
- **`./stored` twin sets the stored receipt like the server** (rest at the voucher, line without quantity column, payout with reason, payout and zero-rate bucket not in the voucher list). Reason: a receipt must read the same in the list as in the detail.
- **`cancelReceipt` accepts the cancellation of a voucher payout:** exactly one cash payment with a positive amount and no `refundOf` (the customer gives the money back); every other positive refund is still rejected before sending (with `receipt` passed and no payout entry on it, a positive single cash payment is rejected too). Reason: the server takes this form (contract case `cancel_payout_voucher`), the check for negative refunds refused it.
- **24 labels in `LABELS`:** `quantity.at_most`/`at_least`, `receipts.number_hint`/`clear_number`/`open`, `receipt.creating`, `receipt_done.*` (sale, paid by voucher, payout, paid out), `voucher.code_mask` (`····-{suffix}`, next to the unchanged `voucher.payment_line`), `cart.close`, `nav.*` (register, receipts, vouchers, open drawer, stocktake, settings, settings locked, logout, logging out, fullscreen, fullscreen exit) and `drawer.reason_voucher_payout`. Reason: both registers kept these words in their own constants; one catalogue keeps them equal.
- **Drawer reason `voucher_payout`** in `OPENING_REASONS` (the register reports it itself when a voucher is paid out; not in `MANUAL_OPENING_REASONS`). Reason: the server records the opening of the drawer with this reason, and the list equals the `/v3` vocabulary.
- **Shortcut actions `shiftStatus`, `openDrawer`, `voucherPayout`** in `POS_SHORTCUT_ACTIONS`, without a default key (like `splitPayment`). The server does not hold them in its default map, so an answer without these keys reads as "no key" (empty list), never as an error and never as a guessed key. Reason: an unproven key is caught by some browser; the owner assigns one when needed.
- **`createReceipt` keeps voucher codes out of every error:** each `vouchers[].code` goes out as a secret parameter (as typed, normalised and formatted), so the thrown message, `serverMessage` and `details` show `****` where the server quotes one of those spellings. Other spellings the server may invent are not covered. Reason: the server text may quote the code, like `checkVoucher` already guarded.
- **Type narrowing: `RegisterDeviceUsers.settings` is `Omit<PosSettings, 'vouchers'>`.** The `listRegisterUsersForDevice` answer carries only `{business, device}`; the package no longer invents a defaulted `vouchers` block there (read `getPosSettings` after the login for it). Code that read `settings.vouchers` from this answer fails to compile and must switch to `getPosSettings`.
- **Type `IssuedVoucher`** for `data.issuedVouchers[]` of `createReceipt` with `articleName?` (only service vouchers, `/v3`). Declared type only: no reader parses `issuedVouchers` yet.
- **Mark a reprint as a duplicate (Nachdruck als Duplikat kennzeichnen): `markAsDuplicate(layout, printedAt)`** in `./receipt`. A pure function on `ReceiptLayout`: it returns a copy with one plain (not bold) two-column line `Duplikat am:` and the time of the reprint, placed right after the line `Beleg-ID:` (column widths 5/7, the time at the right edge like `Datum:`): on 32 characters `Duplikat am: 24.10.2026 14:10:05`, on 48 characters `Duplikat am:` and the time 17 spaces apart. `printedAt` is an instant (`Date`); the line shows it in Europe/Vienna time (EU summer time rule, `DD.MM.YYYY HH:MM:SS`, fractions cut), never in the time zone of the machine. A layout without a `Beleg-ID:` columns line (shift receipts) gets the line on top. Applying it again replaces the time (one line, the latest reprint counts); the input is never changed; an invalid `printedAt` throws `KasseneckValidationError` (`scope: 'request'`). Registers must call it on **every reprint and on "print copy"** with the print time, never on the first print and never for mail, link or PDF (the customer gets the receipt itself there), and hand the result to the same print path (`escPosLayoutBytes`, `eposPrintXml`, `receiptSheet`, React views). Reason: Erlass BMF-AV Nr. 2/2026, section 4.5.6, requires a receipt duplicate to be labelled as such (not signed again, not written to the DEP, no change to the turnover counter; a reprint of the stored receipt already meets those three). On the printer the reprint is the first print plus exactly this line, byte for byte (same code page prefix as every line, no style command). Contract file `fixtures/duplicate-cases.json` (version 2: cases with the reprint instants, around the summer time changes in March and October, 58 and 80 mm, zero receipt, cancellation, voucher redemption, with logo, without `Beleg-ID:`, applied twice; `expected/duplicate.*.hex` with the bytes) for the Dart twin, written by `npm run fixtures:duplikat`.
- **Receipt outputs (Ausgaben eines Belegs): `logReceiptOutputs`** (root and `createKasseneckApi`, register path `/api/v3` only, with `registerUserAuth` or `apiKeyAuth`). The register reports its prints and shares of a receipt: `entries` (1-50, `RECEIPT_OUTPUT_ENTRIES_MAX`) of `{ key, receiptId, kind, at, result? }`, `kind` from `RECEIPT_OUTPUT_LOG_KINDS` (`print` first print, `reprint` duplicate, `link_shared`, `pdf_shared`), `at` as milliseconds or ISO 8601 with zone, `result` from `RECEIPT_OUTPUT_RESULTS` (`ok`, `failed`, `unclear`; required for prints). The answer `{ accepted, rejected: [{ key, code }] }` names each rejected entry with a code from `RECEIPT_OUTPUT_ENTRY_ERROR_CODES` (`receipt_not_found` also for a receipt of another register, `invalid_output_kind`, `output_time_out_of_range` only for an unreadable time, `idempotency_key_required`, `validation`; a device clock that runs wrong is never rejected, the server clamps the time to receipt time until arrival); one entry never fails the others. A call with effect (`UNKNOWN_OUTCOME_CALLS`): after an unclear outcome send the same entries with the same keys again, the server keeps each key once. Rejected before sending: no or more than 50 entries, an unknown field (top level or entry; `cashregisterId` stays with the sign-in), a missing receipt, a key outside the server's rule (8-64 characters `[A-Za-z0-9_-]`, so `rejected[].key` always equals the buffered key), a kind or result outside the catalogue, a time that is neither whole milliseconds nor ISO 8601 text with a zone (RFC 3339, up to six fraction digits; text without a zone is a register bug and fails early); `email` and `opened` go out and come back as `invalid_output_kind`, so the register's buffer drops exactly that entry. Errors of the whole request: `RECEIPT_OUTPUT_ERROR_CODES` with `isReceiptOutputError`, `receiptOutputErrorCode`, `isReceiptOutputErrorCode`, `receiptOutputFieldErrors`. Reason: Erlass BMF-AV Nr. 2/2026, section 4.2, requires the way a receipt was handed over to be documented; the server keeps the log next to the receipt (never on it, never in the DEP) and writes mail and customer opens itself.
- **`ReceiptWithCompany.outputs?: ReceiptOutput[]`** from `getReceipt` under `/v3` (`getReceiptWithCompany`): the latest 20 outputs, newest first, each `{ kind, at, result, by: { id, name } | null, count? }` (`RECEIPT_OUTPUT_KINDS`: `print`, `reprint`, `email`, `link_shared`, `pdf_shared`, `opened`; `count` only on `opened`, the opens in that hour). Absent when the answer has no list (sale, `/api`). Read leniently: an entry without kind, time or result is dropped, an actor without id reads as `null`, an unknown kind or result stays readable; a broken log never fails reading or reprinting the receipt. `./pos` exports `RECEIPT_OUTPUT_KINDS` and `RECEIPT_OUTPUT_RESULTS` too (contract `surface.json`, `pos.receiptOutputKinds`/`receiptOutputResults`).
- **9 labels in `LABELS` for the receipt detail:** `receipt.outputs_title` (Ausgaben), `receipt.outputs_count` ({count} Ausgaben), `receipt.output_print` (Erstdruck), `receipt.output_reprint` (Duplikat), `receipt.output_email` (E-Mail), `receipt.output_link_shared` (Link geteilt), `receipt.output_pdf_shared` (PDF geteilt), `receipt.output_opened` (Link geöffnet ({count}×)), `receipt.output_failed` (fehlgeschlagen); every kind has its label under `receipt.output_<kind>`. `receiptOutputLabel(output)` in `./pos` returns the label of the kind and never throws: `null` for a kind the package does not know (newer server), `opened` without a valid count (whole number from 1) counts as one open; it returns the kind only, the register adds `receipt.output_failed` itself when `result` is `failed`. Reason: the web register, the app register and the panel show the same row in the same words.
- **Contract file `fixtures/receipt-outputs-cases.json`** (version 1, `npm run fixtures:ausgaben`) for the Dart twin: `outputs` read cases (raw `data.outputs` -> the list read leniently and `receiptOutputLabel` of each entry) and `logReceiptOutputs` request cases (entries -> the request body sent, or the rejection before sending with its reason: key rule, time without zone, unknown field, 0 and 51 entries, the contract case `mixed`). The tests of this package run every case, so both packages read and check the same way.
- Contract re-fetched from the backend with `logReceiptOutputs` (register path, 42 calls, 36 only there) and the contract case `get_receipt_with_outputs`; its print layout equals `sale_cash_tendered`, so the print goldens of both channels repeat those digests.
- Contract guards: the keys of the `registerUserLogin`/`registerPinLogin` answer and the voucher permissions are checked against the contract; the contract case `cancel_payout_voucher` (cancellation of a multi-purpose payout, both channels) is covered.
- **Replacement data in fixtures, tests and docs** (`ATU12345675`, `91-123/4565`, invented names). Reason: no real identifiers in the repository; the goldens were redrawn.

## 1.13.0

Vouchers at the register, stage 3: the sentences and words of the voucher screens move into the shared text catalogue, so the web register and the app register say the same. Additive; no existing key changes.

- **14 sentences in `MESSAGES`** (`voucher.reentry_needed`, `voucher.reentry_mismatch`, `voucher.not_this_voucher`, `voucher.reentry_no_permission`, `voucher.already_covered`, `voucher.payout_reason_too_long`, `voucher.payout_reason_missing`, `voucher.payout_check_first`, `voucher.sale_max_amount`, `voucher.sale_not_at_terminal`, `voucher.no_redeem_with_sale`, `voucher.code_not_on_receipt`, `cancellation.voucher_sale_cancelled`, `cancellation.promo_valid_again`) and 8 labels in `LABELS` (`voucher.apply`, `voucher.redeemable_until`, `voucher.remove_line`, `voucher.reenter_code`, `voucher.refundable_until`, `voucher.code_done`, `voucher.article`, `voucher.add`). Reason: the web register kept these words in its own constant until the catalogue had keys for them; both registers now take them from here, and the contract file `fixtures/pos-texts.json` carries them to the app.

## 1.12.0

Vouchers in the new form at the register (multi-purpose, single-purpose, service, promotional; code shown once). Additive for existing calls, with three notes for callers:
`PosSettings.vouchers` is a required field (fail-closed block of the register settings); a sale with a multi- or single-purpose voucher requires `voucherSettings` in the due options and throws `voucher_settings_missing` without it; new runtime dependency `@kreiseck/validator ^0.14.1`.

- **Model, reading, writing and request checks for new-form vouchers.** Reason: the backend moves vouchers from a plain value to a typed record (type, balance, validity, rate); the register must read them exactly and reject a request the server would reject before anything is sent, so no receipt number is wasted.
- **`checkVoucher` and `reprintVoucherLabel` at the register** (`./pos`, register path). The code goes over the wire as a secret, never into a log, cache or receipt. Reason: the cashier checks a code before selling or redeeming it; the label reprint needs the clear code once.
- **Voucher rights and `voucherPermsOf`.** Reason: redeem, sell and pay out are separate rights per role; both registers decide on the same function.
- **Settings block `vouchers` (fail-closed).** Reason: a missing or unreadable block must switch vouchers off, not on.
- **Due amount with new-form vouchers and `voucherRedeemMaxCents`.** Reason: a single-purpose voucher covers at most the items of its rate and at most its balance; the register pre-fills exactly that, so the server never answers `voucher_exceeds_total`/`voucher_rate_mismatch` for an honest input. The pre-filled maximum is checked with the same computation as the due amount, including half-cent rounding and the proportional split of exempt or small-business vouchers (also next to vouchers already chosen on the receipt), so it is never above what the server accepts and never 0 when it accepts at least one cent. A voucher that covers everything yields a due amount of 0 (no payment line, no card terminal).
- **Receipt layout and sums for the new form: each amount appears once.** Reason: incident of 16.10., where an amount was printed twice; the receipt shows `····-XXXX` for the position and `····-····-XXXX` for the entry, never the clear code.
- **`./stored` mirrors the server's voucher handling** (including `exempt`). Reason: the stored-document twin has to produce the same wire form as the server, or a receipt with the new form reads differently in the list than in the detail.
- **Contract catch-up** (signature card order, `activation_in_progress`; `RECEIPT_ERROR_CODES` now equals the `/v3` vocabulary, adding `server_error` and `voucher_balance_changed`). Reason: the re-fetched export contains them, and a test keeps the list equal to the vocabulary.
- **Texts and error sentences:** 22 labels (`voucher.*`, `cancellation.voucher_back`) and 17 sentences (`voucher_error.*`); `VOUCHER_ERROR_MESSAGES`/`voucherErrorMessage` map each voucher error code (`voucher_not_found` ... `too_many_voucher_checks`) to a sentence, also in `fixtures/pos-texts.json` (`voucherErrors`). Reason: both registers say the same words for the same error and decide on the code, never on the server's text.

## 1.11.1

- `receiptSumCents`, `receiptSubSumCents` and the receipt layout count value vouchers with the opposite sign on a cancellation receipt; new helper `receiptValueVoucherSign`. Reason: the backend mirrors value vouchers onto a full cancellation with the same `action` and a positive value, and reverses the flow there (`receiptDueCents` already did). The cancellation of a sale paid partly with a value voucher (22.40, 17.50 by voucher, 4.90 cash) showed "Total -39.90" instead of the -4.90 actually refunded; the cancelled sale of a value voucher showed +30.00 instead of -30.00.
- On a cancellation receipt a mirrored promotional voucher no longer reduces `receiptSubSumCents`/`receiptSumCents`; the layout shows it as a reference without an amount. Reason: the backend takes the discount back through compensation items (`kind: 'discount'`, "Gutschein-Ausgleich") and applies a promo entry only to a positive bucket total, which a cancellation never has. The cancellation of a 34.30 sale with a 10.00 promotional voucher showed "Total -34.30" instead of the -24.30 refunded.
- Receipts other than cancellations print the same bytes as in 1.11.0.

## 1.11.0

Shifts, cash position and drawer log at the register: `./pos` gains the six
calls of the register path, the catalogues, three helpers, the texts and the
receipt layouts for the Z report, the X report and a cash movement. Reason:
the register knew sales, but not the cash in the drawer. A business with
several people at one drawer could not hand over, count against an expected
amount, book a cash drop or a change float, pay out tips or prove why the
drawer was opened without a sale. The backend now keeps drawers, shifts and
cash movements (never signed, not a turnover), and the web register and the
app need it through the package with the same words and the same receipts.

Additive at runtime; existing calls send the same bytes as in 1.10.1 (a
receipt or cancellation without `drawerId` is unchanged). The unions
`ApiCall`, `PosCall`, `PosErrorCode`, `MessageKey` and `LabelKey` gain
members, so an exhaustive `switch` with a `never` check needs the new cases.

- **Calls** (`./pos`, register path only, `registerUserAuth`):
  `getMyDrawerState(transport, { drawerId?, cashregisterId? })` (no right
  needed; `rights { shift, cashMove, cashView, drawer }`, the open shift,
  `tipClaims`, and with `cashView` `expectedCents`, `suggestedFloatCents`,
  `recentOpenings`), `openMyShift` (`openingFloatCents` with optional
  `denominations`, or `takeOver: true`, exactly one), `recordMyCashMovement`
  (`type`, `amountCents`, optional `location` `bank` | `safe`, `note`, `recipientId`,
  `targetDrawerId`; answers the movement and the receipt data),
  `logMyDrawerOpenings` (1–50 entries, each with its own `idempotencyKey`,
  optionally `drawerId` and the `operator` who opened the drawer while the
  entry was buffered; answers `accepted`, `duplicates` and the effective
  `drawerId`, the main drawer for a decommissioned one), `getMyShiftReport` (shift, movements,
  X report or Z report for a reprint) and `closeMyShift` (answers
  `status: 'recount'`, which is not an error, or `status: 'closed'` with the
  shift, the Z report and `lastShiftOfRegister`; the server counts the
  attempts, at most two, `attempt` is accepted but has no effect).
- **Blind count**: without the right `cashView` the server sends no expected
  amount, no counted amount, no running totals and no suggestion. The models
  are the wire form field by field: such a field is then absent, never `0`.
  On the receipt data (`ShiftSummaryReceipt`) the same values are `null`.
- **Without the right `shift`** `getMyDrawerState` still sends the open shift,
  but only its basic data (`id`, `drawerId`, `cashregisterId`, `number`,
  `status`, `openedAt`, `openedBy`); the register sells into it. Every other
  field of `Shift` is therefore optional. Reason: a user without the right
  saw no shift and the register blocked the sale although one was open.
- **Models**: `DrawerState`, `Shift`, `ShiftRunningTotals` (maps go out as
  lists: `nonCashByMethod: [{ method, cents }]`, `tips: [{ registerUserId,
  name, … }]`), `ShiftReconciliation`, `CashMovement`, `TipClaim`,
  `DrawerOpening`, `ShiftSummaryReceipt` (`kind` `shift_close` |
  `shift_interim`), `CashMovementReceipt` (`kind` `cash_movement`) and the
  results `OpenShiftResult`, `CashMovementResult`, `DrawerOpeningsResult`,
  `ShiftReport`, `CloseShiftResult`. An amount, count or number that is not
  an integer and an unknown `status` or `kind` are response errors.
- **Idempotency and outcome**: `openMyShift`, `recordMyCashMovement`,
  `logMyDrawerOpenings` and `closeMyShift` are in `UNKNOWN_OUTCOME_CALLS`:
  after `outcome: 'unknown'` resend with the **same** key, the server books
  once. `getMyDrawerState` and `getMyShiftReport` are reads.
  `newIdempotencyKey()` draws a fresh key for a new action (`kasse-` and 32
  hex characters from `crypto.getRandomValues`, the form of the register app).
- **Error codes**: `shift_mode_off` (`openMyShift` on a drawer without shift
  mode) with the text `shift.mode_off`; the text of `recount_exhausted` asks
  for the amount of the second count (a comment is only needed above the
  threshold, `comment_required`). The lists of request error codes and
  `PAYMENT_CALL_REJECTED_CODES` gain `second_factor_required` and
  `action_confirmation_required`. Reason: the backend /v3 contract contains
  them since keck#657 (confirmation in the Kasseneck app, rejected before the
  handler).
- **Checked before sending**, nothing else: `drawerId`, `shiftId`, the key
  (also per drawer opening), a non-empty `entries` list and amounts,
  denomination counts and tip payouts as integers. Catalogue, mandatory
  fields per type, balance and claims are left to the server.
- **Catalogues**: `EUR_DENOMINATIONS` (cents, largest note first),
  `MOVEMENT_TYPES`, `MANUAL_MOVEMENT_TYPES` (the eight the register may send),
  `CASH_LOCATIONS`, `OPENING_REASONS`, `MANUAL_OPENING_REASONS`,
  `SHIFT_RECEIPT_KINDS`, each the contract catalogue in its order.
- **Helpers**: `sumDenominations(denominations)` (sum in cents, `null` for an
  unknown value or a count that is not an integer from 0 to 100 000, the rule
  of the server) and `parseCentsAllowZero(text)` (typed amount to cents
  without floating point; `0` is valid, comma or point with one or two
  decimals, no thousands separator). Their cases are shared with the Dart twin
  in the new `fixtures/shift-cases.json`.
- **Receipts**: `shiftReceiptLayout(receipt, { paperSize })` (title
  „Schichtabschluss“ or „Zwischenbericht“ by `kind`) and
  `cashMovementLayout(receipt, { paperSize })` build the usual line model
  (`ReceiptLayout`, grid, sheet, ESC/POS, ePOS). A line whose value is `null` (blind: expected,
  counted, difference, cash sales, counted denominations) is left out, never
  printed as „0,00“. Goldens from the contract answers, so layout and contract
  cannot drift: `fixtures/expected/shift-close.*`, `shift-close-blind.*`,
  `shift-interim.*`, `cash-movement.*` (lines, 32 and 48 character grid),
  sources and checksums in the new `fixtures/shift-receipts.json`. The
  receipt goldens of 1.10.1 are byte for byte unchanged.
- **Cash position and tip list at the register**: `ShiftRunningTotals.voucherRedeemedCents`
  (redeemed vouchers, not cash; 0 when an older server omits it), the helper
  `durationText(minutes)` („8 Std. 32 Min.“, „1 Tag 3 Std.“; cases in
  `fixtures/shift-cases.json`) and the texts for the new cash position card and
  the tip payout list (`shift.*`, `duration.*`, `tip_payout.*`,
  `cash_movement.pay_in_short|pay_out_short`, `drawer.recent_openings_full`).
- **Printer warning**: four short labels for the quiet warning line at the print buttons
  (`printer.warn_unreachable`, `printer.warn_none`, `printer.check`, `printer.set_up`).
- **Change float and take out / put in at shift close**: a drawer can keep a fixed
  change float; after counting, the register takes out the rest or puts money in.
  `DrawerInfo.changeFloatCents` and `DrawerState.suggestedFromShiftNumber` (only
  when sent), `CloseMyShiftOptions.afterCount` (`{ type: 'cash_drop' | 'change_in',
  amountCents }`, catalogue `AFTER_COUNT_TYPES`, only the shape is checked before
  sending), `Shift.afterCount`/`leftInDrawerCents`, `ShiftSummaryReceipt.afterCount`/
  `leftInDrawerCents` (blind `null`) and `afterCountReceipt` on the close result
  (the envelope receipt). New code `after_count_not_permitted` in
  `POS_ERROR_CODES`. `shiftReceiptLayout` prints, after a rule below the count,
  „Entnommen“ (negative) or „Eingelegt“ and „Bleibt in der Kassenlade“ (bold); without
  `afterCount` the Z report is byte-identical. For the bold line,
  `LayoutColumnsLine` gains an optional `bold` (only written when `true`; grid,
  ESC/POS, ePOS, sheet and React follow it, every existing output is unchanged).
  New goldens `shift-close-take-out`, `shift-close-put-in`; texts `drawer.change_float*`,
  `shift.*` for the step „Geld entnehmen“, `shift_receipt.taken_out|put_in|left_in_drawer`,
  `shift.counted|back|done|edit_amount` (row „Gezählt“, „Zurück“, step „Fertig“,
  accessibility label „{title} ändern“), message `shift.change_float_missing`; the
  bold column line is pinned in the byte twin test. Reason: the drawer kept everything after a
  shift, so the next shift started with the whole day's cash.
- **Texts** (`fixtures/pos-texts.json`): messages `shift.*`,
  `shift.required_other` (shift mode on, no shift open, the signed-in user
  lacks the `shift` right), `cash_movement.*`, `tip_payout.exceeds_claim`, `denominations.invalid`,
  `amount.invalid`, `drawer.not_found`, `drawer.inactive`; labels for the
  screens (`shift.*`, `drawer.reason_*`), one per movement type
  (`cash_movement.type_*`) and the receipt lines (`shift_receipt.*`).
  `ERROR_CODE_RULES` gains a rule for every new code (`shift_not_open`,
  `shift_already_open`, `shift_closed`, `comment_required`,
  `recount_exhausted`, `cash_movement_exceeds_balance`, `note_required`,
  `invalid_movement_type`, `transfer_same_drawer`, `tip_payout_exceeds_claim`,
  `invalid_denominations`, `invalid_amount`, `drawer_not_found`,
  `drawer_inactive`): the register says what to do instead of the backend
  sentence. `validation`, `module_inactive` and `not_permitted` keep the
  readable sentence of the server, as before.
- **Bank or safe is optional**: `location` on `change_in` and `cash_drop` is
  checked only when given (`bank` | `safe`, otherwise refused before sending);
  the movement receipt prints „Ort“ only when it is set, the label of
  `change_in` is „Wechselgeld“, and no shift receipt prints „Kein
  Registrierkassenbeleg“ (the text `shift.not_a_receipt` is gone). Reason:
  the register no longer asks where the change came from or the drop went,
  the answer had no use for the cash position, and the note at the foot was
  not wanted on the slips.
- **Tips during the shift**: `DrawerState.tips` lists per employee what
  the running shift earned (`receivedImmediatelyCents`, `retainedCents`),
  what was already paid out from the drawer in this shift (`paidOutCents`)
  and the open claim against the drawer (`openCents`), for every session,
  also without `cashView`. `ShiftTipTotals` gains `paidOutCents`, the new
  `ShiftTip` adds `openCents` (`ShiftReceiptTip` is now this type, the Z and
  X report carry the open claim at closing or now). `recordMyCashMovement`
  with `type: 'tip_payout'` and `recipientId` is unchanged; the server now
  also lets a user with only the right `shift` pay out the own claim (another
  employee's claim still needs `cashMove`). New helper
  `shiftTipLines(tip)`: the lines of one employee as the register shows and
  prints them, „verdient“ (immediate + retained) always, „über Lohn“,
  „schon genommen“ and „offen“ only when not 0, no line at all when
  everything is 0; its cases are in `fixtures/shift-cases.json`. The shift
  receipts use it. Labels `shift_receipt.tip_earned` „verdient“ and
  `shift_receipt.tip_open` „offen“ are new, `shift_receipt.tip_paid_out`
  now reads „schon genommen“, `shift_receipt.tip_immediately` („sofort“) is
  gone. Reason: staff take their tips at any time, not only at the end of
  the shift, and the slip showed lines with 0,00 nobody needed.
- **Cash tip kept right away**: `TipOptions.keptByEmployee` (sent only when
  `true`; anything but a boolean is refused before sending) marks a staff
  cash tip the employee pockets at the sale. The receipt stays as it was
  (signed, in the DEP); the tip position carries `keptByEmployee: true`
  (`ReceiptItem.keptByEmployee`, read and mirrored on a cancellation). In
  the cash position the amount is not part of the expected cash and counts
  as „schon genommen“ at once (`paidOutCents`, no line of its own); the open
  claim does not grow. The server takes it only for staff tips paid in cash
  and received immediately, otherwise it drops it silently. New optional
  business setting `tipKeptByDefault` (`POS_BUSINESS_OPTIONAL_FIELDS`, sent
  by the server only when stored, missing = off; `posTipKeptByDefault(business)`)
  presets the switch. Labels `checkout.tip_kept` „gleich behalten“ and
  `tip.kept_setting`, message `tip.kept_setting_hint`. Reason: a waitress
  who keeps 2 € of a 22 € cash payment left 20 € in the drawer while the
  expected cash said 22 € — a difference that was none. The hint now says
  „zählt nicht ins Soll der Lade“ (it never left the cash position).
- **Cancelling with or without the tip**: `cancelReceipt` takes `refundTip`
  (answer to „Trinkgeld auch zurückgeben?“; `false` leaves the staff tip on
  the receipt, without `items` = every remaining quantity except the tip;
  `true` with `items` adds the open tip) and `tipRefundSource` (`drawer` |
  `employee`, `TIP_REFUND_SOURCES`, only for a cash refund: from the drawer,
  or the employee hands it back herself). Without both the payload is the
  same as before (a full cancellation takes the tip along). A wrong value
  or a source with `refundTip: false` is refused before sending. The rules
  both registers ask by: `openStaffTipCents(receipt)` (> 0 = ask the first
  question, also for a partial cancellation), `cancellationItemsForTip`,
  `cancellationCashRefundCents` and `asksTipRefundSource` (second question
  only when the cash of the refund covers the tip and the employee already
  had it); shared cases in `fixtures/cancellation-tip-cases.json`.
  `CANCELLATION_ERROR_CODES` gains `tip_refund_conflict`,
  `invalid_tip_refund_source` and `tip_refund_source_requires_cash`. Labels
  `cancellation.tip_refund_question/yes/no`,
  `cancellation.tip_source_question/drawer/employee`, messages
  `cancellation.tip_refund_missing` and `cancellation.tip_source_missing`.
  Reason: a tip is a voluntary gift to the employee; whether it goes back
  with a cancelled sale, and from whose pocket, is a decision at the
  register, and the drawer, „verdient“, „schon genommen“ and „offen“ must
  follow it. A negative „offen“ (the employee owes the drawer) prints with
  a minus; `shiftTipLines` keeps it like any value other than 0.
  With a value voucher on the receipt there is no „Nein“: `asksRefundTip`
  is false there, the registers show `cancellation.tip_refunded_with_voucher`
  and send `refundTip: true` (the server refuses `false` with
  `tip_keep_not_possible_with_voucher`, added to `CANCELLATION_ERROR_CODES`),
  because only a full cancellation reverses the voucher. `refundTip: true`
  without `tipRefundSource` on a cash refund means: from the drawer. After
  „Nein“ the tip line of the cancellation sheet reads `cancellation.tip_stays`
  „bleibt“.
- **Tip handed back by the employee**: `ShiftTipTotals.refundedByEmployeeCents`
  („selbst zurückgegeben“, read as 0 when an older backend leaves it out) and
  a line `shift_receipt.tip_refunded_by_employee` in `shiftTipLines` (only
  when not 0). Reason: a cancellation where the employee hands the tip back
  herself showed „schon genommen -2,00“ — correct, but read wrong; now
  „schon genommen“ never goes negative this way, and
  open = earned − taken + handed back.
- **Tip carried over from earlier shifts**: `ShiftTip.carriedOverCents`
  („aus früheren Schichten“, the drawer's open claim when the shift was
  opened; without an open shift the whole claim; read as 0 when missing) and
  the line `shift_receipt.tip_carried_over` first in `shiftTipLines` (only
  when not 0). Reason: „verdient 9,00 · offen 15,00“ left 6,00 unexplained;
  now open = carried over + earned − retained − taken + handed back, with
  exactly the lines shown.
- **Device setting** `drawerId` (inner `ladeId`): the drawer of this device.
  Optional like on the wire, without a default (`POS_DEVICE_OPTIONAL_FIELDS`):
  present only when a drawer is assigned, written as an id or `null` (removes
  the assignment). `./stored` reads it the same way.
- **Receipts and cancellations** take `drawerId` (`sellReceipt`,
  `createReceipt` options, `cancelReceipt`): the drawer whose cash position
  the receipt counts in; an empty id is refused before sending.
- **Errors**: `POS_ERROR_CODES` gains the codes of the six calls
  (`drawer_not_found`, `drawer_inactive`, `shift_already_open`, `shift_mode_off`,
  `shift_not_open`, `shift_closed`, `comment_required`, `recount_exhausted`,
  `cash_movement_exceeds_balance`, `tip_payout_exceeds_claim`,
  `invalid_amount`, `invalid_denominations`, `invalid_movement_type`,
  `transfer_same_drawer`, `note_required`).
- **Contract**: `fixtures/v3/` pulled from the backend at the state of shifts
  and cash position; the vocabulary of `./stored` regenerated (`drawerId` in
  the device settings), and `./stored` drops `ladeId`, `schichtId` and
  `ausserhalbSchicht` from a stored receipt like the server does.
- **Counts**: `POS_CALLS` 33 → 39 (33 register-only names).
- **Twin check**: the source fingerprints of `kasse-settings-core.js` (optional
  device settings) and of `INTERNE_BELEG_FELDER` in `storno-core.js` in
  `test/fixtures/stored-zwillinge.json` follow the backend; the behaviour
  comparison of `./stored` against the backend is green.
- **Texts**: 15 labels (`cash_movement.pay_in/pay_out/print`, `drawer.recent_openings`, `drawer.reason_sale/cash_movement/shift_open/shift_close`, `shift.resend/next/print_close/print_again/back_to_register/later`, `time.yesterday`) and 2 messages (`tip_payout.recipient_required`, `shift.pending_hint`) for the cash position and the drawer log, so the registers take every text from the package.

## 1.10.1

- Documentation of `getCashregisterReport`: the daily report is only available for a closed day (yesterday or earlier); today returns `period_not_closed` like the current month. Reason: the backend accepts only closed days since keck#659. No code change in the package.

## 1.10.0

- New `getCashregisterReport(options)`: cash register report PDF (v2) for a closed month, a day up to today or a date range (`end` exclusive, max. 366 days). Reason: one successor for the monthly and daily report downloads, same rules as the customer panel.
- Deprecated `downloadMonthlyReport` and `downloadDailyReport`. Reason: the endpoints are deprecated; they keep working (closed periods now return the v2 report, the current month and today the previous layout).
- New error code `password_change_required` in the request error code lists. Reason: the backend /v3 contract already contains them since keck#638 (mandatory password change is rejected before the handler).
- `InvoiceVatIdProof` gains `afterSupplyDate` and `supplyDateProof` (new type `InvoiceSupplyDateProof`). Reason: the backend /v3 contract already contains them since keck#644 (proof relative to the date of supply).

## 1.8.0

Stocktake (Lager-Kern stage 3): `./inventory` gains the twelve stocktake
endpoints of the inventory API, `./pos` the five calls for counting at the
register. Reason: a business that counts its stock had only the old
"set the stock to this number" adjustment, which knows no expected quantity
at the time of the count, no several counts per article, no blind count and
no record. The backend now runs a stocktake as its own process (count, review,
recount, close in parts, PDF record with the state of the ledger seal), and
shops, the web register and the app need it through the package.

Additive at runtime; existing calls send the same bytes as in 1.7.1. As in
1.6.0, the unions `InventoryEndpoint`, `InventoryErrorCode`,
`InventoryWarningCode`, `PosErrorCode`, `ApiCall`, `PublicCall`, `PosCall`,
`MessageKey`, `LabelKey` and the error code unions derived from the
authentication codes (see Contract below) gain members, so an exhaustive `switch` with a
`never` check needs the new cases.

- **Inventory API**: `createStocktake`, `listStocktakes`/`iterateStocktakes`
  (without `updatedSince` the most recently changed first; with `updatedSince`
  sorted by `updatedAt` ascending and inclusive, like `listArticles`),
  `getStocktake` (with `progress.counted`), `listStocktakeItems`/
  `iterateStocktakeItems` (`openOnly`), `recordStocktakeCount`,
  `voidStocktakeCount`, `listStocktakeCounts`/`iterateStocktakeCounts`,
  `reviewStocktake`, `recountStocktake`, `closeStocktake` (answers
  `{ stocktake, warnings }`), `cancelStocktake` and `getStocktakePdf`. Models
  `Stocktake`, `StocktakeItem`, `StocktakeCount` and their parts; the result
  fields of a closed stocktake (`totals`, `warnings`, `seal`, `checksum`,
  `inventoryAsOf`, `pdf`) and the expected quantity of an item
  (`expectedQuantity`, `differenceQuantity`, `needsCheck` …) are present only
  when the server sends them: never before `review` (blind), values only with
  `costs`. A missing count, quantity, round or list of counters, and an actor
  that is not an object, are response errors, never `0` or "nobody".
  `StocktakeItem.serialNumbers` is present only when the server sends it (the
  answer of counting and voiding omits it), never invented as `[]`.
- **The record**: `getStocktakePdf` returns `{ kind: 'pdf', pdf }` (the bytes,
  up to 9 MiB) or `{ kind: 'download', download: { url, expiresAt, sizeBytes,
  sha256, fileName, contentType } }` (a signed link for 15 minutes above
  that). It reads the answer as bytes like the report downloads and accepts
  either a PDF or a success envelope. The transport for it is public:
  `createPdfOrDataTransport(options)` at the package root (types
  `KasseneckPdfOrDataTransport`, `PdfOrData`), so the free function
  `getStocktakePdf(transport, stocktakeId)` works outside the client too, as
  `getInvoicePdf` does with `createBinaryTransport`.
- **Counting at the register** (`./pos`, register path only):
  `listMyStocktakes`, `listMyStocktakeItems`, `listMyStocktakeCounts`,
  `recordMyStocktakeCount`, `voidMyStocktakeCount`, with the same models.
  `parseQuantityMilli(text, unit, rule?)` turns the typed quantity into
  thousandths without floating point (comma or point, at most three decimals;
  a point with exactly three digits after a non-zero whole part, `'1.000'`,
  is ambiguous and `null` for every unit; pieces, by the stored `rule` of the
  article or else by the unit, whole numbers without separator only); its
  cases are shared with the Dart twin in the new
  `fixtures/stocktake-quantity-cases.json`.
  Messages and labels `stocktake.*` for the counting screen in the catalogue
  (`fixtures/pos-texts.json`).
- **Idempotency and outcome**: every write takes `idempotencyKey` (refused
  before sending without a valid one). `createStocktake`, `recordStocktakeCount`,
  `voidStocktakeCount`, `reviewStocktake`, `recountStocktake`, `closeStocktake`,
  `cancelStocktake`, `recordMyStocktakeCount` and `voidMyStocktakeCount` are in
  `UNKNOWN_OUTCOME_CALLS`: after `outcome: 'unknown'` resend with the **same**
  key, a count is then counted once. The eight reads are in the list without
  effect.
- **Checked before sending**, nothing else: the key, `stocktakeId`,
  `articleId`, `countId`, `locationId`, `scope` as an object, an integer
  `quantity`, a non-empty `reason`, a non-empty `items` list with `articleId`
  for a recount, `serialNumbers` as a list, `uncountedAsZero` as a boolean.
  The limits (5000 items, 200 per recount, 200 counts per item and round) are
  left to the server and exported as `STOCKTAKE_ITEMS_MAX`,
  `STOCKTAKE_RECOUNT_ITEMS_MAX`, `STOCKTAKE_COUNTS_PER_ITEM_MAX`.
- **Catalogues**: `STOCKTAKE_STATUSES`, `STOCKTAKE_TYPES`,
  `STOCKTAKE_SCOPE_TYPES`, `STOCKTAKE_CHECK_REASONS`,
  `STOCKTAKE_NOT_BOOKED_REASONS`, `STOCKTAKE_SOURCES`, `STOCKTAKE_ACTOR_TYPES`,
  `STOCKTAKE_INVENTORY_AS_OF`, each the contract catalogue in its order.
- **Errors**: `INVENTORY_ERROR_CODES` appends `stocktake_not_found`,
  `stocktake_not_open`, `stocktake_closed`, `stocktake_not_in_review`,
  `stocktake_closing`, `stocktake_location_busy` (with `data.stocktakeId`, read
  by the new `inventoryBusyStocktakeId(error)`), `stocktake_review_running`,
  `stocktake_recount_open`, `article_not_in_scope`, `article_not_tracked`,
  `count_not_found`, `count_already_voided`, `serial_already_counted`,
  `too_many_counts` and `stocktake_not_closed`; `INVENTORY_WARNING_CODES`
  appends `defect_capped`, `uncounted_items`, `not_booked` and
  `recount_uncounted`. `POS_ERROR_CODES` gains the codes of the five register
  calls.
- **Contract**: `fixtures/v3/` pulled from the backend at the state of the
  stocktake (keck #633, #634); the vocabulary of `./stored` regenerated
  (fingerprint only). The contract also lists `app_check_missing` and
  `app_check_invalid` among the authentication codes (App Check of the admin
  app, refused before any handler); every list derived from them gains both:
  `RECEIPT_ERROR_CODES`, `CANCELLATION_ERROR_CODES`,
  `RECEIPT_EMAIL_ERROR_CODES`, `PAYMENT_ERROR_CODES`, `REGISTER_ERROR_CODES`,
  `POS_ERROR_CODES`, `INVOICE_REQUEST_ERROR_CODES`,
  `INVENTORY_REQUEST_ERROR_CODES` (and their unions) and
  `PAYMENT_CALL_REJECTED_CODES`, so they stay `rejected` on the money calls
  (the Dart twin's `paymentCallRejectedCodes` follows). No call of this
  package can receive them: the backend sends them only on three endpoints
  of the admin app (App Check), none of which is public `/v3`, on the register
  path or wrapped here; the lists follow the contract so that their guards
  stay derived from it.
- **Counts**: `PUBLIC_CALLS` 92 → 104, `POS_CALLS` 28 → 33 (27 register-only
  names).
- **Twin check**: the source fingerprint of `functions-kasse/kasse-settings-core.js`
  in `test/fixtures/stored-zwillinge.json` follows the backend, which only added
  functions after `mische` (card provider and auto-logout per device); the
  behaviour comparison of `./stored` against the backend is unchanged and green.

## 1.7.1

`ReceiptSheetLines` pins `letter-spacing` and `word-spacing` to 0. Reason:
both are inherited, and the sheet is exactly `charsPerLine` × `1ch` wide with
`overflow: hidden` on every line. A page stylesheet that spaced its text (a
`tracking-*` utility, a `letter-spacing` on `body`) made every full line wider
than the sheet, and its last character was cut off. Same fix as the Dart twin
`KeckReceiptSheetWidget` in 10.6.1, where the Material 3 theme's 0.25 letter
spacing clipped "Kartenzahlung" to "Kartenzahlun".

The sheet's HTML gains `letter-spacing:0;word-spacing:0` in the `keck-blatt`
style, so the 264 `html.blatt.*` digests in `test/fixtures/druck-goldens.json`
are re-recorded; cross-check: with the addition removed each output matches its
old digest byte for byte. ESC/POS, ePOS, grid and sheet bytes are unchanged.
No public symbol changes.

## 1.7.0

Register auto-logout: `Cashregister` gains the optional `autoLogout`
(`{ autoLogoutMinutes?: 0 | 1 | 5 | 15 | 30, logoutAfterSale?: boolean }`),
read from `listMyCashregisters`. Reason: the backend now reports a register's
own sign-out settings; a client that ignored them showed the operator's
defaults on a register that had its own. The field is absent when the register
has no values of its own (then the operator's values apply); a minutes value
outside 0/1/5/15/30 is dropped rather than passed on. Additive, no breaking
change; `fixtures/v3/` is the vendored contract at the backend state that
carries the field.

## 1.6.0

Inventory API, variants: `./inventory` gains the five endpoints of backend
stage 5c. Reason: a shop sells the same apron in three sizes and two colours.
Until now it had to create six unrelated articles and keep their names, prices
and codes in step by hand; nothing told the shop or the register that they
belong together, and nothing stopped a second "M red". A variant group holds
what they share and guarantees that each combination exists once.

Additive at runtime; existing calls send the same bytes as in 1.5.1. Two
things change for code that relies on the old shape: the unions
`InventoryWebhookEvent`/`InventoryWebhookEventType`, `InventoryErrorCode`,
`InventoryEndpoint` and `ApiCall` gain members, so an exhaustive `switch` with a
`never` check (or a `Record<…>` over them) needs the new cases; and
`parseInventoryWebhookEvent` now returns an event for `variant_group.*` where
1.5.x returned `null`.

- **Variant groups**: `createVariantGroup` (with `createMatrix: true` every
  combination of the values, at most 100, or the listed `variants[]`, at most
  100; never both), `updateVariantGroup` (name, defaults as a partial update,
  `addAttributeValues`, or `active: false` to deactivate the group and all its
  variants for good), `getVariantGroup`, `listVariantGroups` and
  `iterateVariantGroups` (sorted by `updatedAt` ascending, filters `active`
  and `updatedSince`). `VariantGroup` carries `attributes` (1 to 3, each with
  `key`, `label` and 1 to 30 `values`, in group order), `defaults`
  (`unitPriceCents`, `vatRate`, `unit`, `groupId`, `stockTracked`), `active`,
  `variants[]` (`articleId` and `variantAttributes` of every active variant)
  and the times. The group answers carry no articles: read them with
  `listArticles({ variantGroupId })`.
- **Variants are articles**: `addVariant` creates one more variant and answers
  with the article as `createArticle` does. Each variant takes the article
  fields of `createArticle`; fields it does not name are filled from the group
  defaults at creation, the name defaults to "<group> <value1> <value2>" in
  attribute order. `Article.variantGroupId` and `Article.variantAttributes`
  are set only on variants; the keys of `variantAttributes` come sorted by code
  point, the attribute order is in `VariantGroup.attributes`.
- **Idempotency**: the three writes take `idempotencyKey` (required in the
  type and refused before sending without a valid one) and are in
  `UNKNOWN_OUTCOME_CALLS`: after `outcome: 'unknown'` resend with the same key.
  `getVariantGroup` and `listVariantGroups` are reads.
- **Checked before sending**, nothing else: the key, `variantGroupId`,
  `createMatrix: true` together with `variants`, `variants` that is no list or
  holds an entry without a `variantAttributes` object, integer prices,
  quantities and purchase prices (also in `defaults` and in every variant), an
  update without a change, `active` other than `false` or not alone,
  `addAttributeValues` that is no object. The limits (3 attributes, 30 values,
  matrix 100, 250 active variants per group) are left to the server, so it can
  raise them; they are exported as `VARIANT_ATTRIBUTES_MAX`,
  `VARIANT_VALUES_MAX`, `VARIANT_MATRIX_MAX`, `VARIANT_GROUP_ACTIVE_MAX`.
- **Events**: `variant_group.created` and `variant_group.updated` in
  `INVENTORY_WEBHOOK_EVENTS` and `parseInventoryWebhookEvent`, carrying the
  group as `getVariantGroup` returns it. `updated` fires only on a visible
  change (new value, new or deactivated variant, name, defaults, deactivating
  the group). Two deliveries may overtake each other: keep the one with the
  later `updatedAt`.
- **Errors**: `INVENTORY_ERROR_CODES` appends `variant_group_not_found`,
  `variant_already_exists` (with `field`, and `articleId` of the existing
  variant), `invalid_variant_attributes` (with `field` and `errors[]`),
  `variant_group_inactive` and `variant_limit`. `too_many_positions` now also
  answers a variant request that would need more writes than fit into one
  operation, with `field` (`variants`, `createMatrix`, or `externalIds` for
  `addVariant`); nothing is written then.
- **Contract**: `fixtures/v3/` pulled from the backend (stage 5c); the
  vocabulary of `./stored` regenerated from it (fingerprint only, no schema
  change for stored documents).

## 1.5.1

Every call with an effect reports `outcome: 'unknown'` when it fails after
sending began: network error, timeout, HTTP 5xx, HTTP 200 with the `/v3`
marker but an empty, non-JSON or status-less body, and HTML with the marker.
Reason: until 1.5.0 only the six signing and money calls did; a goods receipt,
a reservation or `issueInvoice` came back as `'rejected'` ("did not happen")
although the server may have booked it. Whoever believed that and resent with
a **new** `idempotencyKey` booked twice.

A change to the safe side, no change on the wire; requests send the same body
as in 1.5.0 (only the `Kasseneck-Client` header carries the new version).

- **Which calls**: `UNKNOWN_OUTCOME_CALLS` (exported, sorted), also in
  `fixtures/surface.json` as `unknownOutcomeCalls` for the Dart twin. New in it:
  inventory writes (`createArticle`, `updateArticle`, `deactivateArticle`,
  `receiveGoods`, `transferStock`, `recordStockLoss`, `changeStockCondition`,
  `reverseStockMovement`), reservations (`createReservation`,
  `extendReservation`, `releaseReservation`), inventory and partner webhooks
  (create, update, delete, rotate the secret, test delivery), the invoice API
  (`issueInvoice`, `cancelInvoice`, `createCreditNote`, `recordInvoicePayment`,
  `createCustomer`, `updateCustomer`), invoice items and SEPA mandates
  (`createInvoiceItem`, `updateInvoiceItem`, `withdrawInvoiceItem`,
  `setCustomerMandate`, `revokeCustomerMandate`), the partner calls with an
  effect (`createPartnerCustomer`, `sendPartnerCustomerFonLink`,
  `requestCustomerSignature`, `createCustomerCashregister`,
  `activateCashregister`, `reportCustomerContract`), and on the register
  `pairRegisterDevice`, `unpairRegisterDevice`, `setMyKasseSettings`,
  `setMyKasseLogo`, `setMyRegisterDeviceSettings`,
  `setMyCashregisterStockLocation`, `createPrintJob`, `sendReceiptEmail`.
- **Which stay `'rejected'`**: reading calls, dry runs (`previewGoodsReceipt`,
  `previewInvoice`, `issueInvoice` with `dryRun: true`), the register sign-in
  sessions (`registerUserLogin`, `registerPinLogin`, `renewRegisterSession`,
  `endRegisterSession`) and `createPaymentLinkStripe`: a repeat books nothing.
  A timeout already during sign-in stays `'rejected'` as before: nothing was
  sent.
- **What to do**: with an `idempotencyKey`, send the same request with the
  **same** key; it takes effect once and returns the stored answer.
  `createInvoiceItem` is recognised by `source` + `reference`: the same values
  again are safe. Without a key (receipts, cancellations, money calls,
  settings, webhooks, changing or withdrawing invoice items, mandates), read
  the state first. The rule for receipts and payments is unchanged: look it up,
  never resend.
- **Per call**: the transport takes a fifth argument `{ hasEffect }`
  (`TransportCallOptions`). `true` marks a call with an effect that this
  package does not know. `false` only counts together with
  `params.dryRun === true` (a dry run under the name of the real call; the
  package's own previews use it); without `dryRun: true` a call from the list
  stays `'unknown'`, so no option can turn a real booking into `'rejected'`.
  Without the option the list decides, and an unknown name counts as having no
  effect.
- **Guard**: every call the package knows (`ALL_CALLS`, `PUBLIC_CALLS`,
  `POS_CALLS`) is classified as with or without effect; a new call without a
  classification fails the tests.
- `CALLS_WITH_EFFECT` of the register texts and `fixtures/pos-texts.json` are
  unchanged; `messageOutcome` follows the transport first, so the register
  shows the careful sentence for every call above.

## 1.5.0

Inventory API, write side and reservations: `./inventory` gains the 13
endpoints of backend stage 5b, and the invoice API learns `reservationId`.
Reason: a shop that only reads stock still oversells. It has to hold the goods
at checkout, book what arrives and leaves, keep its articles in sync, and turn
the reservation into a sale when the order is invoiced, all with retries that
never book twice. The invoice API also catches up with the VAT ID check of
the backend (stage 4, in the 0.x line since 0.33.0).

Additive, no breaking change; existing calls send the same bytes as in 1.4.0.
New response fields are added to the models.

- **Articles**: `createArticle`, `updateArticle`, `deactivateArticle`, each
  answering with the article as `getArticle` returns it. Fields: `name`,
  `description`, `unitPriceCents`, `vatRate`, `unit`, `number`, `ean` (with
  `ean` a foreign article with that code, otherwise the server assigns the next
  own code), `groupId`, `revenueGroupId`, `stockTracked`, `stockLocationIds`,
  `minStockByLocation`, `minStock` (legacy, triggers nothing), `stockKind`,
  `purchasePriceMicros` (only with the permission `costs`), `externalIds` and
  `metadata`. In an update `null` clears an optional field; `externalIds` and
  `metadata` are replaced, `minStockByLocation` is merged per location.
- **Booking**: `receiveGoods`, `transferStock`, `recordStockLoss`,
  `changeStockCondition`, `reverseStockMovement`, each answering with a
  `StockOperation` (`operationId`, `movementIds`, `lotIds`, `warnings[]`).
  `previewGoodsReceipt` is `receiveGoods` with `dryRun: true`: it books nothing,
  needs no key (a `null` key counts as none and is not sent) and returns the
  values only with the permission `costs`. `receiveGoods` with `dryRun: true`
  is refused before sending: a preview answers without an operation, so it
  goes through `previewGoodsReceipt`.
  Transfers, losses and condition changes never overdraw (`exceeds_stock`).
  Catalogs `STOCK_LOSS_REASONS`, `WITHDRAWAL_TYPES`, `LANDED_COST_TYPES`,
  `LANDED_COST_ALLOCATIONS`; warnings `INVENTORY_WARNING_CODES`
  (`insufficient_stock`, `below_minimum`, `return_exceeds_sale`,
  `reservation_exceeded`) with `isInventoryWarningCode`. A warning is not an
  error: the booking took effect.
- **Reservations**: `createReservation` (all or nothing, measured against
  `available`; `insufficient_available` lists the missing positions in
  `inventoryShortfalls(error)`), `extendReservation`, `releaseReservation` (all,
  or per position), `getReservation`, `listReservations` and
  `iterateReservations`. `Reservation` carries `status` (`active`, `redeemed`,
  `released`, `expired`; `RESERVATION_STATUSES`), `reference`, `items[]` with
  `quantity`, `redeemed`, `released`, and `expiresAt`. `expiresInMinutes` is
  5 to 43,200.
- **Idempotency**: every write takes `idempotencyKey` (1 to 120 characters,
  required in the type). The client refuses to send a write without a valid
  key, because a write without one cannot be retried safely; it never trims or
  shortens the key. Retry after a timeout with the **same** key: the call takes
  effect once and returns the stored answer; the same key with other content
  gives `idempotency_conflict`.
- **Checked before sending**, nothing else: the key, required ids, integer
  quantities, amounts and prices (`1.5` is never 1.5 pieces), the range of
  `expiresInMinutes`, an update without a field, an empty release list,
  `receiveGoods` with `dryRun: true` (use `previewGoodsReceipt`). All of
  these throw `KasseneckValidationError` with `scope: 'request'`.
- **Models**: `Article` gains `description`, `stockKind` and
  `minStockByLocation` (missing on an older server: `null`, `null`, `{}`).
  `StockMovement` gains `reservedDelta` (0 for every movement that is not a
  reservation) and `stockAfter.reserved` (only on reservation movements,
  otherwise `null`); the movement type `reservation` has `quantityDelta: 0`.
  The minimum stock (`below_minimum`, `listStock({ belowMinimum })`,
  `stock.below_minimum`) is now measured against `available = onHand −
  reserved`, so a reservation alone can trigger it. A fractional value in any
  of these fields throws `KasseneckValidationError` with `scope: 'response'`.
- **Events**: `reservation.expired`, `reservation.released` and
  `reservation.redeemed` in `INVENTORY_WEBHOOK_EVENTS` and
  `parseInventoryWebhookEvent`, carrying the reservation with its status
  afterwards. `released` and `redeemed` fire on every effective release or
  redemption, also a partial one (status stays `active`).
- **Errors**: `INVENTORY_ERROR_CODES` keeps its 12 codes in front and appends
  the codes of the write side in contract order (`idempotency_key_required`,
  `idempotency_conflict`, `exceeds_stock`, `code_taken`,
  `external_id_taken`, `stock_kind_locked`, `article_inactive`,
  `insufficient_available`, `reservation_not_found`,
  `reservation_not_active` …).
- **Invoice API, reservations**: `issueInvoice` items take `reservationId`
  (`IssueInvoiceItemInput`, needs `articleId`; not on credit notes, where the
  server rejects it). New codes at the end of `INVOICE_ERROR_CODES`:
  `reservation_not_found`, `reservation_mismatch`, `reservation_not_active`;
  new notice `reservation_expired` (with `reservationId`): the invoice is
  issued anyway and sells without the reservation. Three new examples in
  `fixtures/invoice-api-examples/`.
- **Invoice API, VAT ID check**: an invoice without VAT that relies on the
  customer's VAT ID (intra-Community supply, reverse charge) is only issued
  with a result of the VAT ID check (FinanzOnline, otherwise VIES) on the day
  of issue. Reason: the caller has to decide by the code whether to retry
  later or not to issue at all.
  - Codes `vat_id_invalid` and `vat_id_check_pending` in
    `INVOICE_ERROR_CODES`, after `amount_too_large` and before the
    reservation codes (the backend order). `vat_id_check_pending` carries
    `details.retryAfter` (seconds until the next sensible attempt, with the
    same `idempotencyKey`).
  - `IssueInvoiceRequest.acceptVatIdRisk` (optional boolean): issues despite
    a pending check, the issuer bears the risk. An invalid VAT ID blocks even
    with it. It does not count towards the idempotency of the request.
  - `Invoice.vatIdProof` (`InvoiceVatIdProof`: `checkedOn`, `source`
    `finanzonline` | `vies`, `level` 1 | 2, `code`) and `Invoice.vatIdRisk`
    (`InvoiceVatIdRisk`: `acceptedOn`), otherwise `null`.
  - `fixtures/invoice-api.schema.json` regenerated (`acceptVatIdRisk`, the
    two codes), two new examples `issue-vat-id-risk.json` and
    `issue-error-vat-id-risk.json`.
- **Contract**: `fixtures/v3/` pulled again from the backend (the 13 new
  endpoints, catalogs, `warningCodes`, events and the 5b cases in
  `antworten/lager.json`, the VAT ID cases in `antworten/rechnungen.json`);
  `PUBLIC_CALLS` and `ALL_CALLS` gain the 13 names (87 public calls);
  `surface.json` gains the new lists under `inventory` and the two invoice
  codes.

## 1.4.0

Inventory API, read side and account webhooks: new subpath `./inventory`.
Reason: since stage 5a the backend offers articles, locations, stock and the
stock ledger under `/v3` with the account's `api_key`, plus webhooks that
report every stock change within seconds. A shop that shows stock or keeps
its own copy needs a typed client and, above all, a signature check it
cannot get wrong.

Additive, no breaking change; existing calls send and read the same bytes as
in 1.3.0.

- **`createInventoryClient({ apiKey })`** (`./inventory`, server only, base
  `https://api.kasseneck.at/v3`): `getArticle`, `listArticles`,
  `lookupArticleByCode` (code as text or `{ code }`, or
  `{ externalSystem, externalId }`), `listLocations`, `getStock`, `listStock`,
  `listStockMovements`, and the async iterators `iterateArticles`,
  `iterateStock`, `iterateStockMovements` that follow `nextCursor` until
  `null` (the same cursor twice throws instead of looping). Webhook management:
  `createWebhook`, `updateWebhook`, `deleteWebhook`, `listWebhooks`,
  `sendWebhookTest`, `rotateWebhookSecret`, `listWebhookDeliveries`. Every call
  is also exported as a free function taking the transport.
- **Models**: `Article` (incl. `stockLocationIds`; `purchasePriceMicros` only
  with the account permission `costs`, otherwise the field is absent, not
  `null`), `StockLevel` (`onHand`, `reserved`, `available`, `defective`,
  `sequence`, `updatedAt`), `StockValue`, `StockMovement`, `Location`,
  `InventoryWebhook` (`consecutiveFailures`), `InventoryWebhookDelivery`
  (`deliveryId`; status `delivered`, `pending`, `failed`, `dropped`); the same
  names as for partner webhooks. Quantities are integer thousandths, money
  integer cents, purchase prices integer micro-euros; `available` may be
  negative. A fractional or missing quantity, amount or `sequence` in a
  response throws `KasseneckValidationError` with `scope: 'response'`, as for
  register stock since 1.2.0. A `Date` in `updatedSince`, `changedSince`,
  `from` or `to` goes out as ISO 8601 UTC.
- **Incoming webhooks**: `verifyInventoryWebhookSignature(secret, header, rawBody,
  { toleranceSec = 300, now })` resolves to `true` or `false` and never
  throws: HMAC-SHA256 over `"<t>.<raw body>"`, constant-time comparison,
  300 seconds in both directions, several `v1=` parts allowed; checked against
  the backend's test vector (t=1700000000). Asynchronous because it uses
  WebCrypto, as `./partner` does. `parseInventoryWebhookEvent(rawBody)` returns a typed
  `InventoryWebhookEvent` for `stock.changed` (`cause`, `movementId`),
  `stock.below_minimum` (when `onHand` drops below the minimum stock set for
  the location; the article's `minStock` alone never triggers it, the same rule
  as `listStock({ belowMinimum: true })`) and `article.created|updated|deactivated`, with
  `accountId` instead of `partnerId` in the envelope; an event type this
  version does not know returns `null`, a body that is no envelope throws.
  Both carry `Inventory` in their name on purpose: `./partner` has a
  `verifyWebhookSignature` with an options object that resolves to
  `{ ok, reason }`, and an object is truthy, so a mix-up in plain JavaScript
  would accept every delivery.
- **Errors** through the existing classes: `INVENTORY_ERROR_CODES`
  (`rate_limited` with `retryAfterSec`, also after 20 `sendWebhookTest` per
  account and calendar day in Vienna, `inventory_api_not_enabled`,
  `module_inactive`, `article_not_found`, `invalid_cursor`, `webhook_limit`
  and the other webhook codes …), `INVENTORY_REQUEST_ERROR_CODES`, `isInventoryError`,
  `inventoryErrorCode`, `inventoryFieldErrors`, `inventoryRetryAfterSec`.
- **Lists as data**: `INVENTORY_ENDPOINTS`, `INVENTORY_WEBHOOK_EVENTS`,
  `INVENTORY_WEBHOOK_ENVELOPE_FIELDS`, `LOCATION_TYPES`,
  `STOCK_MOVEMENT_TYPES`, `STOCK_MOVEMENT_SOURCES`, `STOCK_CONDITIONS`,
  `STOCK_CHANGE_CAUSES`, `WEBHOOK_DELIVERY_STATUSES`, each held against the
  backend contract. A goods receipt is `goods_receipt` (movement type and
  cause), opening stock taken over is `takeover` (also as cause); `receipt`
  only ever means a sales receipt (`source.type`).
- **Contract**: `fixtures/v3/` pulled again from the backend (the 14 new
  endpoints, catalogs and events, and `antworten/lager.json` with real
  responses and delivered webhook events that the tests read); `PUBLIC_CALLS` and `ALL_CALLS` gain the 14
  names; `surface.json` gains the key `inventory` with the lists above.

## 1.3.0

Article codes on `PosArticle` and the stock words of the register in the
shared catalogue. Reason: the backend already sends `number`, `ean`,
`internalCode` and `stockTracked` per article in `listMyArticles` under
`/api/v3`, but the package dropped them, so the browser register could not
search by scanned code nor tell a stock-tracked article without guessing. The
stock labels lived locally in the browser register; the browser register and
the register app have to use the same words.

Additive, no breaking change; requests send the same bytes as in 1.2.2.

- **`PosArticle`** gains `number`, `ean`, `internalCode` (`string | null`) and
  `stockTracked` (`boolean | null`). Optional on the type like
  `stockLocationIds`, so existing object literals keep compiling; the reader
  `fromPosArticlePayload` always sets them. Texts pass through unchanged
  (leading zeros, case, spaces); an empty or whitespace-only text and a
  value of the wrong type become `null`. `stockTracked: null` means the
  response carries no statement (older backends), not `false`. `./stored`
  (`fromStoredArticle`) returns the same fields.
- **Labels** (`LABELS`, `labelText`): `stock.all_articles`, `stock.location`,
  `stock.default_location`, `stock.resolved`, `stock.where_to`,
  `stock.available`, `stock.return_restock`, `stock.return_defective`,
  `stock.return_disposed`. New `RETURN_DISPOSITION_LABELS` (`./pos`) maps each
  `ReturnDisposition` to its label key.
- **Message** (`MESSAGES`, `messageText`): `cancellation.input_rejected`, for
  a cancellation whose reason, note or lines the server rejected.
- **`fixtures/pos-texts.json`**: the new keys and a new top-level key
  `returnDispositionLabels` after `labels`. `surface.json` and the other
  contract files change only in their version.

## 1.2.2

The receipt fixtures, goldens and tests carried the serial number of a real
signature card (signature card line, machine-readable code). It is replaced by
the made-up `5A1C3E07` (same length); the dependent ESC/POS hex goldens are
regenerated. Reason: fixtures only carry made-up identifiers; backend and web
use the same replacement. No code change. Same change as 0.32.2 on the legacy line.

## 1.2.1

En dash instead of em dash in the visible texts of the invoice catalog
(`src/invoice/texte.ts`, both languages): `pdf.direct_debit.warning` ("Bitte für Deckung sorgen – die
Kosten einer Rücklastschrift werden weiterverrechnet."), `pdf.footer.note`, `tax.reverse_charge.text`,
`einvoice.exemption.small_business` and `einvoice.exemption.outside_scope`. Reason: German typography
uses the spaced en dash as the dash; the em dash appeared only here. Keys, placeholders and every other
character stay the same; whoever compares the texts byte by byte (PDF/e-invoice goldens) updates the
five sentences. Same change as 0.32.1 on the legacy line; the frozen 0.x catalog in
`test/fixtures/vor-1.0/` follows it so the rename check stays character-exact.

## 1.2.0

Stock at the register, returns on cancellation, stock fields in the invoice
API. Reason: since stage 2 of the stock module the backend books sales,
cancellations and invoices against the stock of a location. The register has
to show locations and stock, choose its own location and say where returned
goods go; external invoicing systems have to name the article.

Additive, no breaking change; receipts and existing calls send and read the
same bytes as in 1.1.1.

- **Three register calls** (`./pos`, register path `/api/v3` only):
  `listMyStockLocations(transport)`,
  `listMyStock(transport, { locationId, articleId, belowMinimum })` and
  `setMyCashregisterStockLocation(transport, { stockLocationId, cashregisterId })`
  (`null` resets to the default location). Quantities are integer thousandths
  of the base unit and keep their sign; `values` is `null` without the
  permission `stockCosts`; a location without any address part has
  `address: null`. A response with a missing or fractional quantity is never
  read as `0`: it throws `KasseneckValidationError` with `scope: 'response'`
  (a register treats that as "stock temporarily unavailable" and keeps
  selling). New list `STOCK_LOCATION_TYPES`; `POS_ERROR_CODES` gains
  `location_inactive`, `location_not_found` and `server_error`.
- **Locations on articles, registers and devices**: `PosArticle.stockLocationIds`
  (optional on the type, so existing object literals keep compiling; the
  reader always sets it, `null` when the article names none),
  `Cashregister.stockLocationId`, `cashregister.stockLocationId` in
  `listRegisterUsersForDevice`.
- **Register permissions** `stockView`, `stockCosts`, `stockMove`, `stockLoss`,
  `stocktakeCount`, `stocktakeClose`, `stockLocation` in `RegisterUserPerms`
  and `REGISTER_PERMS`. New `stockViewOf(perms)` (`./pos` and root): a missing
  `stockView` counts as granted, only an explicit `false` blocks it, as in the
  backend.
- **Returns on cancellation**: `cancelReceipt` takes `returnDisposition` for the
  call and per line (`RETURN_DISPOSITIONS`, `isReturnDisposition`: `restock`,
  `defective`, `disposed`), checked before sending. New code
  `invalid_return_disposition`, the last of the `cancelReceipt`-specific codes
  in `CANCELLATION_ERROR_CODES` (before the auth/edge and client codes).
  Cancellation lines with an article carry `originalIndex` and
  `returnDisposition`, and so do the items of `cancellations[]`.
- **Invoice API**: `items[].articleId`, `stockLocationId` on `issueInvoice`,
  `returnDisposition` on `cancelInvoice` and `createCreditNote` (also per line,
  `CreditNoteItemInput`, `CREDIT_NOTE_ITEM_FIELDS`). Schema
  `fixtures/invoice-api.schema.json` and six new examples.
- **`./stored`**: stored receipts drop `lagerStandortId` and turn `rueckgabe`
  into `returnDisposition`; stored articles carry `stockLocationIds`.
- **Contract `/v3` caught up with the backend** (not stock related):
  `PUBLIC_CALLS` lists nine more public endpoints (partner billing, invoice
  items and mandates; names only, no wrappers), and `api_not_approved` (the
  developer area has to approve the account for the live API) is in every
  derived error list. For the Dart twin: `surface.json` changes in `routes`,
  `calls.pos`, `registerPerms`, `pos` and `invoice`.
- **Behaviour change**: `api_not_approved` is in `PAYMENT_CALL_REJECTED_CODES`,
  so a payment call answered with it now has the outcome `rejected` instead of
  `unknown`. Nothing was charged: the approval gate runs before the handler.

## 1.1.1

The code-table test sheet asks for the right row. Reason: a Bluetooth
printer that only knows PC437 printed rows 2 and 3 with correct umlauts but
wrong glyphs for `€` and `§` (`╒`, `⌡`), and row 4 correct with gaps for
`€` and `§`. "The first row that looks exactly like above" confused users,
and "the row with correct umlauts" would pick row 2. The rule now is: the
row with no wrong character; a gap is fine; if several fit, the one with
the fewest gaps; if none fits, 6.

Additive, no breaking change; receipts are byte for byte the same (the 24
`code-table-receipt.*.hex` files are unchanged).

- **Test sheet** (`./receipt`): reference heading `codetable.reference` is
  now "So sehen die Zeichen richtig aus" (32 columns; with a colon it would
  wrap), the footer is the new rule: `codetable.instruction_title` (bold),
  `codetable.instruction`, `codetable.instruction_none` ("Passt keine:
  {number}.", the replacement row). As before, everything outside the test
  rows prints with replacement letters (pure ASCII), so "Lücke" from the
  catalogue stands as "Luecke" on the sheet, on paper and in the line model.
  Rows, big numbers, margins and the end reset are unchanged. Contract:
  `fixtures/expected/code-table-test-sheet.*`.
- **Screen texts** (`fixtures/pos-texts.json`): `codetable.question` is now
  "In welcher Zeile steht kein falsches Zeichen?"; new
  `codetable.question_hint`, `codetable.preview_title`, `codetable.apply`,
  `codetable.other_row`.
- **Preview** (`./printing`): `codeTablePreviewText(table)` returns the
  sample "Käsekrainer 3,50 €" / "Tee 80°" as it prints with that table
  (lines joined by `\n`), e.g. `pc437` gives "Käsekrainer 3,50 EUR", so the
  user sees the effect of a row before applying it. Shared contract with the
  Dart twin: `fixtures/code-table-preview.json`.

## 1.1.0

Receipt printers that print umlauts and special characters correctly.
Reason: `ESC t n` selects the character table, but the number n differs
between manufacturers; many low-cost printers ignore `ESC t 16` or put
another table there and print garbage instead of `ä`. The printer wizard
now prints a test sheet, the user taps the first row that looks right, and
the register keeps that choice per printer on the device.

Additive, no breaking change. Without a chosen table every receipt is byte
for byte the same as in 1.0.0 (all golden receipts unchanged).

- **Code-table catalogue** (`./printing`): `CodeTableId`, `CodeTable`,
  `CODE_TABLES` (six tables: `wpc1252` = `ESC t 16`, `pc858` = 19,
  `pc850` = 2, `pc437` = 0, `iso8859_15` = 40, `replacement` = 0),
  `codeTableById`, `codeTableFromSetting`, `encodeForCodeTable`. For
  ä ö ü Ä Ö Ü ß € § ° every table answers with its own byte or, where the
  table lacks the character, with replacement letters (`ae`, `EUR`, `Par.`,
  `Grad`), never `?`. Shared contract with the Dart twin:
  `fixtures/code-tables.json`.
- **Test sheet** (`./receipt`): `codeTableTestSheet` (line model for the
  screen, 32 columns) and `codeTableTestSheetBytes` (ESC/POS, centred on
  80 mm), `codeTableReferenceImage`. Contract:
  `fixtures/expected/code-table-test-sheet.*`. New texts in
  `fixtures/pos-texts.json` (`codetable.*`).
- **Receipts with a chosen table**: `escPosLayoutBytes(layout, { codeTable })`
  accepts a `CodeTableId`. `€`, `§` and `°` go out as the table's real
  byte where the table has them, otherwise as replacement letters. Missing
  characters are replaced in the text before the columns are laid out, so
  a character that becomes several letters never shifts a column.
  `escPosPrintableText(text, codeTable?)` takes the same optional table;
  without it (or with `null`/`CP1252`) it behaves as before.
- **`CP437` and `§`**: on the old `CP437` name `§` now prints as `Par.`
  (was `?`), with the columns measured after the replacement.

## 1.0.0

The package speaks the English API `/v3` and nothing else, and its own
surface is English as well: exported names, fields, values, error codes,
subpaths, text catalogue keys, placeholders and the contract files in
`fixtures/`. Reason: the backend now runs `/v3` for every endpoint
group, `/v1` is deprecated, and a half-German client on an English wire would
translate twice and drift. One breaking release instead of several: every
consumer migrates once. Rendered texts (messages, labels, printed receipts,
invoice PDFs) are byte for byte the same as in 0.31.0, and so are the printed
bytes of every golden receipt.

Released as `latest` on 30.09.2026, identical in content to 1.0.0-rc.5. The
web register (kasse.kasseneck.at) has run on rc.5 since 29.09.2026. 0.x stays
available under the `legacy` tag and on the `release/0.x` branch.

This entry is written in English, like the developer documentation from here
on.

### 1.0.0-rc.5

Findings from moving the web register onto 1.0.

- **Plain text for edge codes on the register screen.** `ERROR_RULES` is
  unchanged (one rule per kind, as in rc.4), so a register that looks a rule
  up by `kind` alone keeps showing the same sentence. New
  `ERROR_CODE_RULES` refine it per code. `route_missing`, `not_found` and
  `internal_translation_error` (nothing happened on the server) show
  `server.connection_disturbed` ("Die Verbindung zum Kassenserver ist
  gestört. Bitte kurz warten und erneut versuchen."). `dialect_mismatch`,
  `response_translation_failed` and `response_unreadable` (outcome unknown)
  show `server.response_unreadable` ("Die Antwort des Kassenservers war nicht
  lesbar. Bitte die Kasse neu öffnen und vor einem neuen Versuch prüfen, ob
  der letzte Vorgang schon gebucht ist."), which never invites a retry; a
  test holds every code the package treats as outcome-unknown to that. Both
  sentences fit both registers (no page, no browser). The technical
  sentence of the package or the edge stays in `error.message`.
  `findErrorRule(kind, { code, outcome })` applies the code rules, then the
  outcome rules, then `ERROR_RULES`. `pos-texts.json` carries
  `errorCodeRules`, `errorOutcomeRules` and `callsWithEffect` next to
  `errorRules`. `pos-message-cases.json` is at version 2: a case may carry
  `error.code` (`api`) or `error.outcome` (`timeout`, `network`); the cases
  without them are byte for byte those of rc.4. Reason: until 0.31 an HTML
  answer was an HTTP error and showed `server.unexpected`; under 1.0 it is an
  API error, and the register showed "Route fehlt: …" to the cashier.
- **Timeout and network error on a call with an effect never invite a
  retry.** New `ERROR_OUTCOME_RULES`: with outcome `unknown`, `timeout` and
  `network` show `network.outcome_unknown` ("Der Server hat nicht
  geantwortet, der Vorgang kann trotzdem gebucht sein. Bitte vor einem neuen
  Versuch prüfen, ob der letzte Vorgang schon gebucht ist."). New
  `messageOutcome(error)` gives the outcome for the sentence: `unknown` when
  `isOutcomeUnknown` says so, and after a timeout or network error on any
  call in `CALLS_WITH_EFFECT` (the six with an unknown outcome, plus
  `createPrintJob` and `sendReceiptEmail`); fetch fails the same way before
  and after the request left, so the package cannot tell. Every other call
  keeps the rc.4 sentence ("… und erneut versuchen."). Reason: after a
  timeout the receipt, the card payment or the print job may already exist;
  a retry could book or print it twice.
- **New labels:** `register.device_unnamed` ("Kasse", a device without a
  name, `deviceLabel: null`), `login.locked_seconds` (`{seconds}` left of the
  PIN lock), `split.remaining_with_rounding` (`{amount}`, `{cents}` with its
  sign: the last round of a split payment takes the rounding cent). Reason:
  the web register had to write these words itself.
- **`receiptDueCents` throws `ReceiptDueError`, not `RangeError`.** Code
  `receipt_due_unavailable`, the cause in `reason` (`RECEIPT_DUE_ERROR_REASONS`,
  e.g. `tip_without_goods` for a tip with an amount but no goods, also for a
  staff tip), `outcome: 'rejected'`, guard `isReceiptDueError`. The cases are
  in `fixtures/receipt-due-errors.json`. Every computed amount is unchanged
  (the 1206 generated cases). Reason: a `RangeError` without a code could not
  be told apart from a bug, and the register must say "not sent" before it
  starts the card terminal.
- **`./stored`: `fromStoredLayout`, `toStoredLayout`, `fromStoredPrintLogo`,
  `toStoredPrintLogo`.** The internal form of the receipt layout (`regelwerk`,
  banner `ton` `belegart`/`warnung`) and of the print logo (`stufe`,
  `pxBreite`, `pxHoehe`, `breite`, `hoehe`, `zeilen`) to 1.0 and back, checked
  against all 40 golden layouts as 0.31.0 wrote them, byte for byte including
  the key order. `fromStoredLayout` returns `null` for anything short of a
  whole layout (no or empty `lines`, a line that is not an object, no
  `paperSize`), so the caller rebuilds it with the `TESTKASSE` banner.
  Reason: the web register
  cache, the panel and the lab each carried their own copy.
- **`fromStoredReceipt` leaves English 1.0 values as they are** (a fixture
  receipt with `cancellationReason: 'customer_cancelled'`). It did so
  already; now it is promised and tested.
- **`fixtures/v3` refreshed** from the backend (71af3bf). Only the input
  fingerprints in `_quelle` change (the client-version check of 29.09);
  no name, value or code.
- **Contract versions:** a test holds the version in `surface.json`,
  `pos-texts.json`, `invoice-texts.json`, `hobex-hps-codes.json` and
  `invoice-api.schema.json` (and `PACKAGE_VERSION`, `package-lock.json`, this
  file) to `package.json`.

### Migrating from 0.x

#### The 0.x line

0.x keeps talking to `/v1` and gets fixes only. Before 1.0.0 becomes
`latest`, the last 0.x release is to be tagged with the npm dist-tag `legacy`, so
that `npm install @kreiseck/kasseneck-api@legacy` keeps installing it; until then,
pin the 0.x version you use (`@kreiseck/kasseneck-api@^0.31.0`). Nothing forces
an upgrade as long as `/v1` is served.

#### Wire: `/v3` only

- **Base URLs.** Public calls go to `https://api.kasseneck.at/v3`
  (`DEFAULT_BASE_URL`, option `baseUrl`), the register calls to
  `https://kasse.kasseneck.at/api/v3` (`POS_BASE_URL`, new option
  `posBaseUrl`). The browser register on its own origin passes
  `posBaseUrl: '/api/v3'`. The package routes each call itself: the 19
  register-only calls (pairing, sign-in, settings, articles, printers, …)
  always take the register path, and with `registerUserAuth` so do the six
  calls both paths serve (`createReceipt`, `getReceipt`,
  `generateFullReceiptId`, `cancelReceipt`, `sendReceiptEmail`,
  `listMyTipRecipients`). `PUBLIC_CALLS` and `POS_CALLS` list them. Reason:
  the register path and the public API are different hosts with different
  authentication; a single base could not serve both.
- **`baseUrl` now covers public calls only.** Whoever passed `baseUrl` to
  pairing, sign-in or the register calls (the browser register used `/api`)
  switches to `posBaseUrl: '/api/v3'`. Every base must end in `/v3` once
  trailing slashes are removed; `/v1` or a bare `/api` throws a
  `KasseneckValidationError` when the client is created. Reason: a 1.x client
  must never speak `/v1` by accident.
- **Marker, fail closed.** Requests to a Kasseneck base carry
  `Kasseneck-Api-Version: v3` and `Kasseneck-Client: kasseneck-api/<version>`
  (new option `clientHeader` for apps that name themselves). Each response is
  checked before its body is read: HTTP 200 with HTML is `route_missing`, a
  response without `Kasseneck-Api-Version: v3` is `dialect_mismatch`, HTTP 404
  with marker and error envelope is `not_found`. All three are
  `KasseneckApiError`s. In 0.x an HTML page at HTTP 200 was a
  `KasseneckHttpError`. Reason: an answer from an edge without `/v3` may still
  have signed a receipt, and reading it as a 0.x answer would hide that.
- **Browser on another origin.** Until the backend allows the two headers in
  the `/v3` CORS preflight, a browser that calls `api.kasseneck.at/v3` from a
  foreign origin sets the new option `omitKasseneckHeaders: true`. The
  response check stays. Same-origin clients and Node need nothing.
- **English keys, values and codes on the wire.** Error codes are English,
  lower case, `snake_case`: `bereits_storniert` is `already_cancelled`,
  `STORNO_REFUND_REFERENCE_UNKNOWN` is `cancellation_refund_reference_unknown`,
  `PAYMENTS_SUM_MISMATCH` is `payments_sum_mismatch`, `adresse_ungueltig` is
  `invalid_address`, `zu_oft` is `too_many_requests`. Cancellation reasons are
  `input_error`, `customer_cancelled`, `wrong_payment_method`, `duplicate`,
  `other` (the German display text stays in `CANCELLATION_REASONS`). Register
  settings are `{ business, device }` with English keys and values
  (`stil: 'nacht'` is `theme: 'night'`). `listMyReceipts` sends
  `cashregisterId`, `sendReceiptEmail` takes `language` (was `sprache`) and
  reports `via` as `own`, `platform` or `platform_fallback`. The invoice API
  uses `docType` `invoice`/`credit_note` (was `RE`/`GU`) and `taxScheme`
  `intraCommunitySupply` (was `igLieferung`). Texts for people (`message`,
  `serverMessage`, `nextSteps`) and the terms of the BMF and FinanzOnline stay
  German.

#### Behaviour changes

- **`payments[]` is mandatory** on every sale (`sellReceipt`,
  `sellReceiptWithCompany`, `createReceipt` with `standard` or `training`),
  empty only when the amount due is 0. The new `receiptDueCents(items,
  vouchers, receiptType, { tip, tipRecipient })` computes that amount exactly
  as the backend does, including its rounding (checked against 1206 cases
  computed by the backend's own code, `fixtures/receipt-due-generated.json`);
  `receiptDueBreakdown` adds the buckets. `paymentsExpectedCents(error)` reads
  the expected amount of a `payments_sum_mismatch`. Reason: `/v3` knows no
  single payment method; a table that pays with two cards and cash is one
  receipt.
- **`tipRecipient` is required** in `receiptDueCents` (`'owner'` or
  `'staff'`) for a tip without `recipients`, and each `recipients[].owner` is
  required. Reason: an owner's tip is turnover, spread over the goods' VAT
  rates and discounted with them, a staff tip is not; only the register knows
  who is signed in, and a guess would give a wrong amount due. The helper also
  refuses `tip` together with `payments[].tipCents` (`tip_conflict`, as the
  server does). On the sale itself `tip.sofortErhalten` is
  `tip.receivedImmediately`, and unknown tip keys throw.
- **`outcome` on errors.** `KasseneckApiError`, `KasseneckHttpError` and
  `KasseneckNetworkError` carry `outcome: 'unknown' | 'rejected'`
  (`ErrorOutcome`), and `isOutcomeUnknown(error)` covers all three. Unknown
  means the operation may have happened: `dialect_mismatch`,
  `receipt_outcome_unknown`, `cancellation_outcome_unknown`,
  `response_translation_failed` (unless `details.handled === false`),
  `response_unreadable` (a signing or money call reported success but the
  response lacks the receipt, the reference, the remaining quantities, the
  Hobex receipt or the captured payment intent), and on `createReceipt`,
  `cancelReceipt`, `financeWebService`, `hobexPayApi`, `hobexRefundApi` and
  `stripeCaptureIntent` a network error, timeout or HTTP 5xx after sending as
  well as HTTP 200 with the `/v3` marker but an empty, non-JSON (also HTML) or
  status-less body. Never retry those; read the result back. Reason: a
  retried receipt is a second signed receipt in the chain.
- **Money calls have an unknown outcome too (1.0.0-rc.2).** `hobexPay`,
  `hobexRefund` and `stripeCaptureIntent` joined the calls above. In rc.1 a
  timeout, network error or HTTP 5xx on them was `'rejected'`, and a success
  reply without a readable Hobex receipt or payment intent was a
  `KasseneckValidationError` (`scope: 'response'`); now both are `'unknown'`
  (the latter as `KasseneckApiError` `response_unreadable`), and HTML with the
  `/v3` marker is `not-json` with `'unknown'` instead of `route_missing`. An
  error envelope throws a `KasseneckApiError` with its `code`; `hobexRefund`
  never returns `false`. **Callers must never retry these calls, and must not
  pass a `fetch` that retries by itself or wrap the package's requests in a
  retrying layer** (proxy, service worker, HTTP client with a retry policy).
  Reason: an app that read `'rejected'` could charge or refund a card twice;
  a silent resend below the package does the same without any error. Same
  change as in the Dart twin `kasseneck_api` (no `RetryClient`).
- **Findings of the Dart twin (1.0.0-rc.3).** `listMyCashregisters` reads
  the start receipt under `onboarding.start_receipt_created`/`_transmitted`
  (`_at`) as `/v3` sends it; rc.1 and rc.2 read the internal
  `startbeleg_*` names and reported every register as having no start
  receipt (`CashregisterOnboardingPayload` changes accordingly). The fields
  of `CashregisterOnboarding` are English now as well: `startbelegCreated`
  is `startReceiptCreated`, `startbelegTransmitted` is
  `startReceiptTransmitted`, `startbelegCreatedAt` is `startReceiptCreatedAt`,
  `startbelegTransmittedAt` is `startReceiptTransmittedAt`; the German-name
  guard no longer exempts `startbeleg`.
  `sendReceiptEmail` reads its success reply leniently: without `to` it
  returns the address you sent, without `at` it returns `at: null`
  (`SendReceiptEmailResult.at` is `string | null`); throwing there would
  invite a second email. `listMyPrinters` without `data.printers` and
  `createPrintJob`/`getPrintJob` without `data.jobId` throw a
  `KasseneckValidationError` (`scope: 'response'`) instead of returning an
  empty list or an empty id: "no printer yet" must not look like a broken
  reply, and a job without an id cannot be polled, so the cashier would print
  again. `setMyRegisterDeviceSettings` takes `shortcuts` only as the whole map
  of known actions (as `posSettingsChanges` produces it): the server checks
  keys bound twice only within the map it receives.
- **Money calls: an error envelope is not a rejection (1.0.0-rc.4).** On
  `hobexPayApi`, `hobexRefundApi` and `stripeCaptureIntent` an error envelope
  without a code is `outcome: 'unknown'`, and so is every code outside the
  23 rejection codes, all raised before the provider is called: the
  sign-in codes (`errorCodes.auth` without the seven of the partner
  access), the edge codes `validation`, `not_found` and
  `internal_translation_error`, the gates `module_inactive` and
  `not_permitted`, and `route_missing`. `dialect_mismatch` and `response_translation_failed` (also
  with `handled: false`) stay `'unknown'` there. rc.2 and rc.3 read an
  envelope without a code as `'rejected'`, and the README called a retry
  after `'rejected'` safe. Reason: the Hobex and Stripe handlers also answer
  with a plain error message after the provider was called ("Error hobex
  details", "Fehler beim Capturing"), so the card may be charged, the refund
  paid or the payment captured. Same list as in the Dart twin
  `kasseneck_api`.
- **Strict validation before sending.** The 0.x payment fields
  (`paymentMethod`, `paymentMethodFromServer`, `creditCardProvider`,
  `cardPaymentId`, `cardPaymentData`) throw, also from plain JavaScript.
  Unknown keys in tips, layout options, register settings and
  `sendReceiptEmail` throw; for the layout options of 0.x (`testKasse`,
  `testSignatur`, `pruefangaben`, `regelwerk`) the message names the English
  successor. Settings values outside a field's list, a `vatRates` map without
  any rate switched on, unknown shortcut actions and a key bound twice are
  rejected. A card refund through a provider without its own
  `providerPaymentId` and without the original payment's id throws before
  sending. Reason: under 0.x an unknown German option was ignored, and a test
  receipt could silently lose its TESTKASSE banner.
- **Register settings: send only what changed.** Values the package does not
  know are kept as read (`PosOpen<T>`, `unknownPosSettingValues`) and never
  replaced by a default; `posSettingsChanges(before, after)` produces the
  patch, with `vatRates` and `shortcuts` as whole maps. `mergePosSettings`
  always drops the German values of 0.x; `sanitizePosSettings` does the same
  for a state you stored yourself. Reason: the server merges deeply, and a
  whole block would overwrite values a newer server knows.
- **Unknown values stay visible.** `ReceiptSummary.cancellationStatus`
  (was `stornoStand` `offen`/`teil`/`voll`) is `none`/`partial`/`full`, or
  `'unknown'` for a value this version does not know; a missing field stays
  missing and never becomes `none`. `PrintJobStatus` gains `'unknown'`, and
  `isPrintJobFinished` treats it as final.
- **Server layout first.** `receiptLayoutFromResult(result, {
  fallbackPaperSize })` returns the server's `layout` (80 mm) whenever the
  response carries one and only builds one otherwise (default `mm58`, as in
  0.x). Print width is chosen by the print path. Reason: on the public
  channel only the server's layout carries the card block.
- **Error catalogues per endpoint group, one shape everywhere.**
  `RECEIPT_ERROR_CODES` (new), `CANCELLATION_ERROR_CODES`,
  `PAYMENT_ERROR_CODES`, `RECEIPT_EMAIL_ERROR_CODES`, `REGISTER_ERROR_CODES`
  (new) and `POS_ERROR_CODES` (new) list the group's own codes, then the
  sign-in and edge codes that can reach it, then the codes the package sets
  itself (`CLIENT_ERROR_CODES`: `route_missing` everywhere,
  `response_unreadable` for receipts and cancellations), so the derived types
  are wider. The `payments[]` codes of a sale or cancellation
  (`payments_sum_mismatch`, `payment_method_not_supported`, …) are in
  `PAYMENT_ERROR_CODES`: a sale can answer with a code from
  `RECEIPT_ERROR_CODES` or `PAYMENT_ERROR_CODES`, a cancellation with one from
  `CANCELLATION_ERROR_CODES` or `PAYMENT_ERROR_CODES`.
  `RECEIPT_EMAIL_SEND_ERROR_CODES` holds the four sending codes.
  `INVOICE_ERROR_CODES` and `PARTNER_ERROR_CODES` stay the server's catalogues;
  `INVOICE_REQUEST_ERROR_CODES` (new) and `PARTNER_REQUEST_ERROR_CODES` add
  the sign-in, edge and package codes. Every group offers
  `is…ErrorCode(value)`, `…ErrorCode(error)`, `is…Error(error, code?)` (a type
  guard, code optional) and `…FieldErrors(error)`; new are `isReceiptError`,
  `isCancellationError`, `isPaymentError`, `isReceiptEmailError`,
  `isInvoiceErrorCode`, `receiptFieldErrors`, `cancellationFieldErrors`,
  `paymentFieldErrors`, `receiptEmailFieldErrors` and `registerFieldErrors`, and
  `isInvoiceError` takes the code as optional.
- **Partner.** `partnerErrorAdvice` (was `partnerFehlerRat`) always returns a
  sentence, with a fallback for unknown codes; `isPartnerError` accepts
  unknown codes. `reportCustomerContract` is offered now.
- **Tree shaking.** `package.json` declares `"sideEffects": false`, so a
  bundler drops every module whose exports are unused (esbuild, one import of
  `isOutcomeUnknown` from the root: 13 kB before, 2 kB after). No module
  changes anything outside itself when imported, and the package ships no
  CSS; the build checks both (`scripts/check-build-exports.mjs`). Parameter
  names of exported functions and methods are English now as well (for
  example `rasterizeLogo(rgba, pxWidth, pxHeight, dimensions, chars)`); that
  changes nothing at runtime.

#### Exported names

Every German export name has an English successor; there are no aliases, so
the compiler finds every place to change. The most common ones:

| Area | 0.x | 1.0 |
|---|---|---|
| root | `AUFRUFE`, `Aufruf` | `ALL_CALLS`, `ApiCall` |
| root | `KASSE_BETRIEB_STANDARD`, `KASSE_GERAET_STANDARD`, `mergeKasseSettings`, `fromKasseArtikelPayload` | `POS_BUSINESS_DEFAULTS`, `POS_DEVICE_DEFAULTS`, `mergePosSettings`, `fromPosArticlePayload` |
| root | `KasseSettings`, `KasseSettingsBetrieb`, `KasseSettingsGeraet`, `KasseArtikel` | `PosSettings`, `PosBusinessSettings`, `PosDeviceSettings`, `PosArticle` |
| layout | `AKTUELLES_REGELWERK`, `LayoutRegelwerk`, `Pruefangaben` | `CURRENT_LAYOUT_RULESET`, `LayoutRuleset`, `RegistrationInfo` |
| layout options | `testKasse`, `testSignatur`, `pruefangaben`, `regelwerk` | `testCashregister`, `testSignature`, `registrationInfo`, `ruleset` |
| `ReceiptWithCompany` | `testKasse`, `testSignatur`, `kopfId`, `pruefangaben`, `logoStufe` | `testCashregister`, `testSignature`, `headerVersionId`, `registrationInfo`, `logoScale` |
| `ReceiptCompany` | `taxnr`, `uid` | `taxNumber`, `vatId` |
| layout lines | `regelwerk`, `ton` (`belegart`, `warnung`) | `ruleset`, `tone` (`receipt_type`, `warning`) |
| receipt sheet | `belegBlatt`, `BelegBlatt`, `BlattBlock`, `LogoStufe`, `logoRaster`, `logoMass` | `receiptSheet`, `ReceiptSheet`, `SheetBlock`, `SheetLogoSize`, `rasterizeLogo`, `logoDimensions` |
| sheet fields | `zeichen`, `bloecke`, `art`, `fett`, `marke`, `stufe`, `pxBreite`, `pxHoehe` | `charsPerLine`, `blocks`, `kind`, `bold`, `brandMark`, `size`, `pixelWidth`, `pixelHeight` |
| printing | `qrGroesseFuer`, `QR_DRUCK_PUNKTE`, `QrModulGroesse` (`klein`/`mittel`/`gross`) | `qrSizingFor`, `QR_PRINT_WIDTH_DOTS`, `QrModuleSize` (`small`/`medium`/`large`) |
| printing options | `qrGroesse`, `qrModus`, `qrAusweich`, `qrFehler`, `marke` | `qrModuleSize`, `qrMode`, `qrFallback`, `qrError`, `brandMark` |
| React | `BelegBlattView`, `BelegBlattZeilen`, `qrVerdeckt` | `ReceiptSheetView`, `ReceiptSheetLines`, `qrHidden` |
| `./pos` | `getKasseSettings`, `setMyKasseSettings`, `KASSE_TASTEN_AKTIONEN`, `TASTEN_AKTIONEN` | `getPosSettings`, `setMyPosSettings`, `POS_SHORTCUT_ACTIONS` |
| `./pos` value lists | `STIL`, `SCHRIFT`, `DRUCKER_ART`, `PAPIER`, `KASSIEREN_MODUS`, … | `THEME`, `FONT_SIZE`, `PRINTER_TYPE`, `PAPER_SIZE`, `CHECKOUT_MODE`, … |
| `./pos` texts | `MELDUNGEN`, `BESCHRIFTUNGEN`, `meldung`, `beschriftung`, `BELEG_MAIL_FEHLER`, `belegMailFehler` | `MESSAGES`, `LABELS`, `messageText`, `labelText`, `RECEIPT_EMAIL_ERROR_MESSAGES`, `receiptEmailErrorMessage` |
| `./pos` printers | `NetzDrucker`, `DruckJob`, `druckerId`, `titel`, `quelle`, `marke` | `NetworkPrinter`, `PrintJob`, `printerId`, `title`, `source`, `brandMark` |
| `./register` | `RegisterGeraeteAngaben`, `RegisterSessionsStand`, `altbestand`, `selbst` | `RegisterDeviceInfo`, `RegisterSessionOverview`, `pinPolicyOutdated`, `own` |
| `./invoice` | `createRechnungApi`, `rechnungKeyAuth`, `istRechnungFehler`, `rechnungFeldFehler`, `RECHNUNG_TEXTE` | `createInvoiceApi`, `invoiceKeyAuth`, `isInvoiceError`, `invoiceFieldErrors`, `INVOICE_TEXTS` |
| `./invoice` | `rechnungSummen`, `RECHNUNG_AUFRUFE`, `RECHNUNG_VERTRAG_VERSION` (1) | `computeInvoiceTotals`, `INVOICE_ENDPOINTS`, `INVOICE_CONTRACT_VERSION` (2) |
| `./invoice/calc` | `rechnungRechnen`, `positionAusEuro`, `RechenFehler`, `STEUERFREIE_FAELLE`, `BETRAG_GRENZE_CENTS` | `calculateInvoice`, `itemFromEuro`, `CalcError`, `ZERO_RATED_TAX_SCHEMES`, `MAX_AMOUNT_CENTS` |
| `./invoice/calc` codes | `kein_ganzzahlwert`, `ausserhalb`, `kein_zahlwert`, `nachkommastellen` | `not_integer`, `out_of_range`, `not_a_number`, `too_many_decimals` |
| `./partner` | `PARTNER_ABLAUF`, `PARTNER_FEHLER_CODES`, `istPartnerFehler`, `partnerFehlerRat`, `partnerFeldFehler` | `PARTNER_FLOW`, `PARTNER_ERROR_CODES`, `isPartnerError`, `partnerErrorAdvice`, `partnerFieldErrors` |
| `./partner` types | `Betrieb`, `Kunde`, `Kasse`, `SignaturStand`, `WebhookZustellung` | `Business`, `PartnerCustomer`, `CustomerCashregister`, `CustomerSignatureStatus`, `WebhookDelivery` |
| enums | `VatRate.vat4komma9` | `VatRate.vat4_9` |
| misc | `KasseneckSecret.vorhanden`, `UsbTimeoutError.schritt`, `istZeroKind`, `verteileRabatt` | `hasValue`, `step`, `isZeroKind`, `distributeDiscount` |

The register settings fields follow the `/v3` vocabulary (`logoAn` is
`logoEnabled`, `zahlGetrennt` is `paySplit`, `kassierenModus` is
`checkoutMode`, `druckerArt` is `printerType`, `tasten` is `shortcuts`, the
shortcut action `kassieren` is `checkout`, `getrennt` is `splitPayment`, …).
The complete list of settings keys and values, like every other renamed
key in the contract files, is in `fixtures/renames-1.0.json` (`structure`,
`values`). For export names the TSDoc of each 1.0 export and the compiler are
the reference: an old name no longer resolves.

#### Subpaths

| 0.x | 1.0 |
|---|---|
| `@kreiseck/kasseneck-api/kasse` | `@kreiseck/kasseneck-api/pos` |
| `@kreiseck/kasseneck-api/rechnung` | `@kreiseck/kasseneck-api/invoice` |
| `@kreiseck/kasseneck-api/rechnung/rechnen` | `@kreiseck/kasseneck-api/invoice/calc` |
| (none) | `@kreiseck/kasseneck-api/stored` |

The old subpaths are gone, not aliased.

#### Text keys and placeholders

The keys of the register catalogue (`MESSAGES`, `LABELS`) and of the invoice
texts are English: `storno.ergebnis_unklar` is `cancellation.outcome_unknown`,
`getrennt.*` is `split.*`, `kartenzahlung.*` is `card_payment.*`,
`abschluss.*` is `completion.*`, `steuer.igLieferung.titel` is
`tax.intra_community_supply.title`. Every part is lower case with underscores,
only country codes stay upper case (`country.AT`). Placeholders are English
too: `{betrag}` is `{amount}`, `{grund}` is `{reason}`, `{sekunden}` is
`{seconds}`, `{uid}` is `{vatId}`, and so on for 25 of 30 names; pass the
values under the new names (`messageText('checkout.locked', { reason })`). An
old name throws as a missing value. `ERROR_RULES` entries use
`kind`/`behavior`/`key` with the kinds `api`, `plain_text`, `timeout`,
`network`, `unexpected`, `other`. Every rendered text is unchanged; a test
fills each text of both catalogues old and new with the same values and
compares them character for character. The full key and placeholder tables
are `texts` and `placeholders` in `fixtures/renames-1.0.json`.

#### Contract files

The files in `fixtures/` have English paths and keys: `kasse-texte.json` is
`pos-texts.json`, `oberflaeche.json` is `surface.json`,
`kasse-settings-standard.json` is `pos-settings-defaults.json`,
`rechnung-texte.json` is `invoice-texts.json`, `belege/` is `receipts/`,
`erwartet/` is `expected/` (`.blatt32.json` is `.sheet32.json`), golden
receipts are renamed (`verkauf-bar` is `sale-cash`, `storno-voll` is
`cancellation-full`), and the manifest uses `ruleset`, `receipts`, `input`,
`expected`. `surface.json` replaces `aufrufe` with `baseUrls`, `calls` and
`routes`. `fixtures/renames-1.0.json` lists every path and key that changed
from 0.30.0/0.31.0, the renamed machine values and the shape changes; a test
checks it against the frozen 0.x inventory, so no old key is missing. New: `fixtures/v3/` (the backend's `/v3` contract, copied byte for
byte), `receipt-due-generated.json`, `stored/pos-settings-defaults.json`.

#### Removed

- `createCancelReceipt`, `CreateCancelReceiptOptions` and cancelling through
  `createReceipt` with `receiptType: 'cancellation'`: use `cancelReceipt`.
- The single-payment path: `paymentMethod`, `paymentMethodFromServer`,
  `creditCardProvider`, `cardPaymentId`, `cardPaymentData` on sales and
  cancellations, and `SellReceiptWithPaymentsOptions` (there is only one way
  to sell now).
- The deprecated aliases of 0.28: `Rechtsform`, `Bundesland`, `KontaktRolle`
  (use `LegalForm`, `AustrianState`, `ContactRole`).
- `KASSE_TASTEN_AKTIONEN` and `TASTEN_AKTIONEN` as two names for one list:
  there is only `POS_SHORTCUT_ACTIONS`.

#### New

- `…/stored`: `fromStoredReceipt`, `fromStoredReceiptWithCompany`,
  `fromStoredCompany`, `fromStoredPosSettings`, `invalidStoredPosSettings`,
  `fromStoredArticle` turn stored Firestore documents into the `/v3` models,
  following the server's rules. For clients that read Firestore directly.
- Receipts: `receiptDueCents`, `receiptDueBreakdown`, `paymentsExpectedCents`,
  `cardRefundReference`, `receiptLayoutFromResult`, `getReportV2`,
  `RECEIPT_ERROR_CODES`/`isReceiptErrorCode`, `CANCELLATION_STATUSES`,
  `RECEIPT_EMAIL_VIAS`, `RECEIPT_EMAIL_SEND_ERROR_CODES`.
- Transport: `POS_BASE_URL`, `PUBLIC_CALLS`, `POS_CALLS`, options
  `posBaseUrl`, `clientHeader`, `omitKasseneckHeaders`; `ErrorOutcome`,
  `isOutcomeUnknown`.
- `…/register`: `REGISTER_ERROR_CODES`, `isRegisterErrorCode`,
  `registerErrorCode`, `isRegisterError`, `registerErrorDetails`; the pairing
  result carries `companyName`, `cashregisterLabel` and `testEnvironment`.
- `…/pos`: `posSettingsChanges`, `sanitizePosSettings`,
  `unknownPosSettingValues`, `posSettingsFromWire`, `POS_BUSINESS_VALUES`,
  `POS_DEVICE_VALUES`, `POS_SHORTCUT_SHARED_PAIRS`, `posShortcutConflict`,
  `setMyPosLogo`, `isPrintJobFinished`, `POS_ERROR_CODES`, `isPosError`,
  `posFieldErrors`, `QUANTITY_RULES`, `PRINT_JOB_STATUSES`,
  `PRINT_JOB_SOURCES`.
- `…/partner`: `reportCustomerContract`, `PARTNER_REQUEST_ERROR_CODES`, the
  value lists `LEGAL_FORMS`, `AUSTRIAN_STATES`, `CONTACT_ROLES`, `AVV_MODES`,
  `FEE_INTERVALS`, `CONTRACT_KINDS`, `CONTRACT_SOURCES`,
  `SIGNATURE_HISTORY_REASONS`, `SIGNATURE_ERROR_CODES`,
  `WEBHOOK_DELIVERY_STATUSES`, and the events `customer.avv_accepted` and
  `customer.terms_accepted` in `PARTNER_WEBHOOK_EVENTS`.
- `…/invoice`: `WRITE_OFF_REASON_CODES`, `EINVOICE_MISSING_CODES`;
  `getInvoiceXml` returns `{ xml, format, filename }` instead of the bare XML
  text; `InvoiceDetail.payments[]` carries `id` and `reference`.

## 0.31.0

Texte und Einstellung für „Getrennt zahlen" an der Kasse (ein Tisch zahlt in Teilen, ein Beleg mit
mehreren Zahlungen). Nur Texte, eine Einstellung und eine Tasten-Aktion; kein Aufruf und kein
Rechenweg ändert sich.

- **`tenderedCents` an jeder Barzahlung**: die Doku an `ReceiptPaymentInput` und
  `PAYMENT_TENDERED_INVALID` sagte „höchstens an einer Zahlung“. Das Backend erlaubt jetzt jeder
  Barzahlung ihren eigenen gegebenen Betrag. Grund: beim getrennten Zahlen gibt jeder Gast selbst,
  der Bon zeigte Gegeben/Rückgeld aber nur beim letzten. Der Bon druckte schon je Zahlung; ein Test
  hält drei Barzahlungen mit je eigenem Rückgeld fest.
- **Neue Sätze in `MELDUNGEN`** unter `getrennt.*` (Hinweis zur Einstellung, Prüfungen der
  Teilzahlung, gesperrter Warenkorb, Rückbuchung bar/Terminal/Karte ohne Anbindung, angefangene
  Sitzung nach dem Neuladen) und unter `storno.*` (Rückgabe je Zahlung, Karten nach dem Storno von Hand gutschreiben).
  Grund: Browser-Kasse und Kassen-App sollen am Tresen dieselben Worte sagen; eine schon belastete
  Karte nennt in jedem Satz den Betrag, und keiner rät zum zweiten Kassieren.
- **`STORNO_ZAHLUNG_FEHLER`**: Zuordnung der Backend-Codes `STORNO_PAYMENTS_REQUIRED`,
  `STORNO_REFUND_EXCEEDS_PAYMENT`, `STORNO_REFUND_REFERENCE_REQUIRED`,
  `STORNO_REFUND_REFERENCE_UNKNOWN` und `PAYMENTS_SUM_MISMATCH` zu ihrem Satz, auch in
  `fixtures/kasse-texte.json` (`stornoZahlungFehler`). Grund: beide Kassen entscheiden am Code,
  nie am Wortlaut des Backends. `stornoZahlungFehler(code)` liefert den Schlüssel dazu, ein
  unbekannter Code fällt auf `storno.fehlgeschlagen` (wie `belegMailFehler`).
- **Neuer Storno-Code `STORNO_OUTCOME_UNKNOWN`** am Ende von `CANCELLATION_ERROR_CODES` (Zwilling
  von `STORNO_FEHLERCODES` in `functions/gemeinsam/storno-core.js`; unter `/v3`
  `cancellation_outcome_unknown`, `isCancellationErrorCode` prüft weiter exakt) mit dem Satz
  `storno.ergebnis_unklar`. Grund: der Storno-Beleg kann schon signiert sein, obwohl der Ausgang
  offen ist; wer dann noch einmal storniert, storniert womöglich doppelt. Der Satz rät darum,
  nicht zu wiederholen und die Belegliste später neu zu laden.
- **Aufteilung als eigener Schritt**: neue Beschriftungen `getrennt.weiter` („Weiter · {betrag}
  getrennt“), `getrennt.aufteilung`, `getrennt.zurueck_zahlart`, `getrennt.tab_positionen`,
  `getrennt.tab_betrag`, `getrennt.stueck_mehr`/`_weniger`,
  `getrennt.gegeben`, `getrennt.gegeben_rueckgeld` und die Sätze
  `getrennt.positionen_gesperrt` und `getrennt.positionen_waehlen`. Grund: Nutzertest – erst
  „Weiter“, dann je Zahlung nach Positionen (stückweise) oder als Betrag. Nach einer Zahlung als
  Betrag ist „Nach Positionen“ gesperrt, weil sich Beträge keinen Stücken zuordnen lassen; der
  Satz sagt das.
- **Zahlart je Zahlung, ein Knopf zum Hinzufügen**: `getrennt.zahlart` („Zahlart“),
  `getrennt.art_bar`/`getrennt.art_karte` („Bar“/„Karte“) als Umschalter oben in der Zahlung,
  `getrennt.zahlung_hinzufuegen` („Zahlung hinzufügen · {betrag}“) für den einen Knopf unten
  rechts und der Satz `getrennt.gegeben_fehlt` (Barzahlung ohne „Gegeben“ bei eingeschaltetem
  Rückgeld-Rechner, Wortlaut wie beim Abschluss). `getrennt.bar_kassieren`/`getrennt.karte_kassieren`
  und `getrennt.kassieren` („Zahlung {n} kassieren“) entfallen (noch nie veröffentlicht). Grund: Nutzertest – zwei Knöpfe, die sofort kassieren,
  lagen zu nah beieinander; jetzt wählt der Kassier die Zahlart wie jede andere Eingabe, und nur
  ein Knopf löst die Zahlung aus. Offen 0 macht aus demselben Knopf „Abschließen“.
- **Nach Positionen als Kacheln**: `getrennt.offene_positionen`, `getrennt.stueck_offen`
  („{n} offen“), `getrennt.stueck_gewaehlt` („{n} von {offen}“), `getrennt.nichts_gewaehlt` und
  `getrennt.alles_bezahlt`. `getrennt.stueck_bezahlt` entfällt (noch nie veröffentlicht): bezahlte
  Stück verschwinden aus der Auswahl. Grund: Nutzertest – in der großen Fläche stehen nur noch die
  offenen Produkte als Kacheln, der Kassier tippt dort an, was dieser Gast zahlt.
- **`BESCHRIFTUNGEN` und `beschriftung()`**: ein zweiter Katalog für Knöpfe und Zeilennamen
  („Getrennt", „Zahlung {n}", „Offen", „Rest", „÷ {n}", „davon Trinkgeld {betrag}", „Wie
  zurückgeben?", „Alles bar", „Mehrere" …), in `fixtures/kasse-texte.json` unter `beschriftungen`.
  Grund: `MELDUNGEN` führt nur Sätze (die Wächter beider Kassen erkennen Sätze daran), „Rest" ist
  keiner – muss aber in beiden Kassen gleich heißen. Die Zahlarten folgen dem Bon
  („Kartenzahlung", „Barzahlung").
- **Vier weitere Sätze unter `getrennt.*`**: `sitzung_unlesbar` (eine auf dem Gerät abgelegte
  Sitzung lässt sich nicht mehr lesen – auf schon belastete Karten hinweisen, im Panel oder am
  Terminal nachsehen lassen), `ablage_fehlgeschlagen` (die Ablage schlägt fehl – vor dem
  Neuladen warnen, sonst verschwinden belastete Karten aus der Liste), `zu_viele_zahlungen`
  (höchstens 20 Zahlungen je Beleg) und `entkoppeln_offene_karten` (ein entkoppeltes Gerät hatte
  noch offene Kartenzahlungen – die Beträge stehen daneben, der Satz selbst bleibt ohne
  Platzhalter). Grund: die Ablage der Teilzahlung läuft rein lokal auf dem Gerät; geht sie
  verloren oder lässt sie sich nicht lesen, ist eine schon belastete Karte das teure Risiko, und
  der Satz muss zum Nachschauen anleiten statt zum Weiterkassieren zu verleiten.
- **Einstellung `zahlGetrennt`** (Betrieb, Standard `false`) und **Tasten-Aktion `getrennt`**
  (ohne Vorgabe-Taste). Grund: für Betriebe ohne Bedarf bleibt die Kasse, wie sie ist; eine
  unerprobte Vorgabe-Taste finge womöglich der Browser ab. Das Backend (`kasse-settings-core.js`)
  muss beide nachziehen, sonst verwirft sein Validator den Wert beim Speichern.
- **Vorgabe `kassierenModus` jetzt `'panel'`** (vorher `'seite'`): kassiert wird im Korb-Panel,
  die Kacheln bleiben stehen. Grund: Nutzertest – so bleibt der Kachelbereich beim Kassieren
  sichtbar, auch beim getrennten Zahlen. Ein gespeichertes `'seite'` bleibt; gespeichert werden
  aber nur geänderte Felder, darum wechselt jedes Konto, das den Schalter nie angefasst hat, mit
  dem Backend-Standard auf das Korb-Panel. Das Backend (`BETRIEB_STANDARD` in
  `kasse-settings-core.js`) und der Dart-Zwilling ziehen denselben Wert nach.
- **Texte, die bisher nur in der Browser-Kasse standen, jetzt im Katalog**: Sätze
  `kassieren.nichts_erfasst`, `kassieren.gegeben_fehlt`, `kassieren.gegeben_zu_wenig`,
  `kassieren.gesperrt` („Kassieren gesperrt: {grund}“), `trinkgeld.ueber_haelfte`,
  `sitzung.meldet_ab` („Kasse meldet in {sekunden} s ab …“), `abmelden.noch_einmal`,
  `kartenzahlung.terminal_bricht_ab` und `connect.entkoppeln_frage` (nur Web); Beschriftungen
  `kassieren.trinkgeld`, `kassieren.kein`, `kassieren.eigener_betrag`, `kassieren.passend`,
  `kassieren.gegeben_loeschen`, `kassieren.es_fehlen_noch`, `kassieren.rueckgeld`,
  `kartenzahlung.betrag_am_terminal`, `kartenzahlung.karte_vorhalten` („… · noch {zeit}“),
  `kopplung.neu_koppeln`, `abmelden.frage`, `abmelden.weiter_arbeiten`, `geraet.entkoppeln`,
  `connect.entkoppeln_bestaetigen` (nur Web), `storno.titel` („Storno zu {beleg}“),
  `meldung.ausblenden` („Meldung ausblenden: {meldung}“) und `meldung.warnung_ausblenden`
  („Verstanden – Warnung ausblenden: {meldung}“). Wortlaut wie bisher in der Browser-Kasse.
  Grund: Oberflächen-Vertrag – beide Kassen zeigen dieselben Wörter; das X an einer Meldung nennt
  jetzt, welche Meldung es ausblendet (in der Ecke stehen oft mehrere).
- **Halbgeviertstrich statt Geviertstrich** in allen sichtbaren Texten von `MELDUNGEN` (u. a.
  `abschluss.unklar`, `kartenzahlung.unklar`, `kartenzahlung.karte_gebucht_beleg_offen`,
  `connect.*`, `druck.*`) und in den Sätzen der Hobex-Antwortcodes (`transaction-response.ts`,
  auch `fixtures/hobex-hps-codes.json`): „ – “ statt „ — “. Nur das Zeichen ändert sich, kein
  Wortlaut und kein Schlüssel. Wer einen dieser Sätze wörtlich vergleicht, muss nachziehen.
  Grund: einheitliche Typografie am Bildschirm; der Geviertstrich wirkt dort wie ein
  Maschinenzeichen. Die Rechnungstexte (`rechnung/texte.ts`, PDF) bleiben unverändert.
- **`Cancellation` trägt `refundedByPayment`** (Zahlungs-ID auf positive Cent), Zwilling der
  gleichnamigen Backend-Ablage (`functions/gemeinsam/storno-core.js`). Die Lesung
  (`fromReceiptPayload`) behält nur ganzzahlige, nicht negative Werte, verwirft ungültige
  Einträge einzeln statt den ganzen Eintrag zu verwerfen, und lässt das Feld weg, wenn die
  Nutzlast es nicht trägt – bestehende Belege lesen sich unverändert. Auch am `pending`-Eintrag
  vorhanden. Grund: über alle Storno-Einträge darf je Zahlung nie mehr zurückgehen, als bezahlt
  wurde; ohne das Feld ließe sich das am Client nicht nachvollziehen.
- **Weitere Sätze in `MELDUNGEN`**: `getrennt.karte_bereits_zurueckgebucht` (das Terminal meldet
  eine Gutschrift, die hier noch als offene Rückbuchung steht), `abschluss.erledigen_frage` (nur erledigen, was wirklich in der Belegliste steht),
  `kartenzahlung.korb_gesperrt_karte_belastet` und `kartenzahlung.entkoppeln_karte_belastet`.
  Grund: jeder dieser Zustände ist eine schon belastete oder gutgeschriebene Karte ohne
  passenden Beleg – der teuerste Fehler am Tresen ist die doppelte Buchung, und kein Satz davon
  darf zum Wiederholen raten, ohne vorher den Terminal-Beleg zu nennen.
- **Weitere `BESCHRIFTUNGEN`**: `allgemein.abbrechen`, `abschluss.beleg_vorhanden`,
  `abschluss.erledigen`, `getrennt.karte_zurueckbuchen`, `getrennt.trotzdem_neu_koppeln`,
  `getrennt.zahlung_behalten`, `getrennt.klaeren`, `getrennt.wurde_belastet`,
  `getrennt.nicht_belastet`, `getrennt.erneut_zurueckbuchen`, `storno.differenz`. Grund: Knöpfe
  zu den neuen Sätzen oben, in beiden Kassen gleich beschriftet.
- **Storno eines Belegs mit mehreren Zahlungen: Karten gehen von Hand zurück.**
  `storno.karten_gutschreiben` steht nach dem gebuchten Storno über der Liste der Karten zum
  Abhaken (eine oder mehrere, mit oder ohne Anbindung); `storno.ergebnis_unklar_karten` ersetzt
  `storno.ergebnis_unklar`, wenn der gesendete Vorschlag Karten enthielt – erst die Belegliste
  neu laden, erst dann gutschreiben (`STORNO_ZAHLUNG_FEHLER` zeigt weiter auf
  `storno.ergebnis_unklar`, die Wahl trifft die Kasse am Vorschlag). Die Sätze und Knöpfe einer
  Gutschrift am Terminal VOR dem Senden (`storno.gutschrift_laeuft`,
  `storno.gutschrift_fehlgeschlagen`, `storno.gutschrift_unklar`,
  `storno.gutgeschrieben_nicht_gebucht`, `storno.gutschrift_pruefen`,
  `storno.extern_gutschreiben`, `storno.am_terminal_gutgeschrieben`,
  `storno.nicht_gutgeschrieben`) sind wieder entfernt; sie waren nie veröffentlicht. Grund:
  eine Gutschrift vor dem gebuchten Storno lässt Geld zurückgehen, ohne dass ein Storno-Beleg
  sicher entsteht; die automatische Gutschrift kommt als eigener Schritt mit
  Server-Unterstützung.
- **`storno.karten_nicht_abgehakt`**: wird die Liste der Karten nach dem gebuchten Storno
  geschlossen, obwohl nicht jede Karte abgehakt ist, fragt die Kasse einmal nach. Grund: eine
  vergessene Gutschrift fällt sonst erst dem Gast auf, und am Storno-Beleg sieht sie niemand mehr.

## 0.30.0

Mehrere Zahlungen je Beleg. Setzt ein Backend mit `payments` voraus (keck, live seit
2026-09-25); gegen einen älteren Server bleibt alles ohne `payments` wie bisher. Nichts bricht:
ein Beleg ohne Zahlungsliste liest, sendet und druckt sich byte-gleich wie in 0.29.0.

- **`Receipt` und `ReceiptSummary` tragen `payments` (`ReceiptPayment[]`), wenn der Server sie
  liefert**, je Zahlung Zahlart, `amountCents`, bei Bar `tenderedCents`/Rückgeld, bei Karte
  Anbieter und Terminaldaten, bei Stornos `refundOf`, dazu `tipCents` (Trinkgeld je Zahlung).
  Grund: ein Tisch zahlt mit zwei Karten und dem Rest bar, und das Einzelfeld `paymentMethod`
  konnte das nicht abbilden. Altbelege ohne Liste lesen sich unverändert (`payments` fehlt).
- **`KeckPaymentMethod.mixed` („Mehrere Zahlungsarten")**, nur zum Lesen. Der Server setzt ihn als
  `paymentMethod`, wenn die Zahlungen verschiedene Zahlarten haben; wer ihn selbst sendet, wird
  schon im Client abgewiesen. Grund: sonst wäre ein solcher Beleg für einen älteren Leser eine
  unbekannte Zahlart; zum Kassieren gibt es die Zahlungsliste.
- **`payments` bei `sellReceipt`, `createReceipt` und `cancelReceipt`**, mit Form- und
  Konfliktprüfung im Client (`payments` zusammen mit `paymentMethod` oder Kartenfeldern ergibt
  `PAYMENTS_CONFLICT`; `payments: null` gilt als nicht angegeben). Für `sellReceipt` gibt es den
  neuen Typ `SellReceiptWithPaymentsOptions`; `SellReceiptOptions` bleibt ein `interface` und
  bekommt nur das optionale `payments?: undefined`, damit bestehender Code unverändert kompiliert
  und die beiden Wege sich nicht mischen lassen. Beim Storno nennt `refundOf` die Zahlung des
  Originals, auf die zurückgezahlt wird.
- **`PAYMENT_ERROR_CODES` (18 Codes) und `isPaymentErrorCode`**, Zwilling von
  `ZAHLUNGS_FEHLERCODES` im Backend (gleiche Codes, gleiche Reihenfolge). `isPaymentErrorCode`
  erkennt auch die kleingeschriebene `/v3`-Schreibweise, weil `/v3` diese Codes 1:1 klein
  ausliefert. Grund: am Code entscheiden, nie am Text.
- **`CANCELLATION_ERROR_CODES` um vier `STORNO_…`-Codes ergänzt** (`STORNO_PAYMENTS_REQUIRED`,
  `STORNO_REFUND_EXCEEDS_PAYMENT`, `STORNO_REFUND_REFERENCE_REQUIRED`,
  `STORNO_REFUND_REFERENCE_UNKNOWN`) für die Rückzahlung je Zahlung. `isCancellationErrorCode`
  prüft weiter exakt: unter `/v3` heißen die Storno-Codes nach dem Vokabular anders (nicht bloß
  klein), die Namen kommen mit der Umstellung des Pakets auf `/v3`.
- **Beleg-Layout: bei mehr als einer Zahlung eine nummerierte Aufschlüsselung** unter „Gesamt:"
  („Zahlungsarten:", dann „1. Kartenzahlung", „2. Barzahlung" … samt Betrag; der Betrag bricht
  auf 58 mm nie). Darunter eingerückt „davon Trinkgeld", „Gegeben" und „Rückgeld" der jeweiligen
  Zahlung; die Kartenblöcke kommen je Zahlung in Zahlungsreihenfolge, jeweils mit derselben
  Nummer darüber. Grund: auf dem Bon muss nachvollziehbar sein, welcher Betrag wie bezahlt wurde
  und zu welcher Zahlung ein Terminal-Block gehört.
- **Bei genau einer Zahlung bleibt der Beleg wie bisher**, nur „davon Trinkgeld", „Gegeben" und
  „Rückgeld" stehen jetzt eingerückt unter „Zahlungsart:". Ohne Zahlungsliste ändert sich nichts:
  alle bisherigen Vertragsbeispiele (`fixtures/erwartet`) und der Bytestrom-Zwilling sind
  unverändert. Neu sind neun Beispiele `split-*`/`storno-split-*` (Karte+Karte+Bar,
  Tischrunde mit Trinkgeld, Rückgeld, langer Betrag, Voll- und Teilstorno).

## 0.29.0

- **Bricht `./partner` (und nur das): `PARTNER_FEHLER_CODES` ist jetzt durchgehend englisch,
  wie der Rest von `/v3`.** `zugang_nicht_erlaubt` → `access_not_allowed`, `kennung_fehlt` →
  `tax_number_missing`, `vertrag_offen` → `contracts_pending` (Sätze unverändert, nur der
  Schlüssel neu); die `RAT`-Tabelle und `partnerFehlerRat` folgen. Grund: 0.28.0 stellte den
  Partner-Teil auf `/v3` um, liess aber ein paar Codes, die der Server bis dahin noch roh
  durchreichte, unuebersetzt in ihrer `/v1`-Schreibweise stehen (siehe dessen Eintrag "Die
  Fehlercodes bleiben in dieser Stufe wie in `/v1`"): der Server schickt seit dieser Version
  wirklich nur noch englische Codes, und dieses Paket folgt.
- **`PARTNER_FEHLER_CODES` um neun Codes von `reportCustomerContract` ergänzt**: `kind_not_allowed`,
  `mode_not_allowed`, `power_of_attorney_missing`, `not_found`, `no_version`, `not_required`,
  `unknown_version`, `text_changed`, `already_accepted`, mit Handlungssatz. Der Katalog des
  Backends (`partner-core.FEHLER_KATALOG`, Fläche `api`/`beide`) führt sie für die Schnittstelle,
  obwohl dieses Paket `reportCustomerContract` selbst nicht anbietet: derselbe Grund wie bei den
  Portal-Codes: eine halbe Liste ist schlimmer als keine, und ein Code, den nur eine Seite kennt,
  ist für einen Aufrufer nicht von "gibt es nicht" zu unterscheiden.
- **`kein_partnerbetrieb` und `request_not_found` aus `PARTNER_FEHLER_CODES` entfernt.** Beide sind
  admin-only (`partner-endpoints.js`) und stehen gar nicht in `partner-core.FEHLER_KATALOG`; ein
  Partner-Aufruf konnte sie unter keinem Pfad je bekommen. Sie standen seit jeher versehentlich in
  der Liste; ein Aufrufer, der auf sie prüfte, prüfte auf einen Fall, der nie eintritt.
- `module_inactive`s Handlungssatz nennt jetzt `data.module`/`data.detail` statt `data.modul` (die
  Werte selbst, z. B. `cash_register`, waren mit 0.28.0 schon englisch, nur der Text hier hinkte
  nach).
- Neuer Typ `SignatureErrorCode` (`customer_not_found` | `incomplete` | `finanzonline_error`) für
  `SignaturAntrag.error.code` und `CustomerSignature.error.code` (bisher `string | null` ohne
  jeden Hinweis auf die möglichen Werte), nach demselben Muster wie `SignatureHistoryReason`.
- `PartnerFeldFehler.field`s Beispiele sind nicht mehr `address.land`/`tax_details.ustid` (Namen,
  die `/v3` als unbekanntes Feld abweist), sondern echte `/v3`-Pfade: `address.zip`,
  `taxDetails.taxNumber`, `contacts.0.email`.
- Die Tests lesen wieder echte `/v3`-Fehlerantworten: `scripts/partner-v3-antworten.cjs` schickt
  jeden Code aus `fehlerKatalogFuer('api')` jetzt durch denselben Fehlerzweig wie eine echte
  Antwort (`antwortNachAussen` statt der rohen Katalogwerte), und `getCustomerSignatureStatus`
  trägt in der Fixture einen zweiten, fehlgeschlagenen Antrag (`fon_fehler` → `finanzonline_error`)
  als Beleg dafür, dass `request.error.code` denselben Rand durchläuft wie jede Fehlerhülle.

## 0.28.0

- **Bricht `./partner` (und nur das): der Partner-Teil spricht jetzt die englische Partner-API
  `/v3`.** Vorgabe-Adresse ist `PARTNER_BASE_URL` (`https://api.kasseneck.at/v3`), `baseUrl` bleibt
  einstellbar. Grund: das Backend führt die Partner-API ab `/v3` durchgehend englisch (Feldnamen
  und jeder Wert, auf den ein Programm verzweigt), `/v1` ist abgekündigt (Kopfzeilen `Deprecation`
  und `Sunset`). `/v3` weist die deutschen Werte der `/v1` mit `validation` ab statt sie still zu
  übersetzen; ein Client, der weiter `einzel` oder `wien` schickt, bekäme nur noch Fehler.
  Minor-Sprung, weil 0.x: wer `./partner` benutzt, muss umstellen, alles andere nicht.
- Umbenannte Werte (alt → neu): `legalForm` `einzel`/`verein`/`sonstige` →
  `sole_proprietor`/`association`/`other`; `state` `burgenland` … `wien` → `AT-1` … `AT-9`;
  Kontaktrollen `geschaeftsfuehrung`/`buchhaltung`/`technik`/`kasse` →
  `management`/`accounting`/`technical`/`pos`; `avv.mode` `direkt`/`vollmacht`/`unterauftrag` →
  `direct`/`power_of_attorney`/`subprocessor`; Entgelt `entgelt {cents, rhythmus, test}` →
  `fee {cents, interval, test}` mit `monthly`/`yearly`/`once` (neu gelesen an
  `createPartnerCustomer` und `requestCustomerSignature`); Historiengründe
  `karte_eingetragen`/`fon` → `card_entered`/`finanzonline`; Zustellstatus
  `zugestellt`/`offen`/`fehlgeschlagen`/`verworfen` → `delivered`/`pending`/`failed`/`dropped`;
  `deletePartnerWebhook` liefert `{ webhookId, deleted }` statt nur der Kennung; Ereignisse
  `customer.terms_accepted`/`customer.avv_accepted` mit `kind` `terms`/`avv` und den englischen
  Quellen (`setup_link`, `process_link`, `partner_power_of_attorney`, `admin_paper`,
  `paper_upload`), beschrieben durch den neuen Typ `ContractAcceptedEventData`.
- Neue englische Typen `LegalForm`, `AustrianState`, `ContactRole`, `AvvMode`, `FeeInterval`,
  `PartnerFee`, `SignatureHistoryReason`, `WebhookApiVersion`, `WebhookDeliveryStatus`;
  `Rechtsform`, `Bundesland` und `KontaktRolle` bleiben als veraltete Aliase.
- **Webhooks tragen `apiVersion`** (`v1` oder `v3`; fehlt es, ist es ein Bestands-Webhook und damit
  `v1`). Die Sprache der Nutzlast folgt dem Webhook, nicht dem Pfad: ein unter `/v1` angelegter
  schickt weiter deutsch, bis er mit `updatePartnerWebhook(id, { apiVersion: 'v3' })` umgestellt
  wird; zurück gibt es nicht. `lastDelivery` ist jetzt das Objekt `{ at, status, statusCode }`,
  das der Server schon immer schickte (der Typ sagte `number`).
- Dabei berichtigt, was schon unter `/v1` englisch war und hier noch deutsch gelesen wurde (und
  darum leer blieb): `getCustomerSignatureStatus` liest `signature` statt `signatur` und neu
  `signatures[]` und `customerId`; ein Antrag trägt `kind` statt `art`, die Historie `from`/`to`
  statt `von`/`nach`; `requestCustomerSignature` sendet `kind` statt `art`;
  `sendPartnerWebhookTest` liest `event` statt `ereignis`; Zustellungen tragen
  `lastAttemptAt`/`nextAttemptAt`; `BetriebSteuer.uid` heißt `vatId` (ein `uid` wies der Server
  als unbekanntes Feld ab); Kassenschritt `signature` statt `signatur`, Kassenstatus
  `in_progress` statt `laeuft`.
- **`PARTNER_FEHLER_CODES` um `kennung_fehlt` und `vertrag_offen` ergänzt**, beide mit
  Handlungssatz. Grund: der Katalog des Backends (`partner-core.FEHLER_KATALOG`, Fläche `beide`)
  führt sie für die Schnittstelle; `kennung_fehlt` kommt aus `sendPartnerCustomerFonLink`,
  `vertrag_offen` live aus `activateCashregister`. Ein Code, den das Paket nicht kennt, sah für
  einen Aufrufer aus wie „gibt es nicht“.
- **Liste und Einzelsicht eines Betriebs führen `fon`, `avv` und `terms`** in der Form, die der
  Server schickt (`VertragStand`, `KundenFonStand`; die Einzelsicht zusätzlich `verifiedAt` und
  `linkSentTo`). Fehlen sie in der Antwort, bleibt es bei `null`. Der Kommentar an `AvvStand`
  behauptete, Verträge wirkten im Partner-Weg nicht mehr; tatsächlich geht live ohne AVV und
  Nutzungsvertrag keine Kasse live (`vertrag_offen`). Berichtigt, ebenso in `ablauf.ts`.
- `check:erreichbar` prüft die Partner-Aufrufe unter `/v3` (abgelesen aus der Partner-Fassade des
  Baus), alles andere weiter unter `/v1`. Ein `not_found` aus JSON gilt nicht mehr als erreichbar:
  unter `/v3` antwortet der Rand auf einen nicht gerouteten Namen selbst mit JSON.
- **Unverändert:** Belege, Rechnungen, Kasse, Druck, Zahlungen und React sprechen weiter `/v1`
  (`DEFAULT_BASE_URL`), bis es dort eine `/v3` gibt. Die Fehlercodes bleiben in dieser Stufe wie
  in `/v1`, ebenso die Prüfung der Webhook-Signatur. `reportCustomerVertrag` (unter `/v3`
  `reportCustomerContract`) führt dieses Paket nicht und bekommt es auch jetzt nicht.
- Die Tests lesen echte `/v3`-Antworten: `test/fixtures/partner-v3-antworten.json` entsteht aus
  den Sichten des Backends, durch dessen `/v3`-Rand gereicht (`scripts/partner-v3-antworten.cjs`).

## 0.27.3

- **`rechnungSummen` ist als veraltet markiert** (`@deprecated`), das Rechenergebnis bleibt
  unverändert. Grund: seit dem 23.09.2026, 17:05 Uhr stellt der Server jede neue Rechnung über den
  exakten Kern (`rechnungRechnen`) aus; `rechnungSummen` rechnet nach Weg 2 und liegt an
  Halbcent-Grenzen einen Cent je Satz daneben (21,35 € netto zu 10 %: 23,48 € statt 23,49 €). Auf
  den Kern umgestellt wird bewusst nicht: der Server schaltet ihn je Konto über `ganzzahlPflicht`,
  Entwürfe außerhalb des Ausstellens rechnet er teils weiter nach Weg 2, und
  `fixtures/rechnung-summen.json` prüfen Backend und Dart-Zwilling. Der Kopfkommentar behauptete
  noch, die Funktion rechne „genau so wie der Server“; das ist berichtigt, README ebenso.
- **`HpsRefundOptions`, `HpsCancelOptions`, `HpsConnectRefundOptions` und
  `HpsConnectCancelOptions` werden unter `…/payments` exportiert** (nur hinzugefügt). Die Aufrufe
  `refund`/`cancel` gab es dort schon, ihre Optionstypen nicht. Der Kopfkommentar von
  `src/payments/index.ts` sagte noch, Gutschrift und Storno gingen nur über die Flutter-App; das
  gilt seit Connect `/v1/terminal/refund` bzw. `/cancel` nicht mehr.
- § 131b Abs. 1 Z 3 steht in der **BAO**, nicht im UStG: an `INVOICE_PAYMENT_METHODS` und
  `PaymentInput.onSite` berichtigt (Wortlaut gegen das RIS geprüft). Ein Test hält künftig jede
  Zuordnung von § 131 ff. zum UStG in `src/` fest.

## 0.27.2

- **README auf Englisch** und jede Angabe gegen den Code geprüft. Anfragen kommen inzwischen auch
  aus dem Ausland, und auf npm ist Englisch die Erwartung. RKSV-Begriffe bleiben deutsch und
  werden beim ersten Vorkommen erklärt; ein Glossar am Ende nennt dieselben Begriffe wie der
  Dart-Zwilling. Eine kurze deutsche Einstiegsseite liegt als `README.de.md` im Repo.
- Dabei berichtigt: Beispiele, die nicht kompilierten (`business` statt `betrieb`, `automatic`
  statt `automatisch`, Einheit `'Std'`, optionale `logoUrl`), die Option `regelwerk` statt
  `layoutRegeln`, die Druckwege (WebUSB, ePOS, Druckaufträge gehören zum Paket), `refund` und
  `cancel` am HPS-Terminal, sechs statt drei anmeldungsfreie Aufrufe und § 131b **BAO**.
- `package.json`: Beschreibung englisch zuerst, weitere englische Schlagwörter.

## 0.27.1

- Drei Beispiele zum Mikropreis in `fixtures/rechnung-api-beispiele/`: der Sub-Cent-Fall
  (3.500.000 × 0,000004 € = 14,00 € netto), beide Preise gesetzt und kein Preis gesetzt. Sie sind
  zugleich die Prüfvektoren, die Server und Dart-Zwilling gegen ihre eigene Prüfung fahren — ein
  Beispiel, das nur in der Doku steht, veraltet unbemerkt.

## 0.27.0

- **Rechnungs-API: der Einzelpreis einer Position darf in Mikro-Euro stehen** (`unitPriceMicros`,
  10⁻⁶ €). Genau eines von `unitPriceCents` und `unitPriceMicros` — beide Felder sind dafür
  optional, und die neue Genau-eins-Regel am Positions-Objekt wird im JSON Schema zu
  `oneOf: [{required:['unitPriceCents']}, {required:['unitPriceMicros']}]`. Grund: Preise unterhalb
  eines Cents (Verbrauchsabrechnung, Stückpreise im Zehntelcent) mussten bisher schon beim
  Einreichen gerundet werden; der Rundungsfehler steckte danach in jeder Zeile.
  **Bricht die Form:** wer den Typ `IssueInvoiceItem` selbst baut, bekommt `unitPriceCents` jetzt
  als optionales Feld. Anfragen, die es setzen, bleiben unverändert gültig.
- Der Mikropreis deckt denselben Betragsbereich wie die Cent-Angabe (10¹² Mikro-Euro = 10⁸ Cent =
  10.000.000,00 €). Eine eigene Obergrenze wäre eine stille Bereichsänderung, je nachdem welches
  Feld ein Aufrufer benutzt.
- Die Menge reicht bis 10⁹ statt 10⁶, passend zu `quantityMilli` der gespeicherten Form.
- **Noch nicht enthalten:** `rechnungSummen` rechnet weiterhin wie bisher, nicht über den exakten
  Kern. Das gehört zum Stichtag der Umstellung (Schalter `ganzzahlPflicht`): solange der Server
  eine Rechnung nach dem alten Weg ausstellt, darf eine Vorschau im Aufrufer nicht schon exakt
  runden — sie zeigte sonst an Halbcent-Grenzen einen anderen Cent als die Rechnung.

## 0.26.0

- Beleg: Am Ende steht das Kasseneck-Logo als Bild statt der Zeile „erstellt mit Kasseneck".
  Das Raster entsteht beim Bauen in den beiden Druckmaßen (352 × 51 für 80 mm, 234 × 34 für 58 mm);
  zur Laufzeit wird nichts gerastert, damit beide Pakete denselben Bytestrom erzeugen.
- **ESC/POS: der Vorspann setzt den Druckbereich auf die Breite des Blatts** (`GS L 0` +
  `GS W`, acht Bytes hinter `ESC @`). `ESC a 1` mittelt nicht im Blatt, sondern in der
  Fläche des *Geräts*: Ein 58-mm-Blatt auf einem 80-mm-Drucker setzte den Text in die
  linken 384 Punkte, QR, Logo und Marke aber mittig in die 576 — alles Bildhafte stand
  gegenüber dem Text nach rechts gerückt. Am Gerät nachgestellt und behoben. Passen Gerät
  und Blatt zusammen (der Regelfall), ist der gesetzte Wert der Vorgabewert des Druckers
  und das Druckbild bleibt unverändert; die Bestandsschutz-Digests sind allein wegen
  dieser acht Bytes neu gezogen (Gegenprobe byteweise: sonst hat sich nichts verschoben).
  Der ePOS-Weg trägt denselben Bezugsfehler und ist noch offen — die ePOS-Print-Einheit
  des Prüfgeräts war nicht erreichbar, und ungeprüft geht dorthin nichts.
- `MARKE_TEXT` entfällt. Wer die Marke selbst gesetzt hat, nimmt jetzt den Blockart `marke`.
- ESC/POS: `row()` gibt der ersten Spalte am Drucker nur noch links, nie ihre eigentliche
  Ausrichtung — eine zentrierte oder rechtsbündige erste Spalte ließ den Drucker seine
  eigene Ausrichtung sonst auf jede weitere Spalte derselben Zeile anwenden (dieselbe
  Fehlerklasse wie der in 0.24.0/0.25.0 behobene Ausrichtungsfehler, eine Ebene tiefer).
  Die tatsächliche Ausrichtung fließt weiterhin in die von Hand berechnete Position ein.
- ESC/POS: ein `ESC a`, das der Drucker mitten in der Zeile (Spalte ab der zweiten)
  wortlos verwirft, gilt intern nicht mehr als gesetzt — eine spätere, echte Zeile hielt
  sich sonst fälschlich schon für umgestellt und unterließ den Befehl.
- Prüfung: Der Zwillingsabgleich am **Bytestrom** ist jetzt Teil der Test-Suite
  (`test/zwilling-bytestrom.test.ts`) statt eines Skripts von Hand. Vier SHA-256 über den
  fertigen Bon (58/80 mm, mit und ohne Marke) stehen wortgleich im Dart-Paket; wer in
  einem der beiden Pakete am Druckweg dreht, macht dort oder hier rot. Die bisherigen
  gemeinsamen Prüffälle deckten Raster, Zeilen und Blatt ab — alles Stufen vor den Bytes.

## 0.25.0

- ESC/POS: den Sofort-Reset der Ausrichtung direkt nach QR-Code, QR-Rasterbild und
  Logo-Rasterbild entfernt. Er behandelte nur ein Symptom: seit 0.24.0 steht `ESC a`
  ohnehin vor `ESC $`, und eine volle Zeile bekommt gar keinen Positionsbefehl mehr —
  der Ausrichtungsbefehl des naechsten Elements steht damit selbst immer am
  Zeilenanfang und gilt. Der erzeugte Bytestrom ist dadurch wieder deckungsgleich mit
  dem Dart-Zwilling; bisher war dieser Reset der einzige Unterschied zwischen beiden.

## 0.24.0

- ESC/POS: `ESC a` steht vor `ESC $`, eine volle Zeile bekommt keinen Positionsbefehl mehr.
  Der Drucker nimmt die Ausrichtung nur am Zeilenanfang an; bisher blieb nach dem QR-Code die
  Zentrierung stehen und zentrierte jede Zeile darunter ein zweites Mal.

## 0.23.0

### Rechnung: der Rechenkern in ganzen Zahlen

**Anlass:** Vier Umsetzungen (Server, dieses Paket, Dart, Panel) mussten dieselbe
Reihenfolge von Gleitkomma-Schritten nachbauen, damit Grenzfälle gleich runden.
Ein Cent Unterschied im Brutto-Modus hat das am 16.09.2026 sichtbar gemacht.

- **Neu: Unterpfad `@kreiseck/kasseneck-api/rechnung/rechnen`** — rein, ohne
  Transport, auch für den Browser. Darin:
  - `rechnungRechnen(positionen, { priceMode, taxScheme })` rechnet exakt in
    ganzen Zahlen (BigInt) und rundet einmal je USt-Satz. Preise in Millionstel
    Euro, Mengen in Tausendstel, Rabatt und Satz in Hundertstel-Prozent.
  - `positionAusEuro(item)` wandelt eine Euro-Position verlustfrei um oder
    nennt Feld und Grund.
  - `anteiligerPreis`, `satzSchluessel`, `satzText`, `preisText`.
  - `RechenFehler` mit `code` (`amount_too_large`, `kein_ganzzahlwert`,
    `ausserhalb`), Feld und Index.
- **Prüffälle im Paket:** `fixtures/rechnung-rechnen.json` (20 Fälle von
  Hand), `fixtures/rechnung-rechnen-zufall.json` (400 aus einer unabhängigen
  Referenz in Python) und `fixtures/position-aus-euro.json`. Server,
  Dart-Zwilling und Panel werden gegen dieselben Dateien prüfen.
- **Fehlerkatalog um zwei Codes erweitert:** `einvoice_unavailable` (zu dieser
  Rechnung entsteht keine E-Rechnung, Grund im `reason`) und
  `amount_too_large` (Betrag über der Grenze des Ganzzahlkerns) — beide hinten
  angehängt, damit gespeicherte Reihenfolgen gültig bleiben. Der Katalog geht
  dem Server bewusst voraus, damit Fremdsysteme beide Codes behandeln können,
  bevor der Server sie sendet; heute sendet der Server keinen von beiden,
  `amount_too_large` erst ab dessen Umstieg auf den Ganzzahlkern.
- **Unverändert:** `rechnungSummen`, `fixtures/rechnung-summen.json` und Form
  von Anfrage und Antwort der Rechnungs-API — der Fehlerkatalog wächst nur
  additiv (s. o.). Der Kern rundet an Halbcent-Grenzen richtig, `rechnungSummen`
  rechnet weiterhin wie der Server heute; beides wird in 0.24.0
  zusammengeführt. Wer schon vorab genau rechnen will, nimmt `previewInvoice`.

## 0.22.0

### Rechnung: Brutto bleibt Brutto, Hinweise kommen an, Probelauf

**Anlass:** Rückmeldung eines Shops zur Rechnungs-API (16.09.2026).

- **`issueInvoice` gab `notice` nicht weiter.** Der Typ sah die Liste vor, der
  Aufruf übernahm sie nie — eine ig. Lieferung meldete deshalb nie, dass eine
  Zusammenfassende Meldung fällig ist. Behoben.
- **`recordInvoicePayment` liefert `notice` jetzt als Liste** wie
  `issueInvoice` (bisher ein einzelnes Objekt). **Bricht die Form:** wer
  `result.notice.code` las, liest jetzt `result.notice?.[0]?.code`. Ein Server,
  der noch ein Objekt schickt, wird zur Liste gemacht.
- **Neu: `rechnungSummen(items, priceMode, taxScheme?)`** rechnet die Summen so,
  wie der Server sie ausstellt. Im Brutto-Modus ist das Brutto je Satz der
  vereinbarte Preis: Netto = round(B × 100 / (100 + Satz)), USt = B − Netto.
  Der Server rechnete bis dahin Netto und USt getrennt und setzte das Brutto neu
  zusammen — 14,79 € + 15,00 € zu 20 % wurden 29,80 €. Die Prüffälle stehen in
  `fixtures/rechnung-summen.json`; Server und Dart-Zwilling prüfen dagegen.
- **Neu: `previewInvoice(anfrage)`** — Probelauf von `issueInvoice`
  (`dryRun: true` im Vertrag): prüft und rechnet wie das Ausstellen, schreibt
  nichts fest und verbraucht den `idempotencyKey` nicht. Antwort `preview` mit
  Summen, Steuerfall samt Grund, Sprache, Marke, E-Rechnung — dazu die Hinweise.
- **`totals.byRate[]` trägt `grossCents`.** Die Summen sind auch bei
  Gutschriften positiv; das steht jetzt am Typ.
- **Texte:** `pdf.tabelle.einzelBrutto`, `pdf.tabelle.betragBrutto`,
  `pdf.summe.darinUst` — das PDF einer Brutto-Rechnung zeigt Brutto-Spalten,
  deren Zeilen die Summe ergeben. Dazu `pdf.position.rabatt`: ein Zeilenrabatt
  stand bisher nirgends auf dem Blatt, „2 × 24,90 = 44,82" ging für den Leser
  nicht auf.
- **Kennung als Text:** `getInvoice('…')` und `getCustomer('…')` werfen vor dem
  Senden `KasseneckValidationError` (`scope: 'request'`). Bisher wurde der Text
  Zeichen für Zeichen zu Feldern `0`, `1`, … und der Server konnte nur
  „Bitte Eingaben prüfen." antworten.
- **Feldfehler in der Meldung:** `KasseneckApiError.message` hängt bis zu fünf
  Einträge aus `errors[]` an (`[items[0].vatRate: …]`); `serverMessage` und
  `details` bleiben unverändert.

## 0.21.0

### Rechnung: Kataloge für den abgeleiteten Steuerfall

**Anlass:** Der Server leitet den Steuerfall jetzt selbst ab, statt ihn zu
glauben (Kundenland, Kundenart, UID, Ware oder Leistung).

- `taxScheme` ist in `issueInvoice` **optional**; eine Angabe prüft der Server
  gegen die Ableitung (`tax_scheme_mismatch`).
- Neue Fälle `domesticReverseCharge`, `oss` und `outsideScope`; Katalog der elf
  Gründe für den Übergang der Steuerschuld im Inland
  (`REVERSE_CHARGE_REASONS`, mit Fundstelle und Schwelle).
  `oss` steht im Katalog, **kann aber noch nicht ausgestellt werden** —
  die Ländersätze folgen.
- Positionen tragen `kind` (`goods`/`service`), weil ig. Lieferung und Reverse
  Charge sich genau daran unterscheiden.
- `notice` ist an `issueInvoice` eine **Liste**: eine bar bezahlte ig. Lieferung
  trägt zwei Hinweise zugleich.
- Die Rechnungssicht trägt `reverseChargeReason` und `taxCountry`; neuer
  Befreiungstext für den nicht steuerbaren Umsatz (E-Rechnung, BR-O-10).

## 0.20.0

### Rechnung: richtige Steuerhinweise, Barumsatz auch mit Karte

**Anlass:** drei Befunde aus einer Durchsicht an den Primärquellen.

- **Reverse Charge ist keine Steuerbefreiung.** Der Aufdruck hiess
  „Steuerfreie Leistung – Reverse Charge" und behauptete damit eine Befreiung,
  die es nicht gibt: der Umsatz bleibt steuerpflichtig, nur die Steuer schuldet
  der Empfänger. Das Gesetz trennt beides (§ 11 Abs. 1 Z 3 lit. e = Hinweis auf
  eine Befreiung, § 11 Abs. 1a = Hinweis auf die Steuerschuldnerschaft); Art. 226
  Nr. 11a MwSt-RL nennt den Begriff wörtlich. Jetzt:
  „Steuerschuldnerschaft des Leistungsempfängers."
- **Ig. Lieferung** bekommt denselben Kasten wie Reverse Charge, mit **beiden**
  UID-Nummern — Art. 11 Abs. 2 UStG verlangt sie auf der Rechnung. Der
  Textschlüssel `steuer.reverseCharge.uid` heisst darum jetzt `steuer.uidZeile`,
  neu sind `steuer.igLieferung.titel` und `steuer.igLieferung.text`
  (`steuer.igLieferung` entfällt).
- **`onSite` an der Zahlung.** Ein Barumsatz ist nicht nur Bargeld: als
  Barzahlung gilt auch die Karte **vor Ort** (§ 131b Abs. 1 Z 3 UStG), nicht
  aber dieselbe Karte im Internet. Weil `card`/`online` beides sein können,
  sagt es das Fremdsystem jetzt selbst — der Hinweis `cash_receipt_required`
  kommt bei `cash` immer und sonst nur mit `onSite: true`. `transfer` mit
  `onSite` wird abgewiesen.

## 0.19.0

### hobex HPS: TECS-Antwortcodes eingeordnet, Storno nach ausbleibender Host-Antwort

**Anlass:** hobex hat am 16.09.2026 bestätigt, dass das HPS die Codes der
TECS-Plattform durchreicht, und deren Liste geschickt. Zu `9908` (im Betrieb am
11.09.2026 gesehen, bisher unbekannt und damit offen): „ein Timeout wie jeder
andere. Richtigerweise sollte in dem Fall ein Storno nachgeschickt werden.“

- `HPS_CODES` führt jetzt 365 Codes; die TECS-Liste steht in
  `src/payments/hobex-hps/tecs-codes.ts`, eine Zeile je Code.
- `sendReversal` je Code und `needsReversal()`: bei ausbleibender oder
  unbrauchbarer Host-Antwort schickt `pay` genau einmal ein Storno
  (`/v1/terminal/cancel`) nach. Quittiert → `declined` mit
  `'voidedAfterHostFault'`; sonst Klärung wie bisher, ein späteres `9011`
  zählt ebenfalls als storniert. Gutschriften bekommen kein Storno (TECS:
  `9031`).
- `tecsTitle` je Code: der Titel in der TECS-Liste.
- `normalizeHpsCode()`: `0055` und `55` sind derselbe Code; `responseCode`
  kommt normalisiert an (`0000` → `0`), `raw` bleibt unverändert. Familien mit
  Platzhalter (`81xx`) werden gefunden.
- 16 neue Gründe in `HpsCodeReason` und `HPS_REASON_HINTS`, darunter
  `issuerDeclined`, `insufficientFunds`, `cardExpired`, `hostTimeout`,
  `approvedWithCondition`. **Kassen mit eigener Übersetzung brauchen dafür
  Texte.**
- Eine Genehmigung, die nicht `0` ist (`8`, `10`, `11`, `16`, `32`), bleibt
  offen und wird nie zur Ablehnung.
- `9900` ist jetzt `hostUncertain` (`internalError`) statt `noStatement`:
  gemessen kam er nach verarbeiteter Karte, und die Zwei-9027-Regel hätte
  daraus „nichts belastet“ gemacht.
- `fixtures/hobex-hps-codes.json` führt je Code zusätzlich `sendReversal` und
  `tecsTitle`.

## 0.18.0

### Rechnungs-API: bezahlte Rechnung und Zahlungen nachtragen

**Anlass:** Die API wird vor allem von Online-Shops benutzt, die **vor** der
Rechnung kassieren. Bisher entstand immer eine offene Rechnung — mit Giro-QR
und Fälligkeit auf dem Blatt, obwohl das Geld längst da war.

- `issueInvoice` nimmt `payment` (`method`, optional `amountCents`, `paidAt`,
  `reference`). Die Zahlung entsteht in **derselben** Transaktion wie das
  Festschreiben; ohne `amountCents` gilt der volle Bruttobetrag.
- Neuer Aufruf `recordInvoicePayment` für später eintreffende Zahlungen, mit
  **pflichtigem** `idempotencyKey` — ohne ihn bucht ein Wiederholungslauf nach
  einem Zeitlimit eine zweite Zahlung.
- `INVOICE_PAYMENT_METHODS` (`transfer`, `card`, `online`, `cash`);
  `Invoice.paidCents` und `Invoice.openCents`.
- Neue Fehlercodes `not_payable` (storniert oder Gutschrift) und
  `payment_exceeds_invoice` (mit `remainingCents`).
- Neu: **Hinweise** an einer erfolgreichen Antwort (`INVOICE_NOTICE_CODES`,
  `data.notice`). Bisheriger Fall: `cash_receipt_required`. Grund: eine
  Barzahlung ist ein Barumsatz und braucht einen Beleg (§ 132a BAO), bei
  Registrierkassenpflicht über die Registrierkasse — der Bezahlt-Vermerk ist
  Buchhaltung und ersetzt ihn nicht. Die Rechnung selbst ist bei jeder
  Zahlungsart erlaubt (§ 11 UStG), deshalb wird `cash` gebucht und nicht
  abgewiesen.

`reference` wird gespeichert, aber nicht gedruckt: die Rechnung wird sieben
Jahre aufbewahrt und vervielfältigt, und dem Empfänger nützt die Zahlungs-ID
des Shops nichts.

## 0.17.0

### Rechnungs-API: Sprache (de/en) und Marke je Rechnung

**Anlass:** Rechnungen waren fest Deutsch und trugen immer die Standardmarke.
Internationale Kunden bekamen deutsche Rechnungen, und wer mehrere Marken
führt, konnte sie über die API nicht wählen. Eine übersetzte Zweitrechnung mit
eigener Nummer wäre umsatzsteuerlich falsch (UStR Rz 1527) — deshalb eine
Sprache je Rechnung und die andere nur als gekennzeichnete Kopie (Rz 1528).

- `INVOICE_LANGUAGES` (`de`, `en`); Feld `language` am Kunden und an
  `issueInvoice`, `brandId` an `issueInvoice`; `Invoice.language` und
  `Invoice.brand`.
- Neuer Aufruf `listBrands()` → `[{ id, name, isDefault }]`.
- `getInvoicePdf(id, { language })`: in der anderen Sprache eine
  Übersetzungskopie (gleiche Nummer, Vermerk auf jeder Seite, ohne
  eingebettete E-Rechnung).
- Neue Fehlercodes `language_not_allowed` (Behörden nur Deutsch) und
  `brand_not_found` (angegebene Marke gibt es nicht — kein stiller Rückfall).
- **Einheiten als Katalog:** `INVOICE_UNITS` (49 Einheiten) mit UN/ECE-Code in
  `RECHNUNG_EINHEITEN_CODES`; `items[].unit` nimmt nur noch diese Schlüssel.
  Gedruckt wird das Kürzel in der Sprache der Rechnung; freier Text wie `"Std"`
  ist `validation`. Grund: „Stk" stand sonst auch auf englischen Rechnungen.
- Textkatalog `RECHNUNG_TEXTE` / `rechnungText()` und
  `fixtures/rechnung-texte.json`: alle Texte von Rechnung, Gutschrift und
  E-Rechnung in Deutsch und Englisch, Steuerhinweise mit Gesetzesstelle.

## 0.16.0

### Rechnungs-API: Freigabe und Einrichtung vor dem ersten Ausstellen

**Anlass:** Mit 0.15.0 konnte jedes Konto mit aktivem Modul Rechnung sofort
automatisiert Rechnungen mit fortlaufender Nummer ausstellen — auch mit einem
Probezeitraum, ohne Bankverbindung und mit dem ungewollten Standard-Nummernformat,
das sich mit der ersten Rechnung sperrt. Ein Fremdsystem erfuhr erst beim
Festschreiben, dass etwas fehlt.

- Neuer Aufruf `getInvoiceSetupStatus()` → `{ ready, environment, missing }`.
  Er läuft auch ohne Freigabe und vor der Live-Freischaltung, also genau dann,
  wenn man die Antwort braucht.
- `INVOICE_SETUP_REQUIREMENTS`: `module_active`, `api_enabled`, `live_enabled`,
  `business_name`, `address`, `vat_id`, `bank_account`, `number_format`.
- Neue Fehlercodes: `invoice_api_not_enabled` (Kasseneck hat die Rechnungs-API
  für das Konto nicht freigegeben; nur live) und `invoice_setup_incomplete`
  (`details.missing` wie im Status).

## 0.15.0

### Rechnungs-API: Rechnungen statt Belege, per `api_key`

**Anlass:** Fremdsysteme (Shops, Buchhaltungssoftware) konnten Rechnungen nur
über die Endpunkte des Panels anlegen — mit Anmeldung als Mensch, als Entwurf,
ohne geprüfte Eingabe und ohne Schutz vor einer doppelt ausgestellten Rechnung
nach einem Zeitlimit. Eine festgeschriebene Rechnung lässt sich aber nur per
Gutschrift zurücknehmen; ein Doppel ist also teuer.

- Neuer Unterpfad `@kreiseck/kasseneck-api/rechnung` mit `createRechnungApi`:
  Kunden (`createCustomer`, `getCustomer`, `updateCustomer`, `searchCustomers`),
  Rechnungen (`issueInvoice`, `cancelInvoice`, `createCreditNote`, `getInvoice`,
  `listInvoices`) und Dateien (`getInvoicePdf`, `getInvoiceXml`).
- Anmeldung `rechnungKeyAuth`: Kontoschlüssel als Bearer, **ohne**
  Kassen-Token — eine Rechnung entsteht am Konto, nicht an einer Kasse. Ein
  Partner-Schlüssel oder Kassen-Token wird ohne Netzaufruf abgewiesen.
- Der Vertrag steht als Daten in `src/rechnung/vertrag.ts` und wird als
  `fixtures/rechnung-api.schema.json` ausgeliefert (`npm run fixtures:rechnung`),
  dazu Beispielanfragen unter `fixtures/rechnung-api-beispiele/`. Grund: das
  Backend und der Dart-Zwilling prüfen gegen dieselbe Datei — die Feldliste
  kann nicht an drei Stellen auseinanderlaufen.
- `fixtures/oberflaeche.json` führt die elf Aufrufe und einen Abschnitt
  `rechnung` (Fehlercodes, Gutschrift-Gründe, Steuerschemata).
- `getInvoiceXml` liefert das XML als Text im gewohnten Umschlag statt als rohe
  Datei: so bleibt `einvoice_incomplete` ein gewöhnlicher Fehler mit
  `missing[]`, und der Transport braucht keinen dritten Leseweg.

## 0.14.0

### Das Beleg-Blatt: ein Beleg, der überall gleich aussieht

**Anlass:** Derselbe Beleg sah in der App, am Bon, in der Web-Kasse, im Panel
und im PDF verschieden aus. Das Raster war als einzige Wahrheit gedacht, aber
jeder Zeichner setzte Rahmen, Logo und QR selbst: das Panel stellte das Logo
über den Testkassen-Rahmen, das PDF legte es darauf, die App zeigte keins, der
Bon druckte Warnungen invers und doppelt hoch.

- `renderReceiptGrid` gibt Aufdrucke als drei Rasterzeilen aus (`====`, Text,
  `====`). ESC/POS und ePOS drucken sie als normale fette Zeilen — keine doppelte
  Höhe, kein Invertieren mehr. `grid32`/`grid48` der Belege mit Aufdruck ändern
  sich, das Zeilenmodell nicht.
- Bekannter Unterschied, bleibt so: ESC/POS druckt `EUR` statt `€` (die
  Ein-Byte-Codepage des Bondruckers kennt das Zeichen nicht). Bildschirm, PDF
  und ePOS zeigen `€`; die Zeilen sind dadurch am Bon an diesen Stellen anders
  gefüllt, das Raster bleibt gleich breit.
- Neu `belegBlatt(layout, { zeichen, logo, marke, qrGroesse })`: Reihenfolge
  (Aufdrucke oben, Leerzeile, Logo, Leerzeile, Beleg, Marke), Logo-Maß je Stufe
  S/M/L/XL (nie hochgerechnet), QR-Anteil wie am Drucker.
- Ein QR-Inhalt, der in keine QR-Version passt (Korrektur M, mehr als 2331
  Byte), bekommt im Blatt den Anteil 0, statt dass `belegBlatt` wirft. ESC/POS
  und ePOS lassen den QR dann weg und melden es über `qrFehler`; der Beleg steht
  ohne QR. Die Bildschirm-Ansicht ruft `renderQr` weiter mit der Nutzlast, damit
  die Oberfläche den fehlenden QR anzeigen kann (Papierbeleg-Hinweis). **Grund:** Ein Wurf riss jeden Zeichner mit — die Bon-Ansicht der
  Web-Kasse fiel ganz aus, Bon und PDF ebenso. Neu `qrPasstInVersion(nutzlast)`
  (`./printing`); `qrModulAnzahl` wirft weiter.
- Neu `logoRaster` (RGBA → einfarbiges Rasterbild), `escPosRasterBild`,
  `eposBildXml`; `escPosLayoutBytes` und `eposPrintXml` nehmen `logo` und `marke`.
- Neu `BelegBlattView` / `BelegBlattZeilen` (`./react`); `ReceiptLayoutView` ist
  `@deprecated`. `BelegBlattView` zeigt ein Logo ueber 4096x4096px (oder 0)
  ebenso wenig wie ein nicht geladenes -- neu `LOGO_PIXEL_MAX`,
  `logoPixelZulaessig` (`./receipt`). **Grund:** Bildschirm und Bon zeigen
  dasselbe Logo; das Druck-Kit lehnt ein zu grosses Logo beim Rastern fuer
  den Bon schon ab (dieselbe Grenze), der Bildschirm bisher nicht -- ein
  5000x1200px-Logo erschien am Bildschirm und im PDF, aber nie auf dem
  gedruckten Beleg.
- Neu `ReceiptWithCompany.logoStufe` (aus `logo_skala` der Beleg-Antwort,
  Vorgabe `M`): Panel und App kannten die Logo-Stufe des Betriebs bisher nicht.
- `createPrintJob` nimmt `logo` und `marke`: der Netzwerk-Drucker (Connect)
  druckt dasselbe Blatt wie USB, Bluetooth und ePOS direkt. Neu
  `rasterZeilenBase64` (gemeinsam für ePOS-`<image>` und den Druckjob).
- Goldens `erwartet/<name>.blatt32.json`/`.blatt48.json`,
  `erwartet/logo-probe.raster32.txt` (mit Teiltransparenz) und
  `erwartet/logo-probe-hoch.raster32.txt` (höhenbegrenzt) für den Dart-Zwilling.
- `escPosRasterBild` wirft bei einer Bildhöhe über 65535 Punkten (`GS v 0` trägt
  die Höhe in zwei Bytes).

### Achtung: Brüche

- **Aufdrucke im Raster.** `renderReceiptGrid` gibt jeden Aufdruck als drei
  Zeilen `kind:'banner'` aus (`====`, Text, `====`). *Umstellen:* eigene
  Rahmen oder Sonderstile für Aufdrucke entfernen (sie stünden sonst doppelt)
  und nicht annehmen, dass die erste `banner`-Zeile die einzige ist — der Text
  steht in der mittleren.
- **`ReceiptWithCompany.logoStufe` ist Pflicht.** `getReceiptWithCompany` füllt
  es selbst. *Umstellen:* von Hand gebaute Objekte (Tests, Vorschauen) brauchen
  `logoStufe: 'M'`.
- **QR-Vorgabe `auto` deckelt bei 6 Punkten je Modul (vorher 4)** — in npm und
  Dart dasselbe. Am ESC/POS-Bon wird der QR ohne ausdrückliche Wahl größer
  (80 mm: rund 55 % statt 37 % der Breite). *Umstellen:* wer die alte Größe
  will, stellt `qrGroesse: 'klein'`.
- **Nativer ESC/POS-QR mit Fehlerkorrektur M (vorher L)**, wie ePOS, Bildweg
  und Blatt — der Kasten am Bildschirm ist damit genau der gedruckte QR.
  Manche Nutzlasten brauchen eine Version mehr. *Umstellen:* den alten
  Bytestrom liefert `qrCorrection: 'L'` (zusammen mit `qrGroesse: 'klein'`).
- **ePOS-Vorgabe `qrGroesse` ist `auto`** (vorher `mittel`). Derselbe Wert,
  kein Byte anders; nur wer die Vorgabe ausliest oder dokumentiert, merkt es.

## 0.13.2

### Die Paketseite erklaert, wofuer das Paket da ist

**Anlass:** Wer auf npm landet, sah eine Wand aus Technik und nirgends, worum
es geht. Die Seite traegt jetzt das Kasseneck-Logo, einen englischen Einzeiler
fuer Besucher von aussen, und eine Tabelle, welche Pflichten einer
oesterreichischen Registrierkasse wo erledigt werden — mit Verweisen auf die
Wissensseiten und einem ausdruecklichen Hinweis, dass hier kein Rechtsrat steht
und die Verantwortung beim Unternehmer bleibt. Kopf und Fuss nennen Kreiseck
als Absender und verlinken dorthin. Am Code aendert sich nichts.

### Der Vertrag nennt keinen Anmeldedienst mehr beim Namen

**Anlass:** Die Doku sprach an 16 Stellen von einem bestimmten Anbieter,
obwohl das Paket ihn gar nicht kennt: `registerUserAuth` bekommt eine Funktion,
die ein Token liefert — woher es stammt, geht das Paket nichts an. Ein
Implementierungsdetail im Vertrag bindet beide Seiten grundlos aneinander;
jetzt steht dort "ID-Token des Anmeldediensts". Damit verschwindet der Name
auch aus den ausgelieferten Typdeklarationen.

## 0.13.1

### Der 404 beim Abbruch wird benannt, nicht als Abriss gefuehrt

**Anlass:** Am Produktivterminal (TID 3556988, Firmware 2.3.9) antwortet der
Abbruch mit HTTP 404, am Testgeraet nie. Bisher war das im Nachweis nicht von
einem Leitungsabriss zu unterscheiden -- und `steps` ist der Text, der im
Belastungsstreit gelesen wird. Zwilling: kasseneck_api 6.12.1.

- **`NOT_FOUND_HTTP_STATUS`** und **`HpsConnectTerminalError.isNotFound`**
  (wie `isTerminalBusy`: liest bevorzugt `terminalHttpStatus`).
- Der Abbruch schreibt beide Lesarten hin, ohne eine zu behaupten: das
  Terminal kennt entweder den Vorgang nicht oder den Endpunkt nicht. Welche
  zutrifft, ist ungemessen (bei hobex angefragt).
- **Verhalten unveraendert:** weiter klaeren, nie ein Ausgang.

## 0.13.0

### Beleg per E-Mail an den Gast (`sendReceiptEmail`)

**Anlass:** Der Endpunkt ist im Backend live (keck#361), beide Kassen haben den
Weg gebaut — hinter einer Schnittstelle, hinter der nichts stand, weil kein
Paket den Aufruf kannte. Verschickt wird ein **Link auf die öffentliche
Belegseite**, kein PDF im Anhang: die Belegseite führt dasselbe Zeilenmodell
wie Bildschirm und Bon, ein mitgeschicktes PDF wäre dieselbe Sache ein zweites
Mal, nur unveränderlich veraltet. Der Beleg selbst bleibt unberührt (BAO §131 /
RKSV); das Versandprotokoll führt das Backend neben ihm.

- **`sendReceiptEmail({ fullReceiptId, to, sprache? })`** — auch auf der
  Fassade `createKasseneckApi`. Antwort: `{ to, at, via }` — Adresse in der
  protokollierten Form, Zeitpunkt als ISO mit Wiener Zonenoffset, Versandweg
  (`eigen`, `plattform`, `plattform-fallback`; fehlt er, ist `via` `null` und
  nicht etwa ein Fehler — er sagt etwas über den Weg, nichts über den Erfolg).
- **Kein `cashregisterId` in den Optionen.** Die Kasse kommt aus der Anmeldung:
  beim Gerät über die Kopfzeile `cashregister-token`, beim Kassen-Benutzer über
  den Parameter, den `registerUserAuth` ohnehin setzt. Eine dritte Stelle wäre
  nur eine Gelegenheit, eine andere Kasse zu behaupten als die, an der man
  angemeldet ist — und das Backend nimmt den Belegpfad aus der angemeldeten.
- **`RECEIPT_EMAIL_ERROR_CODES`**, Typ `ReceiptEmailErrorCode` und der Wächter
  `isReceiptEmailErrorCode`: `adresse_ungueltig`, `beleg_nicht_gefunden`
  (auch für einen Beleg einer fremden Kasse — das Backend gibt darüber bewusst
  keine Auskunft), `zu_oft` (5 Mails je Beleg in 24 Stunden, 30 je Kasse und
  Stunde) und `versand_fehlgeschlagen`. Die Codes kommen unverändert als
  `KasseneckApiError.code` heraus; das Paket legt keine eigenen an. **Am Code
  entscheiden, nie am deutschen Text.**
- Die Adresse prüft das Paket **nicht** selbst — nur leer/fehlend wird vor dem
  Senden abgewiesen (`fullReceiptId`, `to`; beides getrimmt, weil es von Hand
  ins Feld kommt). Eine zweite, eigene Adressregel könnte strenger sein als die
  des Backends und eine gültige Adresse abweisen, ohne dass es auffällt.
- `sendReceiptEmail` steht in `AUFRUFE` und damit in
  `fixtures/oberflaeche.json` — der Zwilling `kasseneck_api` (Dart) prüft
  dagegen.

## 0.12.0

### Storno mit Kartendaten der Erstattung

**Anlass:** sastre zieht vom alten Storno-Weg (`createCancelReceipt`, ohne
Bezug) auf `cancelReceipt` um. Bei einer Kartenerstattung haengt sastre heute
die Terminaldaten der Gutschrift/Aufhebung an den Stornobeleg -- ueber den
neuen Endpunkt ging das bisher nicht, der Kartenblock fiele vom Storno-Bon.
Backend: keck#371.

- **`cancelReceipt` nimmt `creditCardProvider`, `cardPaymentId` und
  `cardPaymentData` an** -- die Daten der ERSTATTUNG, nie der Originalzahlung.
  Nur bei Rueckzahlweg Karte: ein ausdruecklich anderer `paymentMethod` wird
  schon hier abgewiesen, ohne Angabe entscheidet das Backend an der
  Zahlungsart des Originals. Ein unbekannter Kartenanbieter geht gar nicht erst
  raus.
- Ohne Kartendaten aendert sich nichts.
- `package-lock.json` traegt wieder die Paketversion (stand seit 0.11.0 auf
  0.10.0).

## 0.11.0

### Die QR-Modulgröße wird gerechnet, nicht gesetzt — samt Notausgang und Modell 1

**Anlass:** Am echten Beleg fehlte der QR-Code, die Probe im Drucker-Wizard
druckte ihn. Der native QR-Befehl bekommt eine Modulgröße in Druckpunkten mit
und rechnet nicht nach, ob das Symbol samt Ruhezone auf die Rolle geht. Ein
Beleg-QR mit realer RKSV-Nutzlast hat 57 Module, mit Ruhezone also 65; bei
sechs Punkten je Modul sind das 390 Druckpunkte, und ein 58-mm-Kopf hat 384.
Zu breit heißt bei den meisten Geräten nicht „abgeschnitten", sondern **gar
kein QR**. Der Befund stammt aus dem Flutter-Zwilling `kasseneck_api` (dort
6.9.0), der fest mit sechs Punkten druckte; dieses Paket druckt seit jeher mit
vier und war davon nicht betroffen. Die Regel ist trotzdem dieselbe — sie
deckelt auch eine bewusst gewählte größere Modulgröße gegen den Papierrand ab.

- **Neu `…/printing`: die Rechenregel, rein und ohne Drucker.**
  `qrModulAnzahl(nutzlast)` gibt die Modulanzahl bei Fehlerkorrektur **M**
  (konservativ: der native Befehl druckt mit L, das braucht nie mehr Module);
  `qrGroesseBerechnen({ papierbreitePunkte, moduleAnzahl, groesse })` und
  `qrGroesseFuer({ nutzlast, papierbreitePunkte, groesse })` geben ein
  `QrGroesse` mit `punkte` (`null` = passt nicht), `module`, `breitePunkte`,
  `unterMindestmass` und `passt`. Dazu `QrModulGroesse`, `QR_MODUL_DECKEL`,
  `QR_RUHEZONE_MODULE` (4), `QR_MINDEST_PUNKTE` (4), `QR_AUSNAHME_PUNKTE` (3),
  `QR_HOECHST_PUNKTE` (8) und `QR_DRUCK_PUNKTE` (58 mm = 384, 80 mm = 576 —
  die echte Kopfbreite, nicht die Spaltenbreite 372/558).
- **`escPosQrCode` rechnet, wenn keine feste `size` mitkommt.** `groesse` ist
  ein **Deckel**, keine Vorgabe: gedruckt wird die größte Größe, die noch
  passt, höchstens aber der Deckel. `auto` deckelt beim Bestandswert dieses
  Pakets (4), `klein` 4, `mittel` 6, `gross` 8. **Ohne ausdrückliche Wahl
  ändert sich kein Byte** — nur dort, wo heute gar nichts herauskommt, rechnet
  die Regel herunter. (Im Flutter-Zwilling deckelt `auto` bei 6, weil dort 6
  der Bestandswert ist; die Regel ist dieselbe, der Bestand nicht.)
- **`EscPosDocument.qrFehler` / `.qrAusweich`.** `qrFehler` heißt „Beleg ohne
  QR" — das Symbol passt auch mit der Ausnahmegröße nicht, und ein Befehl, von
  dem man weiß, dass er nichts druckt, täuscht nur einen Ausdruck vor.
  `qrAusweich` heißt „gedruckt, aber nicht auf dem eingestellten Weg" — unter
  der Mindestgröße oder als Bild. Das eine gehört dem Kunden gesagt, das
  andere dem Chef. `escPosReset` räumt beide weg.
- **Neu `…/receipt`: `escPosLayoutErgebnis`** gibt `{ bytes, qrFehler,
  qrAusweich }`; `escPosLayoutBytes` bleibt unverändert und gibt weiter nur
  die Bytes. Neue Optionen `qrGroesse`, `qrModus` (`QrPrintMode`) und
  `qrMatrix`.
- **Der Notausgang.** Passt das Symbol nativ nicht aufs Papier und ist ein
  `qrMatrix` mitgegeben, geht der QR als Rasterbild hinaus (`GS v 0`) statt
  gar nicht — ein Pflichtbeleg ohne QR ist der schlechteste aller Ausgänge.
  Das Raster kommt vom Aufrufer: dieses Paket rechnet keine QR-Codes und
  verarbeitet keine Bilder. Dafür neu `escPosQrRaster`, `qrRasterPunkte` und
  der Typ `QrMatrix`.
- **Modell 1.** `qrCodeBytes(..., { modell1: true })` bzw. `qrModus:
  'nativeModel1'` stellt den Wahlbefehl `GS ( k 04 00 31 41 31 00` voran. Für
  günstige Drucker, die nur diesen älteren Symboltyp beherrschen; belegt ist
  eines, das bei Modell 2 unter dem Code eine „0" ausgibt — das Parameterbyte
  `0x30` des Druckbefehls, das es nicht als Befehl erkennt. Ohne ausdrückliche
  Wahl geht **gar kein** Modellbefehl hinaus, wie bisher.
- **Derselbe Fehler im ePOS-Weg — und dort ist er der akute.** `eposPrintXml`
  setzte `<symbol … width="6">` fest, unabhängig von der Papierbreite: 57
  Module plus Ruhezone sind bei sechs Punkten 390 Druckpunkte, ein 58-mm-Kopf
  hat 384, und der Epson lässt ein zu breites Symbol weg. **Genau daran fehlte
  am echten Beleg der QR.** Jetzt gilt dieselbe Regel — Untergrenze 4,
  Ausnahme 3 mit Meldung, darunter kein `<symbol>`. Der Bestandswert dieses
  Wegs ist 6, deshalb ist die Vorgabe hier der Deckel `mittel`; ohne
  ausdrückliche Wahl ändert sich nur dort etwas, wo heute gar nichts
  herauskommt. Neu `eposPrintXmlErgebnis` (`{ xml, qrFehler, qrAusweich }`) und
  die Optionen `qrGroesse` an `eposPrintXml` und `eposDirectPrint`; `qrBreite`
  bleibt, ist jetzt aber ausdrücklich die **feste** Größe und schaltet die
  Rechnung ab.
- **Bestandsschutz als Golden-Test.** Zwei feste SHA-256 über den gesamten
  Bytestrom eines Belegs (58 und 80 mm) und zwei weitere über das vollständige
  ePOS-XML halten fest, dass sich ohne Wahl kein Byte ändert. Dazu prüft `test/paket-inhalt.test.ts`, dass die Dateiliste des
  Pakets eine Positivliste bleibt und im mitgelieferten `fixtures/` nichts
  Örtliches liegt.

## 0.10.0

### Die Antwortcodeliste von hobex — jeder Code eingeordnet, jeder Ausgang mit Grund

**Anlass:** hobex hat am 11.09.2026 die Antwortcodeliste der HPS-Anwendung
geschickt. Drei der Codes kamen seit dem 28.08.2026 im Betrieb vor (`100004`,
`100005`, `100015`) und waren bis jetzt ungedeutet. Jede Zahlung damit lief in
die Klaerung und endete erst ueber die Zwei-9027-Regel. Zwilling:
`kasseneck_api` 6.10.0 (6.9.0 war inzwischen vergeben), Begruendungen dort in
`doc/kartenzahlung.md`.

- **`HPS_CODES`** fuehrt alle 31 Codes der Liste zusammen mit den gemessenen:
  Code, hobex-Titel, Bedeutung, Wirkung (`effect`), Grund (`reason`) und
  Quelle (`source`). `isConclusive` liest seine Positivliste daraus.
  `HPS_MEASURED_CODES` bleibt als abgekuendigter Name fuer dieselbe Tabelle.
- **Was vor dem Host scheitert, ist eine Ablehnung** (Kartenlesen, EMV-Kernel,
  Eingaben am Geraet, Geraetezustand, fehlerhafte Anfrage) -- `declined`, ohne
  Abbruch und ohne Statusabfrage. Dazu `100029`: das Terminal storniert laut
  hobex selbst.
- **Neu: `effect: 'hostUncertain'`** (`isHostUncertain`) fuer `100006`,
  `100007`, `100023`, `100024`, `100026`, `100027`, `100999`. Der Host war
  beteiligt, das Terminal storniert nicht selbst. Die Zwei-9027-Regel greift
  hier **nicht**; die Klaerung endet nach zwei Abfragen ohne Neues als
  `unresolved`, nur ein `'0'` entscheidet danach noch, und ein Abbruchversuch
  entfaellt. Bei einer Aufhebung entscheidet ein unveraendertes `'0'` auf die
  Originalzahlung dann ebenfalls nichts.
- **`rejectsRequest` / `isConclusiveAsStatus`:** zehn Codes weisen die Anfrage
  selbst ab (`9002`, `100001`, `100008`, `100108`, `100009`, `100010`,
  `100013`, `100018`, `100022`, `100998`). Auf eine Zahlung sind sie deren
  Ablehnung, auf eine Statusabfrage sagen sie nichts ueber den gesuchten
  Vorgang (gemessen fuer `100108`). Die Klaerung liest den Status deshalb
  ueber `isConclusiveAsStatus` -- sonst haette ein gesperrtes Terminal eine
  verlorene Zahlung als "nicht belastet" ausgewiesen.
- **`HpsPaymentResult.reason`** traegt fuer jeden Ausgang den Grund, den Satz
  fuer den Bediener gibt `HPS_REASON_HINTS`. Gesetzt, wo entschieden wurde:
  bestaetigter Abbruch `aborted`, HTTP 409 `terminalBusy`, eine ueber die
  Zwei-9027-Regel geklaerte Zahlung mit dem Grund ihres eigenen Codes.
  `isHostUncertainResult` sagt einer spaeteren Nachfrage, dass ein `9027` dort
  nicht "nicht belastet" heisst.
- `hpsCodeInfo`, `hpsCodeReason` und die Namen aller neuen Codes
  (`CARD_READ_FAILED_CODE` usw.) sind exportiert.
- Der Nachweis nennt bei einer Ablehnung den hobex-Titel mit
  (`Terminal: abgelehnt (100015 "Card declined")`).
- `fixtures/hobex-hps-codes.json` fuehrt je Code zusaetzlich `title`,
  `effect`, `reason`, `source` und die Saetze je Grund (`gruende`).

## 0.9.4

### `qrModus` faengt bei `auto` an — sonst stellte die Vorgabe den Altbestand um

**Anlass:** 0.9.3 gab `qrModus` die harte Vorgabe `raster`. Die Browser-Kasse
druckt den Signatur-QR aber seit jeher ueber den nativen ESC/POS-Befehl; jedes
Geraet, das nie durch den Drucker-Wizard laeuft, haette damit ploetzlich ein
Rasterbild gedruckt — ueber BLE mehrere Sekunden je Bon, und niemand haette
etwas umgestellt.

- **`QR_MODUS` fuehrt jetzt `auto` als ersten Wert**, und
  `KASSE_GERAET_STANDARD.qrModus` steht darauf. `auto` heisst *unbestimmt*: an
  diesem Geraet hat noch niemand am Papier entschieden, jede Kasse bleibt bei
  ihrer bisherigen Praxis (Browser-Kasse ESC/POS, App Rasterbild). Nur ein
  ausdruecklich gesetzter Wert aendert etwas.
- Wer `KasseQrModus` erschoepfend auswertet, bekommt einen dritten Fall.

## 0.9.3

### `qrModus` am Geraet: mit welchem Befehl der Signatur-QR auf den Bon kommt

**Anlass:** Der Drucker-Wizard laesst zwei Probedrucke machen — einen QR als
Rasterbild, einen ueber den nativen ESC/POS-Befehl — und fragt, welcher lesbar
war. Diese Antwort musste bisher nirgends hin: die Kassen druckten fest im
Rastermodus. An Geraeten, die GS v 0 nicht koennen, kam damit ein Bon ohne
lesbaren QR heraus, und das ist nach § 132a BAO keine Belegerteilung — der
Ausfall faellt am Tresen niemandem auf.

- `QR_MODUS` (`raster` | `escpos`) als Laufzeitliste und Typ `KasseQrModus`.
- `KasseSettingsGeraet.qrModus`, Vorgabe `raster` — der bisherige Weg bleibt
  damit fuer jedes bestehende Geraet unveraendert.
- **Am Geraet und nicht am Betrieb:** welchen Befehl ein Thermodrucker
  versteht, entscheidet das Modell an dieser einen Kasse.

## 0.9.2

### Sechzehn Saetze: einen Beleg weitergeben, und der Drucker-Wizard

**Anlass:** Ein alter Beleg soll sich weitergeben lassen — Link kopieren,
teilen, per E-Mail senden — und der Drucker richtet sich kuenftig ueber einen
Wizard ein, der erst testet und bestaetigen laesst und dann speichert. Beides
entsteht **gleichzeitig** in der Browser-Kasse und in der Kassen-App. Ohne
diese Schluessel haetten beide Seiten dieselben sieben Lagen unabhaengig
formuliert, und der Kassier haette zwei verschiedene Woerter fuer dieselbe
Sache gelesen — genau das, wogegen es diesen Katalog gibt.

- **Beleg weitergeben:** `beleg.link_kopiert`, `beleg.teilen_text`
  (`betrieb`, `nummer`, `betrag`, `link`), `beleg.nicht_teilbar`,
  `beleg.test_hinweis_teilen`.
- **Per E-Mail senden:** `beleg.mail_gesendet` (`an`) und die vier Ausgaenge
  `beleg.mail_adresse_ungueltig`, `beleg.mail_zu_oft`,
  `beleg.mail_fehlgeschlagen`, `beleg.mail_nicht_gefunden`.
- **Drucker-Wizard** (beide Kassen, deshalb ohne `nur`):
  `druck.wizard_verbinden` (`name`), `druck.wizard_testdruck_frage`,
  `druck.wizard_qr_frage`, `druck.wizard_qr_keiner_hinweis`,
  `druck.wizard_nichts_gekommen`, `druck.wizard_gespeichert` (`name`),
  `druck.wizard_abgebrochen`.

**Neu: `BELEG_MAIL_FEHLER` und `belegMailFehler(code)`** — die Zuordnung vom
`code` des Backends (`adresse_ungueltig`, `zu_oft`, `versand_fehlgeschlagen`,
`beleg_nicht_gefunden`) auf den Satz. Grund: die vier Ausgaenge verlangen vom
Kassier vier verschiedene Handlungen, und beide Kassen sollen am **Code**
entscheiden statt an einer Formulierung, die sich im Backend jederzeit aendern
darf. Ein unbekannter Code faellt auf `beleg.mail_fehlgeschlagen` zurueck — ein
leerer Schirm waere schlimmer als ein zu allgemeiner Satz. Die Zuordnung steht
als `belegMailFehler` mit in `fixtures/kasse-texte.json`, weil die App den
Katalog aus dem Tarball liest und das Web die Quelle direkt importiert.

Bewusst ein Objekt und **keine** Liste in Grossschrift: der
Oberflaechen-Vertrag liest jede exportierte Liste als Enum der
Kasseneinstellungen ein, und der Dart-Zwilling schickt deren Werte durch
`KasseSettings.aus`. Fehlercodes haetten dort nichts verloren.

**Abweichung von der Vorlage, bewusst:** `beleg.mail_nicht_gefunden` sagt
„Dieser Beleg wurde nicht gefunden — er konnte nicht gesendet werden." und
nicht denselben Satz wie das schon vorhandene `beleg.nicht_gefunden`. Dort
scheitert das Oeffnen, hier das Senden; der Kassier steht vor einem Adressfeld
und muss lesen, dass nichts hinausgegangen ist. Ein Satz zweimal im Katalog
faellt ohnehin schon seit 0.9.1 im Test auf.

**Neue abgeleitete Pruefungen:** kein Satz zum Weitergeben eines Belegs ist an
eine Seite gebunden; der Teilen-Text traegt den Link, und zwar am Schluss;
jeder platzhalterlose `beleg.mail_`-Satz haengt an genau einem Backend-Code (und
kein Code an zweien); der einzige `beleg.mail_`-Satz mit Platzhalter ist der
ueber das Gelingen; jeder Satz des Wizards gilt auf beiden Seiten.

`FEHLERREGELN` bleibt unveraendert: die Codes sind die Verfeinerung **eines**
Aufrufs (`sendReceiptEmail`), keine neue Art, einen Transportfehler
einzuordnen.

## 0.9.1

### Elf Saetze fuer die vier Ausgaenge einer Kartenzahlung und das Terminal-Protokoll

**Anlass:** Die Kassen-App bekommt GP Tom mit denselben vier Ausgaengen, die
die Browser-Kasse schon kennt — geglueckt, abgebrochen, gescheitert, unklar —
und dazu ein Terminal-Protokoll. Beide Kassen duerfen nur Katalogsaetze zeigen;
ohne diese Schluessel haette die App eigene Formulierungen erfunden, und der
Kassier haette am Tresen zwei verschiedene Woerter fuer dieselbe Lage gelesen.

**Grund fuer die Auswahl:** Der teuerste Fehler an der Kasse ist die zweite
Belastung derselben Karte. Deshalb tragen die neuen Saetze zu den unsicheren
Ausgaengen alles, was der Kassier braucht, um NICHT zu wiederholen: Betrag,
Kennung und den Hinweis auf den Terminal-Beleg.

- **GP Tom** (nur App, wie die uebrigen `gptom.`-Saetze): `gptom.abgelehnt` und
  `gptom.abgelehnt_mit_code` (das Terminal hat entschieden — sicher nichts
  gebucht), `gptom.nicht_geoeffnet` (die App liess sich nicht starten),
  `gptom.zeit_abgelaufen` / `gptom.zeit_abgelaufen_mit_kennung` (Frist abgelaufen
  ist **kein** Abbruch: die Karte kann belastet sein).
- **Karte gebucht, Beleg fehlt:** `kartenzahlung.karte_gebucht_beleg_offen` und
  `kartenzahlung.karte_gebucht_korb_geaendert`, beide mit `betrag` und `kennung`.
  Der zweite nennt die Entscheidung, die er verlangt: Beleg erstellen oder am
  Terminal stornieren und hier verwerfen.
- **Warteschirm:** `kartenzahlung.wartet_auf_terminal`.
- **Terminal-Protokoll:** `protokoll.leer`, `protokoll.kopiert` — ohne `nur`,
  weil an dem Satz nichts plattformgebunden ist.

**Neue abgeleitete Pruefungen** statt einer gepflegten Liste: kein Satz steht
zweimal im Katalog; jeder `gptom.`-Satz gilt nur in der App; jede Fassung
`…_mit_kennung` ist ihre Grundfassung plus dem Anker und teilt deren `nur`;
jeder unklare Ausgang warnt vor dem zweiten Kassieren.

`FEHLERREGELN` bleibt unveraendert — die neuen Saetze sind Ausgaenge einer
Kartenzahlung, keine neue Art, einen Transportfehler einzuordnen.

## 0.9.0

### Alle Kartenzahlungsbloecke im Belegmodell — nicht nur Hobex

**Anlass:** Am Bon aus der Flutter-App standen bei einer Stripe-Zahlung Marke,
letzte vier Ziffern, 3-D Secure, Betrag, Zahlzeitpunkt und Referenz. Dasselbe
Blatt als PDF geoeffnet sagte nur „Zahlungsart: Kartenzahlung". Betroffen waren
vier der sieben Anbieter: GP Tom, SumUp, myPOS und Stripe.

**Ursache:** Bis 0.8.0 trug dieses Modell nur den Hobex-Block, begruendet damit,
die uebrigen Anbieter druckten „in ihren eigenen Apps". Das Argument gilt fuer
die Frage, wer das TERMINAL bedient — nicht dafuer, was auf dem BELEGDOKUMENT
steht. Aus der einen Regel wurde beim Bau des Zeilenmodells die andere. Im
Backend hatte die vorherige PDF-Erzeugung (`generateReceiptPdf`) alle sieben
Anbieter; mit der Umstellung auf dieses Modell fielen vier still weg.

- Neu: `gpTomBlock`, `sumupBlock`, `myposBlock`, `stripeBlock` — Zeile fuer
  Zeile portiert aus `print_paper.dart` des Dart-Zwillings, inklusive der
  Eigenheiten: GP Tom schreibt `transactionType` im Plugin-`toMap` mit
  Tippfehler (`transacitonType`), myPOS liefert den Zeitpunkt als
  `YYMMDDhhmmss` ohne Trenner, Stripe kennt neben Karte auch EPS.
- `stripeReceiptLines` wird exportiert, wie im Dart-Paket: Druck und Anzeige
  sollen dieselbe Quelle haben, nicht zwei.
- Ein myPOS-Zeitpunkt, der nicht wie `YYMMDDhhmmss` aussieht, wird
  **unveraendert** durchgereicht statt zerschnitten — eine halb geratene
  Uhrzeit auf einem Beleg ist schlimmer als ein roher Wert.
- Ein unbekannter Anbieter ergibt weiterhin keinen Block, still und ohne
  Fehler: ein Beleg muss sich immer zeigen lassen.

### Neun Golden-Belege fuer Kartenzahlungen

**Anlass:** Von den 22 Golden-Belegen trug **keiner** eine Kartenzahlung.
Deshalb konnte der Verlust der vier Bloecke passieren, ohne dass irgendetwas
rot wurde.

- Neu: `karte-hobex-hps`, `karte-hobex-cloud`, `karte-gptom`, `karte-gptom-ios`,
  `karte-sumup`, `karte-mypos`, `karte-stripe`, `karte-stripe-eps`,
  `karte-eigener`. Die Paare decken beide Zweige ab, wo es welche gibt
  (Unterschriftsfeld ja/nein, Karte gegen EPS, Tippfehler-Schluessel).
- Neu: eine Pruefung, die die Anbieterliste **aus dem Enum** nimmt statt aus
  einer Handliste — wer einen Anbieter aufnimmt, wird rot, bis ein Golden-Beleg
  dazuliegt. Sie fand beim ersten Lauf sofort zwei weitere Luecken
  (`gpTomIos`, `hobexCloudApi`).
- Neu: eine zweite Pruefung, dass ein Beleg MIT Terminaldaten auch wirklich
  einen Block traegt. Ein Golden-Beleg allein beweist nur, dass die Datei da
  ist.

## 0.7.2

### `55` („PIN falsch") ist eine gemessene Host-Ablehnung → `declined`

**Anlass:** Vorfall vom 02.09.2026 am Produktivterminal 3556988 (HPS 1.11.4,
Firmware 2.3.9), vom Dart-Zwilling `kasseneck_api` 6.4.0 übernommen — die
erste echte Host-Ablehnung, die je beobachtet wurde. Die Zahlung antwortete
direkt mit `55`, die Statusabfrage danach elfmal in Folge ebenfalls. Als
Wissenslücke kostete der Code 90 s Klärung ins Budget, `unresolved`, einen
stehenden Merker und eine Rückfrage an den Bediener — für eine falsch
getippte PIN.

- Neu: `WRONG_PIN_CODE`, in `HPS_MEASURED_CODES` als schlüssig geführt.
- Bewusst **keine** Familienregel für zweistellige Host-Codes: ISO 8583 führt
  dort auch Genehmigungen (`08`, `10`, `11`, `85`). Die Zwei-`9027`-Regel
  greift bei Host-Codes nicht (der Status antwortet mit dem Code selbst);
  ungemessene Host-Codes enden weiterhin bei `unresolved`.
- `fixtures/hobex-hps-codes.json` neu erzeugt; die Vertragsdatei nennt jetzt
  unter `ergaenztAn`, welcher Code von welchem Gerät stammt.

### Neu: `HpsPaymentResult.lastResponse` und Terminal-Klartext im Nachweis

Am 02.09.2026 sah der Bediener bei einer Antwort `55` „PIN falsch" nur
„Ausgang unklar", musste raten und buchte die abgelehnte Zahlung als bezahlt;
75 EUR Umsatz waren weg. Der Klartext hätte die Entscheidung getragen.

- `lastResponse`: die letzte Terminal-Antwort bei `unresolved`, auch wenn sie
  nichts entschied — Material für Anzeige und Katalog, nie ein Beleg.
  `response` bleibt bei `unresolved` weiterhin ungesetzt.
- Der Nachweis nennt bei einem unbekannten Code den Klartext des Terminals:
  `Terminal nennt einen unbekannten Code (55) "PIN falsch"`.

## 0.7.0

### Neu: Unterpfad `./partner` — die Partner-API

Alles, was ein Partner-Softwarehaus über die Kasseneck-Schnittstelle tut, in
einem eigenen Unterpfad. Er liegt bewusst **nicht** in der Wurzel: der
Partner-Schlüssel gehört auf einen Server (er kann Betriebe anlegen und deren
Geheimnisse holen), und die Kassen-Seite des Pakets soll ihn nicht in ein
Browser-Bündel ziehen.

Neue öffentliche Symbole:

- **Anmeldung und Fassade** — `partnerKeyAuth`, `partnerKeyEnv`,
  `createPartnerApi`, `PartnerApi`, `PartnerApiOptions`, `PartnerKeyAuthOptions`.
- **Betriebe** — `createPartnerCustomer`, `listPartnerCustomers`,
  `getPartnerCustomer`, `sendPartnerCustomerFonLink`, `getPartnerInfo`.
- **Signatur und Kassen** — `requestCustomerSignature`,
  `getCustomerSignatureStatus`, `createCustomerCashregister`,
  `activateCashregister`, `listCustomerCashregisters`, `getCustomerCredentials`.
- **Webhooks** — `createPartnerWebhook`, `listPartnerWebhooks`,
  `updatePartnerWebhook`, `deletePartnerWebhook`, `sendPartnerWebhookTest`,
  `listPartnerWebhookDeliveries`, `parseWebhookEvent`,
  `verifyWebhookSignature`, `parseSignatureHeader`, `PARTNER_WEBHOOK_EVENTS`,
  `istPartnerWebhookEvent`, `WEBHOOK_UMSCHLAG_FELDER` und die Konstanten
  `WEBHOOK_SIGNATURE_HEADER`,
  `WEBHOOK_EVENT_HEADER`, `WEBHOOK_DELIVERY_HEADER`, `WEBHOOK_TOLERANCE_SEC`,
  `WEBHOOK_RETRY_PLAN_SEC`, `WEBHOOK_MAX_ATTEMPTS`, `WEBHOOK_TIMEOUT_MS`,
  `WEBHOOK_LIMIT`.
- **Ablauf und Fehler** — `PARTNER_ABLAUF`, `naechsterSchritt`,
  `PARTNER_FEHLER_CODES`, `PARTNER_PORTAL_FEHLER_CODES`,
  `istPartnerFehlerCode`, `istPartnerPortalFehlerCode`, `istPartnerFehler`,
  `partnerFehlerCode`, `partnerFehlerRat`, `partnerFeldFehler`,
  `partnerWartezeitSek`, `SCOPE_CREDENTIALS`.
- **Betriebsdaten** — `BETRIEB_FELDER`, `unbekannteBetriebsfelder`,
  `PARTNER_ENVS`.
- **Geheimnisse** — `KasseneckSecret`, `SECRET_MASKE`.
- Dazu die Typen der Nutzlasten (`Betrieb`, `Kunde`, `Kasse`, `SignaturAntrag`,
  `CustomerCredentials`, …).

Warum die einzelnen Entscheidungen so gefallen sind:

- **`KasseneckSecret` statt `string` für die Zugangsdaten eines Betriebs.**
  `getCustomerCredentials` liefert den `api_key` des Betriebs und die Token
  seiner Kassen; wer sie hat, kann in seinem Namen Belege signieren, und ein
  Beleg ist nach RKSV nicht zurücknehmbar. Ein `string` in einem Antwortobjekt
  landet aber in `console.log`, in `JSON.stringify` und im Rumpf eines
  Fehlerberichts. Der Klartext liegt deshalb in einer `WeakMap` neben der
  Instanz — am Objekt hängt kein Feld, das ihn trägt — und `toString`,
  `toJSON`, `Symbol.toPrimitive` sowie der Node-Inspektor zeigen eine Maske.
  Heraus kommt man nur über `.reveal()`; genau diese Stellen findet eine Suche.
- **Die Signaturprüfung liegt fertig im Paket, nicht als Beispiel in der Doku.**
  Sie ist der Teil, den Integratoren am häufigsten falsch bauen, und ein Fehler
  fällt dort nie auf: eine zu lasche Prüfung lässt jeden durch und meldet nichts.
  Umgesetzt mit WebCrypto statt `node:crypto`, damit das Paket weiterhin ohne
  Laufzeitabhängigkeit auskommt — deshalb ist sie asynchron.
- **`env` bei `createPartnerCustomer`.** Ohne Angabe entscheidet der Schlüssel.
  Ein **Live**-Schlüssel darf `env:"test"` verlangen — das ist der vorgesehene
  Weg, die ganze Kette zu proben, ohne sich einen zweiten Schlüssel zu holen.
  Umgekehrt nie: ein Test-Schlüssel mit `env:"live"` bekommt `live_not_allowed`,
  und es entsteht nichts. Der Client prüft das **nicht** selbst vor: der Server
  ist die eine Wahrheit, und ein zweiter Torwächter im Paket wäre der, der
  irgendwann veraltet.
- **Verträge wirken im Partner-Weg nicht mehr** (Backend-Stand 2026-08-31).
  Keine Antwort führt `avv`, `naechsteSchritte` kennt keinen AVV-Schritt, und
  bei der Inbetriebnahme gibt es kein `vertrag_offen` mehr. Weggefallen sind
  deshalb `reportCustomerVertrag`, `vertragOffenRat`, `vertragOffenRatFuer`,
  `AVV_MODI`, `AVV_STATUS`, `avvErfuellt`, `avvSperrt`, `avvStatusText`,
  `istAvvModus`, die Option `avvModus` und der Ablaufschritt `avv`. Der Typ
  `AvvStand` **bleibt** und wird weiterhin gelesen, wenn eine Antwort ihn doch
  führt — vorausgesetzt wird er nirgends. `customer.avv_accepted` steht nicht
  mehr in `PARTNER_WEBHOOK_EVENTS`: es ist ein internes Ereignis, das ein
  Partner weder abonnieren noch proben kann, und ein Name in dieser Liste, den
  niemand bestellen kann, ist ein Versprechen ohne Deckung.
- **Der Fehlerkatalog ist vollständig** — 28 Codes der Schnittstelle
  (`PARTNER_FEHLER_CODES`) und 12 des Partner-Portals
  (`PARTNER_PORTAL_FEHLER_CODES`), jeder mit Handlungssatz. Quelle ist
  `docs/api/fehlercodes.json` im Backend. Ein Code, den nur eine Seite kennt,
  ist für einen Aufrufer nicht von „gibt es nicht" zu unterscheiden; eine halbe
  Liste ist deshalb schlimmer als keine.
- **`test: true` im Webhook-Umschlag.** `sendPartnerWebhookTest` nimmt jetzt ein
  `event` und löst damit **jedes abonnierte Ereignis** mit glaubwürdiger
  Nutzlast aus — eine Leitungsprobe beweist nichts über die Behandlung des
  Ernstfalls. Damit eine Probe nicht für echt gehalten wird, trägt sie
  `test: true` im Umschlag; `PartnerWebhookEvent.test` führt das Feld und ist
  bei echten Ereignissen `false`. Die Zeile `if (ereignis.test) return;` gehört
  an den Anfang jedes Handlers — ohne sie schreibt jemand seinem Kunden, die
  Kasse sei fertig.
- **Betriebsdaten werden streng geprüft.** Das Backend weist ein unbekanntes
  Feld ab, statt es stillschweigend zu verwerfen, und nennt den vollen Pfad
  (`address.land`, `contacts.0.rolle`). Der Typ `Betrieb` führt deshalb genau
  die Liste aus `partner-core.BETRIEB_FELDER`, und `unbekannteBetriebsfelder`
  beantwortet dieselbe Frage zur Laufzeit — für Daten aus Datenbank oder
  Formular, die nie durch die Typprüfung gelaufen sind. Abgewiesen wird hier
  nichts: die Wahrheit bleibt der Server, sonst blockierte ein alter Client ein
  neues Feld.
- **`createCustomerCashregister` ohne `name`, mit `signaturId`.** Kassennamen
  vergibt Kasseneck (sie sind gleich der `cashregisterId`); ein gesendetes
  `name` wäre ein `validation`-Fehler. Dafür bezieht sich **jede** Kasse auf
  eine Signatur: ohne eine einzige `signature_missing`, bei mehreren
  `signature_ambiguous` ohne `signaturId`. `requestCustomerSignature` nimmt
  `weitere`, um eine zusätzliche Signatur zu beantragen (höchstens zehn,
  `signature_limit`).
- **`getPartnerInfo().partner.darfZugangEinrichten`** und `zugang.einladen` mit
  Vorgabe **false**: ein Zugang zum Kundenpanel legt einen Login auf eine fremde
  Adresse an und schickt eine Mail dorthin. Fehlt das Feld, gilt NEIN — eine
  Berechtigung, die nicht ausdrücklich dasteht, hat man nicht.

### Geändert: `KasseneckApiError` trägt `code` und `details`

Bisher blieb vom `data` einer Fehlerantwort nichts übrig. Die Partner-API legt
ihre Entscheidung aber nicht in den Text, sondern in `data.code`
(`live_not_allowed`, `signature_not_ready`, `activation_failed` samt
`data.schritt`); ohne diese Felder müsste ein Aufrufer die deutsche `message`
nach Zeichenketten durchsuchen — die Art Kopplung, die beim nächsten
Formulierungsschliff still bricht.

Die Nutzlast wird dabei **gesiebt** (`fehlerDetails`) und nicht durchgereicht:
höchstens vier Ebenen tief, 50 Einträge je Ebene, Zeichenketten bis 300 Zeichen,
nur bezeichner-förmige Schlüssel — und kein Wert, der mit einem der gesendeten
Geheimnisse überlappt. Damit gilt dieselbe Zusage wie für `causeDigest`.

Additiv: der dritte Konstruktorparameter hat einen Vorgabewert, bestehende
Aufrufer und `catch`-Zweige bleiben unverändert.

### Vertrag

`AUFRUFE` und damit `fixtures/oberflaeche.json` führen 18 Aufrufe mehr (die
Partner-Endpunkte). Der Flutter-Zwilling `kasseneck_api` und die
Hosting-Weiterleitungen in `kasseneck-web` lesen diese Liste — beide müssen
nachziehen, sonst laufen die Aufrufe in Produktion auf die HTML-Seite statt auf
die Function.

**Neuer Abschnitt `partner` in der Vertragsdatei.** Der Partner-Teil wäre sonst
als reine Namensliste über den Vertrag gegangen: die Aufrufe hätte er geführt,
die Fehlercodes, die Webhook-Ereignisse, die Betriebsfelder, die Umgebungen,
die Felder des Webhook-Umschlags und den Wiederholungsplan nicht — und genau
die pflegt der Zwilling von Hand nach. Ein Fehlercode, den nur eine Seite kennt,
hätte auf der anderen keinen Handlungssatz und wäre für einen Aufrufer nicht von
„gibt es nicht" zu unterscheiden. `scripts/oberflaeche.mjs` liest den
Partner-Namensraum genauso ab wie den Kassen-Namensraum; eine neu angelegte
Liste landet damit von selbst im Vertrag statt still zu fehlen.

**Und die Gegenrichtung: `test/fixtures/dart-partner.json`.** Der Vertrag in
`fixtures/` wird drüben geprüft — dieses Repo sähe eine Lücke erst im nächsten
Zwillingslauf im anderen Repo, an einem anderen Tag. Der eingecheckte Abzug der
Dart-Seite (dasselbe Muster wie `dart-enums.json`, samt `_quelle`) macht
`npm test` hier rot, sobald ein Fehlercode, ein Ereignis, ein Betriebsfeld, eine
Umgebung oder die Marke `test` nur in einer der beiden Sprachen ankommt.
