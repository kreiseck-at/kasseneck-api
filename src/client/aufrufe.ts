/**
 * Die Namen der Backend-Functions, die dieses Paket aufruft — als Daten, nicht
 * als Zeichenketten im Code verstreut. Zwei Gruende:
 *
 * 1. Der Vertrag (`fixtures/surface.json`) gibt die Liste aus, damit die
 *    Zwillinge pruefen koennen, ob sie denselben Aufruf kennen.
 * 2. Die paketinternen Module nehmen [InternerTransport] statt
 *    [KasseneckTransport] entgegen; ein Tippfehler im Aufrufnamen ist damit ein
 *    Compilerfehler statt eines 404 beim Kunden.
 *
 * **Die oeffentliche Schnittstelle bleibt offen.** `KasseneckTransport` nimmt
 * weiterhin jeden `string`: wer einen Aufruf braucht, den dieses Paket nicht
 * umhuellt, muss ihn weiterhin absetzen koennen.
 */
import type { FileOrData, FileOrDataCallOptions, PdfOrData, TransportBodyFields, TransportCallOptions } from './transport.js';

export const ALL_CALLS = [
  'activateCashregister',
  'cancelInvoice',
  'cancelReceipt',
  'createCreditNote',
  'createCustomer',
  'createCustomerCashregister',
  'createDepExport',
  'createDepHandoverLink',
  'createPartnerCustomer',
  'checkPartnerCustomerEmail',
  'createPartnerWebhook',
  'createPaymentLinkStripe',
  'createPrintJob',
  'createReceipt',
  'deletePartnerWebhook',
  'downloadDailyReport',
  'downloadReport',
  'endRegisterSession',
  'financeWebService',
  'generateFullReceiptId',
  'getCashregisterReport',
  'getCustomer',
  'getCustomerCredentials',
  'getCustomerSignatureStatus',
  'getDepExport',
  'getDepExportFile',
  'getFirstReceiptDate',
  'getInvoice',
  'getInvoicePdf',
  'getInvoiceSetupStatus',
  'getInvoiceXml',
  'getKasseSettings',
  'getPartnerCustomer',
  'getPartnerInfo',
  'getPrintJob',
  'getReceipt',
  'getReportV2',
  'hobexPayApi',
  'hobexRefundApi',
  'issueInvoice',
  'listCustomerCashregisters',
  'listInvoices',
  'listBrands',
  'listMyArticleGroups',
  'listMyArticles',
  'listMyCashregisters',
  'listMyPrinters',
  'listMyReceipts',
  'listMyStock',
  'listMyStockLocations',
  'listMyTipRecipients',
  'listPartnerCustomers',
  'listPartnerWebhookDeliveries',
  'listPartnerWebhooks',
  'listReceipts',
  'listRegisterUsersForDevice',
  'listRegisterSessionsForDevice',
  'pairRegisterDevice',
  'recordInvoicePayment',
  'registerPinLogin',
  'registerUserLogin',
  'renewRegisterSession',
  'reportCustomerContract',
  'requestCustomerSignature',
  'revokeDepHandoverLink',
  'searchCustomers',
  'sendPartnerCustomerFonLink',
  'sendPartnerWebhookTest',
  'sendReceiptEmail',
  'setMyCashregisterStockLocation',
  'setMyKasseLogo',
  'setMyKasseSettings',
  'setMyRegisterDeviceSettings',
  'stripeCaptureIntent',
  'unpairRegisterDevice',
  'rotatePartnerWebhookSecret',
  'updateCustomer',
  'updatePartnerWebhook',
  // Lager-API (Stufe 5a, ./inventory)
  'getArticle',
  'listArticles',
  'lookupArticleByCode',
  'listLocations',
  'getStock',
  'listStock',
  'listStockMovements',
  'createWebhook',
  'updateWebhook',
  'deleteWebhook',
  'listWebhooks',
  'sendWebhookTest',
  'rotateWebhookSecret',
  'listWebhookDeliveries',
  // Lager-API schreiben und Reservierung (Stufe 5b, ./inventory)
  'createArticle',
  'updateArticle',
  'deactivateArticle',
  'receiveGoods',
  'transferStock',
  'recordStockLoss',
  'changeStockCondition',
  'reverseStockMovement',
  'createReservation',
  'extendReservation',
  'releaseReservation',
  'getReservation',
  'listReservations',
  // Lager-API Varianten (Stufe 5c, ./inventory)
  'createVariantGroup',
  'updateVariantGroup',
  'getVariantGroup',
  'listVariantGroups',
  'addVariant',
  // Lager-API Inventur (Lager-Kern Stufe 3, ./inventory)
  'createStocktake',
  'listStocktakes',
  'getStocktake',
  'listStocktakeItems',
  'recordStocktakeCount',
  'voidStocktakeCount',
  'listStocktakeCounts',
  'reviewStocktake',
  'recountStocktake',
  'closeStocktake',
  'cancelStocktake',
  'getStocktakePdf',
  // Lieferungen: Wareneingang gegen erwartete Lieferung (Lager-API, ./inventory)
  'listInboundDeliveries',
  'getInboundDelivery',
  'listInboundDeliveryCounts',
  'startInboundDelivery',
  'recordInboundDeliveryCounts',
  'voidInboundDeliveryCount',
  'closeInboundDelivery',
  'learnArticleCode',
  // Ware ausbuchen lesen: Abgaenge und Monatsbericht (Lager-API, ./inventory, seit 1.52.0)
  'listStockLosses',
  'getStockLossReport',
  // Signaturkarte bestellen und Bestellung lesen
  'orderSignatureCard',
  'getSignatureCardOrder',
  // Inventur zaehlen an der Kasse (Lager-Kern Stufe 3, ./pos)
  'listMyStocktakes',
  'listMyStocktakeItems',
  'listMyStocktakeCounts',
  'recordMyStocktakeCount',
  'voidMyStocktakeCount',
  // Lieferungen zaehlen an der Kasse (./pos)
  'listMyInboundDeliveries',
  'getMyInboundDelivery',
  'listMyInboundDeliveryCounts',
  'startMyInboundDelivery',
  'recordMyInboundDeliveryCounts',
  'voidMyInboundDeliveryCount',
  'closeMyInboundDelivery',
  'learnMyArticleCode',
  // Gutschein pruefen und Etikett nachdrucken (./pos; seit 1.55.0 auch mit API-Schluessel unter /v3)
  'checkVoucher',
  'reprintVoucherLabel',
  // Schicht, Kassenstand und Lade-Protokoll an der Kasse (./pos)
  'getMyDrawerState',
  'openMyShift',
  'recordMyCashMovement',
  'logMyDrawerOpenings',
  'getMyShiftReport',
  'closeMyShift',
  'recordMyShiftCount',
  // Ausgaben eines Belegs (Drucke, Teilen) melden: nur ueber den Kassenweg.
  'logReceiptOutputs',
  // Kasseninfo fuer die Pruefung (Kassennachschau, Stufe 2b, ./pos): nur ueber den Kassenweg.
  'getRegisterInspectionInfo',
  // Connect-Bestand (./pos): welche Connect-Version an welchem Kassengeraet laeuft; nur ueber den Kassenweg.
  'reportConnectState',
  // Leergut-Codes (Pfand, ./pos): Codes lernen und lesen; nur ueber den Kassenweg.
  'learnMyLeergutCode',
  'listMyLeergutCodes',
  // „Mein Trinkgeld“ (./pos): Stand der angemeldeten Person; nur ueber den Kassenweg.
  'getMyTipBalance',
  // Neue Adresse des Kartenterminals still melden (./register, Ausweis des Geraets); nur ueber den Kassenweg.
  'reportMyTerminalAddress',
  // Laufende Fassung der Kasse still melden (./register, Ausweis des Geraets); nur ueber den Kassenweg.
  'reportMyRegisterClient',
  // Verbindungsprotokoll der Kasse (./register, Kassen-Sitzung); nur ueber den Kassenweg.
  'reportRegisterConnectionLog',
  // Neue Adresse des Netzwerk-Druckers still melden (./register, Ausweis des Geraets); nur ueber den Kassenweg.
  'reportMyPrinterAddress',
  // Kunden an der Kasse (./pos): suchen, speichern, Notizen, UID nachschlagen; nur ueber den Kassenweg.
  'searchMyCustomers',
  'saveMyCustomer',
  'listMyCustomerNotes',
  'addMyCustomerNote',
  'deleteMyCustomerNote',
  'lookupMyCustomerVatId',
  // Warenkorb parken (./pos): nur ueber den Kassenweg.
  'listParkedCarts',
  'parkCart',
  'fetchParkedCart',
  'completeParkedCart',
  'discardParkedCart',
  // Bestellungen der Lieferplattformen (./pos, die Zahl fuer die abgemeldete Kasse in ./register): nur ueber den Kassenweg.
  'listPlatformOrders',
  'getPlatformOrder',
  'decidePlatformOrder',
  'advancePlatformOrder',
  'claimPlatformOrderSlip',
  'countPlatformOrdersForDevice',
  // Kartenterminal am Handy: Geraet, Zugang, TID und Code (nur /v3).
  'registerTerminalDevice',
  'getTerminalAccess',
  'claimTerminal',
  'requestTerminalCode',
  'getTerminalCode',
  'reportTerminalLogin',
  'reportTerminalReady',
  // Feste TID je Geraet loesen (nur dem Namen nach bekannt, keine eigene Methode).
  'unfixTerminal',
  // Pfandarten des Betriebs lesen, nur unter /v3.
  'listDepositTypes',
  // Gutschein-Sorten des Betriebs lesen, nur unter /v3 (seit 1.55.0).
  'listVoucherTypes',
  // EWP-Meldung (Einwegpfand) lesen und Zusatzmengen setzen, nur unter /v3.
  'getEwpReport',
  'setEwpExtraQuantities',
  // SumUp Solo (Kartenleser): nur ueber den Kassenweg, in der Reihenfolge von `endpoints.register`.
  'getCardReaderSetup',
  'startCardAccountConnection',
  'disconnectCardAccount',
  'pairCardReader',
  'renameCardReader',
  'removeCardReader',
  'setDeviceCardReader',
  'startCardReaderPayment',
  'getCardReaderPayment',
  'cancelCardReaderPayment',
  'resolveCardReaderPayment',
  'refundCardReaderPayment',
  'getCardReaderRefund',
  'getCardSdkToken',
] as const;

