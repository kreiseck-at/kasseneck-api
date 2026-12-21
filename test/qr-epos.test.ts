import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

import { eposPrintXml, eposPrintXmlResult, type ReceiptLayout } from '../src/receipt/index.js';
import { qrModuleCount } from '../src/printing/index.js';

/**
 * Der zweite Druckweg: ePOS-Print XML fuer Epson-Geraete. Dort steckte
 * derselbe Fehler wie im nativen ESC/POS-Befehl des Flutter-Zwillings — die
 * QR-Modulgroesse stand fest auf 6, unabhaengig von der Papierbreite. 57
 * Module plus Ruhezone sind bei sechs Punkten 390 Druckpunkte, ein 58-mm-Kopf
 * hat 384; der Drucker laesst das Symbol dann weg. Genau daran fehlte am
 * echten Beleg der QR.
 *
 * Der Bestandswert dieses Wegs ist 6. Die Vorgabe ist seit 0.14.0 `auto` (bis
 * 0.13 stand hier `mittel`, weil `auto` damals 4 war). Seit Dezember 2026 ist
 * der Beleg-QR auf jedem Papier klein: `auto` heisst hoechstens 4. Den frueheren
 * Bestand druckt `medium` Byte fuer Byte -- die Digests unten pruefen genau das,
 * und dass ohne Wahl nur die Breite des QR-Symbols anders ist.
 *
 * Kartenseriennummer (1.2.2/0.32.2): die Fixtures tragen statt einer echten die erfundene
 * Seriennummer `5A1C3E07` (gleiche Laenge); die Digests sind darum neu gezogen.
 * Gegenprobe: das alte Layout mit ersetzter Seriennummer ergibt Byte fuer Byte die neuen
 * Ausgaben -- sonst hat sich nichts verschoben.
 */

const wurzel = new URL('../../fixtures/', import.meta.url);
const roh = JSON.parse(
  readFileSync(new URL('expected/sale-cash.lines.json', wurzel), 'utf8'),
) as ReceiptLayout;
const basis: ReceiptLayout = { ...roh, paperSize: 'mm58' };

const mitQr = (nutzlast: string, papier: 'mm58' | 'mm80' = 'mm58'): ReceiptLayout => ({
  ...basis,
  paperSize: papier,
  lines: basis.lines.map((z) => (z.kind === 'qr' ? { ...z, data: nutzlast } : z)),
});

const digest = (xml: string): string => createHash('sha256').update(xml, 'utf8').digest('hex');

/** `width`-Attribut des <symbol>-Elements, oder null wenn keines da ist. */
const symbolBreite = (xml: string): number | null => {
  const m = /<symbol\b[^>]*\bwidth="(\d+)"/.exec(xml);
  return m ? Number(m[1]) : null;
};

/** Eine Nutzlast, wie sie wirklich auf einem RKSV-Beleg steht: 193 Byte, 57 Module. */
const RKSV =
  '_R1-AT1_KASSENECK1_AT0-KASSENECK1-10420_2026-08-13T10:15:30_12,90_0,00_0,00_0,00_0,00_' +
  'PL5nQ2V0b3JRRA==_5A1C3E07_Ky9lbXBmYW5nZXJzY2hsdXNzZWw=_' +
  'bGV0enRlci1TaWduYXR1cndlcnQtUktTVi1CZWxlZy1EZW1vLTAx';

// -------------------------------------------------------- Bestandsschutz

// Ersatzdaten (23.10.2026, R12): der Golden-Beleg traegt `ATU12345675` statt `ATU12345678`; beide Digests sind darum neu gezogen.

test('ePOS-Bestandsschutz: das XML eines Belegs auf 58 mm ist mit medium byteidentisch', () => {
  assert.equal(
    digest(eposPrintXml(basis, { qrModuleSize: 'medium' })),
    'ea332f6dd4d01c475b6687d638e04d7e92c9ee7d1e4a63145522f5c228424344',
  );
});

