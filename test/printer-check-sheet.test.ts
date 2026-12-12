import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

import {
  printerCheckSheet,
  printerCheckSheetBytes,
  nextPrinterCheckNumber,
  CHARS_PER_PAPER_SIZE,
  type PrinterCheckSheetInput,
} from '../src/receipt/index.js';
import { labelText, messageText } from '../src/pos/texte.js';

/**
 * Der Pruefbon zum Verbinden eines Druckers: eine zufaellige zweistellige Zahl,
 * doppelt hoch und doppelt breit, dazu die Pruefzeile mit den Umlauten.
 * Gemeinsamer Prueffall mit dem Dart-Zwilling:
 * `fixtures/expected/printer-check-sheet.{mm58,mm80}.hex` und `.lines.json`.
 */

const FALL_80: PrinterCheckSheetInput = { number: 47, paperSize: 'mm80', codePage: 'wpc1252', model: 'TM-T20III', checkLine: true };
const FALL_58: PrinterCheckSheetInput = { number: 47, paperSize: 'mm58', codePage: 'wpc1252', model: 'TM-T20III', checkLine: false };

const FALL_UMBRUCH: PrinterCheckSheetInput = { number: 47, paperSize: 'mm58', codePage: 'wpc1252', model: 'Bonblitz Kassendrucker Serie 58 Modell X', checkLine: true };

const hex = (bytes: Uint8Array): string => {
  const teile: string[] = [];
  for (let i = 0; i < bytes.length; i += 32) teile.push(Array.from(bytes.subarray(i, i + 32), (b) => b.toString(16).padStart(2, '0')).join(''));
  return teile.join('\n') + '\n';
};
const pfad = (name: string): URL => new URL(`../../fixtures/expected/printer-check-sheet.${name}`, import.meta.url);
const texte = (eingabe: PrinterCheckSheetInput): string[] =>
  printerCheckSheet(eingabe).blocks.map((b) => (b.kind === 'line' ? b.text.trim() : `<${b.kind}>`));

test('Prueffall: Bytes gleich den Dateien (80 mm mit Linie, 58 mm ohne)', () => {
  assert.equal(hex(printerCheckSheetBytes(FALL_80)), readFileSync(pfad('mm80.hex'), 'utf8'));
  assert.equal(hex(printerCheckSheetBytes(FALL_58)), readFileSync(pfad('mm58.hex'), 'utf8'));
  assert.equal(hex(printerCheckSheetBytes(FALL_UMBRUCH)), readFileSync(pfad('mm58-umbruch.hex'), 'utf8'));
});

test('Prueffall: Zeilen gleich lines.json', () => {
  const datei = JSON.parse(readFileSync(pfad('lines.json'), 'utf8')) as Record<string, { input: unknown; sheet: unknown }>;
  assert.deepEqual(datei.mm80, { input: FALL_80, sheet: JSON.parse(JSON.stringify(printerCheckSheet(FALL_80))) });
  assert.deepEqual(datei.mm58, { input: FALL_58, sheet: JSON.parse(JSON.stringify(printerCheckSheet(FALL_58))) });
  assert.deepEqual(datei['mm58-umbruch'], { input: FALL_UMBRUCH, sheet: JSON.parse(JSON.stringify(printerCheckSheet(FALL_UMBRUCH))) });
});

test('Blatt: Ueberschrift aus dem Textkatalog, Zahl doppelt gross, Pruefzeile mit Umlauten', () => {
  const blatt = printerCheckSheet(FALL_80);
  assert.equal(blatt.charsPerLine, CHARS_PER_PAPER_SIZE.mm80);
  const zeilen = blatt.blocks.flatMap((b) => (b.kind === 'line' ? [b] : []));
  assert.equal(zeilen[0]!.text.trim(), labelText('printer.check_title'));
  const zahl = zeilen.find((z) => z.text.trim() === '47');
  assert.ok(zahl, 'Zeile mit der Zahl');
  assert.ok(zahl.doubleSizeLead !== undefined && zahl.doubleSizeLead > 0);
  assert.equal(zeilen.filter((z) => z.doubleSizeLead !== undefined).length, 1);
  assert.ok(texte(FALL_80).includes('Ä Ö Ü ä ö ü ß €'));
  for (const z of zeilen) assert.equal(z.text.length, 48, JSON.stringify(z.text));
});