export type ApiCall = typeof ALL_CALLS[number];

/**
 * Die oeffentlichen Endpunkte unter `/v3` (`https://api.kasseneck.at/v3/<name>`),
 * mit ihrem **aeusseren** Namen und in der Reihenfolge des Backend-Vertrags
 * (`fixtures/v3/v3-vokabular.json`, `endpoints.public`, umbenannt nach
 * `names`). Ein Test haelt beide Listen deckungsgleich.
 */
export const PUBLIC_CALLS = [
  'createReceipt',
  'getReceipt',
  'cancelReceipt',
  'sendReceiptEmail',
  'generateFullReceiptId',
  'downloadReceipt',
  'getFirstReceiptDate',
  'getReportV2',
  'downloadReport',
  'downloadDailyReport',
  'getCashregisterReport',
  'createPaymentLinkStripe',
  'stripeCaptureIntent',
  'hobexPayApi',
  'hobexRefundApi',
  'hobexGetStatus',
  'financeWebService',
  'listMyTipRecipients',
  'getPartnerInfo',
  'createPartnerCustomer',
  'checkPartnerCustomerEmail',
  'listPartnerCustomers',
  'getPartnerCustomer',
  'sendPartnerCustomerFonLink',
  'createPartnerWebhook',
  'updatePartnerWebhook',
  'deletePartnerWebhook',
  'listPartnerWebhooks',
  'sendPartnerWebhookTest',
  'rotatePartnerWebhookSecret',
  'listPartnerWebhookDeliveries',
  'requestCustomerSignature',
  'getCustomerSignatureStatus',
  'createCustomerCashregister',
  'activateCashregister',
  'listCustomerCashregisters',
  'getCustomerCredentials',
  'reportCustomerContract',
  'getPartnerBilling',
  'getPartnerBillingMonth',
  'createCustomer',
  'getCustomer',
  'updateCustomer',
  'searchCustomers',
  'issueInvoice',
  'cancelInvoice',
  'createCreditNote',
  'getInvoice',
  'listInvoices',
  'getInvoicePdf',
  'getInvoiceXml',
  'getInvoiceSetupStatus',
  'listBrands',
  'recordInvoicePayment',
  // Rechnungskorb und SEPA-Mandate (Backend keck#557): nur die Namen, damit
  // die Liste dem Vertrag folgt; umhuellt sind sie in diesem Paket noch nicht
  // (der offene Transport nimmt jeden Namen).
  'createInvoiceItem',
  'updateInvoiceItem',
  'withdrawInvoiceItem',
  'getInvoiceItem',
  'listInvoiceItems',
  'setCustomerMandate',
  'revokeCustomerMandate',
  // Lager-API lesen und Konto-Webhooks (Backend Stufe 5a), umhuellt in `./inventory`.
  'getArticle',
  'listArticles',
  'lookupArticleByCode',
  'listLocations',
  'getStock',
  'listStock',
  'listStockMovements',
  'createWebhook',
  'updateWebhook',
  'deleteWebhook',
  'listWebhooks',
  'sendWebhookTest',
  'rotateWebhookSecret',
  'listWebhookDeliveries',
  // Lager-API schreiben und Reservierung (Backend Stufe 5b), umhuellt in `./inventory`.
  'createArticle',
  'updateArticle',
  'deactivateArticle',
  'receiveGoods',
  'transferStock',
  'recordStockLoss',
  'changeStockCondition',
  'reverseStockMovement',
  'createReservation',
  'extendReservation',
  'releaseReservation',
  'getReservation',
  'listReservations',
  // Lager-API Varianten (Backend Stufe 5c), umhuellt in `./inventory`.
  'createVariantGroup',
  'updateVariantGroup',
  'getVariantGroup',
  'listVariantGroups',
  'addVariant',
  // Lager-API Inventur (Lager-Kern Stufe 3), umhuellt in `./inventory`.
  'createStocktake',
  'listStocktakes',
  'getStocktake',
  'listStocktakeItems',
  'recordStocktakeCount',
  'voidStocktakeCount',
  'listStocktakeCounts',
  'reviewStocktake',
  'recountStocktake',
  'closeStocktake',
  'cancelStocktake',
  'getStocktakePdf',
  'listInboundDeliveries',
  'getInboundDelivery',
  'listInboundDeliveryCounts',
  'startInboundDelivery',
  'recordInboundDeliveryCounts',
  'voidInboundDeliveryCount',
  'closeInboundDelivery',
  'learnArticleCode',
  'orderSignatureCard',
  'getSignatureCardOrder',
  // Belege einer Kasse auflisten, nur unter /v3 (Nachfolger von getReportV2 fuer Listen).
  'listReceipts',
  // DEP-Export fuer die Kassennachschau (Kassen-Token), nur unter /v3.
  'createDepExport',
  'getDepExport',
  'getDepExportFile',
  'createDepHandoverLink',
  'revokeDepHandoverLink',
  // Kartenterminal am Handy (api_key + Geraete-Ausweis), nur unter /v3; am Kassenweg noch nicht.
  'registerTerminalDevice',
  'getTerminalAccess',
  'claimTerminal',
  'requestTerminalCode',
  'getTerminalCode',
  'reportTerminalLogin',
  'reportTerminalReady',
  // Feste TID je Geraet loesen (nur dem Namen nach bekannt, keine eigene Methode).
  'unfixTerminal',
  // Pfandarten des Betriebs lesen, nur unter /v3.
  'listDepositTypes',
  // EWP-Meldung (Einwegpfand) lesen und Zusatzmengen setzen, nur unter /v3.
  'getEwpReport',
  'setEwpExtraQuantities',
  // Lager-API: Abgaenge lesen und Monatsbericht (Ware ausbuchen, seit 1.52.0), im Vertrag am Ende der Liste.
  'listStockLosses',
  'getStockLossReport',
  // Gutscheine mit API-Schluessel (seit 1.55.0): Sorten lesen, pruefen, Etikett nachdrucken.
  // Pruefen und Nachdruck sind zugleich Aufrufe des Kassenwegs.
  'listVoucherTypes',
  'checkVoucher',
  'reprintVoucherLabel',
] as const;

