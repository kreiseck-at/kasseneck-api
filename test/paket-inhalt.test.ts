import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Was im Tarball landet — und vor allem, was nicht.
 *
 * Anlass: im Flutter-Zwilling reiste eine gitignorierte Datei mit echten
 * Zugangsdaten in einer Veroeffentlichung mit, weil die Ignorierliste fuers
 * Veroeffentlichen eine andere ist als die fuer git. Dieses Paket hat die
 * Schwaeche nicht — es fuehrt in `package.json` eine **Positivliste**
 * (`files`), keine Ignorierliste. Genau das halten diese Tests fest: die
 * Positivliste bleibt eine, und der einzige Eintrag, der ein ganzes
 * Verzeichnis unbesehen mitnimmt (`fixtures`), traegt nichts Oertliches.
 */

const wurzel = fileURLToPath(new URL('../../', import.meta.url));
const PAKET = JSON.parse(readFileSync(join(wurzel, 'package.json'), 'utf8')) as {
  files: string[];
};

/** Namen, die nie in ein veroeffentlichtes Paket gehoeren. */
const VERDAECHTIG = /(^|[.\-/])(env|local|secret|secrets|credentials|private)([.\-]|$)|\.(key|pem|p12|pfx|tgz)$/i;

test('Paket: die Dateiliste ist eine Positivliste, keine Ignorierliste', () => {
  assert.ok(Array.isArray(PAKET.files) && PAKET.files.length > 0, 'files fehlt');
  assert.deepEqual(
    [...PAKET.files].sort(),
    ['CHANGELOG.md', 'NOTICE', 'README.md', 'dist', 'fixtures'],
    'die Positivliste hat sich geaendert — jeder neue Eintrag nimmt ein ganzes Verzeichnis unbesehen mit',
  );
  assert.equal(
    existsSync(join(wurzel, '.npmignore')),
    false,
    'eine .npmignore neben der Positivliste ist eine zweite, leiser wirkende Wahrheit',
  );
});

test('Paket: im mitgelieferten fixtures/ liegt nichts Oertliches', () => {
  const gefunden: string[] = [];
  const gehe = (pfad: string, rel: string): void => {
    for (const eintrag of readdirSync(pfad)) {
      const voll = join(pfad, eintrag);
      const name = rel ? `${rel}/${eintrag}` : eintrag;
      if (statSync(voll).isDirectory()) gehe(voll, name);
      else if (VERDAECHTIG.test(eintrag)) gefunden.push(name);
    }
  };
  gehe(join(wurzel, 'fixtures'), '');
  assert.deepEqual(gefunden, [], `oertliche Datei in fixtures/: ${gefunden.join(', ')}`);
});

/**
 * Jeder Eintrag unter `fixtures/` reist im Tarball mit (`files: fixtures`)
 * und hat darum einen Abnehmer ausserhalb dieses Pakets. Der Dart-Zwilling
 * zieht das ganze Verzeichnis aus dem Tarball und vergleicht es byteweise
 * (kasseneck_api `tool/zwillinge.sh pruefen`). Wer hier etwas ablegt, das nur
 * die eigenen Tests brauchen, legt es unter `test/fixtures/` ab.
 */