test('ePOS: ohne Wahl auf 58 mm derselbe Beleg, nur das QR-Symbol schmaler', () => {
  const xml = eposPrintXml(basis);
  assert.equal(digest(xml), '2f2de3d3fe5bb7f175640ebbdf4f0a40b77cd42a8d32250a0b1f63312f26f667');
  const ohneBreite = (x: string): string => x.replace(/(<symbol\b[^>]*\bwidth=")\d+"/, '$1?"');
  assert.equal(ohneBreite(xml), ohneBreite(eposPrintXml(basis, { qrModuleSize: 'medium' })));
});

test('ePOS-Bestandsschutz: das XML eines Belegs auf 80 mm ist mit medium byteidentisch', () => {
  assert.equal(
    digest(eposPrintXml({ ...roh, paperSize: 'mm80' }, { qrModuleSize: 'medium' })),
    '363bbc9b8a8cc0a1765c8fa32c02869398514ff04f3f6bcc105663277149dc0a',
  );
});

test('ePOS: ohne Wahl auf 80 mm derselbe Beleg, nur das QR-Symbol schmaler', () => {
  assert.equal(
    digest(eposPrintXml({ ...roh, paperSize: 'mm80' })),
    'd2056feb9517b9a548e81b8787c647a6e06ee686d7f713c2df740685a53e464e',
  );
});

test('ePOS: ohne Wahl 4, mit medium der Bestandswert 6', () => {
  // 45 Module: (45 + 8) * 6 = 318 <= 384. Auf 58 mm rechnerisch bis 7 moeglich;
  // ohne Wahl gedruckt werden 4, mit `medium` wie frueher 6.
  assert.equal(symbolBreite(eposPrintXml(basis)), 4);
  assert.equal(symbolBreite(eposPrintXml({ ...roh, paperSize: 'mm80' })), 4);
  assert.equal(symbolBreite(eposPrintXml(basis, { qrModuleSize: 'medium' })), 6);
  assert.equal(symbolBreite(eposPrintXml({ ...roh, paperSize: 'mm80' }, { qrModuleSize: 'medium' })), 6);
  // Die Vorgabe `auto` ist derselbe Wert wie `small`: kein Byte anders.
  for (const layout of [basis, { ...roh, paperSize: 'mm80' as const }, mitQr(RKSV)]) {
    assert.equal(eposPrintXml(layout), eposPrintXml(layout, { qrModuleSize: 'small' }));
    assert.equal(eposPrintXml(layout), eposPrintXml(layout, { qrModuleSize: 'auto' }));
  }
});

// ------------------------------------------------------------- die Rechnung

test('ePOS: der reale Beleg-QR wird auf 58 mm heruntergerechnet — heute faellt er aus', () => {
  assert.equal(qrModuleCount(RKSV), 57);
  // Mit `medium`: (57 + 8) * 6 = 390 > 384 -> der Drucker liesse das Symbol weg;
  // (57 + 8) * 5 = 325 <= 384.
  assert.equal(symbolBreite(eposPrintXml(mitQr(RKSV), { qrModuleSize: 'medium' })), 5);
  // Auf 80 mm (576 Punkte) passt der Bestandswert weiterhin.
  assert.equal(symbolBreite(eposPrintXml(mitQr(RKSV, 'mm80'), { qrModuleSize: 'medium' })), 6);
  // Ohne Wahl auf beiden Papieren 4: (57 + 8) * 4 = 260.
  assert.equal(symbolBreite(eposPrintXml(mitQr(RKSV))), 4);
  assert.equal(symbolBreite(eposPrintXml(mitQr(RKSV, 'mm80'))), 4);
});

test('ePOS: der Deckel waehlt, das Papier begrenzt', () => {
  assert.equal(symbolBreite(eposPrintXml(basis, { qrModuleSize: 'small' })), 4);
  assert.equal(symbolBreite(eposPrintXml(basis, { qrModuleSize: 'large' })), 7);
  assert.equal(symbolBreite(eposPrintXml({ ...roh, paperSize: 'mm80' }, { qrModuleSize: 'large' })), 8);
  // Kein Deckel hebt an, wo das Papier nicht reicht.
  assert.equal(symbolBreite(eposPrintXml(mitQr(RKSV), { qrModuleSize: 'large' })), 5);
});

test('ePOS: feste qrBreite schaltet die Rechnung ab', () => {
  const ergebnis = eposPrintXmlResult(mitQr(RKSV), { qrWidth: 6 });
  assert.equal(symbolBreite(ergebnis.xml), 6);
  assert.deepEqual([ergebnis.qrError, ergebnis.qrFallback], [null, null]);
});

test('ePOS: unter der Mindestgroesse wird gedruckt, aber gemeldet', () => {
  const ergebnis = eposPrintXmlResult(mitQr('X'.repeat(600)));
  assert.equal(symbolBreite(ergebnis.xml), 3);
  assert.match(ergebnis.qrFallback ?? '', /unter dem Mindestmass/);
  assert.equal(ergebnis.qrError, null);
});

test('ePOS: was nicht aufs Papier passt, wird nicht als Symbol vorgetaeuscht', () => {
  const ergebnis = eposPrintXmlResult(mitQr('X'.repeat(1000)));
  assert.equal(symbolBreite(ergebnis.xml), null, 'es steht doch ein <symbol> im XML');
  assert.equal(ergebnis.xml.includes('<symbol'), false);
  assert.match(ergebnis.qrError ?? '', /121 Modulen ist fuer 58 mm \(384 Punkte\) zu breit/);
  assert.equal(ergebnis.qrFallback, null);
  // Der Beleg selbst bleibt vollstaendig: die Ausrichtungs-Klammer bleibt heil.
  assert.equal(ergebnis.xml.includes('</epos-print>'), true);
});

test('ePOS: leere Nutzlast geht unveraendert den Bestandsweg', () => {
  // Ohne Rechnung gilt der Deckel selbst, ohne Wahl also 4.
  const ergebnis = eposPrintXmlResult(mitQr(''));
  assert.equal(symbolBreite(ergebnis.xml), 4);
  assert.deepEqual([ergebnis.qrError, ergebnis.qrFallback], [null, null]);
});

test('ePOS: eposPrintXml gibt genau das XML des Ergebnisses', () => {
  for (const layout of [basis, mitQr(RKSV), mitQr('X'.repeat(1000))]) {
    assert.equal(eposPrintXml(layout), eposPrintXmlResult(layout).xml);
  }
});