/**
 * Die Endpunkte des Kassenwegs (`https://kasse.kasseneck.at/api/v3/<name>`,
 * Web-Kasse: gleicher Ursprung `/api/v3`), in der Reihenfolge von
 * `endpoints.register`. Dreizehn davon sind zugleich oeffentlich (sechs Beleg-Aufrufe,
 * die fuenf DEP-Aufrufe und seit 1.55.0 Gutschein pruefen und nachdrucken); die Kasse ruft sie trotzdem ueber diesen Weg (ein Dialekt
 * je Client, Nachtrag §5.2).
 */
export const POS_CALLS = [
  'pairRegisterDevice',
  'listRegisterUsersForDevice',
  'listRegisterSessionsForDevice',
  'registerUserLogin',
  'registerPinLogin',
  'renewRegisterSession',
  'endRegisterSession',
  'unpairRegisterDevice',
  'listMyCashregisters',
  'listMyReceipts',
  'getReceipt',
  'createReceipt',
  'generateFullReceiptId',
  'cancelReceipt',
  'sendReceiptEmail',
  'listMyArticleGroups',
  'listMyArticles',
  'getKasseSettings',
  'setMyKasseSettings',
  'setMyKasseLogo',
  'setMyRegisterDeviceSettings',
  'listMyPrinters',
  'createPrintJob',
  'getPrintJob',
  'listMyTipRecipients',
  // Lager an der Kasse (Lager-Kern Stufe 2): nur ueber den Kassenweg.
  'listMyStockLocations',
  'listMyStock',
  'setMyCashregisterStockLocation',
  // Inventur zaehlen (Lager-Kern Stufe 3): nur ueber den Kassenweg.
  'listMyStocktakes',
  'listMyStocktakeItems',
  'listMyStocktakeCounts',
  'recordMyStocktakeCount',
  'voidMyStocktakeCount',
  // Gutschein pruefen und Etikett nachdrucken: seit 1.55.0 zugleich oeffentlich.
  'checkVoucher',
  'reprintVoucherLabel',
  // Schicht, Kassenstand und Lade-Protokoll: nur ueber den Kassenweg.
  'getMyDrawerState',
  'openMyShift',
  'recordMyCashMovement',
  'logMyDrawerOpenings',
  'getMyShiftReport',
  'closeMyShift',
  'recordMyShiftCount',
  // Ausgaben eines Belegs melden: nur ueber den Kassenweg.
  'logReceiptOutputs',
  // DEP fuer die Kassennachschau (Stufe 2): zugleich oeffentlich; an der Kasse nur fuer den Chef (manager_only).
  'createDepExport',
  'getDepExport',
  'getDepExportFile',
  'createDepHandoverLink',
  'revokeDepHandoverLink',
  // Kasseninfo fuer die Pruefung (Stufe 2b): nur ueber den Kassenweg, jeder Kassen-Benutzer.
  'getRegisterInspectionInfo',
  // Connect-Bestand: nur ueber den Kassenweg, jeder Kassen-Benutzer.
  'reportConnectState',
  // Leergut-Codes lernen und lesen: Kassen-Benutzer mit dem Recht depositReturn.
  'learnMyLeergutCode',
  'listMyLeergutCodes',
  // „Mein Trinkgeld“: nur ueber den Kassenweg, nur persoenliche Anmeldung.
  'getMyTipBalance',
  // Neue Adresse des Kartenterminals melden: nur ueber den Kassenweg, Ausweis des Geraets (keine Sitzung).
  'reportMyTerminalAddress',
  // Laufende Fassung melden: nur ueber den Kassenweg, Ausweis des Geraets (keine Sitzung).
  'reportMyRegisterClient',
  // SumUp Solo (Kartenleser): nur ueber den Kassenweg, in der Reihenfolge von `endpoints.register`.
  'getCardReaderSetup',
  'startCardAccountConnection',
  'disconnectCardAccount',
  'pairCardReader',
  'renameCardReader',
  'removeCardReader',
  'setDeviceCardReader',
  'startCardReaderPayment',
  'getCardReaderPayment',
  'cancelCardReaderPayment',
  'resolveCardReaderPayment',
  'refundCardReaderPayment',
  'getCardReaderRefund',
  // SumUp Tap to Pay: OAuth-Zugriffstoken fuer das Geraet, nur ueber den Kassenweg.
  'getCardSdkToken',
  // Lieferungen: Wareneingang an der Kasse, nur ueber den Kassenweg.
  'listMyInboundDeliveries',
  'getMyInboundDelivery',
  'listMyInboundDeliveryCounts',
  'startMyInboundDelivery',
  'recordMyInboundDeliveryCounts',
  'voidMyInboundDeliveryCount',
  'closeMyInboundDelivery',
  'learnMyArticleCode',
  // Verbindungsprotokoll der Kasse: nur ueber den Kassenweg, Kassen-Sitzung.
  'reportRegisterConnectionLog',
  // Neue Adresse des Netzwerk-Druckers melden: nur ueber den Kassenweg, Ausweis des Geraets (keine Sitzung).
  'reportMyPrinterAddress',
  // Kunden an der Kasse: nur ueber den Kassenweg, Kassen-Sitzung.
  'searchMyCustomers',
  'saveMyCustomer',
  'listMyCustomerNotes',
  'addMyCustomerNote',
  'deleteMyCustomerNote',
  'lookupMyCustomerVatId',
  // Warenkorb parken: nur ueber den Kassenweg, Kassen-Sitzung.
  'listParkedCarts',
  'parkCart',
  'fetchParkedCart',
  'completeParkedCart',
  'discardParkedCart',
  // Bestellungen der Lieferplattformen: Kassen-Sitzung; die Zahl mit dem Ausweis des Geraets.
  'listPlatformOrders',
  'getPlatformOrder',
  'decidePlatformOrder',
  'advancePlatformOrder',
  'claimPlatformOrderSlip',
  'countPlatformOrdersForDevice',
] as const;