const ABNEHMER: Record<string, string> = {
  'receipts': 'Golden-Eingaben: Dart (Pruefsumme, Storno-Probe); kasseneck-web apps/admin/src/features/labor/fixtures.ts + druck.test.ts, apps/app/src/components/beleg-detail.test.tsx, apps/app/src/lib/beleg-kopf.test.ts, apps/kasse/src/test/golden-belege.test.tsx',
  'expected': 'Golden-Ausgaben (Zeilen, Raster, Blatt): Dart-Zwilling; kasseneck-web apps/admin/src/features/labor/druck.test.ts + labor-core.test.ts, apps/app/src/components/beleg-render.test.tsx, apps/app/src/lib/beleg-kopf.test.ts',
  'manifest.json': 'Pruefsummen der Goldens: Dart-Zwilling; kasseneck-web apps/admin/src/features/labor/fixtures.ts, apps/kasse/src/test/golden-belege.test.tsx',
  'kitchen-slip-cases.json': 'Kuechenbon der Lieferplattformen (Eingabe, Papier mit 32 und 48 Zeichen): Dart-Zwilling kasseneck_api',
  'platform-order-cases.json': 'Prueffaelle Bestellungen der Lieferplattformen (Uhr, Zeitvorschlag, Gruppen), byte-gleich aus dem Backend bestell-kaestchen-faelle.json: Dart-Zwilling kasseneck_api und Kassen-App',
  'invoice-payment-cancel-cases.json': 'Prueffaelle Zahlungsbeleg an der Kasse (invoicePaymentCancelNotice): Dart-Zwilling kasseneck_api, Web-Kasse und Kassen-App',
  'parked-cart-cases.json': 'Prueffaelle Warenkorb parken (Form, Summe, Stueckzahl), byte-gleich aus dem Backend parken-faelle.json: Dart-Zwilling kasseneck_api, Web-Kasse und Kassen-App',
  'customer-on-receipt-cases.json': 'Prueffaelle Kunde am Beleg (receiptCustomerLines, receiptCustomerHint), Zeilen aus dem Backend kunde-am-beleg-faelle.json: Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktionen',
  'cancellation-discount-cases.json': 'Prueffaelle anteiliger Rabatt beim Storno (proratedDiscountCents), aus dem Backend storno-rabatt-faelle.json: Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktion',
  'cancellation-tip-cases.json': 'Prueffaelle Storno mit oder ohne Trinkgeld (openStaffTipCents, cancellationItemsForTip, asksTipRefundSource, cancellationCashRefundCents): Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktionen',
  'code-table-preview.json': 'Vorschau je Code-Tabelle (codeTablePreviewText): Dart-Zwilling kasseneck_api (Zeichensatz-Test)',
  'code-table-receipts.json': 'Bons je Code-Tabelle (Faelle; Bytes unter expected/code-table-receipt.*.hex): Dart-Zwilling kasseneck_api (Zeichensatz-Test)',
  'dep-folder-cases.json': 'Ordner auf dem USB-Stick bei der Prüfung (depFolderName): Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktion',
  'print-cut-cases.json': 'Papierschnitt am Bon (escPosLayoutBytes, Option cut; Bytes unter expected/print-cut.*.hex): Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App setzen den Schnitt je Geraet',
  'inspection-info-cases.json': 'Kasseninfo für die Prüfung (inspectionInfoRows, inspectionInfoLines): Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktionen',
  'duplicate-cases.json': 'Belegduplikat (markAsDuplicate: Faelle, erwartetes Layout; Bytes unter expected/duplicate.*.hex): Dart-Zwilling kasseneck_api',
  'receipt-outputs-cases.json': 'Beleg-Ausgaben (Leseregel fuer outputs samt receiptOutputLabel, Pruefung von logReceiptOutputs vor dem Senden): Dart-Zwilling kasseneck_api',
  'code-tables.json': 'Katalog der Code-Tabellen (ESC t, Bytes je Zeichen): Dart-Zwilling kasseneck_api (Zeichensatz-Test)',
  'hobex-hps-codes.json': 'Terminal-Codes: Dart-Zwilling (hobex_hps_codes_vertrag_test)',
  'hobex-hps-cases.json': 'Prueffaelle HPS-Zahlweg (TID-Schreibweise, Klaerung nach Abbruch mit den Messungen vom 10.11.2026): Dart-Zwilling (hps_faelle_vertrag_test)',
  'pos-message-cases.json': 'Fehlereinordnung der Kasse: Kassen-App (kasseneck-apps tool/vertrag.sh); kasseneck-web apps/kasse/src/test/meldung-faelle.test.ts',
  'pos-settings-defaults.json': 'Standardwerte der Kasseneinstellungen: Dart-Zwilling; Kassen-App (kasseneck-apps tool/vertrag.sh)',
  'pos-texts.json': 'Textkatalog der Kasse: Kassen-App (kasseneck-apps tool/vertrag.sh; apps/kasse/tool/texte_erzeugen.dart erzeugt daraus die Konstanten)',
  'shift-cases.json': 'Prueffaelle sumDenominations und parseCentsAllowZero (Schicht): Dart-Zwilling kasseneck_api',
  'shift-receipts.json': 'Bons der Schicht (Z, X, Kassenbewegung): Quelle im Vertrag und Pruefsummen der Goldens unter expected/shift-*, cash-movement.*: Dart-Zwilling kasseneck_api',
  'shift-receipts-card-tips.json': 'Bons der Schicht mit Kartentrinkgeld bar genommen (1.37.0): Vertragsfall + overlay und Pruefsummen der Goldens unter expected/shift-*-card-tips.*: Dart-Zwilling kasseneck_api (Spiegel folgt)',
  'surface.json': 'Aufrufe, Wege und Enums: Dart-Zwilling (zwillinge.yaml); kasseneck-web scripts/vertrag.sh + scripts/check-rewrites.mjs (Routen je Aufruf)',
  'item-from-euro.json': 'Prueffaelle itemFromEuro: Dart-Zwilling, Panel',
  'invoice-api-examples': 'Rechnungs-API-Beispiele: Dart-Zwilling',
  'invoice-api.schema.json': 'Anfrage-Schema der Rechnungs-API: Dart-Zwilling',
  'invoice-calc.json': 'Prueffaelle Rechenkern (Hand): Server, Dart, Panel',
  'invoice-calc-random.json': 'Prueffaelle Rechenkern (Python-Referenz): Server, Dart, Panel',
  'invoice-totals.json': 'Prueffaelle Rechnungssummen: Dart-Zwilling; kasseneck-web apps/app/src/lib/invoice-summen.test.ts',
  'invoice-texts.json': 'Textkatalog der Rechnung: Dart (das Backend liest noch die 0.x-Datei)',
  'stored': 'gespeicherte (innere) Form der Kasseneinstellungen: Dart 10 (4c zieht fixtures/stored/); voucher-cases.json = Backend gutschein-faelle.json byte-gleich (Gutscheine am Beleg samt Fremdgutscheinen): Dart-Zwilling, Web-Kasse, Kassen-App; foreign-tax-cases.json = Backend beleg-ausland-faelle.json byte-gleich (Steuertabelle je Land): Dart-Zwilling',
  'discount-preset-cases.json': 'Pruefaelle Rabatt-Vorlagen (wirksame Liste, Chip-Text, Spiegelung nach discountChips, Pruefung, Bon-Block; innere Form wie gespeichert): Dart 11, Web-Kasse, Backend discount-preset-cases.json byte-gleich',
  'deposit-cases.json': 'Pruefaelle Pfand und Leergut (Vorschau-Rechnung withDepositLines, centgenau wie der Server): Dart-Zwilling, Web-Kasse, Backend pfand-faelle.json (/v3-Form)',
  'return-code-cases.json': 'Pruefaelle Leergut-Scan (matchReturnCode: gelernter Code, Gebinde-GTIN, Kisten-EAN, Gruppenregel, stillgelegte Pfandart): Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktion',
  'add-on-cases.json': 'Pruefaelle Zusatz-Kacheln (waehlbar, wirksame Liste, Verweise, Storno, Bon- und Belegreihenfolge): Dart 11, Web-Kasse, Panel, Backend zusatz-faelle.json',
  'reference-cases.json': 'Pruefaelle Kachel mit Betrag und Referenz (Muster, Eingabe, Ziffernfeld, Positionsname): Dart 11, Web-Kasse, Backend referenz-faelle.json',
  'external-voucher-article-cases.json': 'Pruefaelle Artikel als fremder Gutschein (Wert und Regeln am Artikel): Dart 11, Artikel-Editor im Kundenbereich, Backend fremdgutschein-artikel-faelle.json',
  'shift-ablauf-cases.json': 'Z-Bon der Schicht mit Zwischenzaehlung, Zaehlung vor Auszahlung und Differenz-Teilen (shiftReceiptLayout): Dart-Zwilling',
  'card-reader-choice-cases.json': 'Pruefaelle Wahl des Solo-Lesers (cardReaderFor: Konto, Zuweisung, gekoppelte Leser): Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktion',
  'card-reader-message-cases.json': 'Pruefaelle Kassentext je Stand einer Kartenleser-Zahlung oder Rueckbuchung (cardReaderMessageKey): Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktion',
  'tip-round-up-cases.json': 'Pruefaelle Aufrunden-Vorschlaege fuer Trinkgeld (roundUpSuggestions): Dart-Zwilling, Web-Kasse',
  'renames-1.0.json': 'Umstiegstabelle 0.x -> 1.0 (Pfade, Textschluessel, Platzhalter, Strukturschluessel): Dart 10, Web-Kasse',
  'v3': 'Vertrags-Export /v3 des Backends: Dart 10 prueft Modelle und Zahlbetrag daran',
  'receipt-due-generated.json': '1206 vom Backend-Code gerechnete Zahlbetrag-Faelle: Dart 10 receiptDueCents (gleiche Gleitkomma-Reihenfolge wie npm, 20 Exportfaelle reichen dafuer nicht)',
  'receipt-due-voucher-generated.json': '480 vom Backend-Code (gutschein-beleg.plane) gerechnete Zahlbetrag-Faelle mit Gutscheinen der neuen Form: Dart receiptDueCents mit voucherInfo und voucherTypes (Betrag, Toepfe, Abweisungscode)',
  'foreign-tax-generated.json': '628 vom Backend-Code gerechnete Faelle mit Umsatzsteuer anderer Laender (Zahlbetrag, Trinkgeld, Gutscheine, Storno): Dart-Zwilling kasseneck_api',
  'zero-receipt-period-cases.json': 'Prueffaelle Zeitraum am Monats- und Jahresbeleg (buildReceiptLayout): Dart-Zwilling kasseneck_api (gleiche Faelle)',
  'stocktake-quantity-cases.json': 'Prueffaelle parseQuantityMilli (Inventur zaehlen): Dart-Zwilling (gleiche Faelle); kasseneck-web apps/kasse (Mengen-Eingabe)',
  'printer-catalog.json': 'Druckerkatalog der Connect-Einrichtung (Eintraege, Wertemengen, Prueffaelle printerCatalogEntry/printerCatalogSettings): Dart-Zwilling kasseneck_api; Web-Kasse und Kassen-App nutzen die Funktionen',
  'receipt-due-errors.json': 'nicht rechenbare Zahlbetrag-Eingaben (ReceiptDueError, code receipt_due_unavailable, reason je Fall): Dart-Zwilling receiptDueCents; kasseneck-web apps/kasse (Absage vor dem Terminal)',
};

test('Paket: jeder Eintrag unter fixtures/ hat einen Abnehmer ausserhalb des Pakets', () => {
  assert.deepEqual(readdirSync(join(wurzel, 'fixtures')).sort(), Object.keys(ABNEHMER).sort(),
    'neuer oder entfernter Eintrag unter fixtures/: Abnehmer nennen oder nach test/fixtures/ legen');
});
