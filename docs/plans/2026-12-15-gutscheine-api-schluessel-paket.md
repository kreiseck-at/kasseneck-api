# Gutscheine mit API-Schlüssel – npm-Paket (1.55.0)

Stand: 15.12.2026 · Backend-Spec `2026-12-15-gutscheine-api-schluessel-design` (Abschnitt „Pakete“) · Backend keck#1200
und die Weiterleitungen unter `api.kasseneck.at/v3` sind live.

## Ziel

Eine eigene Kasse mit dem API-Schlüssel des Betriebs nutzt Kasseneck-Gutscheine über `createKasseneckApi` ganz:
Sorten lesen, verkaufen (mit Codes), prüfen, Etikett nachdrucken, Storno als Gutschein. Nur additiv, Minor-Version.

## Umsetzung

1. **Vertrag:** `/v3`-Export aus Backend-main bytegleich nach `fixtures/v3` (`scripts/v3-vertrag-holen.mjs`).
   Rot danach: Listen-Tests (Reihenfolge, 134 → 137, nur Kassenweg 74 → 72) und der Fingerabdruck des
   gespeicherten Vokabulars (`fixtures:stored`).
2. **Aufruflisten (`src/client/aufrufe.ts`):** `listVoucherTypes` in `ALL_CALLS`, `PUBLIC_CALLS` (Ende, wie im Vertrag)
   und `CALLS_WITHOUT_EFFECT` (`read`); `checkVoucher` und `reprintVoucherLabel` in `PUBLIC_CALLS`. Damit sind beide
   nicht mehr „nur Kassenweg“: mit API-Schlüssel an die öffentliche Basis, mit Kassen-Benutzer weiter an den Kassenweg.
3. **`listVoucherTypes` (`src/client/list-voucher-types.ts`):** Zwilling von `listDepositTypes`; liest mit
   `posVoucherSettingsFromWire`. Fehlt der Block oder ist er kein Objekt: `KasseneckValidationError` (`response`).
4. **Fassade (`src/client/api.ts`):** `listVoucherTypes()`, `checkVoucher(code)`, `reprintVoucherLabel(id)`; die beiden
   letzten rufen den Kern aus `src/pos/gutschein.ts` mit dem Transport der Fassade.
5. **Verkauf (`src/client/receipts.ts`):** `ReceiptWithCompany.issuedVouchers?`, gelesen nur auf dem Verkaufsweg;
   ein Eintrag ohne `id` oder `code` fällt weg, nie ein Wurf. `sellReceipt` bleibt.
6. **Texte:** JSDoc zu `refundAs` und am Gutschein-Modul, README-Abschnitt „Vouchers with a code“ und Absatz „Refund
   as a voucher“, CHANGELOG 1.55.0, Version.

## Tests

- `test/gutscheine-api-schluessel.test.ts`: Adresse und Parameter je Aufruf, Leser wie an der Kasse, Fehlerfälle
  von `listVoucherTypes`, Tippfehler geht nicht über das Netz, Code in keinem Fehlertext, Kassenweg unverändert,
  eigene Basis, Codes nach dem Verkauf (Vertragsfälle), Wiederholung ohne Codes, unlesbarer Eintrag, `sellReceipt`
  unverändert, Storno als Gutschein an die öffentliche Basis.
- Listen-Tests folgen dem Vertrag (`oberflaeche`, `ewp`, `inventory`, `terminal`, `transport-v3`).

## Test-Checkliste für dich (Nutzer)

Erst nach der Veröffentlichung von 1.55.0 und mit dem Testkonto (Mehrzweck-Sorte mit freiem Betrag, als Sorte für
Rückgaben gewählt), mit einem `kr_test_`-Schlüssel und Kassen-Token:

1. `listVoucherTypes()` zeigt genau diese Sorte, auch als `returnType`.
2. Gutschein über 50 € mit `sellReceiptWithCompany` verkaufen: `issuedVouchers[0].code` ist da, am Beleg steht er nicht.
3. `checkVoucher(code)`: 50 €. 20 € einlösen, wieder prüfen: 30 €.
4. `reprintVoucherLabel(id)`: derselbe Code; im Kundenbereich steht der Nachdruck im Protokoll.
5. Einen Barverkauf mit `cancelReceipt({ refundAs: 'voucher', idempotencyKey })` stornieren: ein neuer Gutschein,
   keine Barauszahlung. Dieselbe Anfrage noch einmal: derselbe Beleg, `replayed`, kein Code.

## Externe TODOs

- 1.55.0 auf npm veröffentlichen (Freigabe durch den Nutzer).
- Danach in kasseneck-web den Vertrag ziehen und `listVoucherTypes` im Vertragstest der Gutscheine aufnehmen.
- Danach das Dart-Paket mit denselben Methoden; es gleicht seinen Vertrag mit der veröffentlichten npm-Version ab.