export type PublicCall = typeof PUBLIC_CALLS[number];
export type PosCall = typeof POS_CALLS[number];

/**
 * Die Aufrufe **mit Wirkung**, alphabetisch: sie legen etwas an, aendern oder
 * loeschen es, buchen, signieren, bewegen Geld oder senden etwas hinaus
 * (Mail, Druckjob, Probesendung). Scheitert einer, nachdem die Anfrage
 * unterwegs war (Netzfehler, Zeitlimit, HTTP 5xx, unlesbare Erfolgsantwort,
 * HTML mit Kennzeichen), meldet der Transport `outcome: 'unknown'`: der
 * Vorgang kann ausgefuehrt sein.
 *
 * Bis 1.5.0 galt das nur fuer die sechs signierenden und geldbewegenden
 * Aufrufe; ein Wareneingang oder eine Rechnung nach einem Zeitlimit kam als
 * `'rejected'` an, und wer das glaubte und mit NEUEM Idempotenzschluessel
 * neu sendete, buchte doppelt.
 *
 * Geht als `unknownOutcomeCalls` in den Vertrag (`fixtures/surface.json`);
 * der Dart-Zwilling prueft seine Liste dagegen. Jeder Aufruf aus
 * [ALL_CALLS], [PUBLIC_CALLS] und [POS_CALLS] steht entweder hier oder in
 * [CALLS_WITHOUT_EFFECT] (Waechter `test/ausgang-einordnung.test.ts`).
 */
