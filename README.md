<p align="center">
  <img src="https://raw.githubusercontent.com/kreiseck-at/kasseneck-api/main/doc/kasseneck.gif" alt="Kasseneck: RKSV fiscal cash register from Austria" width="420">
</p>

<h1 align="center">@kreiseck/kasseneck-api</h1>

<p align="center">
  <b>Austrian fiscal cash register (RKSV) for JavaScript and TypeScript: signed receipts, card payments, receipt printing.</b>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@kreiseck/kasseneck-api"><img src="https://img.shields.io/npm/v/%40kreiseck%2Fkasseneck-api?color=136B6B&label=npm" alt="npm"></a>
  <img src="https://img.shields.io/badge/RKSV-%C2%A7%20131b%20BAO-136B6B" alt="RKSV">
  <img src="https://img.shields.io/badge/License-Apache--2.0-136B6B" alt="Apache-2.0">
  <a href="https://kasseneck.at"><img src="https://img.shields.io/badge/Kasseneck-kasseneck.at-132A2A" alt="kasseneck.at"></a>
  <a href="https://kreiseck.com"><img src="https://img.shields.io/badge/by-Kreiseck-132A2A" alt="Kreiseck Software Solutions"></a>
</p>

<p align="center">
  Deutsch: <a href="https://github.com/kreiseck-at/kasseneck-api/blob/main/README.de.md">README.de.md</a>
</p>