test('Blatt reihenfolge: Ueberschrift, Leerzeile, Zahl, Leerzeile, Pruefzeile, Modell, Linie, Hinweis', () => {
  assert.deepEqual(texte(FALL_58), [labelText('printer.check_title'), '', '47', '', 'Ä Ö Ü ä ö ü ß €', 'TM-T20III']);
  assert.deepEqual(texte(FALL_80), [
    labelText('printer.check_title'),
    '',
    '47',
    '',
    'Ä Ö Ü ä ö ü ß €',
    'TM-T20III',
    '|' + '-'.repeat(46) + '|',
    messageText('print.test_ruler_hint'),
  ]);
});

test('Linie: Zeichen je Zeile minus zwei Striche zwischen zwei Balken, je Papier', () => {
  const linie = (p: 'mm58' | 'mm80') => texte({ ...FALL_80, paperSize: p }).find((t) => t.startsWith('|'))!;
  assert.equal(linie('mm58'), '|' + '-'.repeat(30) + '|');
  assert.equal(linie('mm80'), '|' + '-'.repeat(46) + '|');
});

test('Ohne Modell fehlt die Modellzeile', () => {
  assert.deepEqual(texte({ ...FALL_58, model: null }), [labelText('printer.check_title'), '', '47', '', 'Ä Ö Ü ä ö ü ß €']);
});

test('Bytes: Zahl in doppelter Groesse (GS ! 0x11), Pruefzeile mit echten Bytes der Tabelle', () => {
  const b = printerCheckSheetBytes(FALL_58);
  const enthaelt = (nadel: number[]): boolean => {
    outer: for (let i = 0; i + nadel.length <= b.length; i++) {
      for (let j = 0; j < nadel.length; j++) if (b[i + j] !== nadel[j]) continue outer;
      return true;
    }
    return false;
  };
  assert.ok(enthaelt([0x1d, 0x21, 0x11, 0x1c, 0x2e, 0x34, 0x37]) || enthaelt([0x34, 0x37, 0x0a]), 'Zahl 47');
  assert.ok(enthaelt([0xc4, 0x20, 0xd6, 0x20, 0xdc, 0x20, 0xe4, 0x20, 0xf6, 0x20, 0xfc, 0x20, 0xdf, 0x20, 0x80]), 'Pruefzeile in WPC1252');
});

test('nextPrinterCheckNumber: Grenzen', () => {
  assert.equal(nextPrinterCheckNumber(null, () => 0), 10);
  assert.equal(nextPrinterCheckNumber(null, () => 0.999999), 99);
  assert.equal(nextPrinterCheckNumber(10, () => 0), 11);
  assert.equal(nextPrinterCheckNumber(99, () => 0.999999), 98);
});

test('nextPrinterCheckNumber: 10 bis 99, nie die vorige, auch bei ausserhalb liegender Vorgabe', () => {
  for (let vorige = 10; vorige <= 99; vorige++) {
    const gesehen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const n = nextPrinterCheckNumber(vorige, () => i / 200);
      assert.ok(Number.isInteger(n) && n >= 10 && n <= 99, `${n}`);
      assert.notEqual(n, vorige);
      gesehen.add(n);
    }
    // Gleichmaessig: alle 89 anderen Zahlen kommen vor.
    assert.equal(gesehen.size, 89, `vorige ${vorige}`);
  }
  for (const vorige of [null, 0, 9, 100, 47.5, -3]) {
    for (let i = 0; i < 200; i++) {
      const n = nextPrinterCheckNumber(vorige, () => i / 200);
      assert.ok(n >= 10 && n <= 99);
    }
  }
  for (let i = 0; i < 500; i++) {
    const n = nextPrinterCheckNumber(47);
    assert.ok(n >= 10 && n <= 99 && n !== 47);
  }
});

test('Umbruch: langer Modellname und Hinweis brechen auf 58 mm in mehrere Zeilen', () => {
  assert.deepEqual(texte(FALL_UMBRUCH), [
    labelText('printer.check_title'), '', '47', '', 'Ä Ö Ü ä ö ü ß €',
    'Bonblitz Kassendrucker Serie 58', 'Modell X', '|' + '-'.repeat(30) + '|',
    'Linie in einer Zeile? Sonst 58', 'mm wählen.',
  ]);
});