export const UNKNOWN_OUTCOME_CALLS = [
  // SumUp Solo (Kartenleser): `startCardReaderPayment` und `refundCardReaderPayment` melden bei `server_error` und ohne Code
  // `outcome: 'unknown'` (der Handler kann nach dem Anbieteraufruf scheitern, siehe errors.ts). Bei unklarem Ausgang fragt die
  // Kasse `getCardReaderPayment` bzw. `getCardReaderRefund` mit DERSELBEN Kennung, nie mit einer neuen (Eintrag fehlt =
  // `card_payment_not_found` = nichts gesendet).
  'activateCashregister',
  'addMyCustomerNote',
  'addVariant',
  'advancePlatformOrder',
  'cancelCardReaderPayment',
  'cancelInvoice',
  'cancelReceipt',
  'cancelStocktake',
  'changeStockCondition',
  'claimPlatformOrderSlip',
  'closeInboundDelivery',
  'closeMyInboundDelivery',
  'closeMyShift',
  'closeStocktake',
  'completeParkedCart',
  'createArticle',
  'createCreditNote',
  'createCustomer',
  'createCustomerCashregister',
  'createInvoiceItem',
  'createPartnerCustomer',
  'createPartnerWebhook',
  'createPrintJob',
  'createReceipt',
  'createReservation',
  'createStocktake',
  'createVariantGroup',
  'createWebhook',
  'deactivateArticle',
  'decidePlatformOrder',
  'deleteMyCustomerNote',
  'deletePartnerWebhook',
  'deleteWebhook',
  'discardParkedCart',
  'disconnectCardAccount',
  'extendReservation',
  'fetchParkedCart',
  'financeWebService',
  // Auf Android verbraucht die Antwort den Code: nach einem Zeitlimit kann er zugestellt und weg sein.
  'getTerminalCode',
  'hobexPayApi',
  'hobexRefundApi',
  'issueInvoice',
  'learnArticleCode',
  'learnMyArticleCode',
  'learnMyLeergutCode',
  'logMyDrawerOpenings',
  'logReceiptOutputs',
  'openMyShift',
  'orderSignatureCard',
  'pairCardReader',
  'pairRegisterDevice',
  'parkCart',
  'receiveGoods',
  'recordInboundDeliveryCounts',
  'recordInvoicePayment',
  'recordMyCashMovement',
  'recordMyInboundDeliveryCounts',
  'recordMyShiftCount',
  'recordMyStocktakeCount',
  'recordStockLoss',
  'recordStocktakeCount',
  'recountStocktake',
  'refundCardReaderPayment',
  'registerTerminalDevice',
  'releaseReservation',
  'removeCardReader',
  'renameCardReader',
  'reportConnectState',
  'reportCustomerContract',
  'requestCustomerSignature',
  'resolveCardReaderPayment',
  'reverseStockMovement',
  'reviewStocktake',
  'revokeCustomerMandate',
  'rotatePartnerWebhookSecret',
  'rotateWebhookSecret',
  'saveMyCustomer',
  'sendPartnerCustomerFonLink',
  'sendPartnerWebhookTest',
  'sendReceiptEmail',
  'sendWebhookTest',
  'setCustomerMandate',
  'setMyCashregisterStockLocation',
  'setMyKasseLogo',
  'setMyKasseSettings',
  'setMyRegisterDeviceSettings',
  'startCardReaderPayment',
  'startInboundDelivery',
  'startMyInboundDelivery',
  'stripeCaptureIntent',
  'transferStock',
  'unpairRegisterDevice',
  'updateArticle',
  'updateCustomer',
  'updateInvoiceItem',
  'updatePartnerWebhook',
  'updateVariantGroup',
  'updateWebhook',
  'voidInboundDeliveryCount',
  'voidMyInboundDeliveryCount',
  'voidMyStocktakeCount',
  'voidStocktakeCount',
  'withdrawInvoiceItem',
] as const;