**Kasseneck** is a fiscal cash register (*Registrierkasse*) for Austria that
implements the RKSV, the Austrian cash register security regulation. This
package is its JavaScript and TypeScript client: your code issues receipts,
the Kasseneck backend handles receipt signing and chaining, and the package
returns the results as typed objects. It also cancels receipts, takes card
payments, lays out and prints receipts on thermal printers, and covers the
partner and invoice APIs. It is the twin of the Flutter package
[`kasseneck_api`](https://pub.dev/packages/kasseneck_api): same endpoints, same
models, same enum values, checked against each other in tests.

## Contents

- [Quick start](#quick-start)
- [What a fiscal cash register in Austria must do](#what-a-fiscal-cash-register-in-austria-must-do)
- [Try it first, or use the ready-made register](#try-it-first-or-use-the-ready-made-register)
- [Requirements and subpaths](#requirements-and-subpaths)
- [Base URLs and the `/v3` marker](#base-urls-and-the-v3-marker)
- [Authentication](#authentication)
- [Amounts are integer cents](#amounts-are-integer-cents)
- [Errors](#errors)
- [Receipts](#receipts)
- [Cancellation (Storno)](#cancellation-storno)
- [Sending a receipt by email](#sending-a-receipt-by-email)
- [Receipt printing: QR code, logo, printers](#receipt-printing-qr-code-logo-printers)
- [Register settings, articles and printers (`./pos`)](#register-settings-articles-and-printers-pos)
- [Stored documents (`./stored`)](#stored-documents-stored)
- [Card payments](#card-payments)
- [Partner API (`./partner`)](#partner-api-partner)
- [Invoice API (`./invoice`)](#invoice-api-invoice)
- [Inventory API (`./inventory`)](#inventory-api-inventory)
- [Migrating from 0.x](#migrating-from-0x)
- [Development](#development)
- [Contract files for the twin packages](#contract-files-for-the-twin-packages)
- [Glossary](#glossary)
- [License](#license)

## Quick start

```bash
npm install @kreiseck/kasseneck-api
```

Sell two items, then build the printed receipt (*Beleg*) from the response:

```ts
import {
  createKasseneckApi,
  apiKeyAuth,
  KeckPaymentMethod,
  VatRate,
  receiptDueCents,
  receiptLayoutFromResult,
} from '@kreiseck/kasseneck-api';
import { renderReceiptGrid, escPosLayoutBytes } from '@kreiseck/kasseneck-api/receipt';

const api = createKasseneckApi({
  auth: apiKeyAuth({ apiKey: 'kr_live_…', cashregisterToken: 'cb_live_…' }),
});

const items = [
  { name: 'Café Latte', quantity: 2, vat: VatRate.vat20, priceCents: 390 },
  { name: 'Marmeladeweckerl', quantity: 1, vat: VatRate.vat10, priceCents: 250 },
];
// Optional tip in cents; the backend books it as a signed tip line.
// With its own payment method or recipients: { cents, paymentMethod, recipients }.
const tip = 100;

// The payments must add up to exactly this amount (whole cents). Who gets a
// tip without recipients is the logged-in register user: 'owner' or 'staff'.
const dueCents = receiptDueCents(items, [], 'standard', { tip, tipRecipient: 'staff' }); // 1130

// Sell, and get the company data and the receipt layout in the same call.
const result = await api.sellReceiptWithCompany({
  items,
  tip,
  payments: [{ method: KeckPaymentMethod.cash, amountCents: dueCents, tenderedCents: 2000 }],
});

// Layout: a plain data model (lines, alignment, columns, QR code). The server
// sends it as `layout` (80 mm), and it always wins; only without it does
// receiptLayoutFromResult build one from the same response (test banners
// included) in `fallbackPaperSize` (default 'mm58'). The print width is chosen
// by the print path (`paperSize` below), never by this helper.
const layout = receiptLayoutFromResult(result);

// Character grid: exactly 32 (58 mm) or 48 (80 mm) characters per line.
// Screen, printed receipt and PDF all use this one grid.
const grid = renderReceiptGrid(layout, { charsPerLine: 32 }); // grid.lines[i].text, .bold, .kind, .qr

// ESC/POS bytes for a thermal printer; they print exactly the grid lines.
const bytes = escPosLayoutBytes(layout, { paperSize: 'mm58' });
```

The receipt returned by `sellReceiptWithCompany` (or `sellReceipt`) has already
been signed, chained and stored in the data capture log (*DEP*) by the backend.

**Payments are mandatory.** Every sale carries `payments[]` (several per receipt:
card plus cash and so on); card details (`provider`, `providerPaymentId`,
`providerData`) belong to the single payment. `receiptDueCents` computes the
amount the payments must match, exactly as the backend does (tax buckets,
discount vouchers, tips, value vouchers). If they do not match, the backend
rejects the receipt with `payments_sum_mismatch` without using up a receipt
number; `paymentsExpectedCents(error)` gives its amount. The package never
retries on its own: a card payment has already been charged.

**Rides from a platform.** For a ride booked through Uber, Bolt or FREE NOW and
paid to the driver, `platform` (`'uber'`, `'bolt'`, `'freenow'`, see
`RIDE_PLATFORMS`) goes beside `payments`, which stay cash or card as usual:
`sellReceipt({ items, payments, platform: 'uber' })`. The reports then show the
ride under its platform and the cash in the drawer. Rides paid in the app of
the platform are not entered. `receipt.platform` is not printed and not signed;
a cancellation takes it from the original. The older payment methods `uberCash`,
`boltCard` and so on stay valid but cannot be combined with `platform`.

The list may be empty only when the amount due is 0. The single
`paymentMethod` of 0.x and the card fields beside it (`creditCardProvider`,
`cardPaymentId`, `cardPaymentData`) are rejected before anything is sent.
`receiptDueCents` needs `tipRecipient` (`'owner'` or `'staff'`, the role of the
signed-in register user) as soon as a tip has no `recipients`: an owner's tip
is turnover, spread over the VAT rates of the goods and discounted with them,
while a staff tip goes untouched into the 0 % bucket. Only the register knows
which one applies, so the helper never guesses.

Input the amount cannot be computed from (a tip with an amount but no goods,
a tip on a null receipt, a missing `tipRecipient` …) throws a
`ReceiptDueError` with `code: 'receipt_due_unavailable'`, the cause in
`reason` (`RECEIPT_DUE_ERROR_REASONS`) and `outcome: 'rejected'`: nothing has
been sent. Tell the cashier before the card terminal is started.

## What a fiscal cash register in Austria must do

The obligation to use a fiscal cash register and to issue receipts is set out
in § 131b of the Austrian Federal Fiscal Code (*Bundesabgabenordnung*, BAO).
The technical requirements for the security device are in the cash register
security regulation (*Registrierkassensicherheitsverordnung*, RKSV). The table
shows which of the resulting tasks **this software** takes over and which stay
with the business:

| Task | Where it is handled |
| --- | --- |
| [Signature creation unit (*Signaturerstellungseinheit*)](https://kasseneck.at/wissen/signaturerstellungseinheit): every receipt is signed | Kasseneck, nothing to install |
| [Chaining and the data capture log (*DEP*)](https://kasseneck.at/wissen/dep): each receipt carries a value derived from the previous one, the encrypted turnover counter (*Umsatzzähler*) runs along, the log can be exported | Kasseneck backend |
| [Start receipt, monthly receipt, annual receipt (*Startbeleg, Monatsbeleg, Jahresbeleg*)](https://kasseneck.at/wissen/startbeleg-monatsbeleg-jahresbeleg) | Kasseneck, automatic |
| [Notifications to FinanzOnline](https://kasseneck.at/wissen/finanzonline): registration, failure, decommissioning (*Außerbetriebnahme*) with its final receipt (*Schlussbeleg*) | Kasseneck backend submits them |
| [Obligation to issue receipts (*Belegerteilungspflicht*)](https://kasseneck.at/wissen/belegerteilungspflicht): every customer gets a receipt | **this package**: printed receipt, PDF, screen or link |
| [Signature unit failure (*Ausfall der Signatureinheit*)](https://kasseneck.at/wissen/ausfall): collective receipt, notification, subsequent signing | Kasseneck, automatic |
| [Cash register audit (*Kassennachschau*)](https://kasseneck.at/wissen/kassennachschau): the auditor asks for the DEP | Kasseneck, export on request |
| Duty to register the cash register, retention of records, tax assessment | **the business owner** |

In short: you build the point-of-sale interface, not the security device. The
signature chain is tested against the official verification tool of the
Austrian Federal Ministry of Finance (BMF).

> **Not legal or tax advice.** This section describes what the software does.
> It does not replace professional advice and is no assurance that a particular
> business meets all its obligations with it. The BAO, the RKSV and the rulings
> of the BMF are binding. Registering and operating the cash register and
> retaining the records remain the duty of the business owner, also where the
> software submits the notifications. More detail with sources (in German):
> [kasseneck.at/wissen](https://kasseneck.at/wissen).
> As of: September 2026.

## Try it first, or use the ready-made register

There is a test environment with its own key and test signatures, separate
from live operation. The HTTP interface is described at
[kasseneck.at/api-doku](https://kasseneck.at/api-doku).

This package is for people who build their own application. If you just want
to take payments, there is nothing to program:

- **[Kasseneck, the ready-made fiscal cash register](https://kasseneck.at)** for
  phone, tablet and browser, including the signature creation unit and the
  FinanzOnline registration.
- **[Solutions by industry](https://kasseneck.at/branchen)**
- **[Pricing](https://kasseneck.at/preise)**
- **[Contact](https://kasseneck.at/kontakt)**, also for switching registers,
  partnerships and custom integrations.

## Requirements and subpaths

**Runs in the browser and in Node.js.** ESM is the main format, CommonJS ships
alongside it, both with their own type declarations. Node 20.18 or later
(`fetch` must be available). The only runtime dependency is `@kreiseck/validator`
(check digit of voucher codes). React 18 or
later is an optional peer dependency, needed only for `./react`.

Import only the subpath you need, so a Node program never pulls in the React
adapter:

| Subpath | Contents |
|-----------|--------|
| `@kreiseck/kasseneck-api` | Endpoints, authentication, transport, models, enums, errors: everything that talks to the backend. |
| `…/receipt` | Receipt layout as a data model (framework-free), the character grid, the receipt sheet with logo, and the bridges to ESC/POS and Epson ePOS (XML and direct printing over HTTP). |
| `…/printing` | ESC/POS generation (byte sequences for thermal printers), QR sizing, printing over WebUSB. |
| `…/payments` | Stripe payment links, Hobex cloud (both HTTP endpoints of the backend), and Hobex **HPS** via **Kasseneck Connect** (local device agent that talks to the terminal). |
| `…/register` | Sign-in for the browser register: pair and unpair a device, list its users and sessions, sign in by PIN, renew and end the session. |
| `…/pos` | Tile register: register settings (business-wide and per device), article groups and articles for tiles, discount distribution per VAT rate, scopes of register permissions, network printers and print jobs, the printer catalog for setting up a printer through Kasseneck Connect, tip recipients, the register's message catalogue. |
| `…/partner` | Partner API (`/v3`, English): create businesses, FinanzOnline link, signature, cash registers, credentials, webhooks with signature verification. **Belongs on a server.** |
| `…/stored` | Stored Firestore documents (inner form, German) as the same English models the `/v3` wire returns: receipts with company and layout, register settings, articles. For clients that read Firestore directly, such as the admin panel. |
| `…/invoice` | Invoice API: create and search customers, issue finalised invoices, credit notes and cancellation, PDF and e-invoice XML, the contract as data. **Belongs on a server.** |
| `…/invoice/calc` | Pure calculation core for invoice totals (integers, no transport, no dependency beyond types). Safe to run in the browser. |
| `…/inventory` | Inventory API: read articles, locations, stock and the stock ledger; create and update articles, book goods receipts, transfers and losses, reserve stock at checkout; manage account webhooks, verify and parse incoming stock, article and reservation events. **Belongs on a server.** |
| `…/react` | Thin React adapter that renders a receipt layout or a receipt sheet. Needs React. |
| `…/fixtures/*` | Golden receipts (JSON): inputs `receipts/<name>.json`, promised line output `expected/<name>.lines.json`, `manifest.json` with checksums. The backend, the browser register and the Flutter package check against the same files. |

Every exported function carries its documentation as TSDoc in the shipped type
declarations, so your editor shows it on hover. That is also the reference for
the partner and invoice endpoints; this README shows how to use the client.

## Base URLs and the `/v3` marker

1.x speaks only the English API `/v3`. Every field name, every value your code
branches on and every error code is English; texts for people (`message`,
`serverMessage`, `nextSteps`, the printed receipt) stay German, as do the
terms of the BMF and FinanzOnline.

| Path | Default | Option | Used for |
|---|---|---|---|
| public | `https://api.kasseneck.at/v3` (`DEFAULT_BASE_URL`) | `baseUrl` | receipts with `apiKeyAuth`, reports, payments, FinanzOnline, invoice and partner API |
| register (POS) | `https://kasse.kasseneck.at/api/v3` (`POS_BASE_URL`) | `posBaseUrl` | pairing, sign-in, settings, articles, printers; with `registerUserAuth` also receipts, cancellation and receipt email |
| same origin | `/api/v3` | `posBaseUrl: '/api/v3'` | the browser register served from `kasse.kasseneck.at` itself |

The package picks the path per call; `PUBLIC_CALLS` and `POS_CALLS` list which
call goes where. A base of your own (a proxy, the emulator) must end in `/v3`
once trailing slashes are removed, otherwise creating the client throws a
`KasseneckValidationError` right away. There is no `/v1` and no bare `/api` in
the 1.x line.

```ts
import { createKasseneckApi, registerUserAuth } from '@kreiseck/kasseneck-api';

// Browser register on kasse.kasseneck.at: same origin, no CORS involved.
const pos = createKasseneckApi({
  auth: registerUserAuth({ getIdToken, getSessionId, cashregisterId: 'kasse-1' }),
  posBaseUrl: '/api/v3',
  clientHeader: 'kasse-web/2026.09.28', // optional; default kasseneck-api/<version>
});
```

**The marker, fail closed.** Each request to a Kasseneck base (the two hosts
above over https, or a relative path) carries `Kasseneck-Api-Version: v3` and
`Kasseneck-Client`. Each response is checked **before** its body is read:

- HTTP 200 with `text/html` is the hosting fallback page; the call never
  arrived: `KasseneckApiError` with `code: 'route_missing'`.
- A response without `Kasseneck-Api-Version: v3` came from an edge that does
  not speak `/v3`: `code: 'dialect_mismatch'` with `outcome: 'unknown'`
  (behind an old edge a receipt may have been signed). See [Errors](#errors).
- HTTP 404 with the marker and an error envelope is how `/v3` answers an
  unknown endpoint: `code: 'not_found'`.

The package never falls back to another version. A mismatch is an error, not
a reason to try `/v1`.

**Browser on another origin.** A browser that calls `https://api.kasseneck.at/v3`
from a foreign origin sends a CORS preflight that asks for the two headers
above. Until the backend allows them in the `/v3` preflight, set
`omitKasseneckHeaders: true` on such a client. Only the request headers are
dropped; the response check stays. The browser register on its own origin
(`/api/v3`) and any Node process need nothing of this.

## Authentication

The client takes an **exchangeable authentication**: an object that supplies
the headers for each request. There are two, and neither is preferred:

| Mode | For | How |
|-----|-----|-----|
| `apiKeyAuth` | devices, POS apps, third parties | `api_key` as bearer token plus the `cashregister-token` header |
| `registerUserAuth` | browser register | ID token of the sign-in service as bearer token plus the `register-session` header, cash register as the `cashregisterId` parameter |

```ts
import { apiKeyAuth, registerUserAuth } from '@kreiseck/kasseneck-api';

// Device/POS: the api_key belongs on a device, never in a browser.
const device = apiKeyAuth({ apiKey: 'kr_live_…', cashregisterToken: 'cb_live_…' });

// Browser register: the package does not know the sign-in service. It gets
// functions that return a valid token and the current session. Both are asked
// on EVERY call (ID tokens expire after one hour, the register session after
// 90 seconds).
const register = registerUserAuth({
  getIdToken: () => auth.currentUser!.getIdToken(),
  getSessionId: () => sessionHolder.currentId(),
  cashregisterId: 'kasse-1',
});
```

### Calls without any authentication

Nine calls run **without any identity**, because they are how an identity comes
into being or how a device manages itself. They live in `…/register` and take
**no authentication**, only the connection settings (`posBaseUrl`, timeout,
`fetch`); they always go to the register path:

| Call | Proof instead of authentication |
|---|---|
| `pairRegisterDevice` | the pairing code from the panel |
| `listRegisterUsersForDevice`, `listRegisterSessionsForDevice` | the device credentials from pairing |
| `reportMyTerminalAddress`, `reportMyPrinterAddress` | the device credentials from pairing (no session; register path only) |
| `reportMyRegisterClient` | the device credentials from pairing (no session; register path only) |
| `unpairRegisterDevice` | the device credentials; locks the device in the backend |
| `registerUserLogin` | device credentials, user and PIN |
| `registerPinLogin` | device credentials and PIN, without choosing a user |

```ts
import { pairRegisterDevice, registerUserLogin } from '@kreiseck/kasseneck-api/register';

const paired = await pairRegisterDevice({ code: 'K7NPQR34', label: 'Bar' });
const session = await registerUserLogin({ ...paired, userId: 'ru-1', pin: '1234' });
```

`paired` carries `companyName`, `cashregisterLabel` and `testEnvironment`. A
device record stored under 0.x (device id and secret) keeps working: the calls
only send the device credentials, no new pairing is needed.

**Re-pairing keeps the printer.** Pass `installationId`, a UUID v4 the register
creates once per installation and keeps across unpairing (not a secret; the
server checks its form and ignores one that is not a UUID v4). On the register
path `/api/v3` the result then says in `inherited` what the server took over
from an earlier device of the same register: `'printer'` (the printer of a
device of the same kind), `'all'` (the same installation came back and got its
device settings again, without card terminal and card provider) or `null`
(nothing). `PAIRING_INHERITED` lists the values; a missing or unreadable value
reads as `null` and never fails the pairing.

**A printer with a new address.** When the register finds its network printer
again under a new address (same serial number), it reports it quietly; the
server moves IP and port at this device and at every other active device of the
same register with the same printer, and never writes the serial itself:

```ts
import { reportMyPrinterAddress, isRegisterError } from '@kreiseck/kasseneck-api/register';

try {
  const { changed, devices } = await reportMyPrinterAddress({ ...paired, serial: 'X5ZT000123', host: '192.168.1.60', port: 9100 });
  // devices counts this device too: 2 = this one and one more moved, 0 = nothing changed.
} catch (error) {
  if (!isRegisterError(error, 'printer_serial_mismatch')) throw error; // a different printer answers there
}
```

The other codes are `invalid_printer_address` (not an address in the own
network), `too_many_changes` (at most 20 changes per device and Vienna day) and
`device_not_paired`. Sending the same address again answers `changed: false`.
`reportMyTerminalAddress` does the same for the card terminal (`tid` instead of
`serial`, answer `{ changed }`).

Sign-in errors carry a code from `REGISTER_ERROR_CODES`. Decide with
`isRegisterError(error, code)`; seconds to wait, the name of the device that
holds a session and the like come from `registerErrorDetails(error)`
(`deviceLabel`, `takeoverAllowed`, `retryAfterSec`, `distanceM`,
`pairedDevices`, `licenses`), never from the message text:

```ts
import { isRegisterError, registerErrorDetails, registerPinLogin } from '@kreiseck/kasseneck-api/register';

try {
  await registerPinLogin({ ...paired, pin });
} catch (error) {
  if (isRegisterError(error, 'too_many_attempts')) {
    showWait(registerErrorDetails(error).retryAfterSec);
  } else throw error;
}
```

With `session.customToken` the app signs in to the sign-in service; the
resulting ID token together with `session.sessionId` feeds `registerUserAuth`.
`renewRegisterSession` and `endRegisterSession` then run with
`registerUserAuth` and are also available on `createKasseneckApi`.

The package deliberately exports **no** "empty" authentication: it would be a
loophole for building every other call without authentication. The calls in
the table build their transport internally.

### Which mode works for which endpoint

**The backend decides, not this package.** The endpoint modules say in their
comments what applies. Cases that regularly surprise:

- `listMyCashregisters` and `listMyReceipts` need an **ID token**
  (`registerUserAuth` works); with `apiKeyAuth` they are not reachable.
- `getFirstReceiptDate` and the two report downloads (`downloadDailyReport`,
  `downloadMonthlyReport`) are **not** open to register users; they need
  `apiKeyAuth`. The same holds for the Stripe and Hobex cloud endpoints.

## Amounts are integer cents

In the receipt API, money is always an **integer amount in cents**:
`priceCents`, `valueCents`, `totalCents`, `amountCents`. Where the backend
returns euros (for example `total` in the receipt list) or expects them
(Hobex), the package converts exactly once at that boundary.

The reason: net, VAT (*USt*) and gross of a receipt line have to add up
exactly, and a cancellation has to mirror its receipt to the cent. With
floating point that goes wrong for roughly one amount in a hundred.

For the same reason a receipt line's `quantity` is a **whole number**. A
fractional one is rejected before anything is sent.

The invoice API has its own units: unit prices in cents or micro-euros,
quantities with up to three decimals. See [Invoice API](#invoice-api-invoice).

## Errors

A failure always arrives as a **thrown error**, never as a return value; you
never check a `status` field yourself. There are five error classes, each with
a type guard:

| Class | Guard | Meaning |
|---|---|---|
| `KasseneckApiError` | `isKasseneckApiError` | The backend answered with an error envelope (locked register, missing module, invalid parameter), or the package refused the response (`route_missing`, `dialect_mismatch`, `response_unreadable`). Carries `code`, `outcome`, `serverMessage` (German display text) and `details`. |
| `KasseneckHttpError` | `isKasseneckHttpError` | The response was not a usable envelope: HTTP 404/500 without envelope, empty body, text instead of JSON. `reason` tells the cases apart; `outcome` as below. |
| `KasseneckNetworkError` | `isKasseneckNetworkError` | No response at all: network down, DNS, aborted connection or timeout (`timedOut`). `outcome` as below. |
| `KasseneckAuthError` | `isKasseneckAuthError` | The request was never sent because authentication failed (missing credentials, or the token or session provider threw). |
| `KasseneckValidationError` | `isKasseneckValidationError` | Wrong shape. `scope: 'request'`: your input breaks a rule the package knows before sending. `scope: 'response'`: the backend reported success but the payload of a non-signing call lacked what it promises (on `createReceipt` and `cancelReceipt` that is `response_unreadable` instead). |

**None of them ever contains a secret**: no key, no token, neither the sent nor
the received body.

**Decide on the code, not the text.** Every code is English, lower case,
`snake_case`, and every endpoint group ships its catalogue with a guard:

| Catalogue | Guard | Where |
|---|---|---|
| `RECEIPT_ERROR_CODES` | `isReceiptError` | `createReceipt`, `getReceipt` |
| `CANCELLATION_ERROR_CODES` | `isCancellationError` | `cancelReceipt` |
| `PAYMENT_ERROR_CODES` | `isPaymentError` | `payments[]` of a sale or cancellation |
| `RECEIPT_EMAIL_ERROR_CODES` | `isReceiptEmailError` | `sendReceiptEmail` |
| `RECEIPT_OUTPUT_ERROR_CODES` | `isReceiptOutputError` | `logReceiptOutputs` (each rejected entry: `RECEIPT_OUTPUT_ENTRY_ERROR_CODES`) |
| `REGISTER_ERROR_CODES` | `isRegisterError` (`…/register`) | pairing and sign-in |
| `POS_ERROR_CODES` | `isPosError` (`…/pos`) | settings, articles, printers, tip recipients |
| `PARTNER_ERROR_CODES` + `PARTNER_REQUEST_ERROR_CODES` | `isPartnerError` (`…/partner`) | partner API |
| `INVOICE_ERROR_CODES` + `INVOICE_REQUEST_ERROR_CODES` | `isInvoiceError` (`…/invoice`) | invoice API |
| `INVENTORY_ERROR_CODES` + `INVENTORY_REQUEST_ERROR_CODES` | `isInventoryError` (`…/inventory`) | inventory API |

Every group has the same helpers: `is…ErrorCode(value)`, `…ErrorCode(error)`
(the code if the group knows it), `is…Error(error, code?)` (a type guard; without
`code` it asks whether the error belongs to the group) and
`…FieldErrors(error)` for the fields of a `validation` error
(`receiptFieldErrors`, `cancellationFieldErrors`, `paymentFieldErrors`,
`receiptEmailFieldErrors`, `registerFieldErrors`, `posFieldErrors`,
`invoiceFieldErrors`, `partnerFieldErrors`). Each list holds the group's own
codes, then the sign-in and edge codes that can reach the same call, then the
codes the package sets itself (`CLIENT_ERROR_CODES`: `route_missing`, and
`response_unreadable` on receipts and cancellations). A sale can fail with a
code from `RECEIPT_ERROR_CODES` or `PAYMENT_ERROR_CODES`, a cancellation with
one from `CANCELLATION_ERROR_CODES` or `PAYMENT_ERROR_CODES`. The invoice and
partner catalogues stay exactly the server's; their `…_REQUEST_ERROR_CODES`
add the rest. The German `serverMessage` is for display and may change.

Validation is strict: the 0.x ways of paying (`paymentMethod` and its card
fields), unknown keys in tips, layout options, register settings and the
receipt email, and values outside a settings field's value list throw a
`KasseneckValidationError` before anything is sent, instead of being dropped
silently. For a layout option of 0.x the message names its English successor.

### `outcome: 'unknown'`: never resend blindly

`KasseneckApiError`, `KasseneckHttpError` and `KasseneckNetworkError` carry
`outcome`. `'rejected'` means the server turned the request down; whether
anything else is safe to do depends on the code, and on the money calls it
is only set for the codes listed below. `'unknown'` means the operation **may have been carried out**, for
`createReceipt` a signed receipt in the chain. Then never send it again blindly:
read the result back (`getReceipt`, `listMyReceipts`, the original of a
cancellation) and continue from there. A call with an `idempotencyKey` (or,
for invoice items, the same `source` and `reference`) is the exception: send
it again unchanged (see below).
`isOutcomeUnknown(error)` covers all three classes. The outcome is unknown for:

- `dialect_mismatch`, `receipt_outcome_unknown`, `cancellation_outcome_unknown`;
- `response_translation_failed`, unless `details.handled === false`;
- `response_unreadable`: a signing or money-moving call reported success,
  but the response lacks what the call promises (no receipt, no reference, no
  remaining quantities, no Hobex receipt, no captured payment intent);
- on every call with an effect (`UNKNOWN_OUTCOME_CALLS`, also in
  `fixtures/surface.json` as `unknownOutcomeCalls`): the signing calls
  `createReceipt`, `cancelReceipt` and `financeWebService`, the money calls
  `hobexPay` (`hobexPayApi`, charges a card), `hobexRefund`
  (`hobexRefundApi`) and `stripeCaptureIntent`, and since 1.5.1 every other
  call that books, issues, creates, changes, deletes or sends something:
  inventory writes and reservations, webhooks, invoices, credit notes,
  recorded payments, customers, invoice items and SEPA mandates, partner
  businesses, register settings, pairing, print jobs and receipt emails.
  There it is a network error or timeout after sending began, HTTP 5xx, and
  HTTP 200 with the `Kasseneck-Api-Version: v3` marker but an empty,
  non-JSON (also `text/html`) or status-less body (`KasseneckHttpError`,
  `reason` `empty-body`, `not-json` or `missing-status`). HTML without the
  marker stays `route_missing` with `'rejected'`: no function saw the call.
  Reading calls and dry runs (`previewGoodsReceipt`, `previewInvoice`) stay
  `'rejected'`, and so do the register sign-in sessions and
  `createPaymentLinkStripe`: a repeat books nothing (a second short-lived
  session, a second link nobody else has seen);
- on the money calls: every error envelope **without a code**, and every
  code that is not one of the rejection codes below. The Hobex and Stripe
  handlers also answer with a plain error message after the provider was
  called, so an envelope alone does not prove that nothing happened.

On the money calls (`hobexPayApi`, `hobexRefundApi`, `stripeCaptureIntent`)
`outcome` is `'rejected'` only for codes that are produced before the
provider is called, taken from the `/v3` contract (`errorCodes`):

- the sign-in codes (`errorCodes.auth` without the seven of the partner
  access, which never applies to these calls), raised before the handler
  goes on: `method_not_allowed`, `validation` (a required field is missing
  or has the wrong type), `cashregister_token_missing`,
  `cashregister_token_invalid`, `cashregister_not_found`,
  `account_not_found`, `live_not_enabled`, `api_not_approved`,
  `unauthorized`, `password_change_required`, `second_factor_required`,
  `action_confirmation_required`, `terms_acceptance_required`,
  `mfa_required`, `user_verification_failed`, `admin_required`,
  `app_check_missing`, `app_check_invalid`, `register_user_not_allowed`,
  `register_user_no_business`, `register_user_not_found`, `user_disabled`,
  `session_expired`, `cashregister_not_assigned`,
  `session_other_cashregister`;
- the edge codes that stop the call before the handler (`errorCodes.edge`):
  `validation` (unknown fields), `not_found`, `internal_translation_error`;
- the module and permission gates: `module_inactive`, `not_permitted`;
- `route_missing` (set by the package: no function saw the call).

`dialect_mismatch` and `response_translation_failed` (also with
`handled: false`) stay `'unknown'` there: the handler may have run.

On the money calls an unknown outcome means the card may have been charged,
the refund may have gone through, the payment may have been captured. A
failed `hobexRefund` throws a `KasseneckApiError`; it never returns `false`,
because a `false` on an unclear outcome invites a second refund. Even a
`'rejected'` is no invitation to resend blindly: fix the cause first.

**Never retry a call with an effect blindly, and never put a retrying layer
under the package.** A `fetch` passed in `options.fetch` (or a proxy or service
worker in front of it) must not resend a request by itself after a network
error, a timeout or a 5xx: a silent second send is a second signed receipt, a
second charge, a second refund or a second booking, and the package cannot
see it. Look the result up instead (`getReceipt`, `listMyReceipts`, the Hobex
transaction by its `transactionId`, the Stripe session).

**With an `idempotencyKey`** (inventory writes and reservations, `issueInvoice`,
`cancelInvoice`, `createCreditNote`, `recordInvoicePayment`, `createCustomer`
and `createPartnerCustomer` with a key, and since 1.22.0 `sellReceipt` and
`sellReceiptWithCompany` with a key) the safe retry after `'unknown'` is the
same request with the **same** key: it takes effect exactly once and returns
the stored answer (invoices, partner customers and `sellReceiptWithCompany`
mark it with `replayed: true`; inventory writes return the stored answer
unchanged). Never a new key: that books a second time. `createInvoiceItem` has no key; the server recognises a repeat by
`source` + `reference`, so the same request with the same values is safe
(`replayed: true`; other data gives `item_reference_conflict`). Without a key
(receipts without one, cancellations, money calls, settings, webhooks, `updateCustomer`,
`createCustomer` and `createPartnerCustomer` without one, `updateInvoiceItem`,
`withdrawInvoiceItem`, `setCustomerMandate`, `revokeCustomerMandate`) read the
state first (for invoice items `getInvoiceItem`) and only then decide.

A call through the open transport that this package does not know counts as
having no effect; say so with `transport(name, params, undefined, undefined,
{ hasEffect: true })`. `hasEffect: false` only counts together with
`params.dryRun === true` (a dry run under the name of the real call); without
it a call with an effect stays `'unknown'`.

```ts
import { isOutcomeUnknown, paymentsExpectedCents } from '@kreiseck/kasseneck-api';

try {
  await api.sellReceipt({ items, payments });
} catch (error) {
  if (isOutcomeUnknown(error)) return reloadReceiptsAndAsk(); // never sell again blindly
  const expected = paymentsExpectedCents(error);            // payments_sum_mismatch
  if (expected !== undefined) return askAgain(expected);
  throw error;
}
```

**A sale with a key of your own** (since 1.22.0): pass a stable id of the
transaction, for example the order number or the number of the paper
replacement receipt, never one made up per attempt. The key holds per
register, has at most 120 characters and goes out unchanged. After
`isOutcomeUnknown(error)` the same request with the same key returns the
receipt of the first attempt instead of signing a second one; the same key
with other content gives `idempotency_conflict`, and nothing is written. When
recording a paper receipt (`manualReceipt`) the server also refuses the same
paper number on the same day (`manual_receipt_duplicate`).

```ts
const result = await api.sellReceiptWithCompany({ items, payments, idempotencyKey: `order-${orderNumber}` });
if (result.replayed) showAlreadyIssued(result.receipt); // the receipt of the first attempt
```

## Receipts

The facade from `createKasseneckApi` offers `sellReceipt` and
`sellReceiptWithCompany`, `zeroReceipt` for a zero receipt (*Nullbeleg*),
`getReceipt` and `getReceiptWithCompany`, `listMyReceipts`, `cancelReceipt`,
`sendReceiptEmail`, the report downloads, the FinanzOnline status queries
(`getCashboxStatus`, `getSignatureStatus`), `getReportV2({ start, end })` for
the raw receipts and company data of a period, `listReceipts` and
`listAllReceipts` for receipt lists page by page (see below), the DEP export
for the cash register inspection (see below), and the Stripe
and Hobex cloud payments.

The models are English throughout: the company has `taxNumber` and `vatId`, a
receipt `headerVersionId`, `layoutRuleset` and `registrationInfo`, a receipt
in the list `cancellationStatus` (`none`, `partial`, `full`, or `'unknown'` for
a value this version does not know: then offer no cancellation). The same
rule holds for print job states and register settings: a value the package
does not know is shown as `'unknown'` or kept as sent, never mapped onto a
known one.

**Layout rule sets.** `buildReceiptLayout` sets receipts according to a
numbered rule set. Without the `ruleset` option the current one applies
(`CURRENT_LAYOUT_RULESET`, currently 2: zero receipts carry a block
"Prüfangaben" with the registration data, which `getReceiptWithCompany`
returns as `registrationInfo`). The backend stores the rule set with each receipt,
and `getReceiptWithCompany` also returns the backend-built `layout` in that
rule set, so an old receipt looks the way it did when it was issued.

**Print and show the server's layout.** `layout` in a `…WithCompany` result
is a `ReceiptLayout` (`ruleset`, banner lines with `tone: 'receipt_type' |
'warning'`) and goes unchanged to `escPosLayoutBytes`, `eposPrintXml`,
`receiptSheet` and the React views; `receiptLayoutFromResult(result)` returns
it whenever it is there. Only without it does the helper build the layout,
in `fallbackPaperSize` (default `mm58`, as in 0.x). The server layout is
always 80 mm: on 58 mm paper choose the width at the print path
(`escPosLayoutBytes(layout, { paperSize: 'mm58' })`, `charsPerLine: 32`); the VAT
table then keeps the columns of the 80 mm grid. For a partner access only this layout carries the card block, because
the receipt itself comes without provider data. If you build the layout
yourself, pass the options from the same response:

```ts
buildReceiptLayout(receipt, company, { paperSize: 'mm80', testCashregister, testSignature, registrationInfo });
```

The options of 0.x (`testKasse`, `testSignatur`, `pruefangaben`,
`regelwerk`) are rejected with a `KasseneckValidationError` instead of being
ignored: a test receipt must never lose its "TESTKASSE" banner. The printed
text stays German, and the CSS classes of the React banner stay
`keck-receipt-banner--belegart` and `--warnung`.

Times on receipts are read as **Vienna wall-clock time**
(`parseServerTimeStamp`), never through `new Date(text)`.

### Listing receipts: `listReceipts` and `listAllReceipts`

`listReceipts` lists the receipts of the signed-in cash register for one day
(`date`) or a period (`from` inclusive, `to` exclusive, at most 31 calendar
days), page by page. Same sign-in as `getReportV2`: `apiKeyAuth` with the API
key and the `cashregister-token`; the cash register comes from the token.
Only on `/v3`. Times are Vienna wall-clock text (`YYYY-MM-DD` or
`YYYY-MM-DDTHH:mm:ss`, no zone), like `timeStamp` on the receipt; a day is a
calendar day, also when the clocks change. For lists use this instead of
`getReportV2`, which returns a whole period in one answer and stays for
reports.

```ts
import { createKasseneckApi, apiKeyAuth } from '@kreiseck/kasseneck-api';

const api = createKasseneckApi({ auth: apiKeyAuth({ apiKey, cashregisterToken }) });

// One page (default 100, at most 500), newest first, short lines in cents.
const page = await api.listReceipts({ date: '2026-10-27', limit: 50 });
for (const r of page.receipts) console.log(r.counter, r.timeStamp, r.totalCents, r.cancellationStatus);
console.log(page.daySummary?.revenueCents);
if (page.hasMore) {
  // Same window, order and view; limit may change.
  const next = await api.listReceipts({ date: '2026-10-27', limit: 50, cursor: page.nextCursor! });
}

// Every receipt of a month, oldest first, as the stored receipt document.
for await (const receipt of api.listAllReceipts({ from: '2026-10-01', to: '2026-11-01', order: 'asc', view: 'full' })) {
  console.log(receipt.receiptId, receipt.items.length);
}
```

- **Options:** exactly one window, `date` or `from` + `to`; `limit` 1-500
  (an integer; the server never caps silently), `order` `desc` (default) or
  `asc`, `view` `summary` (default) or `full`, `cursor` from `nextCursor`.
  The package checks all of this before sending, by the server's rules
  (impossible dates like `2026-02-30`, more than 31 calendar days, `to` not
  after `from`, ...), and throws `KasseneckValidationError` with
  `scope: 'request'`; nothing goes out.
- **Views:** `summary` returns `ListReceiptsSummary` rows (`receiptId`,
  `counter`, `receiptType`, `zeroKind`, `timeStamp`, `totalCents`,
  `grossByRateCents`, `paymentMethod`, `payments`, `tipCents`, `operator`,
  `cancellationOf`, `cancellationReason`, `cancellationStatus`, `signatureOk`,
  `customProjectId`, `fullReceiptId`); amounts in cents, no items, no layout.
  `full` returns `ListedFullReceipt`: the receipt document as in `getReceipt`
  with `headerVersionId` (the header version that applies, also for old
  receipts), `testSignature` and `registrationInfo` on zero receipts, never the
  server `layout` (that comes only with `getReceiptWithCompany`, for the receipt
  someone opens or prints). The page carries `headers` (one entry per header
  version of the page, oldest first), `testCashregister`, `logoScale` and, as
  before, `metadata` (today's company data). For printing use the header of
  the receipt's version, not `metadata`: `listedReceiptWithCompany(page,
  receipt)` returns the `ReceiptWithCompany` of `getReceiptWithCompany` without
  `outputs` and with `layout: null` (zero receipts carry no logo);
  `receiptLayoutFromResult` then builds the layout from it. For the PDF use
  `downloadReceipt` with `fullReceiptId`. `ListReceiptsSummary` is not the `ReceiptSummary` of
  `listMyReceipts` (register path, other fields).
- **`daySummary`** is only there with `date` and only on the first page
  (`null` when the day has no statistics): `receiptCount` counts every
  receipt of the day, `revenueCents` only standard and cancellation receipts,
  without employee tips and after promotion discounts, and `revenueByRate`
  per Austrian rate in basis points (`foreignRevenue` for other countries). It is not the sum of the list; to sum the list,
  sum the list.
- **`listAllReceipts`** fetches page after page with the same window, `order`
  and `view` and yields each receipt once, in the server's order. Without
  `limit` it asks for pages of 500. An error on any page ends the loop
  (`for await` throws it; receipts already yielded stay valid). After
  `LIST_ALL_RECEIPTS_MAX_PAGES` (100) pages, or when the server repeats a
  cursor, it throws `KasseneckValidationError` (`scope: 'response'`) instead
  of running forever. It does not return `daySummary`.
- **Errors** (`KasseneckApiError.code`, `LIST_RECEIPTS_ERROR_CODES`):
  `invalid_date`, `invalid_range`, `range_too_long`, `invalid_limit`,
  `invalid_order`, `invalid_view`, `invalid_cursor` (a cursor of another
  cash register or query, or changed window, `order` or `view`),
  `server_error`, plus the codes of sign-in and edge.

### Rides across the border: VAT of another country

A bus or taxi ride from Munich to Bolzano is taxed in each country for the
distance driven there. Each country gets its own item with `vatCountry` and the
rate of that country; the Austrian part has neither field. Only on `/v3`, and
only for `kind: 'passenger_transport'` and for a discount on such a ride.

```ts
await api.sellReceiptWithCompany({
  items: [
    { name: 'Share Germany', quantity: 1, priceCents: 47500, vat: 19, kind: 'passenger_transport', vatCountry: 'DE' },
    { name: 'Share Austria', quantity: 1, priceCents: 55000, vat: 10, kind: 'passenger_transport' },
    { name: 'Share Italy', quantity: 1, priceCents: 42500, vat: 0, kind: 'passenger_transport', vatCountry: 'IT', vatExemption: 'international_transport' },
  ],
  payments: [{ method: 'cash', amountCents: 145000 }],
});
```

- **Who may:** the business must be registered in the country, which Kasseneck
  enters on the account (`vat_country_not_registered`). Until the country is
  available the server answers `vat_country_not_supported`. Nothing is signed
  and no receipt number is used.
- **On the receipt** `receipt.foreignTax` names each country, how the business
  settles the VAT there (`method`) and its tax number. An item counts as
  foreign only when its country is in this list; `buildReceiptLayout` prints
  the VAT table per country and the required notices.
- **A rate is not enough:** 10 % exists in Austria and in Italy. Sum by country,
  rate and exemption. `receiptDueCents`, `distributeDiscount`,
  `proratedDiscountCents`, `cancellationRefund` and `refundableAmountsCents` do.
  Single-purpose and service vouchers were sold with Austrian VAT and never
  cover a foreign item.
- **`result.notices`** can carry advice for a receipt that has been issued
  (`RECEIPT_NOTICE_CODES`); show the German `message` to the cashier. Only in
  the first answer, never in a repetition.
- **`listReceipts`** reports this revenue in `daySummary.foreignRevenue`. In
  `grossByRateCents` and on the signed receipt it is in `zero`, whatever the
  rate.
- **Payment links** (`createStripeLink`) do not take foreign items.

### DEP export for the cash register inspection (*Kassennachschau*)

For a period named by the inspector (§ 19 para. 2 RKSV) the register hands out
its data capture log (*DEP*), a protocol, the item lines and everything as a ZIP,
and a handover link with a code the inspector opens without signing in. Same
sign-in as `listReceipts` (API key plus `cashregister-token`, the cash register
comes from the token), only on `/v3`.

```ts
const started = await api.createDepExport({ from: '2026-10-01', to: '2026-10-29', requestId: 'inspection-2026-10-30' });
const dep = await api.waitForDepExport({ exportId: started.exportId });   // polls 2 s, x1.5, at most 15 s
console.log(dep.receiptCount, dep.findings?.gaps, dep.findings?.chainBreaks);

// DEP JSON, checked against the checksum the export names.
const file = await api.getDepExportFile({ exportId: dep.exportId, file: 'dep', sha256: dep.sha256! });
// file.bytes, file.fileName, file.contentType, file.sha256

const link = await api.createDepHandoverLink({ exportId: dep.exportId });  // { linkId, url, code, expiresAt }
await api.revokeDepHandoverLink({ linkId: link.linkId });
```

- **`createDepExport({ from?, to?, requestId? })`** queues the export and
  answers at once with `{ exportId, status: 'running', from, to }`; it runs in
  the background, at most one per cash register at a time (`export_running`,
  `details.exportId` names the running one). `from`/`to` are `YYYY-MM-DD`, both
  inclusive; without them the whole stock is exported. With a `requestId` (at
  most 64 characters of `A-Z a-z 0-9 _ -`) the call is repeatable: the same
  value with the same period returns that export with its current `status`
  (also `done` or `failed`); the same value with another period is rejected
  with `idempotency_conflict`. After a lost answer resend with the **same**
  `requestId` and period (without it you only get a second export).
- **`getDepExport({ exportId })`** returns `DepExport`: `status`
  (`running|done|failed`), counts, `sha256`/`size` of the DEP file, `findings`
  (`gaps` as ranges of missing receipt numbers, `chainBreaks`, receipts
  `withoutCounter` and `withoutSignature`), `items` (the CSV of item lines),
  `handoverLinks` and, when failed, `error` (`export_failed|export_stalled`).
- **`waitForDepExport({ exportId, timeoutMs = 600000 })`** polls `getDepExport`
  (first at once, then after 2 s, each wait 1.5 times longer, at most 15 s) and
  returns the finished export. A failed export throws `KasseneckApiError` whose
  `code` is the export's `error` (`export_failed` or `export_stalled`); after
  `timeoutMs` it throws `DepExportTimeoutError` (the export keeps running on
  the server: look it up with `getDepExport`, do not queue a new one). A
  network error while waiting also ends `waitForDepExport` with that error; the
  export keeps running on the server as well, follow it with `getDepExport`.
- **`getDepExportFile({ exportId, file, sha256?, downloadTimeoutMs? })`** with
  `file` `dep`, `protocol` (PDF), `items` (CSV) or `zip`. Up to 9 MiB the server
  sends the file itself, above it a signed download link (15 minutes); the
  package follows the link, so the result is the same: `{ bytes, fileName, contentType, sha256 }`.
  A file is recognised by `Content-Disposition: attachment`, never by its
  content type (the DEP itself is JSON). `downloadTimeoutMs` (default 600000)
  limits the call itself and the download over a link, each; the general
  `timeoutMs` of the client (30 s) does not apply here, because a direct file
  of up to 9 MiB comes in the answer of the call.
  The SHA-256 is always checked against the sum the server names with a link;
  pass `sha256` (for example `dep.sha256`, `dep.items.sha256`) to check a direct
  file as well. A mismatch throws `DepExportChecksumError`
  (`KasseneckValidationError`, `scope: 'response'`); do not use the bytes.
- **`createDepHandoverLink` / `revokeDepHandoverLink`:** the link is valid for
  14 days, `url` and the 6-digit `code` (a string, keep leading zeros) come only
  in this answer and are handed over separately.
- **Errors** (`KasseneckApiError.code`, `DEP_EXPORT_ERROR_CODES`, the list
  `errorCodes.depExport` of the contract): `validation`, `invalid_period`,
  `idempotency_conflict`, `export_running`, `too_many_exports`,
  `export_not_found`, `export_not_ready`, `export_failed`, `invalid_file`,
  `file_not_available`, `too_many_links`, `link_not_found`, `server_error`, plus
  the codes of sign-in and edge; `waitForDepExport` also throws `export_stalled`
  (type `DepExportErrorCode`). Revoking a link twice is no error.

### Vouchers with a code

A cash register of your own that runs with the business's API key can use
Kasseneck vouchers end to end (since 1.55.0). Kasseneck issues the code, keeps
the balance and checks every redemption. The voucher types (name, amount,
validity, label) are set up in the customer area; the API only reads them.

```ts
const vouchers = await api.listVoucherTypes();          // no cashregisterToken needed
const type = vouchers.types?.[0];
if (vouchers.typeSale && type) {
  const sold = await api.sellReceiptWithCompany({
    items: [],
    vouchers: [{ action: 'sell', type: type.kind, typeId: type.id, amountCents: 5000 }],
    payments: [{ method: 'cash', amountCents: 5000 }],
    idempotencyKey: 'order-4711',
  });
  for (const v of sold.issuedVouchers ?? []) printLabel(v.code); // the code comes once
}
const check = await api.checkVoucher('KRNB-7Q4M-XW3Y');  // status, balanceCents, validity
```

- **`listVoucherTypes()`** returns the `vouchers` block of the register
  settings, read with `posVoucherSettingsFromWire`: `types` is what can be sold
  now, `returnType` the type for refunds (without it there is no refund as a
  voucher). Nothing to sell is not an error (`typeSale: false`). A missing or
  malformed block throws `KasseneckValidationError` (scope `response`), never an
  empty result.
- **Selling** goes through `createReceipt` as before. `sellReceiptWithCompany`
  now returns `issuedVouchers`: one entry per sold voucher with the plain
  `code` for the label. `sellReceipt` stays as it was. The code is like cash:
  print it, then drop it; do not store or log it, and do not persist a
  `sellReceiptWithCompany` result as a whole. It never appears on the
  receipt.
- **`checkVoucher(code)`** and **`reprintVoucherLabel(id)`** are the same
  functions as at the register (`./pos`), with the same checks: the check
  character is verified before sending, and the code never appears in an
  error. With the API key they go to `api.kasseneck.at/v3`, with a register
  user to `kasse.kasseneck.at/api/v3` as before. Both need the
  `cashregisterToken`. Every reprint is logged for the business.
  **Changed host:** called with an `apiKeyAuth` transport, the two functions
  from `./pos` used to go to `kasse.kasseneck.at/api/v3`; since 1.55.0 they go
  to the public base (`baseUrl`, by default `api.kasseneck.at/v3`) like every
  other public call, and `posBaseUrl` no longer applies to them. Both hosts
  answer the same way.
- **Answer lost?** Send the same sale with the same `idempotencyKey` again. The
  receipt comes back with `replayed: true` and without codes; take
  `voucherId` from `receipt.vouchers[]` and get the code with
  `reprintVoucherLabel`.
- **Refund as a voucher:** `cancelReceipt` with `refundAs: 'voucher'` and an
  `idempotencyKey` also works with the API key (server since December 2026),
  see [Cancellation](#cancellation-storno).

## Cancellation (Storno)

A cancellation (*Storno*) refers to the original receipt, in full or in part:

```ts
const result = await api.cancelReceipt({
  receipt: original,                    // or: cashregisterId + originalReceiptId
  reason: 'input_error',                // catalogue: CANCELLATION_REASONS
  items: [{ index: 0, quantity: 1 }],   // omit = cancel all remaining quantities
  note: 'Customer only wanted one',     // internal, stored, never printed
  // Refund per original payment (negative, refundOf = id of that payment).
  // Omit it and the server refunds the remainder of every original payment.
  payments: [{ method: KeckPaymentMethod.cash, amountCents: -390, refundOf: 'p1' }],
});
result.receipt;         // the signed cancellation receipt (receiptType cancellation)
result.cancellationOf;  // reference to the original
result.remaining;       // remaining quantities of the original afterwards
```

The server negates the lines, checks remaining quantities and permissions
("own receipts only" or "all") and chains original and cancellation.
Cancellation, zero, start and training receipts cannot be cancelled, and a
fully cancelled receipt cannot be cancelled again. On a receipt you have read,
`remainingQuantities(receipt)` gives the remaining quantities up front (for the
cancellation dialog); the server has the final word.

**Discounts.** A discount is a line of its own (`kind: 'discount'`, negative).
With `prorateDiscount: true` the server takes back the share that belongs to the
cancelled goods: of 3 x 10.00 with 6.00 off, one item returns 8.00. Discount
lines need not be in `items`. Without the field exactly the named lines go back,
and the server refuses with `cancellation_refund_exceeds_payment` when that is
more than was paid.

```ts
await api.cancelReceipt({ receipt: original, reason: 'customer_cancelled', items: [{ index: 0, quantity: 1 }], prorateDiscount: true });
```

Sending `payments` yourself? `cancellationRefund(receipt, items).totalCents` is
what the server pays back (`lineCents` per line, vouchers not included).
`proratedDiscountCents(receipt, items)` gives only the share of the discount.

Every business error of `cancelReceipt` carries `KasseneckApiError.code` from
`CANCELLATION_ERROR_CODES` (for example `already_cancelled`,
`quantity_exceeds_remaining`, `own_receipts_only`):

```ts
import { isKasseneckApiError, isCancellationErrorCode } from '@kreiseck/kasseneck-api';

try {
  await api.cancelReceipt({ receipt: original, reason: 'input_error' });
} catch (error) {
  if (!isKasseneckApiError(error) || !isCancellationErrorCode(error.code)) throw error;
  switch (error.code) {
    case 'already_cancelled':          // show the receipt as cancelled, disable the button
    case 'quantity_exceeds_remaining': // reload the remaining quantities (someone was faster)
    case 'own_receipts_only':          // ask a manager
      showHint(error.code);
      break;
    default:
      throw error;
  }
}
```

**Card refunds.** The terminal refund needs the transaction id of the original
card payment: `payments[].providerPaymentId` of the original receipt. The
business itself gets it on both channels (API key on `api.kasseneck.at/v3`,
`registerUserAuth` on `kasse.kasseneck.at/api/v3`), in `getReceipt`,
`listReceipts` (`view: 'full'`) and `getReportV2`; a partner access never does.
`providerData` is the provider's raw data without a promised shape; base logic
on `provider`, `providerPaymentId` and `id`. The refund payment then carries
the id of the refund itself. `cancellation_outcome_unknown` means the
cancellation may have been booked: read the original again, never retry
without a key. With an `idempotencyKey` (required with `refundAs`), send the
same request with the same key again: it returns the same cancellation, never
a second one.

`createCancelReceipt` and cancelling through `createReceipt` are gone in 1.0.

**Refund of a free amount** (since 1.57.0, server of December 2026). When a line
was sold once and only part of its price goes back, name the amount instead of a
quantity:

```ts
const result = await api.cancelReceipt({
  receipt: original,
  reason: 'other',
  items: [{ index: 0, amountCents: 3510 }],  // 35.10 of 50.00, gross
  idempotencyKey: 'refund-4711',             // required with amountCents
});
result.remainingCents;  // [1490]: what can still be refunded per line
```

The amount moves no stock and never exceeds what is still open on the line
(`amount_exceeds_remaining`, the rest per line in `error.details.remainingCents`).
`refundableAmountsCents(receipt)` gives the same numbers before the first call.
One line takes either `quantity` or `amountCents`; different lines may mix them.
Tips, discounts, deposits and receipts with vouchers cannot be refunded by amount
(`amount_not_allowed`). On the original, `cancellations[].items[]` carries the
refunded `amountCents` with `quantity: 0`.

**Cancellation written on paper** (since 1.57.0). A cancellation handwritten during
an outage is recorded like a paper sale, with `manualReceipt` and the paper's own
number: record the sale first, then
`cancelReceipt({ …, manualReceipt: { number, date, time, reason } })`. Always one
at a time, without `numberTo`. The same paper twice is `manual_receipt_duplicate`
(`MANUAL_RECEIPT_ERROR_CODES`).

**Refund as a voucher.** With `refundAs: 'voucher'` the customer gets a new
multi-purpose voucher of the return type (`vouchers.returnType` from
`listVoucherTypes` or the register settings) instead of money, also for a
partial cancellation. It needs an `idempotencyKey` and no `payments`; the
reason must be `customer_cancelled` or `other`. The plain code comes once in
`issuedVouchers`; a repeat with the same key returns the same cancellation
with `replayed: true` and `reprintRequired: true` instead of the code, and the
code then comes from `reprintVoucherLabel`. At the register it takes a user
who may sell vouchers; since the server of December 2026 the business's API
key works too. Without a return type the server answers
`refund_as_voucher_no_type`.

**External vouchers.** Vouchers of another system (merchandise management,
web shop) are sold, redeemed and paid out with `source: 'external'`:
`{ source: 'external', action, type: 'multi_purpose' | 'single_purpose', number,
amountCents }`, a single-purpose voucher with `vatRateBp` (the rate it was sold
with, `0` = sold exempt) and optionally `taxedWith` when redeemed or paid out,
a payout with `reason`. Kasseneck keeps no balance: the business says kind,
rate and amount, its own system books the balance (`receipt.created`). The
account must allow it (`getKasseSettings` `vouchers.externalVouchers`: `off`,
`multi_purpose`, `all`). `checkExternalVoucherNumber` checks the number like
the server (1 to 40 characters `A–Z a–z 0–9 - _ . /` after trimming; an own
voucher code is refused). The receipt shows `Gutschein Nr. <number>`, never a
remaining balance. A value voucher of the old form with a freely typed `code`
(`type: 'value'`) still works but is deprecated (`deprecation` in the answer).

**Vouchers.** A value voucher is only mirrored on a full cancellation (without
`items`); it cannot be split. A discount voucher is already part of the
original's turnover, and **every** cancellation takes it back in proportion to
the cancelled quantity. Example: 3 items at € 10 with a € 6 discount means € 8
was paid per item, so the cancellation receipt shows "−10,00" plus a line
"Gutschein-Ausgleich +2,00". What a cancellation granted is stored on its entry
in `receipt.cancellations[]` as `promoAdjustmentCents` (cents per VAT bucket
of the backend). The register can show it in the dialog; it does not have to
calculate anything.

**Returns (stock module).** If the account runs the stock module, a
cancellation books the goods of article lines back. `returnDisposition` says
where they go: `restock` (back into stock, the server's default),
`defective` (into stock as defective) or `disposed`. It is a default for the
call and can differ per line:

```ts
await api.cancelReceipt({
  receipt: original,
  reason: 'customer_cancelled',
  returnDisposition: 'restock',
  items: [{ index: 0, quantity: 1, returnDisposition: 'defective' }, { index: 1, quantity: 2 }],
});
```

Lines without `articleId` are never booked, whatever you send. A value outside
`RETURN_DISPOSITIONS` (also `null` or an empty string) is rejected before
sending with a `KasseneckValidationError` that names the path
(`items[0].returnDisposition`); the server would answer
`invalid_return_disposition`. The cancellation receipt carries `originalIndex`
and `returnDisposition` on its article lines, the original carries
`returnDisposition` in `cancellations[].items`.

**Printed receipt.** The header of a cancellation receipt names the original,
its date and the reason: "STORNOBELEG / Stornobuchung zu Beleg KASSE1-ID-42 /
vom 11.08.2026, 09:02 Uhr / Grund: Fehleingabe". The date comes from
`cancellationOf.timeStamp` (backend since 2026-09-04); older receipts without
it omit that line.

**Payment receipts (payment on invoices).** A receipt whose positions carry
`kind: 'invoice_payment'` (`isInvoicePaymentItem`) takes money for one or more
invoices (cash or card on site) or pays it back for a credit note; only the
server creates it, and `receipt.invoicePayments` names the invoices in the
order of the positions. It is cancelled only at its invoice in the customer
area: `cancelReceipt` answers `invoice_payment_not_cancellable`, and the till
shows `cancellation.invoice_payment_not_cancellable` (`./pos`). A payment on an
invoice from other software (`external`) is cancelled by that software through
`https://api.kasseneck.at/v3`, not at the register.
`invoicePaymentCancelNotice(receipt)` (`./pos`) gives the register the sentence
to show instead of the cancel button, `null` for any other receipt and for the
cancellation receipt itself. The printed
receipt shows these positions without tax category and without VAT table,
with `inkl. USt` below when the invoice shows VAT.

## Sending a receipt by email

```ts
const confirmation = await api.sendReceiptEmail({
  fullReceiptId: original.fullReceiptId, // or: await api.generateFullReceiptId(receiptId)
  to: 'guest@example.at',
  language: 'de',                        // optional; the backend currently only uses 'de'
});
confirmation.to;   // address as the backend logged it (trimmed, lower case)
confirmation.at;   // time, ISO with Vienna offset, or null
confirmation.via;  // 'own' | 'platform' | 'platform_fallback' | null
```

A success response means the email has gone out. If it lacks `to` or `at`,
the call still succeeds: `to` falls back to the address you sent and `at` is
`null`. Throwing there would invite sending the email a second time.

The email contains a **link to the public receipt page**, not a PDF
attachment: the receipt page uses the same line model as screen and printed
receipt and offers a PDF there. The receipt itself stays untouched (BAO § 131,
RKSV); the backend keeps the sending log next to it.

The cash register comes from the authentication (`cashregister-token` header or
the parameter set by `registerUserAuth`), not from the options. A receipt of
another register therefore gets the same answer as a receipt that does not
exist. The codes are in `RECEIPT_EMAIL_ERROR_CODES` (`isReceiptEmailErrorCode`):
`invalid_address`, `receipt_not_found`, `too_many_requests` (5 emails per
receipt in 24 hours, 30 per register per hour) and `send_failed`.

## Receipt printing: QR code, logo, printers

`view: 'full'` returns the stored receipts plus `page.metadata` (business data for the receipt header, the same as `getReportV2().metadata`). `getReportV2` itself accepts at most 62 days between `start` and `end` (`range_too_long`).

### The QR code fits the paper

The native QR command is given a module size in dots and does not check
whether the symbol plus quiet zone fits the roll. Too wide means, on most
thermal printers, not "cut off" but **no QR code at all**: on a mandatory
receipt the worst possible result. So this package calculates the size instead
of setting it:

```ts
import { qrSizingFor, QR_PRINT_WIDTH_DOTS } from '@kreiseck/kasseneck-api/printing';

const qrSize = qrSizingFor({ payload: receipt.qr, paperWidthDots: QR_PRINT_WIDTH_DOTS.mm58 });
// qrSize.moduleDots: dots per module; null = does not fit even with the exception size
// qrSize.belowMinimum: printed, but below 4 dots per module
```

On the receipt path this happens automatically. `qrModuleSize` is a **cap**, not
a target: the largest size that fits is printed, at most the cap. `auto` (the
default) caps at 6 dots per module, as in the Dart twin and on the Epson path;
`small` caps at 4, `medium` at 6, `large` at 8. All print paths use error
correction level M.

```ts
import { escPosLayoutResult } from '@kreiseck/kasseneck-api/receipt';

const { bytes, qrError, qrFallback } = escPosLayoutResult(layout, {
  qrModuleSize: 'large',     // 'auto' | 'small' | 'medium' | 'large'
  qrMode: 'nativeModel1',    // older printers that only support model 1
  qrMatrix: matrixFor,       // fallback: the QR code as an image instead of none
});
```

The Epson ePOS path (`eposPrintXml` / `eposDirectPrint`) calculates the same
way; `eposPrintXmlResult` returns `{ xml, qrError, qrFallback }`. The default
there is also `auto`.

`qrError` means "receipt without QR code": tell the customer. `qrFallback`
means "printed, but the configured mode does not suit this device": tell the
manager. The image fallback only runs with a `qrMatrix` function that turns
the payload into a finished matrix; the package itself neither encodes QR
codes nor processes images for it.

### The receipt sheet: the same receipt everywhere

Screen, ESC/POS, ePOS and PDF all set the same **sheet**: grid lines, company
logo, QR code and the Kasseneck logo at the end, with sizes as a share of the
sheet width and in lines (one line = two character widths).

```tsx
import { ReceiptSheetView } from '@kreiseck/kasseneck-api/react';

const result = await api.getReceiptWithCompany(receiptId);
const { company, logoScale } = result;
const layout = receiptLayoutFromResult(result);

<ReceiptSheetView
  layout={layout}
  logo={company.logoUrl ? { url: company.logoUrl, size: logoScale } : null}
  brandMark={company.showKreiseckLogo}
  renderQr={(data) => <QrSvg data={data} />}
/>
```

```ts
import { escPosLayoutBytes, logoDimensions, rasterizeLogo } from '@kreiseck/kasseneck-api/receipt';

const logoSize = logoDimensions({ size: 'M', pixelWidth: image.width, pixelHeight: image.height }, 48);
const raster = rasterizeLogo(imageData.data, image.width, image.height, logoSize, 48);
escPosLayoutBytes(layout, { paperSize: 'mm80', logo: { size: 'M', pixelWidth: image.width, pixelHeight: image.height, raster }, brandMark: true });
```

Logo sizes: S 42 % × 5 lines, M 62 % × 8, L 80 % × 12, XL 94 % × 16, always
fitted, never scaled up. Banners (TESTKASSE, STORNOBELEG, …) are framed by
`=` lines, the same on every path. The package rasterises finished RGBA pixels;
loading and decoding the image (PNG, JPEG) stays with your application.

A page that shows a receipt in its own arrangement (the cash-register section
on an A4 invoice) takes the notes from `receiptNotes(receipt, { testCashregister,
testSignature })` (`./receipt`): `{ kind, title, lines }` for test register, test
signature, training, cancellation, recorded handwritten receipt and signature
outage, in this order, with the same words as the printed receipt.

### Getting the bytes to the printer

The package generates ESC/POS bytes and ePOS XML, and it ships three ways to
deliver them: **WebUSB** (`usbConnectPrinter`, `usbPrint` in `…/printing`, for
Chromium-based browsers), **Epson ePOS over HTTP** (`eposDirectPrint` in
`…/receipt`) and **print jobs** for network printers managed by the backend
(`listMyPrinters`, `createPrintJob` in `…/pos`). Bluetooth, serial ports and
raw TCP sockets are up to your application. PDF generation is not part of the
package.

## Register settings, articles and printers (`./pos`)

The calls of the tile register run on the register path and take a transport
from `createTransport` with the same options as `createKasseneckApi`.
Settings come as `{ business, device }` with English keys and values
(`theme: 'night'`, `receiptOutput: 'ask'`, `shortcuts.checkout`), merged with
the defaults `POS_BUSINESS_DEFAULTS` and `POS_DEVICE_DEFAULTS`.

**Send only what changed.** The server merges deeply, so a write carries only
the changed fields. `posSettingsChanges(before, after)` computes them; it sends
`vatRates` and `shortcuts` as whole maps, which is what the server expects:

```ts
import { createTransport, registerUserAuth } from '@kreiseck/kasseneck-api';
import { getPosSettings, setMyPosSettings, posSettingsChanges, isPosError, posFieldErrors } from '@kreiseck/kasseneck-api/pos';

const transport = createTransport({ auth: registerUserAuth({ getIdToken, getSessionId, cashregisterId }), posBaseUrl: '/api/v3' });

const before = await getPosSettings(transport);
const after = { ...before.business, theme: 'night' as const, fontSize: 'L' as const };
try {
  await setMyPosSettings(transport, posSettingsChanges(before.business, after));
} catch (error) {
  if (isPosError(error, 'validation')) showFieldErrors(posFieldErrors(error)); // [{ field: 'business.color', message }]
  else throw error;
}
```

Never send back the whole merged block. A value the server knows and this
version does not (`theme: 'sepia'`) is read and kept as it is;
`unknownPosSettingValues(settings)` names such paths, so the interface can show
them as not editable. Left unchanged, such a value is not sent and stays on the
server; inside a whole block it would be rejected before sending. The same
check rejects unknown keys (also the German keys of 0.x such as `stil`),
values outside a field's list, a `vatRates` map without any rate switched on,
unknown shortcut actions and a key bound twice (`posShortcutConflict`).
Per-device settings go through `setMyRegisterDeviceSettings(transport, deviceId,
changes)`.

Optional settings have no default and come only when stored; read them through
their helper. Among them is what the printer tells about itself:
`printerModel` and `printerSerial` (printable ASCII, up to 64 characters, `''`
resets; `POS_DEVICE_OPTIONAL_TEXTS`) and `printerIdentitySource`
(`PRINTER_IDENTITY_SOURCE`: `'escpos'` from the printer's status query,
`'mdns'` from its announcement in the network). Store them with the printer's
address, both from the same device, so `reportMyPrinterAddress` can recognise
the printer later. The business setting `printerSuggestionOff` stops the
register from suggesting printers it found; `posPrinterSuggestionOff(business)`
is `false` when it is missing.

A state you stored yourself (for example settings cached in `localStorage`)
goes through `sanitizePosSettings` or `mergePosSettings` first: both drop the
German values of 0.x, so an old cache falls back to the defaults instead of
sending a German value.

The rest of `…/pos`: `listMyArticles` and `listMyArticleGroups` for the tiles
(`visible`, `quantityRule: 'piece' | 'decimal'`, `askQuantity`,
`maxQuantity`; for scanner search `number`, `ean` and `internalCode`, passed
through unchanged and `null` when empty; `stockTracked`, `null` when the
response says nothing), `listMyPrinters`, `createPrintJob` and `getPrintJob` for
network printers (poll until `isPrintJobFinished(job)`; an unknown state is
`'unknown'` and ends the polling), `listMyTipRecipients`, `setMyPosLogo`, and
the register's text catalogue (`MESSAGES`, `LABELS`, `messageText`,
`labelText`). Text keys are English (`cancellation.outcome_unknown`,
`split.add_payment`), and so are the placeholders:
`messageText('checkout.locked', { reason })`. The rendered German texts are
the same as in 0.x.

**Printer catalog.** `printerCatalogEntry(model)` finds the approved catalog
entry for a model name as Kasseneck Connect reports it (case, a leading
`EPSON` and the kind of separator do not count; `null` for an unknown model),
and `printerCatalogSettings(entry)` returns what it proposes for the first
setup: `device` (`paperSize`, `codePage`, `cut`, `qrMode`, `drawerEnabled`)
and `paperSizeNeedsCheck`, `true` when the model can be switched to another
paper width and the till should confirm it with a test print. Only entries
approved after a complete device test count; the entries and their test cases
are in `fixtures/printer-catalog.json`.

**Stock at the register.** Three calls on the register path (`/api/v3` only),
permissions checked by the server (`stockView`, `stockCosts`, `stockLocation`
in `REGISTER_PERMS`):

```ts
import { listMyStockLocations, listMyStock, setMyCashregisterStockLocation } from '@kreiseck/kasseneck-api/pos';

const locations = await listMyStockLocations(transport); // { id, name, type, address, licensePlate, active, virtual }
const { stock, values } = await listMyStock(transport, { locationId: 'van-1' });
await setMyCashregisterStockLocation(transport, { stockLocationId: 'van-1' }); // null resets to the default location
```

Quantities are integers in thousandths of the base unit (`1000` is one
piece, `250` is 0.250 kg) and can be negative when more was sold than booked;
the package never rounds, divides or clamps them. `values` (stock value in
cents, average cost in micro-euros, `null` for a quantity of 0) is `null`
without the permission `stockCosts`, never an empty list: show no value then,
not "0,00 €". `address` is `null` when the location has no address part (a
vehicle has none). Articles carry `stockLocationIds` (`null` when the article
names none), registers `stockLocationId` (absent for the default location;
only the result of `setMyCashregisterStockLocation` uses `null` for it), and
`listRegisterUsersForDevice` returns `cashregister.stockLocationId`;
errors such as `location_not_found` and `location_inactive` are in
`POS_ERROR_CODES`. The register's stock words are in the catalogue as
`stock.*` labels (`labelText('stock.where_to')`), and
`RETURN_DISPOSITION_LABELS` gives the label of each return choice
(`labelText(RETURN_DISPOSITION_LABELS.restock)` is "Zurück ins Lager").

**Counting a stocktake at the register.** Five calls on the register path,
permissions `stocktakeCount` (count, void own counts) and `stocktakeClose`
(also void other people's counts; the expected quantity from `review` on).
Creating, reviewing and closing happen in the panel or through the inventory
API, not at the register.

```ts
import { listMyStocktakes, listMyStocktakeItems, recordMyStocktakeCount, voidMyStocktakeCount, parseQuantityMilli, messageText, labelText } from '@kreiseck/kasseneck-api/pos';

const [open] = await listMyStocktakes(transport, { locationId: 'haupt' });
if (!open) showHint(messageText('stocktake.none_open'));
const { items } = await listMyStocktakeItems(transport, { stocktakeId: open!.id, openOnly: true });
const quantity = parseQuantityMilli('0,25', 'kg', article.quantityRule); // 250; null for invalid input
if (quantity === null) showHint(messageText('stocktake.quantity_invalid'));
const key = crypto.randomUUID();                            // keep it for "Erneut senden"
const { count, item } = await recordMyStocktakeCount(transport, {
  idempotencyKey: key, stocktakeId: open!.id, articleId: items[0]!.articleId, quantity: quantity!,
});
await voidMyStocktakeCount(transport, { idempotencyKey: `${key}-void`, stocktakeId: open!.id, countId: count.id, reason: 'Doppelt gezählt' });
```

`parseQuantityMilli(text, unit, rule?)` turns the typed text into thousandths
without floating point: comma or point as decimal separator, at most three
decimals (trailing zeros do not count). A point followed by exactly three
digits after a non-zero whole part (`'1.000'`, `'12.500'`) is `null` for every
unit: in Austrian notation it is a thousands separator, on a keypad a decimal
point, and a factor of 1000 would be booked as a difference; with a comma it
is unambiguous (`'1,000'` is 1000, i.e. one unit). Pieces take whole numbers
without any separator only. Whether an article is counted in pieces comes
from `rule`, the stored quantity rule of the article (`PosArticle.quantityRule`,
`'piece'` or `'decimal'`), without it from the default of the unit
(`quantityRuleForUnit`: `Stk`, `g`, `ml` …, also when the unit is missing);
pass `'piece'` for a serial-number article. Anything else is `null`. Its cases are shared with the Dart twin in
`fixtures/stocktake-quantity-cases.json`. Counting works online only; after
`outcome: 'unknown'` resend the **same** count with the **same** key
(`labelText('stocktake.resend')`), it is counted exactly once. The texts of the
counting screen are in the catalogue as `stocktake.*`
(`messageText('stocktake.counted', { name, quantity })`,
`labelText('stocktake.progress', { counted, total })`); the error codes
(`stocktake_not_open`, `article_not_in_scope`, `count_already_voided` …) are in
`POS_ERROR_CODES`.

**Receiving goods at the register.** Eight calls on the register path, all
with the permission `stockMove` (learning a code also with `articles`); values
only with `stockCosts`, otherwise they are absent. The owner turns a booked
purchase invoice into a delivery in the panel; the register counts against it
(see [Inbound deliveries](#inbound-deliveries) for the rules).

```ts
import { listMyInboundDeliveries, getMyInboundDelivery, recordMyInboundDeliveryCounts, closeMyInboundDelivery, messageText } from '@kreiseck/kasseneck-api/pos';

const { inboundDeliveries } = await listMyInboundDeliveries(transport);   // open and partial first
if (!inboundDeliveries.length) showHint(messageText('delivery.none_open'));
const id = inboundDeliveries[0]!.id;
const { positions, serverMs } = await getMyInboundDelivery(transport, { inboundDeliveryId: id });
// match scans locally (gtin, article codes, learned codes with factor), collect them, send a batch:
const counts = [{ idempotencyKey: crypto.randomUUID(), code: '9001234567896', quantity: 1000 }];   // keep the keys
const { results } = await recordMyInboundDeliveryCounts(transport, { inboundDeliveryId: id, counts });
// results[i].result: 'counted' | 'repeated' | 'not_expected' | 'unknown_code' | 'error' (with error.code, error.message)
await closeMyInboundDelivery(transport, { idempotencyKey: crypto.randomUUID(), inboundDeliveryId: id, type: 'partial' });
```

An error of one count never throws: it stands in its result
(`messageText('delivery.count_failed', { name, reason: error.message })`).
After `outcome: 'unknown'` send the **same** batch with the **same** keys
(`labelText('delivery.resend')`); every count takes effect once. A later
`getMyInboundDelivery` with `changedSince: serverMs` brings only what changed
since. The texts of the receiving screen are in the catalogue as `delivery.*`;
the error codes (`inbound_delivery_closed`, `inbound_delivery_closing`,
`invoice_missing`, `count_already_booked`, `code_taken` …) are in
`POS_ERROR_CODES`, and their sentences come from the server.

**Customers at the register.** Six calls on the register path, only with the
business setting `customers` (`posCustomersEnabled(settings.business)`,
otherwise `customers_disabled`). They work on the same customers as the
customer area: search, create and edit, short dated notes, look up a company by
its VAT id.

```ts
import {
  searchMyCustomers, saveMyCustomer, addMyCustomerNote, lookupMyCustomerVatId,
  receiptCustomerLines, receiptCustomerHint, RECEIPT_CUSTOMER_HINT_MESSAGES, messageText,
} from '@kreiseck/kasseneck-api/pos';

const recent = await searchMyCustomers(transport);                       // last used first
const found = await searchMyCustomers(transport, { query: 'hollerer' }); // name, phone or VAT id, prefixes
const firm = await lookupMyCustomerVatId(transport, { vatId: 'ATU12345675' });
// firm.status: 'valid' | 'invalid' | 'no_answer'; firm.address only if it could be split safely, else firm.addressText
const customer = await saveMyCustomer(transport, {
  idempotencyKey: formKey,                                               // one per opened form, kept on retry
  customer: { type: 'company', name: 'Max Hollerer GmbH', vatId: 'ATU12345675', street: 'Lindengasse', houseNumber: '7', zip: '8010', city: 'Graz' },
});
await addMyCustomerNote(transport, { customerId: customer.id, text: 'Invoice to accounting', idempotencyKey: noteKey });

const print = customer.printOnReceipt;                                   // remembered choice, else company yes, private person no
receiptCustomerLines(customer, { print, amountCents: 42500 });           // the lines the server will print
const hint = receiptCustomerHint({ customer, print, amountCents: 42500 }); // null | 'ask_customer' | 'address_missing' | 'vat_id_missing'
if (hint) show(messageText(RECEIPT_CUSTOMER_HINT_MESSAGES[hint]));       // a hint, never a block
await sellReceipt(transport, { items, payments, customerId: customer.id, printCustomer: print });
```

The server reads the customer, freezes what is printed on the receipt
(`receipt.customer`, later edits never change a receipt) and writes the lines
(`receipt.customerDetails`): a company with address and VAT id, a private
person with the name only, and with the address above 400 € (§ 11 UStG).
`customerId` and `customerDetails` exclude each other. After
`outcome: 'unknown'` save again with the **same** `idempotencyKey`: the customer
or the note exists once. The texts are in the catalogue as `customer.*`.

**Parked carts.** Five calls on the register path: put a sale aside, serve the
next customer, and go on with it later on any device of the same cash register.
Parking a new cart needs the business setting `parkCarts`
(`posParkCartsEnabled(settings.business)`, otherwise `parked_carts_disabled`).

```ts
import {
  listParkedCarts, parkCart, fetchParkedCart, completeParkedCart, discardParkedCart, parkedCartHolder, isPosError,
} from '@kreiseck/kasseneck-api/pos';

// holdKey: random, 16 to 64 characters, made once per device and kept. It tells devices apart.
const { version, carts } = await listParkedCarts(transport, { holdKey });
await listParkedCarts(transport, { holdKey, since: version });            // unchanged: true, if nothing happened
await parkCart(transport, { holdKey, idempotencyKey, cart: { items: [{ name: 'Rosen', quantity: 1, unitPriceCents: 1200, vatRate: 13 }] } });
try {
  const { id, cart, customer } = await fetchParkedCart(transport, { holdKey, cartId: carts[0].id }); // `park` swaps the current cart
  // sell as usual, then:
  await completeParkedCart(transport, { holdKey, cartId: id });           // or discardParkedCart
} catch (e) {
  if (isPosError(e, 'parked_cart_in_use')) ask(parkedCartHolder(e));      // who has it; then again with takeOver: true
}
```

A parked cart is not a receipt: it has no number and no signature. All calls can
be sent again safely; `parkCart` needs the **same** `idempotencyKey` for that.
Discounts, tips and redeemed vouchers are not part of a parked cart.

**Orders from delivery platforms.** Lieferando, Wolt, Uber Eats and foodora in one
list, on the register path. Needs the module (otherwise `module_inactive`).

```ts
import {
  listPlatformOrders, decidePlatformOrder, advancePlatformOrder, claimPlatformOrderSlip,
  platformOrderGroups, platformOrderTimeProposal, platformOrderTimes, getPlatformOrder, isPosError,
} from '@kreiseck/kasseneck-api/pos';

const list = await listPlatformOrders(transport, { since: version });      // about every 10 seconds
if (!list.unchanged) orders = list.orders;                                 // `locations` are always current
const { fresh } = platformOrderGroups(orders, list.locations, Date.now());

const order = fresh[0];
const { kitchenMinutes, deliveryMinutes } = platformOrderTimeProposal(order, list.locations[0]);
const times = platformOrderTimes(order, { kitchenMinutes: kitchenMinutes ?? 30, deliveryMinutes }, Date.now());
try {
  await decidePlatformOrder(transport, { id: order.id, decision: 'accept', idempotencyKey, ...times });
} catch (e) {
  if (isPosError(e, 'platform_order_already_decided')) show(await getPlatformOrder(transport, { id: order.id })); // somebody else was faster
}
```

Buttons follow `nextSteps`, never a fixed list. `toCollectCents: null` means the
platform does not say what is still to be collected; do not show 0. Every writing
call can be sent again with the **same** `idempotencyKey`. Automatic acceptance
works only while a signed-in register keeps asking.

`stockViewOf(perms)` (also exported from the package root) tells whether a
register user may see locations and quantities: a missing `stockView` counts
as granted, only an explicit `false` blocks it, and the other stock
permissions count as denied when missing.

**Stock must never block a sale.** A response the package cannot read
(a `KasseneckValidationError` with `scope: 'response'` from `listMyStock` or
`listMyStockLocations`, for example a missing or fractional quantity) is never
turned into a quantity of `0`. Treat it as "stock temporarily unavailable":
hide the stock figures and keep selling.

`ERROR_RULES` says which text a failed call shows, one rule per kind, the
same in both registers. `ERROR_CODE_RULES` (per `error.code`) and
`ERROR_OUTCOME_RULES` (per outcome) refine it; `findErrorRule(kind, { code,
outcome: messageOutcome(error) })` applies all three in that order. A timeout
or network error on a call with an effect (`CALLS_WITH_EFFECT`) shows
`network.outcome_unknown`, which never suggests a retry. The edge codes
show a plain German sentence instead of the package's technical sentence,
which stays in `error.message` for the log: `route_missing`, `not_found` and
`internal_translation_error` (nothing happened on the server)
`server.connection_disturbed`, which suggests trying again;
`dialect_mismatch`, `response_translation_failed` and `response_unreadable`
(outcome unknown) `server.response_unreadable`, which asks to reopen the
register and check whether the last operation was booked, and never
suggests a retry.

**Card readers (SumUp Solo).** A payment is a process with a reference you
create yourself (`newCardReaderReference`, 8 to 64 characters of
`A-Z a-z 0-9 _ -`), not a single call. Start it, then ask again with the same
reference until `isCardReaderFinal`; a network error while asking never means
"not paid". Amounts are whole cents (100 to 1,000,000). A successful payment
carries `receiptPayment`, a complete payment entry (`method`, `amountCents`,
`provider`, `providerPaymentId`, `providerData`) that goes unchanged into
`payments[]` of `createReceipt`.

If `startCardReaderPayment` or `refundCardReaderPayment` fails with
`server_error` (or without a code) the error says `outcome: 'unknown'`: the
card may have been charged. Ask `getCardReaderPayment` / `getCardReaderRefund`
with the SAME reference and never start again with a new one. On
`card_reader_choice_needed` nothing was started: reload `getCardReaderSetup`,
choose with `cardReaderFor`, and start again with the chosen `readerId`
(`cardReaderChoices(error)` is only a fallback list of `{ readerId, name }`).
`cardReaderMessageKey` names the sentence to show for a status.

```ts
import {
  startCardReaderPayment, getCardReaderPayment, getCardReaderSetup, isCardReaderFinal,
  cardReaderFor, newCardReaderReference, isPosError,
} from '@kreiseck/kasseneck-api/pos';
import { isOutcomeUnknown } from '@kreiseck/kasseneck-api';

const reference = newCardReaderReference(cashregisterId);
async function start(readerId?: string): Promise<void> {
  try {
    await startCardReaderPayment(transport, { deviceId, reference, amountCents: 1090, readerId });
  } catch (error) {
    if (isPosError(error, 'card_reader_choice_needed')) {
      // several readers and none assigned: let the cashier choose, then start again
      const choice = cardReaderFor(await getCardReaderSetup(transport, { deviceId }));
      if (choice.kind !== 'choose') throw error;
      return start(await askWhich(choice.readers));
    }
    // outcome unknown: do not start again, keep asking with the same reference below
    if (!isOutcomeUnknown(error)) throw error;
  }
}
await start();
let payment = await getCardReaderPayment(transport, { deviceId, reference });
while (!isCardReaderFinal(payment.status)) {
  await sleep(2000); // 'unclear' also keeps asking; resolveCardReaderPayment decides it by hand
  payment = await getCardReaderPayment(transport, { deviceId, reference });
}
if (payment.status === 'successful') payments.push(payment.receiptPayment!);
```

## Stored documents (`./stored`)

For clients that read Firestore directly, such as the admin panel. Stored
documents keep the internal German form; `…/stored` turns them into the same
English models the `/v3` wire returns, following the server's own rules
(layout rule set, logo size, `TESTKASSE` banner, the settings merge):

```ts
import { fromStoredReceiptWithCompany, fromStoredPosSettings, invalidStoredPosSettings } from '@kreiseck/kasseneck-api/stored';

// The header version the receipt names (receipt.headerVersionId), plus the account document.
const result = fromStoredReceiptWithCompany(receiptDoc, {
  headerVersion: { id: headerDoc.id, data: headerDoc.data() },
  account: accountDoc.data(),
});
receiptLayoutFromResult(result); // the same layout getReceiptWithCompany returns

const settings = fromStoredPosSettings({ betrieb, geraet }); // stored register settings
invalidStoredPosSettings({ betrieb, geraet });               // paths the server would drop
```

`fromStoredReceipt`, `fromStoredCompany` and `fromStoredArticle` complete the
set. A broken document throws a `KasseneckValidationError`. `fromStoredReceipt`
also takes a receipt that already carries the English 1.0 values (for example
a fixture with `cancellationReason: 'customer_cancelled'`) and leaves them
as they are; the package keeps it that way.

The receipt layout and the print logo have an internal form as well: the
backend under `/api` and the 0.x browser cache use `regelwerk` for `ruleset`,
banner lines with `ton` (`belegart`, `warnung`) for `tone` (`receipt_type`,
`warning`), and a print logo with `stufe`, `pxBreite`, `pxHoehe`, `breite`,
`hoehe`, `zeilen`. `fromStoredLayout` reads either form and keeps the key
order (`null` for anything short of a whole layout: no or empty `lines`, a
line that is not an object, no `paperSize`; `receiptLayoutFromResult` then
rebuilds it), `toStoredLayout` writes the internal one, and
`fromStoredPrintLogo`/`toStoredPrintLogo` do the same for a `PrintLogo`. There is no
reader for stored invoices: the server computes the invoice view, so read it
with `getInvoice` and `listInvoices`.

## Card payments

`…/payments` covers three ways to take card payments from a browser or a Node
process:

- **Stripe payment links** (`createStripeLink`, `stripeCaptureIntent`): remote
  payment by link or QR code, through the backend.
- **Hobex cloud** (`hobexPay`, `hobexRefund`): a terminal registered with
  Hobex, controlled over the network through the backend. Amounts are passed in
  cents; the package converts to euros for Hobex.

`hobexPay`, `hobexRefund` and `stripeCaptureIntent` move money. They are never
retried, neither by the app nor by a retrying `fetch` under the package: on
`isOutcomeUnknown(error)` look the payment up (see
[`outcome: 'unknown'`](#outcome-unknown-never-resend-blindly)).
- **Hobex HPS via Kasseneck Connect**, described below.

### Hobex HPS via Kasseneck Connect

A browser has no raw TCP sockets, so **direct** terminal contact as in the
Flutter package `kasseneck_api` (`HpsClient`) stays out of reach of this
package. **Kasseneck Connect** is a local device agent with a plain HTTP
interface that talks to the terminal on behalf of the register, and that is
the way in:

```ts
import { createHpsConnectClient, createHpsPayments } from '@kreiseck/kasseneck-api/payments';

const client = createHpsConnectClient({ token: pairingToken });
const terminal = createHpsPayments(client, { host: '192.168.1.50', tid: '3600335' });

const payment = await terminal.pay({ amountCents: 1050 });
// payment.outcome: 'approved' | 'declined' | 'unresolved', never guessed.
// payment.transactionId is ALWAYS set, also for 'unresolved'.

// Refund, and void of an earlier payment, work the same way:
await terminal.refund({ amountCents: 1050, originalTransactionId: payment.transactionId });
await terminal.cancel({ transactionId: payment.transactionId, amountCents: 1050 });
```

The outcome is always one of three: `approved`, `declined` (provably nothing
charged) or `unresolved` (outcome unknown; a retry could charge a second time).
What that means and why it is built this way is documented in
`src/payments/hobex-hps/payments.ts`; that documentation is authoritative, not
this README.

Terminals that can only be driven through a vendor's Android SDK cannot be
reached from a browser and are not part of this package.

### Card terminal on the phone: access, terminal ID and code

For a card terminal that runs as an app on the phone, Kasseneck keeps the
terminal app's login, the terminal IDs (TID) of each business and the code the
provider mails when a TID moves to another device. The app gets all three from
here; nobody at the device types e-mail, password or TID. Only on `/v3`, not on
the register path yet. Sign-in is the business's `api_key` alone: the
`cashregister-token` of `apiKeyAuth` is ignored, and an app without a register
can sign in with `inventoryKeyAuth` from `./inventory`. A business gets access
only once Kasseneck has assigned it at least one TID, and never in the test
environment (`kr_test_`).

```ts
// Once per device; keep deviceSecret in the device's secure storage.
const device = await api.registerTerminalDevice({ label: 'Pixel 8 - Livia', platform: 'android', app: 'karteck/1.6.21' });

// On every start and at least once a day.
const access = await api.getTerminalAccess({ ...device, app: 'karteck/1.6.22' });
if (!access.available) {
  // No free TID: show access.terminals (TIDs of the own business) and let the user pick one.
  const taken = await api.claimTerminal({ ...device, terminalId: access.terminals[0]!.terminalId });
}

// The terminal app asks for the code after a TID moved: let Kasseneck read it from the mailbox.
if (access.available && access.autoCode) {
  await api.requestTerminalCode({ ...device, platform: 'android' });
  const code = await api.getTerminalCode(device);   // poll until status 'found'
}
await api.reportTerminalLogin({ ...device, terminalId: '12345678', success: true, newOnDevice: true });
await api.reportTerminalReady(device);
```

- **`registerTerminalDevice({ label, platform, app, requestedBy? })`**:
  `label` 1-60 characters, `platform` `android` or `ios`, `app` 1-40 (app and
  version), `requestedBy` up to 80 (written to the log). Answers
  `{ deviceId, deviceSecret }`; the secret comes only in this answer. At most
  20 devices per business and 10 registrations per day
  (`too_many_terminal_devices`). After a lost answer (`outcome: 'unknown'`) a
  retry registers another device.
- **`getTerminalAccess({ deviceId, deviceSecret, platform?, app?, label? })`**:
  the device keeps its TID; without one it gets a free TID of its business.
  Answers `TerminalAccess` (`available: true`, `username`, `password`,
  `terminalId`, `terminalName`, `accountId`, `autoCode`, `codeFormat { length, labels }`
  for checking a pasted code, `setup { state, since }`, `updatedAt`) or, when no
  TID is free, `{ available: false, reason: 'no_free_terminal', terminals }`
  with `{ terminalId, name, lastUsedBy, lastUsedAt }` of the own business only.
  The optional fields update what the device shows in the log. Repeatable.
- **`claimTerminal({ deviceId, deviceSecret, terminalId, label? })`** moves a
  TID of the own business to this device (the previous device loses it) and
  answers `TerminalAccess`. Unknown and foreign TIDs get the same answer,
  `terminal_not_in_business`.
- **`requestTerminalCode({ deviceId, deviceSecret, platform, requestedBy? })`**
  only when `autoCode` is `true` (otherwise `terminal_code_manual`: the app asks
  the user for the code). An open request younger than 6 minutes stays, so a
  double tap does no harm; at most 6 requests per device and hour
  (`terminal_code_rate_limited`). Answers `{ status }`.
- **`getTerminalCode({ deviceId, deviceSecret })`** answers
  `{ status, code?, source?, validUntil?, setup }`; `status` is `none` (no
  request), `searching`, `found`, `delivered`, `unclear`, `no_code` or
  `expired`. The `code` (case matters, never change it) comes with `found`; on
  Android this answer consumes it, on iOS it stays readable until `validUntil`.
  After a lost answer (`outcome: 'unknown'`) the code may be gone: request a new
  one. Without a request the call still reports the `setup` state.
- **`reportTerminalLogin({ deviceId, deviceSecret, terminalId, success, newOnDevice })`**
  and **`reportTerminalReady({ deviceId, deviceSecret })`** report the login in
  the terminal app (`newOnDevice`: first login of this TID on this device) and
  the finished setup. Both answer nothing.
- **After a timeout:** only `registerTerminalDevice` and `getTerminalCode`
  report `outcome: 'unknown'`. The other five are repeatable: claiming the same
  TID again changes nothing, an open code request younger than 6 minutes stays
  (no new one), and both reports write the same state again.
- **Secrets:** `deviceSecret`, `password` and `code` never appear in an error of
  this package. **Never log them** in the app, and do not keep the password or
  the code longer than the terminal app needs them.
- **Errors** (`KasseneckApiError.code`, `TERMINAL_ERROR_CODES`, the list
  `errorCodes.terminal` of the contract): `terminal_not_enabled` (no TID
  assigned to the business), `terminal_test_environment`,
  `terminal_device_unknown` (id or secret wrong, same answer for both),
  `terminal_device_blocked`, `invalid_terminal_device`,
  `too_many_terminal_devices`, `terminal_not_in_business`,
  `terminal_code_manual`, `terminal_code_rate_limited`, `terminal_not_assigned`
  (call `getTerminalAccess` first), `server_error`, plus the codes of sign-in and
  edge. A later setup state, code status or source arrives unchanged.

## Partner API (`./partner`)

For software vendors who build Kasseneck into their own product: create
businesses, accompany them until the cash register is live, and then sign
receipts on their behalf.

The partner key (`pk_live_…`) belongs on a **server**. It can create
businesses and, with the extra scope `credentials:read`, fetch their secrets.

This subpath talks to the English Partner API **`/v3`**
(`PARTNER_BASE_URL`, `https://api.kasseneck.at/v3`) like the rest of the
package: every field name and every value your code branches on is English,
including every error code (`PARTNER_ERROR_CODES`, and
`PARTNER_REQUEST_ERROR_CODES` for rejected keys and scopes). Texts for humans
(`message`, `note`, `statusText`, `nextSteps`) stay German.
`partner.errorAdvice(code)` always returns a sentence, with a general fallback
for a code this version does not know.

```ts
import { createPartnerApi, isPartnerError } from '@kreiseck/kasseneck-api/partner';

const partner = createPartnerApi({ partnerKey: process.env.KASSENECK_PARTNER_KEY! });

const { customerId } = await partner.createPartnerCustomer({
  appId: 'app_…',
  idempotencyKey: customerNumber, // your own number; protects against duplicates
  business,                       // master data (type Business): legalForm 'sole_proprietor', state 'AT-5', …
  // env: 'test' is allowed even with a LIVE key: that is how you rehearse the
  // whole chain without a second key. Never the other way round.
});

await partner.sendPartnerCustomerFonLink(customerId);
// … wait for the event customer.fon_verified …
await partner.requestCustomerSignature(customerId);
// … wait for signature.ready …
await partner.createCustomerCashregister({ customerId });  // automatic: true is the default
```

The order is strict, and each step complains with its own code if an earlier
one is missing. The order ships as data (`PARTNER_FLOW`), and for every code
there is an action hint:

```ts
try {
  await partner.activateCashregister(customerId, cashregisterId);
} catch (error) {
  if (isPartnerError(error, 'signature_not_ready')) {
    // The signature of THIS register is not ready yet: wait for signature.ready.
    console.error(partner.errorAdvice('signature_not_ready'));
  }
}
```

`reportCustomerContract` reports a contract the business accepted through
the partner (terms of use or data processing agreement, with the text version
and its hash).

The two migration notes below are history from the 0.x line and use the names
of their time (`PARTNER_FEHLER_CODES`, `partnerFehlerRat`, the aliases
`Rechtsform`, `Bundesland`, `KontaktRolle`). For the move to 1.0 see
[Migrating from 0.x](#migrating-from-0x).

### Migrating from 0.27.x

0.28.0 is a breaking change for `./partner` only. The client now calls `/v3`
instead of `/v1`, and `/v3` rejects the German values of `/v1` with
`validation` instead of translating them. Stored data that goes into
`createPartnerCustomer` must use the new values:

| Where | 0.27.x (`/v1`) | 0.28.0 (`/v3`) |
|---|---|---|
| `business.legalForm` | `einzel`, `verein`, `sonstige` | `sole_proprietor`, `association`, `other` (`eu`, `og`, `kg`, `gmbh`, `gmbhcokg`, `ag` unchanged) |
| `business.state` | `burgenland` … `wien` | `AT-1` … `AT-9` (ISO 3166-2) |
| `business.contacts[].roles` | `geschaeftsfuehrung`, `buchhaltung`, `technik`, `kasse` | `management`, `accounting`, `technical`, `pos` |
| `business.taxDetails` | `uid` (type only; the server always wanted `vatId`) | `vatId` |
| `avv.mode` | `direkt`, `vollmacht`, `unterauftrag` | `direct`, `power_of_attorney`, `subprocessor` |
| fee on `createPartnerCustomer` / `requestCustomerSignature` | not read (`entgelt {cents, rhythmus, test}`) | `fee {cents, interval, test}`, `interval`: `monthly`, `yearly`, `once` |
| signature `history[].reason` | `karte_eingetragen`, `fon` | `card_entered`, `finanzonline` |
| delivery `status`, `lastDelivery.status` | `zugestellt`, `offen`, `fehlgeschlagen`, `verworfen` | `delivered`, `pending`, `failed`, `dropped` |
| `deletePartnerWebhook` | returned the `webhookId` | returns `{ webhookId, deleted }` |
| event `customer.terms_accepted` | `kind: 'nutzung'` | `kind: 'terms'` |
| event `source` | `einrichten`, `prozess`, `partner_vollmacht`, `admin_papier`, `papier_upload` | `setup_link`, `process_link`, `partner_power_of_attorney`, `admin_paper`, `paper_upload` |

Field names in this client that were German are English now as well:
`SignaturStand.signatur` is `signature` (plus `signatures[]`), a request's
`art` is `kind`, history `von`/`nach` are `from`/`to`,
`WebhookTestResult.ereignis` is `event`, a delivery's
`letzterVersuchAt`/`naechsterVersuchAt` are `lastAttemptAt`/`nextAttemptAt`,
and `requestCustomerSignature(id, { kind })` replaces `{ art }`. A webhook
now shows `apiVersion` and `lastDelivery { at, status, statusCode }`. The
types `Rechtsform`, `Bundesland` and `KontaktRolle` remain as deprecated
aliases of `LegalForm`, `AustrianState` and `ContactRole`.

**Webhook payloads have a language of their own.** A webhook created through
`/v1` keeps sending German payloads (`apiVersion: 'v1'`), whatever path you
call. Switch it once, there is no way back:

```ts
await partner.updatePartnerWebhook(webhookId, { apiVersion: 'v3' });
```

Webhook signature verification is unchanged.

### Migrating from 0.28.x

0.29.0 is a breaking change for `./partner` only, and only for
`PARTNER_FEHLER_CODES`: three codes that the server still sent in their
German `/v1` spelling under 0.28.0 now come through English, matching every
other value on `/v3`.

| 0.28.x | 0.29.0 |
|---|---|
| `zugang_nicht_erlaubt` | `access_not_allowed` |
| `kennung_fehlt` | `tax_number_missing` |
| `vertrag_offen` | `contracts_pending` |

`partnerFehlerRat()` and `istPartnerFehler()` follow: look up the new,
English key. A build that still checks the old German string will no longer
match, silently, so this is worth a search across your codebase.

Two codes that never reached this package's own error handling
(`kein_partnerbetrieb`, `request_not_found`, both admin-only and outside the
backend's public catalog) are gone from `PARTNER_FEHLER_CODES`. If you were
checking for them, that check was already dead code: the server never sent
them to a partner call.

`PARTNER_FEHLER_CODES` also gained nine codes for `reportCustomerContract`
(`kind_not_allowed`, `mode_not_allowed`, `power_of_attorney_missing`,
`not_found`, `no_version`, `not_required`, `unknown_version`, `text_changed`,
`already_accepted`), each with a `partnerFehlerRat()` sentence. This package
still does not expose that endpoint; the codes are here for completeness (a
catalog page, or code that reads the raw error yourself), not because a call
of this client can produce them.

The signature error type `SignaturAntrag.error.code` /
`CustomerSignature.error.code` is now `SignatureErrorCode`
(`customer_not_found` | `incomplete` | `finanzonline_error` | any other
string), a documented union instead of a bare `string | null`.

### A test event is not a cash register

`sendPartnerWebhookTest(webhookId, 'cashregister.live')` fires exactly the
event your handler is meant to handle; a mere connectivity check proves
nothing about handling the real case. So that nobody takes a test for real, it
carries `test: true` in the envelope:

```ts
const checked = await parseWebhookEvent({ secret, signatureHeader, body });
if (!checked.ok) return reply(400);

if (checked.event.test) return reply(200);   // test event: do nothing else
```

Without that line someone tells their customer the register is ready.

### Credentials are a third party's secrets

`getCustomerCredentials` returns the business's `api_key` and the tokens of its
cash registers. Whoever holds them can sign receipts in its name, and under the
RKSV a receipt cannot be taken back. They therefore do **not** come as
`string`, but in a wrapper that cannot be printed by accident:

```ts
const credentials = await partner.getCustomerCredentials(customerId);

console.log(credentials.apiKey);          // [apiKey «verborgen»], no plain text
JSON.stringify(credentials);              // every secret inside is masked the same way
`${credentials.apiKey}`;                  // same

storeEncrypted(credentials.apiKey.reveal());   // the only way out
```

Store them encrypted only, never log them, never put them in an email or an
error report. Every fetch is recorded and visible to the business.

### Verifying incoming webhooks

This is where integrations fail most often, so it ships ready-made. Four
things must hold: the **raw** body, a time window against replays (300 seconds
by default), a constant-time comparison, and every exception treated as a
rejection.

```ts
import express from 'express';
import { parseWebhookEvent } from '@kreiseck/kasseneck-api/partner';

const app = express();

// express.raw BEFORE any JSON parser: the signature covers the bytes as received.
app.post('/kasseneck-webhook', express.raw({ type: '*/*' }), async (req, res) => {
  const result = await parseWebhookEvent({
    secret: process.env.KASSENECK_WEBHOOK_SECRET!,
    signatureHeader: req.header('X-Kasseneck-Signature'),
    body: req.body,           // Buffer, not req.body after JSON.parse
  });
  if (!result.ok) return res.status(400).send(result.reason);

  // Answer within 10 s, work afterwards. Deliveries can repeat:
  // deduplicate on event.id.
  res.sendStatus(200);
  await handle(result.event);
});
```

## Invoice API (`./invoice`)

For shops, accounting and industry software: issue **invoices** (*Rechnung*,
§ 11 UStG), not receipts, with the `api_key` of an account. An invoice is
**finalised** by the call: it carries its sequential number, cannot be changed
and can only be corrected by a credit note. The key belongs on a **server**.

```ts
import { createInvoiceApi, isInvoiceError } from '@kreiseck/kasseneck-api/invoice';

const invoices = createInvoiceApi({ apiKey: process.env.KASSENECK_API_KEY! });

// 1. Create the customer once; externalId is your own customer number.
let customer;
try {
  customer = await invoices.createCustomer({
    type: 'company', name: 'Café Muster GmbH', country: 'AT',
    street: 'Hauptplatz', houseNumber: '3', zip: '1010', city: 'Wien',
    externalId: 'shop-4711',
  });
} catch (error) {
  if (!isInvoiceError(error, 'customer_exists')) throw error;
  customer = await invoices.getCustomer({ externalId: 'shop-4711' });
}

// 2. Issue. The server sets the invoice date and derives the tax case.
const { invoice, replayed } = await invoices.issueInvoice({
  idempotencyKey: `order-${orderNumber}`,   // same order = same invoice
  customerId: customer.id,
  priceMode: 'net',
  serviceStart: '2026-09-14',
  items: [{ description: 'Consulting', quantity: 2, unit: 'hour', unitPriceCents: 5000, vatRate: 20 }],
});
// invoice.number, invoice.totals.grossCents (12000), invoice.statusUrl

// 3. Fetch the files.
const pdf = await invoices.getInvoicePdf(invoice.id);      // Uint8Array, with Factur-X
const { xml, filename } = await invoices.getInvoiceXml(invoice.id, 'ubl'); // Peppol UBL, filename invoice-<number>.xml

// 4. Correct, only by credit note.
await invoices.createCreditNote({
  idempotencyKey: `discount-${orderNumber}`,
  invoiceId: invoice.id,
  reason: 'price_reduction',
  items: [{ description: 'Discount on consulting', quantity: 1, unitPriceCents: 2000, vatRate: 20 }],
});
```

**Prices and quantities.** Each line takes exactly one of `unitPriceCents`
(whole cents) and `unitPriceMicros` (micro-euros, 10⁻⁶ €, for prices below one
cent), in the invoice's `priceMode` (net or gross). `quantity` allows up to
three decimals, `discountPct` up to two. `taxScheme` is optional: the server
derives the tax case and checks a given value against it.

**Stock.** A line may name its article (`articleId`); if the article is
stock-tracked and the stock module is active, issuing the invoice books it
out, from `stockLocationId` or the default location. The invoice never fails
because of stock. `cancelInvoice` and `createCreditNote` take
`returnDisposition` (`restock`, `defective`, `disposed`), credit-note lines
also per line (`CreditNoteItemInput`); invoice lines reject it. Identifiers
must not contain `/` and must not be `.`, `..` or `__…__` (`validation`).
The package does not check invoice requests before sending; the server does,
and the examples `issue-stock`, `credit-return-disposition` and
`issue-error-stock-id` in `fixtures/invoice-api-examples/` show the shapes.

**Check the setup before the first invoice.** The invoicing module must be
active, the invoice API enabled for the account by Kasseneck, the account live,
and company name, address, VAT ID, bank account and number format must be
filled in. Otherwise `issueInvoice` answers with `invoice_api_not_enabled` or
`invoice_setup_incomplete`:

```ts
const status = await invoices.getInvoiceSetupStatus();
if (!status.ready) console.warn(status.missing.map((m) => m.message).join('\n'));
```

**Language and brand.** An invoice has one number and **one** language (`de`
or `en`, `INVOICE_LANGUAGES`): the one in the request, otherwise the customer's
(`customer.language`), otherwise German. It is frozen when the invoice is
issued; credit notes take over language and brand of their invoice. Public
authorities always get German (`language_not_allowed`). Dates and amounts keep
Austrian formatting in every language.

```ts
const [brand] = await invoices.listBrands();                // [{ id, name, isDefault }]
const { invoice } = await invoices.issueInvoice({
  idempotencyKey: `order-${orderNumber}`,
  customerId: customer.id,
  priceMode: 'net', serviceStart: '2026-09-15',
  language: 'en',                                           // otherwise the customer's language
  brandId: brand.id,                                        // otherwise the default brand
  items: [{ description: 'Consulting', quantity: 2, unitPriceCents: 5000, vatRate: 20 }],
});
// The same invoice as a German translation, NOT a second invoice:
const copy = await invoices.getInvoicePdf(invoice.id, { language: 'de' });
```

The translated copy carries the same number, is marked on every page as a
translation that is not an invoice of its own ("Übersetzung – keine eigene
Rechnung"), and has no embedded e-invoice. The texts of both languages ship as
`INVOICE_TEXTS` and `fixtures/invoice-texts.json`.

**Units are keys, not free text.** `items[].unit` takes a value from
`INVOICE_UNITS` (`piece`, `hour`, `day`, `flat_rate`, `kilogram`,
`square_metre`, …; default `piece`). The printed abbreviation follows the
invoice language (`Stk` or `pcs`), and the e-invoice carries the UN/ECE code
from `INVOICE_UNIT_CODES` (`C62`, `HUR`, …). Free text such as `"Std"` is
a `validation` error on field `items[0].unit`.

**Already paid?** If you take the payment online and invoice afterwards, pass
the payment along: it is recorded in the same transaction as the
finalisation, and the PDF then has no payment box and no giro QR code.

```ts
const { invoice } = await invoices.issueInvoice({
  idempotencyKey: `order-${orderNumber}`,
  customerId: customer.id,
  priceMode: 'net', serviceStart: '2026-09-16',
  items: [{ description: 'Consulting', quantity: 2, unitPriceCents: 5000, vatRate: 20, unit: 'hour' }],
  payment: { method: 'card', reference: payment.id },      // without amountCents: paid in full
});                                                         // invoice.openCents === 0

// If the money arrives later (bank transfer, partial payment):
await invoices.recordInvoicePayment({
  idempotencyKey: `payment-${payment.id}`,                  // required: otherwise a retry books twice
  invoiceId: invoice.id, method: 'transfer', amountCents: 12000, paidAt: '2026-09-20',
});
```

`reference` is stored but **not printed**; card data does not belong on an
invoice anyway.

**Cash sales.** The API treats `method: 'cash'`, and `method: 'card'` with
`onSite: true` (terminal at the point of sale), as a cash sale (*Barumsatz*,
§ 131b (1) no. 3 BAO). A card payment in an online shop is sent without
`onSite`:

```ts
// Terminal at the point of sale: a cash sale.
await invoices.issueInvoice({
  idempotencyKey: `counter-${orderNumber}`,
  customerId: customer.id,
  priceMode: 'gross', serviceStart: '2026-09-16',
  items: [{ description: 'Coffee beans 1 kg', quantity: 1, unitPriceCents: 2490, vatRate: 10, unit: 'piece' }],
  payment: { method: 'card', onSite: true },
});

// Card payment in the online shop: not a cash sale, so no onSite.
await invoices.issueInvoice({
  idempotencyKey: `shop-${orderNumber}`,
  customerId: customer.id,
  priceMode: 'gross', serviceStart: '2026-09-16',
  items: [{ description: 'Coffee beans 1 kg', quantity: 1, unitPriceCents: 2490, vatRate: 10, unit: 'piece' }],
  payment: { method: 'card', reference: payment.id },
});
```

For those cases the response's `notice` list contains `cash_receipt_required`:
a cash sale needs a receipt (§ 132a BAO), from the fiscal cash register where
the business is obliged to use one. The note on the invoice does not replace
it. `transfer` with `onSite` is a field error. Whether a payment counts as a
cash sale is for the business to assess; the flag only tells the API how it
was classified.

**Notices** (`notice`) are always a list, for `issueInvoice`,
`previewInvoice` and `recordInvoicePayment`. An intra-Community supply carries
`recapitulative_statement_due` (recapitulative statement).

**VAT ID check.** An invoice without VAT that relies on the customer's VAT ID
(intra-Community supply, reverse charge) is only issued with a result of the
VAT ID check (FinanzOnline, otherwise VIES) on the day of issue.
`vat_id_invalid` blocks the invoice. `vat_id_check_pending` means there is no
result yet: retry after `retryAfter` seconds with the same `idempotencyKey`,
or send `acceptVatIdRisk: true` to issue anyway, at the issuer's risk. The
invoice then carries `vatIdRisk` (`acceptedOn`), otherwise the frozen proof
`vatIdProof` (`checkedOn`, `source`, `level`, `code`); both are `null` where
nothing was checked.

```ts
try {
  await invoices.issueInvoice(request);
} catch (error) {
  if (!isInvoiceError(error, 'vat_id_check_pending')) throw error;
  const retryAfter = error.details['retryAfter'];           // seconds
  // later: same request and key, or with acceptVatIdRisk: true
}
```

**After a timeout, retry with the same `idempotencyKey`**, never with a new one:
you then get the invoice that was already issued (`replayed: true`). The same
key with different data gives `idempotency_conflict`. Since 1.5.1 every invoice
call with an effect (`issueInvoice`, `cancelInvoice`, `createCreditNote`,
`recordInvoicePayment`, `createCustomer`, `updateCustomer`) reports
`outcome: 'unknown'` after a timeout, a network error, HTTP 5xx or an
unreadable answer (before: `'rejected'`); `previewInvoice` and the reading
calls stay `'rejected'`. See
[`outcome: 'unknown'`](#outcome-unknown-never-resend-blindly).

Validation errors arrive as `validation` with field paths
(`invoiceFieldErrors(error)` → `[{ field: 'items[0].vatRate', message }]`).
The contract itself ships as data (`INVOICE_REQUESTS`) and as a JSON Schema at
`@kreiseck/kasseneck-api/fixtures/invoice-api.schema.json`; the backend
validates against exactly this file.

### Calculating invoice totals in advance

If you charge before the invoice exists, you need the amount the invoice will
show. `previewInvoice` asks the server itself: a dry run that validates like
issuing but finalises nothing and does not use up the `idempotencyKey`. Its
result is authoritative.

```ts
const items = [
  { description: 'Manicure', quantity: 1, unitPriceCents: 1479, vatRate: 20 as const },
  { description: 'Nail polish', quantity: 1, unitPriceCents: 1500, vatRate: 20 as const },
];
const request = { idempotencyKey: `order-${orderNumber}`, customerId: customer.id,
  priceMode: 'gross' as const, serviceStart: '2026-09-16', items };
const { preview, notice } = await invoices.previewInvoice(request);
// preview.totals, preview.taxScheme, preview.taxSchemeReason, then:
await invoices.issueInvoice(request);
```

**Without the server.** `@kreiseck/kasseneck-api/invoice/calc` is the pure
calculation core: no transport, no key, runs in the browser too. It calculates
with integers (BigInt) instead of floating point and rounds exactly once per
VAT rate. Prices are in micro-euros (`unitPriceMicros`), quantities in
thousandths (`quantityMilli`), discount and VAT rate in hundredths of a
percent (`discountBp`, `vatRateBp`):

```ts
import { calculateInvoice, itemFromEuro } from '@kreiseck/kasseneck-api/invoice/calc';

calculateInvoice(
  [{ unitPriceMicros: 14_790_000, quantityMilli: 1000, vatRateBp: 2000 }],
  { priceMode: 'gross' },
);
// { netCents: 1233, vatCents: 246, grossCents: 1479, byRate: [{ rateBp: 2000, … }], lines: […] }

itemFromEuro({ unitPrice: 14.79, quantity: 1, vatRate: 20 });
// { ok: true, position: { unitPriceMicros: 14790000, quantityMilli: 1000, discountBp: 0, vatRateBp: 2000 } }
```

`itemFromEuro(item)` converts a euro line (`unitPrice`, `quantity`,
`vatRate`, `discountPct`) into this form without loss, or names the field and
the reason when that is not possible. Since 23 September 2026 the server
calculates every new invoice with this core. In **gross mode** the gross amount
per rate is the agreed price: net = round(gross × 100 / (100 + rate)),
VAT = gross − net. In **net mode** the VAT per rate is rounded from the net
sum. Rounding is commercial (half a cent rounds away from zero). Totals are
positive for credit notes too; the sign is in the document type
(`docType: 'credit_note'`). Test cases: `fixtures/invoice-calc.json`,
`fixtures/invoice-calc-random.json`, `fixtures/item-from-euro.json`.

**`computeInvoiceTotals` is deprecated.** The older helper in `…/invoice` works on
`unitPriceCents` lines with the previous floating-point formula and does not
run through the core. At half-cent boundaries it can differ from an invoice
issued today by one cent per VAT rate, and by a few cents across several
rates. Example: € 21.35 net at 10 % gives € 23.48 gross with `computeInvoiceTotals`,
but € 23.49 with the core and on the invoice. It stays unchanged for existing
callers; use `calculateInvoice` or `previewInvoice` in new code. Test cases for
the old formula: `fixtures/invoice-totals.json`.

## Inventory API (`./inventory`)

For online shops and other systems that show or mirror the stock of a
Kasseneck account: read articles, locations, stock per location and the stock
ledger, and get every stock change pushed by webhook within seconds, also the
ones made at the register in the shop. Since 1.5.0 also the write side:
create and update articles, book goods receipts, transfers, losses and
condition changes, and reserve stock at checkout (see
[Shop: reserve and invoice](#shop-reserve-and-invoice)); since 1.6.0 variant
groups (sizes, colours, see [Variants](#variants)); since 1.8.0 stocktakes
(see [Stocktake](#stocktake)); since 1.47.0 inbound deliveries, receiving goods
against the expected delivery of a purchase invoice (see
[Inbound deliveries](#inbound-deliveries)). Uses the `api_key` of
the account and belongs on a **server**. Reading needs the module `lager`,
writing additionally the account switch *Lager-API schreiben*, which Kasseneck
turns on (always on in the test environment, `kr_test_…`; otherwise
`inventory_api_not_enabled`). Purchase prices and stock values appear only when
the account has the permission `costs` (otherwise the fields are absent, not
`null`).

**Integers with a fixed scale:** quantities in thousandths of the base unit
(`1000` = 1 piece, `250` = 0.250 kg), money in cents, purchase prices in
micro-euros. `available = onHand − reserved` and may be negative: the register
never refuses a sale. A fractional quantity in a response throws
`KasseneckValidationError` with `scope: 'response'`; it is never read as `0`.

```ts
import express from 'express';
import { createInventoryClient, verifyInventoryWebhookSignature, parseInventoryWebhookEvent } from '@kreiseck/kasseneck-api/inventory';

const inventory = createInventoryClient({ apiKey: process.env.KASSENECK_API_KEY! });

// 1. Read: an article by its EAN, then its stock per location.
const article = await inventory.lookupArticleByCode('9001234567896');
const { stock } = await inventory.getStock(article.id);
// stock[0]: { articleId, locationId, onHand: 12000, reserved: 2000, available: 10000, defective: 0, sequence: 42, updatedAt }

// 2. Initial sync, page by page over nextCursor.
for await (const row of inventory.iterateStock()) {
  await shop.saveStock(row.articleId, row.locationId, row.available, row.sequence);
}

// 3. Subscribe once. The secret is shown only in this response.
const { secret } = await inventory.createWebhook({
  url: 'https://shop.example.com/kasseneck-webhook',
  events: ['stock.changed', 'stock.below_minimum'],
  description: 'Bäckerei Kornblum online shop',
});

// 4. Receive. express.raw BEFORE any JSON parser: the signature covers the bytes as received.
const app = express();
app.post('/kasseneck-webhook', express.raw({ type: '*/*' }), async (req, res) => {
  // await is required: the check is asynchronous, and a forgotten await
  // yields a Promise, which is truthy, so every delivery would pass.
  if (!(await verifyInventoryWebhookSignature(secret, req.header('X-Kasseneck-Signature'), req.body))) {
    return res.sendStatus(400);
  }
  let event;
  try {
    event = parseInventoryWebhookEvent(req.body);   // throws on a malformed envelope
  } catch {
    return res.sendStatus(400);
  }
  res.sendStatus(200);                  // answer within 10 s, work afterwards
  if (!event || event.test) return;     // unknown type of a later version, or a test delivery
  if (event.type === 'stock.changed') {
    // State, not delta: keep it only if sequence is higher than the stored one.
    await shop.saveStockIfNewer(event.data.articleId, event.data.locationId, event.data.available, event.data.sequence);
  }
});
```

- **Signature.** `verifyInventoryWebhookSignature(secret, header, rawBody, { toleranceSec, now })`
  resolves to `true` or `false` and never throws. It is the same procedure as
  for partner webhooks: `X-Kasseneck-Signature: t=<unix seconds>,v1=<hex>`
  with HMAC-SHA256 over `"<t>.<raw body>"`, compared in constant time, and a
  window of 300 seconds in both directions against replays. It is asynchronous
  because it uses WebCrypto: always `await` it, a forgotten `await` leaves a
  Promise, which is truthy, and lets every delivery through. The name differs
  on purpose from `verifyWebhookSignature` in `./partner`, which takes an
  options object and resolves to `{ ok, reason }`. After `rotateWebhookSecret`
  only the new secret is valid; pass both during your own switch-over
  (`secret` may be a list, one match is enough).
- **Parsing.** `parseInventoryWebhookEvent(rawBody)` returns `null` for an
  event type this version does not know (answer 2xx and skip it) and throws
  `KasseneckValidationError` on a body that is no envelope or carries a
  fractional quantity; verify first, then parse inside `try`.
- **Events.** `stock.changed` carries the current state of one article at one
  location (`onHand`, `reserved`, `available`, `defective`, `sequence`,
  `updatedAt`) plus `cause` (`sale`, `invoice`, `goods_receipt`, `transfer`,
  `takeover`, `reservation` …) and `movementId`; changes within 10 seconds are
  combined into one delivery. `stock.below_minimum` fires once when
  `available` (`onHand − reserved`, so a reservation alone can trigger it)
  drops below the minimum stock set for the location (`minStockByLocation` of
  the article); `minStock` in the payload is that threshold. The article's own
  `minStock` is a legacy field and never triggers it, and
  `listStock({ belowMinimum: true })` follows the same rule. In movements,
  `goods_receipt` is a goods receipt; `receipt` only ever means a sales receipt
  (`source.type`).
  `article.created`, `article.updated` and `article.deactivated` carry the
  article as `getArticle` returns it, without purchase prices.
  `reservation.expired`, `reservation.released` and `reservation.redeemed`
  carry the reservation as `getReservation` returns it, with its status after
  the change; `released` and `redeemed` also fire for a partial release or
  redemption (status still `active`). Deduplicate on `event.id`; deliveries
  are retried after 1 min, 5 min, 30 min, 2 h and 12 h.
- **Receipt events.** `receipt.created` fires for every newly signed receipt
  of every kind (sale, cancellation, start, zero, monthly, annual, final),
  `receipt.cancelled` additionally for every cancellation receipt, with
  `cancellationOf` (receipt id of the original, `null` for the deprecated
  cancellation without reference), `cancelledItems` and `refunds`. The receipt
  is the one `listReceipts` returns with `view: 'full'`
  (`RECEIPT_WEBHOOK_EVENTS`, `ReceiptCreatedEventData`,
  `ReceiptCancelledEventData`). The event id is fixed per receipt and event;
  the receipt number runs on per register, so a gap is fetched with
  `listReceipts`. A receipt too large for a delivery comes without `items`,
  with `truncated: true` and a `hint`. Every account may manage webhooks; an
  event needs its module (`receipt.*` the register, the others inventory),
  otherwise `webhook_event_not_available`.
- **Safety net without webhooks.** `listStock({ changedSince })` and
  `listArticles({ updatedSince })` are sorted by `updatedAt` ascending and
  include the boundary, so remembering the last `updatedAt` and asking again
  loses nothing. Lists take `limit` (1–200, default 50) and `cursor`.
- **Test deliveries.** `sendWebhookTest` sends a recognisably invented payload
  with `test: true` in the envelope. At most 20 per account and calendar day in
  Vienna (live and test environment count separately; rejected calls do not
  count); after that `rate_limited` with the wait until midnight in Vienna.
  Deliveries carry `deliveryId` (the header `X-Kasseneck-Delivery`), webhooks
  `consecutiveFailures`, the same names as for partner webhooks.
- **Errors.** `rate_limited` (about 20 requests per second per account, or the
  daily limit of `sendWebhookTest`) carries the wait in
  `inventoryRetryAfterSec(error)`. `inventory_api_not_enabled`,
  `module_inactive`, `article_not_found`, `invalid_cursor`,
  `webhook_not_found`, `webhook_limit` (5 per account),
  `invalid_webhook_url`, `event_not_subscribed` and `webhook_inactive` are
  decided on the code with `isInventoryError(error, code)`.

### Writing: articles and bookings

Every write takes an `idempotencyKey` (1 to 120 characters). The same request
with the same key takes effect exactly once; repeating it returns the stored
answer of the first call, the same key with different content gives
`idempotency_conflict`. After a timeout or a network error, repeat with the
**same** key, never with a new one. Since 1.5.1 every write, reservation and
webhook call reports `outcome: 'unknown'` in that case (also after HTTP 5xx or
an unreadable answer; before: `'rejected'`), so `isOutcomeUnknown(error)` is
the signal to resend writes and reservations with the same key;
`previewGoodsReceipt`, `previewStockLoss` and the reading calls stay `'rejected'`. The webhook
calls (`createWebhook`, `updateWebhook`, `deleteWebhook`,
`rotateWebhookSecret`, `sendWebhookTest`) have no key: after `'unknown'` look
the state up first (`listWebhooks`, `listWebhookDeliveries`) instead of
resending, or you get a second webhook, a second new secret or a used-up test
delivery. The client refuses to send a write without
a valid key, and checks before sending only what is certainly wrong without the
network (required ids, integer quantities, amounts and prices, the range of
`expiresInMinutes`); everything else the server decides and reports with its
code.

```ts
import { createInventoryClient, isInventoryError, inventoryFieldErrors } from '@kreiseck/kasseneck-api/inventory';

const inventory = createInventoryClient({ apiKey: process.env.KASSENECK_API_KEY! });

// A foreign article with its EAN; without ean the server assigns an own code.
const roll = await inventory.createArticle({
  idempotencyKey: 'shop-article-1001',
  name: 'Kaisersemmel',
  ean: '9001234567896',
  unitPriceCents: 65,
  vatRate: 10,
  stockTracked: true,
  minStockByLocation: { haupt: 20000 },   // thousandths: warn below 20 pieces
  externalIds: { shop: '1001' },          // lookupArticleByCode({ externalSystem: 'shop', externalId: '1001' })
});

// Goods receipt: 60 pieces at 0.38 EUR each, plus freight spread by value.
const receipt = await inventory.receiveGoods({
  idempotencyKey: 'shop-goods-receipt-118',
  items: [{ articleId: roll.id, quantity: 60000, unitPriceMicros: 380000 }],
  landedCosts: [{ type: 'freight', amountCents: 450 }],
  reference: 'LS-2026-118',
});
// receipt: { operationId, movementIds, lotIds, warnings: [] }

try {
  await inventory.recordStockLoss({ idempotencyKey: 'shop-loss-7', reason: 'breakage', items: [{ articleId: roll.id, quantity: 2000 }] });
} catch (error) {
  if (isInventoryError(error, 'exceeds_stock')) { /* transfers and condition changes never overdraw; losses only with allowNegativeStock */ }
  else if (isInventoryError(error, 'validation')) console.log(inventoryFieldErrors(error));
  else throw error;
}
```

- **Articles.** `updateArticle({ idempotencyKey, articleId, …fields })` changes
  only the fields it names; `null` clears an optional one. `externalIds` and
  `metadata` are replaced as a whole, `minStockByLocation` is merged per
  location (`{ haupt: null }` removes just that one). `stockKind` is fixed after
  the first movement (`stock_kind_locked`). `deactivateArticle` frees the code
  and the external ids. `code_taken` and `external_id_taken` carry `field` and
  the `articleId` that holds the code in `error.details`. `minStock` is a
  legacy field without effect; use `minStockByLocation`.
- **Bookings.** `receiveGoods`, `transferStock`, `recordStockLoss` (`reason`
  from `STOCK_LOSS_REASONS`; `other` needs `note`, `withdrawal` needs
  `withdrawalType`; recipient, preview and tax: [Writing off
  stock](#writing-off-stock)), `changeStockCondition` (`sellable` ↔
  `defective`) and `reverseStockMovement({ operationId, reason })` answer with a
  `StockOperation`. `warnings[]` are notices from `INVENTORY_WARNING_CODES`,
  never errors: the booking took effect. Prices may be sent without the
  permission `costs`; values come back only in `previewGoodsReceipt`, which is
  `receiveGoods` with `dryRun: true` (books nothing, needs no key; a `null`
  key counts as none and is not sent). `receiveGoods` itself refuses
  `dryRun: true` before sending (`KasseneckValidationError`, `scope:
  'request'`): a preview is not a booking, call `previewGoodsReceipt`.

### Shop: reserve and invoice

Hold the goods while the customer pays, turn the reservation into a sale with
the invoice, and let the server release what was never paid:

```ts
import { createInventoryClient, inventoryShortfalls, isInventoryError, parseInventoryWebhookEvent } from '@kreiseck/kasseneck-api/inventory';
import { createInvoiceApi } from '@kreiseck/kasseneck-api/invoice';

const inventory = createInventoryClient({ apiKey: process.env.KASSENECK_API_KEY! });
const invoices = createInvoiceApi({ apiKey: process.env.KASSENECK_API_KEY! });

// 1. Checkout: reserve everything or nothing, measured against `available`.
async function checkout(order: Order) {
  try {
    return await inventory.createReservation({
      idempotencyKey: `checkout-${order.id}`,   // the same key on every retry of this checkout
      reference: `Bestellung ${order.number}`,
      expiresInMinutes: 30,
      items: [{ articleId: 'kaisersemmel', quantity: 6000 }],   // 6 pieces, at the default location
    });
  } catch (error) {
    if (!isInventoryError(error, 'insufficient_available')) throw error;
    // Nothing was reserved. Tell the customer what is short:
    // [{ articleId, locationId, requested: 6000, available: 2000 }]
    return showShortage(inventoryShortfalls(error));
  }
}

// 2. Paid: issue the invoice; the position redeems the reservation.
async function paid(order: Order, reservationId: string) {
  const { invoice, notice } = await invoices.issueInvoice({
    idempotencyKey: `invoice-${order.id}`,
    priceMode: 'gross',
    serviceStart: '2026-10-06',
    orderReference: `Bestellung ${order.number}`,
    items: [{
      description: 'Kaisersemmel', quantity: 6, unitPriceCents: 65, vatRate: 10,
      articleId: 'kaisersemmel', reservationId,
    }],
    payment: { method: 'online' },
  });
  // Expired before the invoice: no error, the invoice sells without it.
  if (notice?.some((n) => n.code === 'reservation_expired')) log('sold without reservation', invoice.number);
}

// 3. Abandoned cart: give the goods back at once instead of waiting for expiry.
async function abandoned(order: Order, reservationId: string) {
  await inventory.releaseReservation({ idempotencyKey: `release-${order.id}`, reservationId });
}

// 4. Webhooks (subscribe to reservation.* with createWebhook, verify as above).
function onDelivery(rawBody: Buffer) {
  const event = parseInventoryWebhookEvent(rawBody);
  if (event && !event.test && event.type === 'reservation.expired') {
    return shop.cancelUnpaidOrder(event.data.reference);   // the stock is available again
  }
}
```

- **Redeeming.** A position with `reservationId` needs `articleId`. The server
  checks it when the invoice is issued: `reservation_not_found` (unknown or
  another account), `reservation_not_active` (already redeemed or released),
  `reservation_mismatch` (no open quantity of this article at the invoice's
  stock location, `stockLocationId` or the default location); nothing is issued
  then. An expired reservation is no error but the notice `reservation_expired`
  (with `reservationId`). The reservation is redeemed when the invoice is
  booked into stock: selling less than reserved releases the rest, selling
  more gives the warning `reservation_exceeded`. Credit notes take no
  `reservationId`.
- **Expiry.** Without `expiresInMinutes` the account's default applies (7 days);
  5 to 43,200 minutes are allowed. `extendReservation` sets a new expiry from
  now, only for an active reservation that is not yet due
  (`reservation_not_active`). `releaseReservation` without `items` releases
  everything, with `items` per position (without `quantity` the whole rest);
  the status becomes `released` only when nothing is open.
- **Events.** `reservation.expired`, `reservation.released` and
  `reservation.redeemed` carry the reservation with its status afterwards.
  `listReservations({ status: 'active' })` or `({ reference })` is the safety
  net without webhooks; the stock ledger shows reservations as movements of
  type `reservation` with `quantityDelta: 0` and the change in `reservedDelta`.

### Variants

A variant is an ordinary article with `variantGroupId` and
`variantAttributes`: its own id, code, stock and tile at the register; it is
read, booked, reserved and invoiced like any other article. The variant group
holds what the variants share (name, attributes with their values, defaults
for new variants) and guarantees that each combination exists only once. The
writes take an `idempotencyKey` and the account switch *Lager-API schreiben*,
like every other write.

```ts
import { createInventoryClient, isInventoryError, parseInventoryWebhookEvent } from '@kreiseck/kasseneck-api/inventory';

const inventory = createInventoryClient({ apiKey: process.env.KASSENECK_API_KEY! });

// 1. Create the group with every combination (3 sizes × 2 colours = 6 variants).
const apron = await inventory.createVariantGroup({
  idempotencyKey: 'shop-group-3001',
  name: 'Schürze',
  attributes: [
    { key: 'size', label: 'Größe', values: ['S', 'M', 'L'] },
    { key: 'colour', label: 'Farbe', values: ['rot', 'blau'] },
  ],
  defaults: { unitPriceCents: 2490, vatRate: 20, stockTracked: true },
  createMatrix: true,
});
// apron.variants: [{ articleId, variantAttributes: { colour: 'rot', size: 'S' } }, …]

// 2. The answer carries ids only. Read the articles of the group (names
//    "Schürze S rot" …, own codes) and map them to the shop's products.
for await (const article of inventory.iterateArticles({ variantGroupId: apron.id })) {
  await shop.linkVariant(article.variantAttributes!, article.id, article.internalCode);
}

// 3. A new size later: add the value, then the variants you want.
await inventory.updateVariantGroup({
  idempotencyKey: 'shop-group-3001-xl',
  variantGroupId: apron.id,
  addAttributeValues: { size: ['S', 'M', 'L', 'XL'] },   // known values are skipped
});
try {
  await inventory.addVariant({
    idempotencyKey: 'shop-variant-3001-xl-rot',
    variantGroupId: apron.id,
    variantAttributes: { size: 'XL', colour: 'rot' },
    ean: '9001234567834',                                  // optional: a foreign article with this code
  });
} catch (error) {
  if (!isInventoryError(error, 'variant_already_exists')) throw error;
  // Exists already (error.details.articleId): link that one instead.
}

// 4. Webhooks: keep the group state with the latest updatedAt.
function onDelivery(rawBody: Buffer) {
  const event = parseInventoryWebhookEvent(rawBody);
  if (event && !event.test && (event.type === 'variant_group.created' || event.type === 'variant_group.updated')) {
    return shop.saveGroupIfNewer(event.data.id, event.data, event.data.updatedAt);
  }
}
```

- **Limits.** At most 3 attributes per group (keys `^[a-z0-9_]{1,32}$`,
  `__…__` is reserved), at most 30 values per attribute (1 to 30 characters,
  unique ignoring case), at most 100 combinations with `createMatrix` and at
  most 100 entries in `variants[]` per request, at most 250 active variants
  per group (`variant_limit`). The client does not check these before sending
  (the server may raise them); they are exported as
  `VARIANT_ATTRIBUTES_MAX`, `VARIANT_VALUES_MAX`, `VARIANT_MATRIX_MAX` and
  `VARIANT_GROUP_ACTIVE_MAX`. A request that would need more writes than fit
  into one operation (about 187 external ids with 100 variants) is refused as
  a whole with `too_many_positions` and `field` (`variants`, `createMatrix`,
  or `externalIds` for `addVariant`); nothing is written. Send fewer variants
  and add the rest with `addVariant`.
- **Order.** `attributes` keeps the order of the group: it decides the default
  name "<group> <value1> <value2>" and the matrix (the first attribute runs
  outermost). `variantAttributes` on articles, in `variants[]` and in webhooks
  comes with its keys **sorted by code point**, not in attribute order; compare
  by key, never by position. Values are stored trimmed and in Unicode NFC; a
  variant's value must match a listed value exactly (case and spaces are not
  adjusted), otherwise `invalid_variant_attributes` names the `field`.
- **Variants are articles.** `addVariant` answers with the article as
  `createArticle` does. Each variant takes the fields of `createArticle`;
  fields it does not name are filled from the group defaults **at creation
  only**: changing the group name or defaults later changes no existing
  variant (use `updateArticle`). `createArticle` and `updateArticle` refuse
  `variantGroupId` and `variantAttributes`; a variant is never moved to another
  group, and an existing article never becomes a variant.
- **Deactivating.** `deactivateArticle` on one variant of an active group
  takes it out of the group's `variants[]` and frees its combination for a new
  variant.
  `updateVariantGroup({ active: false })` deactivates the group and every
  variant (codes and external ids become free), stands alone and is final; a
  deactivated group answers every other change and `addVariant` with
  `variant_group_inactive`. The answer comes when all variants are
  deactivated; after `outcome: 'unknown'` simply repeat it, also with a new
  key, it completes an interrupted run.
- **After `unknown`.** As with every write: resend with the **same**
  `idempotencyKey`. A new key would create the group a second time (the
  combination check is per group). `variant_already_exists` on `addVariant`
  carries `articleId` of the existing variant.
- **Events.** `variant_group.created` and `variant_group.updated` carry the
  group as `getVariantGroup` returns it (with `variants[]`, without articles).
  `updated` fires only on a visible change; creating a variant also sends
  `article.created`, deactivating the group one `variant_group.updated` and
  one `article.deactivated` per variant. Deliveries can overtake each other:
  keep a group state only if its `updatedAt` is later than the stored one.
  Without webhooks, `listVariantGroups({ updatedSince })` and
  `listArticles({ variantGroupId, updatedSince })` are sorted by `updatedAt`
  ascending and include the boundary.

### Stocktake

A stocktake counts the stock of one location: create it (scope, key date or
perpetual, blind by default), count (several counts of the same article are
added up, a wrong one is voided with a reason), review (only now the expected
quantity and the difference appear), recount single items, close (books one
movement `stocktake` per item and stores the stocktake record as PDF) or
cancel. The same flow runs in the panel and, for counting, at the register
(`./pos`, below). All writes, counting included, take an `idempotencyKey`
and the account switch *Lager-API schreiben*; values (`…Cents`, `…Micros`)
and the PDF with values need `costs`.

Example: Bäckerei Kornblum has 40 Kornspitz at the location `haupt`. At
10:00:00 the register sells 3, the stock movement is booked a few seconds
late at 10:00:03. At 10:00:02 Livia Lindmayr counts 37 on the shelf.

```ts
import { createInventoryClient, inventoryBusyStocktakeId, isInventoryError } from '@kreiseck/kasseneck-api/inventory';
import { parseQuantityMilli } from '@kreiseck/kasseneck-api/pos';

const inventory = createInventoryClient({ apiKey: process.env.KASSENECK_API_KEY! });

// 1. One open stocktake per location; reuse it if there is one.
let stocktakeId: string;
try {
  const created = await inventory.createStocktake({
    idempotencyKey: 'shop-stocktake-haupt-2026-12',
    locationId: 'haupt',
    scope: { type: 'groups', groupIds: ['gebaeck'] },
    type: 'key_date',
    keyDate: '2026-12-31',            // blind: true is the default
  });
  stocktakeId = created.id;           // status: 'counting'
} catch (error) {
  const busy = inventoryBusyStocktakeId(error);
  if (!busy) throw error;
  stocktakeId = busy;
}

// 2. Count. Quantities in thousandths: "37" pieces -> 37000, "0,25" kg -> 250.
const kornspitz = await inventory.lookupArticleByCode('9001234567896');
const { item } = await inventory.recordStocktakeCount({
  idempotencyKey: 'shelf-a-kornspitz-1',   // after outcome 'unknown': resend with the SAME key
  stocktakeId,
  articleId: kornspitz.id,
  quantity: parseQuantityMilli('37', kornspitz.unit)!,
});
// item.quantity: 37000 (sum of the round), no expectedQuantity while counting

// 3. Review: computed in the background, poll until complete.
await inventory.reviewStocktake({ idempotencyKey: 'review-1', stocktakeId });
let stocktake = await inventory.getStocktake(stocktakeId);
while (!stocktake.review?.complete) {
  await new Promise((r) => setTimeout(r, 2000));
  stocktake = await inventory.getStocktake(stocktakeId);
}
for await (const it of inventory.iterateStocktakeItems({ stocktakeId })) {
  // Kornspitz: expectedQuantity 37000, differenceQuantity 0 (the sale at
  // 10:00:00 was booked after the count, but it happened before it)
  if (it.needsCheck) console.log(it.articleId, it.checkReasons);
}

// 4. Close (books in parts in the background), then fetch the record.
const { warnings } = await inventory.closeStocktake({ idempotencyKey: 'close-1', stocktakeId });
// … poll getStocktake until status === 'closed' …
const pdf = await inventory.getStocktakePdf(stocktakeId);
if (pdf.kind === 'pdf') await save('stocktake.pdf', pdf.pdf);
else await download(pdf.download.url, pdf.download.sha256);   // over 9 MiB: signed link, 15 minutes
```

- **Reference time.** The expected quantity of an item is the stock at the
  time of its last count (server time; the device clock never counts), taken
  from the stock ledger, including sales that happened before the count but
  were booked after it (within 3 days). In the example the expected quantity
  is 37, the difference 0, and closing changes nothing. Had the 3 Kornspitz
  been sold at 10:00:05, after the count, the expected quantity would be 40
  and the difference −3: closing books −3 on today's stock (37 after the
  sale), which leaves 34. Each piece is deducted exactly once.
- **Blind.** Before `review` no response carries an expected quantity, a
  difference or `needsCheck`; the fields are absent, not `null`. With
  `blind: false` the items carry `bookStockNow` while counting: today's book
  stock, never the expected quantity at the reference time.
- **Counting.** `quantity` in thousandths, `0` means counted empty. Pieces
  and serial-number articles take whole pieces only, serial-number articles
  exactly one serial number per piece (`serial_required`,
  `serial_already_counted`). Scope `all` adds a tracked article that was not
  listed (`addedLater`); scopes `groups` and `articles` answer
  `article_not_in_scope`. While counting or recounting, `voidStocktakeCount`
  with a reason takes a count back; the item is summed up again.
- **Recount.** In `review`, `recountStocktake({ items, reason })` starts a new
  round for the named items (old counts stay, but no longer count); count
  them, then call `reviewStocktake` again. `closeStocktake` refuses with
  `stocktake_recount_open` while recounts are open.
- **Closing.** Only from `review` (`stocktake_not_in_review`) and only once the
  review has finished computing: while `review.complete` is `false`,
  `closeStocktake` and `recountStocktake` answer `stocktake_review_running`
  (poll `getStocktake` and try again). Uncounted items
  are not booked and appear as "not counted" in the record; with
  `uncountedAsZero: true` they are booked as 0. The answer usually has
  `status: 'closing'` with `closing.parts` and `closing.bookedParts`; calling
  `closeStocktake` again while it is closing resumes it. After `closed`, the
  head carries `totals`, `warnings` (`uncounted_items`, `not_booked`,
  `defect_capped`), `seal` (the state of the stock ledger seal), `checksum`
  and `pdf`; `closeStocktake` itself may warn `recount_uncounted`. Each
  booking reaches webhooks as `stock.changed` with `cause: 'stocktake'`;
  there is no `stocktake.*` event.
- **Lists.** `listStocktakes()` without `updatedSince` returns the most
  recently changed first (an open stocktake is not necessarily on top; filter
  with `status`). With `updatedSince` it is sorted by `updatedAt` ascending
  and includes the boundary, like `listArticles`: remember the largest
  `updatedAt` and ask again. `listStocktakeItems({ stocktakeId, openOnly })`
  and `listStocktakeCounts({ stocktakeId, articleId })` page with `cursor`;
  the `iterate…` variants follow `nextCursor` in the same order.
- **The record.** `getStocktakePdf` exists only after closing
  (`stocktake_not_closed`, also for a cancelled stocktake). With `costs` it is
  the version with values, otherwise the one with quantities only. Up to
  9 MiB the file comes in the answer (`kind: 'pdf'`), above that as a signed
  link for 15 minutes (`kind: 'download'`, with `sizeBytes` and `sha256`; check
  the downloaded file against `sha256`).
- **Limits.** At most `STOCKTAKE_ITEMS_MAX` (5000) items per stocktake
  (`too_many_positions`; count larger stocks in several stocktakes one after
  another), `STOCKTAKE_RECOUNT_ITEMS_MAX` (200) items per recount and
  `STOCKTAKE_COUNTS_PER_ITEM_MAX` (200) counts per item and round
  (`too_many_counts`). The server checks them, not the client.

### Inbound deliveries

An inbound delivery is the goods a purchase invoice announces: its lines are
the positions with the expected quantity. Goods are counted against it (by
scan, article or position, from several devices at once), and closing books
what was counted as a goods receipt of the stock ledger. The owner creates a
delivery from a booked purchase invoice or by hand in the panel; linking an
invoice later, resolving deviations and cancelling happen there too. The
inventory API and the register (`./pos`, above) read, count, void, close and
learn codes.

Example: Bäckerei Kornblum receives the flour order. Livia Lindmayr scans one
carton (a learned code with factor 12000: one scan counts 12 pieces) and
counts 24 Kornspitz by hand.

```ts
import { createInventoryClient } from '@kreiseck/kasseneck-api/inventory';

const inventory = createInventoryClient({ apiKey: process.env.KASSENECK_API_KEY! });

// 1. Open deliveries, then everything for matching scans in one call.
const { inboundDeliveries } = await inventory.listInboundDeliveries({ status: 'open' });
const id = inboundDeliveries[0]!.id;
let detail = await inventory.getInboundDelivery(id);   // inboundDelivery, positions (with article and codes), unknownCodes, serverMs

// 2. Count in batches of up to 50, one key per count.
const { results } = await inventory.recordInboundDeliveryCounts({
  inboundDeliveryId: id,
  counts: [
    { idempotencyKey: 'scan-1', code: 'MK-KARTON-12', quantity: 1000 },   // one carton scan: 12000 in the base unit
    { idempotencyKey: 'scan-2', articleId: 'kornspitz', quantity: 24000, batch: 'CH-8', expiresOn: '2027-01-15' },
  ],
  operatorName: 'Livia Lindmayr',
});
for (const r of results) if (r.result === 'error') console.log(r.idempotencyKey, r.error!.code);

// 3. A second device catches up with only what changed.
detail = await inventory.getInboundDelivery(id, { changedSince: detail.serverMs });

// 4. Close: 'partial' books what is counted, 'complete' also records the rest as missing.
const { inboundDelivery, warnings } = await inventory.closeInboundDelivery({ idempotencyKey: 'close-1', inboundDeliveryId: id, type: 'complete' });
if (warnings.some((w) => w.code === 'booking_failed')) {
  // a part was refused and stays open; inboundDelivery.status is 'partial'
}
```

- **Counting.** Each count names exactly one of `positionId`, `articleId` or
  `code` (up to 100 characters). `quantity` is in thousandths of the counted
  unit: for a learned code its `factor` applies, so `quantity: 1000` on a
  carton code with factor 12000 counts 12 pieces. Goods that match no
  expected line land in a position `x_<articleId>` (`origin: 'not_expected'`,
  result `not_expected`); a closing never books them, the owner resolves them
  in the panel. A code without an article is kept as `unknown_code`
  and listed in `unknownCodes` until a code is learned for it. A batch is one
  call, but every count has its own result: `invalid_quantity`,
  `invalid_expiry`, `article_not_found`, `position_not_found`,
  `serial_articles_not_supported` and `idempotency_conflict` stand in
  `results[i].error` and never throw. Only what concerns the whole batch
  throws (`inbound_delivery_closed`, `inbound_delivery_closing`,
  `too_many_counts`, `validation`). After `outcome: 'unknown'` send the same
  batch with the same keys; each count takes effect once (`repeated`).
- **Closing.** `partial` books what is counted and keeps the delivery open;
  `complete` books and records what is missing per position
  (`closings[].missing`), after that nothing can be counted. Without an invoice
  only `partial` (`invoice_missing`). Each part is booked as one goods receipt
  (`operationIds`). A part the stock ledger refuses is not booked: `warnings`
  carries `booking_failed` with the position and the reason code, those
  quantities stay open, and a `complete` ends as `partial`. While a closing
  runs, the head carries `closing` (no `completedAt` yet), counting and voiding
  answer `inbound_delivery_closing`, and calling `closeInboundDelivery` again
  resumes it.
- **Without invoice.** `startInboundDelivery` starts an empty delivery (goods
  arrive, the invoice later). Every count becomes goods not expected, so
  nothing is booked until the owner links the invoice in the panel.
- **Voiding and codes.** `voidInboundDeliveryCount` takes back an unbooked
  count with a reason of 1 to 200 characters (`count_already_booked`,
  `count_already_voided`). `learnArticleCode` assigns a code to an article with
  a `factor` (4 to 40 printable characters, a GTIN with a correct check digit,
  at most 20 learned codes per article: `invalid_code`, `too_many_codes`;
  never over an existing code: `code_taken`). With `inboundDeliveryId` the
  unbooked counts of that code in the delivery move to the article, and the
  answer carries the positions this touched.
- **Values.** `goodsValueCents`, `landedCosts`, `lineValueCents`,
  `bookedValueCents` and `closings[].operations` appear only with `costs`;
  without, they are absent, not `null`.
- **Rights.** Reading works with any key; everything that writes, counting and
  learning codes included, needs the account switch *Lager-API schreiben*.
  `operatorName` (1 to 60 characters) names the person at the device; the
  server records it as stated, it does not vouch for it.
- **Lists.** `listInboundDeliveries` (filter `status`, `locationId`) and
  `listInboundDeliveryCounts({ inboundDeliveryId, positionId })` (newest first,
  voided ones included) page with `cursor`; `iterateInboundDeliveries` and
  `iterateInboundDeliveryCounts` follow `nextCursor`.

### Writing off stock

Since 1.52.0 a loss carries who received the goods and who booked it, and
Kasseneck computes the VAT of a withdrawal and the gift limit itself (backend
spec 2026-12-11-ware-ausbuchen-design). Reasons are `STOCK_LOSS_REASONS`:
`breakage`, `shrinkage`, `theft`, `expired`, `withdrawal` (with
`withdrawalType`: `private`, `staff`, `gift`, `sample`), `disposal`, `other`
and, new, `internal_use` (used in the business). A connected app books,
shows the preview and shares the monthly report; it never sends a value of
its own.

Example: Bäckerei Kornblum gives its regular customer Mirela Weinzierl two
Kipferl; Livia Lindmayr books it from the shop's own app.

```ts
import { createInventoryClient, inventoryStockExcesses, isInventoryError } from '@kreiseck/kasseneck-api/inventory';
import type { StockLossPreviewRequest } from '@kreiseck/kasseneck-api/inventory';

const inventory = createInventoryClient({ apiKey: process.env.KASSENECK_API_KEY! });

const loss: StockLossPreviewRequest = {
  reason: 'withdrawal',
  withdrawalType: 'gift',
  items: [{ articleId: 'kipferl', quantity: 2000 }],
  recipient: { kind: 'customer', customerId: 'k1' },
  performedBy: { externalSystem: 'shop', externalId: 'm-3', name: 'Livia Lindmayr' },
};

// 1. Preview: computes like the booking, writes nothing, needs no key.
const { preview, giftLimit, warnings } = await inventory.previewStockLoss(loss);
// preview[0]: { taxable, reasonWithoutTax, vatRateBp, … values only with the right costs }
// giftLimit: { exceeded, retroMonths, … } for a gift with a recipient, else null

// 2. Book with a key of your own; resend the same key after an unknown outcome.
try {
  await inventory.recordStockLoss({ idempotencyKey: 'shop-gift-41', ...loss });
} catch (error) {
  if (!isInventoryError(error, 'exceeds_stock')) throw error;
  console.log(inventoryStockExcesses(error));   // [{ articleId, locationId, requestedQuantity, availableQuantity }]
  // book anyway on purpose: allowNegativeStock: true (warning exceeded_stock with missingQuantity)
}

// 3. The month: losses with their tax, and the report as data, PDF or CSV.
const { losses } = await inventory.listStockLosses({ from: '2026-10-01T00:00:00+02:00', to: '2026-10-31T23:59:59+01:00' });
const report = await inventory.getStockLossReport({ month: '2026-10' });
const csv = await inventory.downloadStockLossReport({ month: '2026-10', format: 'csv' });
// csv: { format, bytes, fileName: 'stock-losses-2026-10.csv', contentType }; the bytes start with a BOM
```

- **Recipient.** `recipient.kind` is `owner`, `staff`, `customer` or `other`
  (`STOCK_LOSS_RECIPIENT_KINDS`), with `registerUserId` (staff),
  `customerId` (customer, other), or `externalSystem` together with
  `externalId` (a person in your own system), and an optional `name`. Only a
  withdrawal takes a recipient (`recipient_not_allowed`), and the kind has to
  fit the withdrawal (`recipient_kind_mismatch`, `recipient_id_required`). The
  same id is the same person: the gift limit and the staff list count per id.
  A gift or staff withdrawal without a recipient is still booked, with the
  warning `recipient_missing`; such a gift is always taxable.
- **Performed by.** `performedBy` names the person in your system
  (`externalSystem`, `externalId` required, `name`, `registerUserId`). The
  server records it as stated and does not vouch for it; it appears on the
  movement and in the report.
- **Too little stock.** Without `allowNegativeStock` a loss never overdraws
  (`exceeds_stock`; `inventoryStockExcesses(error)` gives the quantities per
  line). With `allowNegativeStock: true` (state `sellable` only) the server
  books the rest as missing: warning `exceeded_stock` with `missingQuantity`,
  and the movement carries `exceededStock` and `missingQuantity`.
- **Preview.** `previewStockLoss` is `recordStockLoss` with `dryRun: true`:
  the same checks and arithmetic, nothing written, the key optional and not
  used up, a timeout stays `'rejected'`. A line short of stock is computed as
  if `allowNegativeStock` were set (`exceedsStock: true`). `recordStockLoss`
  refuses `dryRun: true` before sending.
- **Values.** `valueCents`, `withdrawalValueCents`, `withdrawalValueSource`,
  `taxBaseCents`, `taxCents` and the gift limit amounts come only with the
  right `costs`; without, they are absent, not `null`. Kasseneck sets the
  withdrawal value (purchase price, else the stock value with the flag "price
  missing"); the API takes none.
- **Losses of a period.** `listStockLosses({ from, to })` (both required, at
  most `STOCK_LOSS_PERIOD_MAX_DAYS` days; filter `reason`, `withdrawalType`,
  `recipientKey`) returns `StockLoss`: the movement plus `recipientKey`,
  `taxable`, `reasonWithoutTax`, `vatRateBp`, `taxMonth`, `reversed` and, with
  `costs`, `taxBaseCents` and `taxCents`. A withdrawal booked before the tax
  calculation started has `null` there: not computed, never 0.
  `iterateStockLosses` follows `nextCursor`. `listStockMovements` carries the
  same `reason`, `withdrawalType`, `note`, `recipient`, `performedBy`,
  `exceededStock` and `missingQuantity` on every movement.
- **Monthly report.** Only with `costs`. `getStockLossReport({ month })` returns
  `StockLossReport`: VAT return lines by box (`vatReturn`), the item list,
  gifts per recipient against the yearly gift limit, staff against the
  allowance, the stock value by reason with the stocktake balance, tax lines
  booked for the month after its end (`laterChanges`: correct the VAT return),
  `notices` from `STOCK_LOSS_REPORT_NOTICES` and a `checksum`. A running month
  is `provisional`. `downloadStockLossReport({ month, format: 'pdf' | 'csv' })`
  gives the file with name and content type, bytes unchanged. The server
  computes the whole month at once (up to 120 s): both calls have their own
  timeout, `timeoutMs`, by default `STOCK_LOSS_REPORT_TIMEOUT_MS` (130 s); the
  client's `timeoutMs` does not apply.
- **Reversal.** A loss is reversed as a whole operation with
  `reverseStockMovement`; book the correct part again. Tax lines are never
  overwritten: a reversal or a later retaxation appears as a new line, in the
  month it concerns, and under `laterChanges` once that month is over.

## Migrating from 0.x

1.0 is one breaking step: the wire, the exported names and the contract files
all become English at once. The full list is in the
[CHANGELOG](https://github.com/kreiseck-at/kasseneck-api/blob/main/CHANGELOG.md#100);
the fixture renames are machine-readable in `fixtures/renames-1.0.json`. The
short version:

- **Wire.** Only `/v3`: `api.kasseneck.at/v3` and `kasse.kasseneck.at/api/v3`.
  A `baseUrl` ending in `/v1` or `/api` throws. `baseUrl` now covers public
  calls only; whoever passed it to pairing, sign-in or register calls (the
  browser register used `/api`) switches to `posBaseUrl: '/api/v3'`.
- **Payments.** `payments[]` is mandatory; `paymentMethod`,
  `createCancelReceipt` and cancelling through `createReceipt` are gone.
  `receiptDueCents` needs `tipRecipient` for a tip without recipients.
- **Outcome.** Check `isOutcomeUnknown(error)` before any retry of a sale or
  cancellation.
- **Names.** German export names are English (`KASSE_BASE_URL` is
  `POS_BASE_URL`, `mergeKasseSettings` is `mergePosSettings`,
  `rechnungRechnen` is `calculateInvoice`, …), and so are field names, values
  and error codes. There are no aliases.
- **Subpaths.** `./kasse` is `./pos`, `./rechnung` is `./invoice`,
  `./rechnung/rechnen` is `./invoice/calc`; `./stored` is new.
- **Texts.** Catalogue keys and placeholders are English
  (`storno.ergebnis_unklar` is `cancellation.outcome_unknown`, `{betrag}` is
  `{amount}`); every rendered text is byte for byte the same.

0.x stays on `/v1` and gets fixes only, published under the npm dist-tag `legacy`
(`npm install @kreiseck/kasseneck-api@legacy`).

## Development

```bash
npm test              # test suite in three time zones (Vienna, UTC, Kiritimati)
npm run build         # ESM and CJS build into dist/, including a check of the exports
npm run check:consumer # packs the tarball and compiles two consumers (CJS/ESM)
npm run check:erreichbar # asks the public address: is there a function behind every call?
```

The three time zones are not overkill: time bugs happen to be correct on a
machine in Vienna.

### `check:erreichbar`: the only check that talks to `api.kasseneck.at`

The test suite and `check:consumer` run against mocks or against the tarball;
neither ever makes a call. If a call lacks its hosting rewrite, the published
address returns the HTML fallback page instead of the function, and no mock
sees that.

The check needs **no credentials**. A call without authentication answers,
when there is a function behind it, with an error envelope (`status` field)
and the header `Kasseneck-Api-Version: v3`. That is the proof: the call was
accepted and authentication was checked. An HTML page, a 404 or a missing
marker proves that there is no `/v3` function. That is why the script looks
for the envelope and the marker, not for success. Each call is asked at the
address the transport really picks for it: public calls at
`api.kasseneck.at/v3`, register-only calls at `kasse.kasseneck.at/api/v3`.

It is deliberately outside `npm test` because it needs the network. Without a
network it says so and exits with 0. CI runs the local part on every push;
the network part runs daily. A call that deliberately has no function would be
listed with a reason in `scripts/erreichbarkeit-ausnahmen.json`; since 1.0 that
list is empty. If an exception becomes reachable, the check fails; otherwise
the list would never shrink.

## Contract files for the twin packages

This package is the source for the Dart package `kasseneck_api` and for
validators in the backend. Files in `fixtures/` ship in the tarball and state
in machine form what both sides agreed on, among them:

| File | Contents | Generated by |
|---|---|---|
| `pos-settings-defaults.json` | field names and defaults of the register settings as sent on `/api/v3` (`business`, `device`), derived from the backend contract in `fixtures/v3/` | `npm run fixtures:kasse` |
| `stored/pos-settings-defaults.json` | the same defaults in the stored (internal, German) form (`betrieb`, `geraet`) | `npm run fixtures:kasse` |
| `surface.json` | base URLs (`baseUrls.public`, `baseUrls.pos`), the calls per path (`calls`, and the backend's `routes`), the calls with an effect whose outcome is `unknown` after a timeout, network error, 5xx or unreadable answer (`unknownOutcomeCalls`, sorted), settings value lists (`enums`, keyed by field), other register lists (`pos`), register error codes, permission keys, shortcut actions, partner, invoice and inventory lists | `npm run fixtures:oberflaeche` |
| `hobex-hps-codes.json` | measured HPS result codes, their meaning and whether they settle an outcome (the contract behind `isConclusive`) | `npm run fixtures:hobex-hps-codes` |
| `pos-texts.json` | the register's message catalogue | `npm run fixtures:texte` |
| `invoice-texts.json` | invoice texts in both languages | `npm run fixtures:rechnungstexte` |
| `invoice-api.schema.json` | JSON Schema of the invoice API | `npm run fixtures:rechnung` |
| `pos-message-cases.json` | error cases and the message each one must show in both registers | by hand |
| `receipt-due-generated.json` | 1206 amounts due computed by the backend's own code, the reference for `receiptDueCents` | `node scripts/v3-zahlbetrag-generieren.mjs` |
| `receipt-due-errors.json` | input the amount due cannot be computed from, with the `reason` of the `ReceiptDueError` each one throws | by hand |
| `zero-receipt-period-cases.json` | the lines under the title of a monthly or annual receipt for a given timestamp | by hand |
| `stocktake-quantity-cases.json` | typed quantities and the thousandths `parseQuantityMilli` makes of them (or `null`), per unit | by hand |
| `v3/` | the backend's `/v3` contract (vocabulary, response cases, stored cases, amounts due), copied byte for byte | `node scripts/v3-vertrag-holen.mjs` |
| `renames-1.0.json` | everything in these files that changed from 0.x to 1.0: paths (`files`), text catalogue keys (`texts`), placeholders, structural keys (`structure`), machine values (`values`), shape changes (`shapes`); rendered texts are unchanged | `npm run fixtures:umbenennung` |

They are generated and never edited by hand. CI regenerates the register
settings and `surface.json` and fails if they differ from the committed
files; the test suite checks the others against the code.

`surface.json`, `hobex-hps-codes.json`, `pos-texts.json`,
`invoice-texts.json` and `invoice-api.schema.json` carry the package version.
**After every `npm version`, regenerate them and commit them along**,
otherwise the tests fail (`test/versionen.test.ts`).

### And the other direction

The contract in `fixtures/` is checked **over there**: the Dart repository
pulls it and holds its lists against it. A gap would therefore only show up in
the next twin run in the other repository, on another day. Against that there
are two hand-maintained snapshots of the Dart side under `test/fixtures/`,
each with a `_quelle` field:

| File | Checks |
|---|---|
| `dart-enums.json` | receipt type, VAT rate, payment method, card provider, voucher, Stripe mode |
| `dart-partner.json` | environments, error codes (API and portal), webhook events, fields of the webhook envelope including the `test` flag, business fields, retry plan |

They make `npm test` fail as soon as a value arrives in only one of the two
languages.

## Glossary

German terms used in this package, in its identifiers and on the linked pages:

| German | English |
|---|---|
| Beleg | receipt |
| Startbeleg | start receipt |
| Nullbeleg | zero receipt |
| Monatsbeleg | monthly receipt |
| Jahresbeleg | annual receipt |
| Schlussbeleg | final receipt |
| Storno | cancellation |
| Signaturerstellungseinheit | signature creation unit |
| DEP (Datenerfassungsprotokoll) | data capture log (DEP) |
| Kassennachschau | cash register audit |
| Belegerteilungspflicht | obligation to issue receipts |
| Registrierkasse | fiscal cash register |
| Umsatzzähler | turnover counter |
| Außerbetriebnahme | decommissioning |
| Ausfall der Signatureinheit | signature unit failure |
| Rechnung | invoice |
| USt | VAT |
| FinanzOnline | name of the online portal of the Austrian tax administration |
| BMF | name of the Austrian Federal Ministry of Finance |

## License

Apache-2.0, see `LICENSE` and `NOTICE`.

---

**Kasseneck** is a product of
[Kreiseck Software Solutions](https://kreiseck.com) from Salzburg, Austria:
apps, point-of-sale systems and automation. Questions about the interface,
custom integrations or a partnership:
[kasseneck.at/kontakt](https://kasseneck.at/kontakt).