/** Warum ein Aufruf keine Wirkung hat, die ein Zeitlimit offen lassen koennte. */
export type CallWithoutEffectReason = 'read' | 'repeatable';

/**
 * Die Aufrufe **ohne Wirkung**, je mit Grund. Bei ihnen bleibt es bei
 * `outcome: 'rejected'`, auch nach Zeitlimit, Netzfehler oder HTTP 5xx; eine
 * Wiederholung bucht nichts doppelt:
 *
 * - `read`: reines Lesen (auch Berichte, Dateien, `generateFullReceiptId`,
 *   das nur einen Link-Schluessel ableitet, und `getCustomerCredentials`,
 *   dessen Abruf das Backend nur mitschreibt).
 * - `repeatable`: legt etwas an, das ohne die verlorene Antwort niemand
 *   erreicht und das von selbst verfaellt, und bucht nichts. Die Sitzung der
 *   Kassen-Anmeldung (anmelden, verlaengern, abmelden: eine Wiederholung legt
 *   hoechstens eine weitere kurzlebige Sitzung an bzw. verlaengert oder
 *   beendet dieselbe noch einmal) und der Stripe-Zahlungslink
 *   (`createPaymentLinkStripe`: den Link kennt nur die Antwort, ein nie
 *   zugestellter Link wird nie bezahlt; Geld bewegt erst die Zahlung bzw.
 *   `stripeCaptureIntent`).
 *
 * Probelaeufe (`previewGoodsReceipt`, `previewStockLoss`, `previewInvoice`) teilen den Namen mit
 * dem echten Aufruf und stehen darum nicht hier; die Huellen setzen fuer sie
 * `hasEffect: false` beim Aufruf, das nur zusammen mit `dryRun: true` gilt
 * (siehe `TransportCallOptions`).
 *
 * Paketintern; nicht Teil der Paketoberflaeche.
 */
export const CALLS_WITHOUT_EFFECT: Readonly<Record<string, CallWithoutEffectReason>> = Object.freeze({
  checkPartnerCustomerEmail: 'read',
  checkVoucher: 'read',
  // Kartenterminal: dieselbe TID noch einmal uebernehmen aendert nichts am Server.
  claimTerminal: 'repeatable',
  // SumUp Solo: Lesen bzw. Nachfrage; am Server stoesst sie hoechstens eine Klaerung an, die selbst idempotent ist.
  getCardReaderSetup: 'read',
  getCardReaderPayment: 'read',
  getCardReaderRefund: 'read',
  // SumUp Tap to Pay: OAuth-Zugriffstoken fuer das Geraet holen. Keine Buchung, aber ein Tageszaehler am Geraet
  // (bremst Schleifen bei einer Stoerung); erneut holen ist darum sicher, nur die Tagesgrenze (card_sdk_token_limit) zieht.
  getCardSdkToken: 'repeatable',
  getInboundDelivery: 'read',
  getMyInboundDelivery: 'read',
  // SumUp Solo: legt nur einen Anmeldelink an (verfaellt nach 15 min); dieselbe Zuweisung noch einmal aendert nichts.
  startCardAccountConnection: 'repeatable',
  setDeviceCardReader: 'repeatable',
  downloadDailyReport: 'read',
  downloadReceipt: 'read',
  downloadReport: 'read',
  createPaymentLinkStripe: 'repeatable',
  endRegisterSession: 'repeatable',
  generateFullReceiptId: 'read',
  getCashregisterReport: 'read',
  // EWP-Meldung: Lesen vermerkt bei der CSV eines abgeschlossenen Monats nur den Abruf (`downloadedAt`); Setzen ersetzt die
  // ganze Liste der Zusatzmengen, eine Wiederholung aendert nichts mehr.
  getEwpReport: 'repeatable',
  setEwpExtraQuantities: 'repeatable',
  getArticle: 'read',
  listMyLeergutCodes: 'read',
  getCustomer: 'read',
  getCustomerCredentials: 'read',
  getCustomerSignatureStatus: 'read',
  // DEP-Export: ein verlorener Ausgang ist harmlos wiederholbar. createDepExport ist mit requestId idempotent, ohne nur
  // doppelt (Grenze 20 je Tag, keine Buchung). createDepHandoverLink erzeugt bei Wiederholung einen zweiten Link (der
  // alte steht in getDepExport().handoverLinks und ist widerrufbar; Preis hoechstens too_many_links). revokeDepHandoverLink
  // ist idempotent.
  createDepExport: 'repeatable',
  createDepHandoverLink: 'repeatable',
  revokeDepHandoverLink: 'repeatable',
  getDepExport: 'read',
  getDepExportFile: 'read',
  getFirstReceiptDate: 'read',
  getInvoice: 'read',
  getInvoiceItem: 'read',
  getInvoicePdf: 'read',
  getInvoiceSetupStatus: 'read',
  getInvoiceXml: 'read',
  getKasseSettings: 'read',
  getMyDrawerState: 'read',
  getMyTipBalance: 'read',
  getMyShiftReport: 'read',
  getPartnerBilling: 'read',
  getPartnerBillingMonth: 'read',
  getPartnerCustomer: 'read',
  getPartnerInfo: 'read',
  getPrintJob: 'read',
  getReceipt: 'read',
  getRegisterInspectionInfo: 'read',
  getReportV2: 'read',
  getReservation: 'read',
  getStock: 'read',
  getStocktake: 'read',
  getSignatureCardOrder: 'read',
  getStocktakePdf: 'read',
  // Monatsbericht der Abgaenge (Daten oder Datei): reines Lesen, vermerkt nichts.
  getStockLossReport: 'read',
  // Behaelt die TID des Geraets bzw. vergibt eine freie; eine Wiederholung liefert dieselbe Zuordnung und bucht nichts.
  getTerminalAccess: 'repeatable',
  getVariantGroup: 'read',
  hobexGetStatus: 'read',
  listArticles: 'read',
  listBrands: 'read',
  listCustomerCashregisters: 'read',
  listInboundDeliveries: 'read',
  listInboundDeliveryCounts: 'read',
  listInvoiceItems: 'read',
  listInvoices: 'read',
  listLocations: 'read',
  listMyArticleGroups: 'read',
  listMyArticles: 'read',
  listMyCashregisters: 'read',
  listMyCustomerNotes: 'read',
  listMyInboundDeliveries: 'read',
  listMyInboundDeliveryCounts: 'read',
  listMyPrinters: 'read',
  listMyReceipts: 'read',
  listMyStock: 'read',
  listMyStockLocations: 'read',
  listMyStocktakeCounts: 'read',
  listMyStocktakeItems: 'read',
  listMyStocktakes: 'read',
  listMyTipRecipients: 'read',
  listParkedCarts: 'read',
  listPlatformOrders: 'read',
  getPlatformOrder: 'read',
  countPlatformOrdersForDevice: 'read',
  listPartnerCustomers: 'read',
  listPartnerWebhookDeliveries: 'read',
  listPartnerWebhooks: 'read',
  listDepositTypes: 'read',
  listVoucherTypes: 'read',
  listReceipts: 'read',
  listRegisterSessionsForDevice: 'read',
  listRegisterUsersForDevice: 'read',
  listReservations: 'read',
  listStock: 'read',
  listStockLosses: 'read',
  listStockMovements: 'read',
  listStocktakeCounts: 'read',
  listStocktakeItems: 'read',
  listStocktakes: 'read',
  listVariantGroups: 'read',
  listWebhookDeliveries: 'read',
  listWebhooks: 'read',
  lookupArticleByCode: 'read',
  lookupMyCustomerVatId: 'read',
  registerPinLogin: 'repeatable',
  registerUserLogin: 'repeatable',
  renewRegisterSession: 'repeatable',
  // Kartenterminal: Anmeldung und Einrichtung melden schreiben denselben Stand noch einmal.
  // Dieselbe Adresse noch einmal gemeldet aendert nichts (`changed: false`); der Tageszaehler zaehlt nur echte Aenderungen.
  reportMyTerminalAddress: 'repeatable',
  // Drucker ebenso: dieselbe Adresse noch einmal aendert nichts (`changed: false`, `devices: 0`).
  reportMyPrinterAddress: 'repeatable',
  // Dieselbe Kennung noch einmal gemeldet schreibt nichts (`written: false`).
  reportMyRegisterClient: 'repeatable',
  // Verbindungsprotokoll: bucht nichts und verfaellt nach 30 Tagen; eine Wiederholung zeigt Ereignisse hoechstens doppelt.
  reportRegisterConnectionLog: 'repeatable',
  reportTerminalLogin: 'repeatable',
  reportTerminalReady: 'repeatable',
  // Kartenterminal: die feste Bindung noch einmal loesen aendert nichts am Server.
  unfixTerminal: 'repeatable',
  reprintVoucherLabel: 'repeatable',
  // Eine offene Code-Anfrage juenger als 6 Minuten bleibt; eine Wiederholung legt keine neue an.
  requestTerminalCode: 'repeatable',
  searchCustomers: 'read',
  searchMyCustomers: 'read',
});

const MIT_WIRKUNG: ReadonlySet<string> = new Set(UNKNOWN_OUTCOME_CALLS);

/**
 * Hat dieser Aufruf Wirkung, ist sein Ausgang nach Zeitlimit, Netzfehler,
 * HTTP 5xx oder unlesbarer Erfolgsantwort also unklar? `financeWebService`
 * zaehlt mit jedem Vorgang. Ein Name, den dieses Paket nicht kennt (der
 * offene Transport nimmt jeden), ist `false`; wer so einen Aufruf mit Wirkung
 * absetzt, sagt es mit `hasEffect: true`.
 */
export function isUnknownOutcomeCall(name: string): boolean {
  return MIT_WIRKUNG.has(name);
}

const OEFFENTLICH: ReadonlySet<string> = new Set(PUBLIC_CALLS);
const KASSENWEG: ReadonlySet<string> = new Set(POS_CALLS);
const NUR_KASSE: ReadonlySet<string> = new Set(POS_CALLS.filter((name) => !OEFFENTLICH.has(name)));

/** Einer der 85 Aufrufe des Kassenwegs. */
export function isPosCall(name: string): boolean {
  return KASSENWEG.has(name);
}

/**
 * Nur ueber den Kassenweg erreichbar (72 Namen): unter `api.kasseneck.at/v3`
 * gibt es sie nicht. Der Transport schickt sie darum ohne eigene Basis an
 * [POS_BASE_URL] statt an die oeffentliche Basis.
 */
export function isPosOnlyCall(name: string): boolean {
  return NUR_KASSE.has(name);
}

/** Wie [KasseneckTransport], nur mit bekanntem Aufrufnamen. Nicht exportiert nach aussen. */
export type InternerTransport = <T = unknown>(
  functionName: ApiCall,
  params?: Record<string, unknown>,
  extraBodyFields?: TransportBodyFields,
  secretParams?: readonly string[],
  options?: TransportCallOptions,
) => Promise<T>;

/** Wie [KasseneckBinaryTransport], nur mit bekanntem Aufrufnamen. */
export type InternerBinaerTransport = (
  functionName: ApiCall,
  params?: Record<string, unknown>,
) => Promise<Uint8Array>;

/** Wie `createPdfOrDataTransport` (transport.ts), nur mit bekanntem Aufrufnamen. */
export type InternerPdfOderDatenTransport = (
  functionName: ApiCall,
  params?: Record<string, unknown>,
) => Promise<PdfOrData>;

/** Wie `createFileOrDataTransport` (transport.ts), nur mit bekanntem Aufrufnamen. */
export type InternerDateiOderDatenTransport = (
  functionName: ApiCall,
  params?: Record<string, unknown>,
  options?: FileOrDataCallOptions,
) => Promise<FileOrData>;
