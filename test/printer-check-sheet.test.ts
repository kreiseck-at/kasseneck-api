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
import { CODE_TABLES, encodeForCodeTable, escPosPrintableText, type PosCodeTable } from '../src/printing/index.js';
import { labelText, messageText } from '../src/pos/texte.js';

/**
 * Der Pruefbon zum Verbinden eines Druckers: eine zufaellige zweistellige Zahl,
 * doppelt hoch und doppelt breit, dazu die Pruefzeile mit den Umlauten.
 * Gemeinsamer Prueffall mit dem Dart-Zwilling:
 * `fixtures/expected/printer-check-sheet.{mm80,mm58,mm58-umbruch,mm58-pc437}.hex` und `.lines.json`.
 */

const FALL_80: PrinterCheckSheetInput = { number: 47, paperSize: 'mm80', codePage: 'wpc1252', model: 'TM-T20III', checkLine: true };
const FALL_58: PrinterCheckSheetInput = { number: 47, paperSize: 'mm58', codePage: 'wpc1252', model: 'TM-T20III', checkLine: false };

const FALL_UMBRUCH: PrinterCheckSheetInput = { number: 47, paperSize: 'mm58', codePage: 'wpc1252', model: 'Bonblitz Kassendrucker Serie 58 Modell X', checkLine: true };

/** Eine Tabelle ausser WPC1252, das Modell genau so breit wie die Zeile, und es wird beim Druckbarmachen laenger. */
const FALL_PC437: PrinterCheckSheetInput = { number: 83, paperSize: 'mm58', codePage: 'pc437', model: 'Bondrucker Größe 58 Küchenbon Xä', checkLine: true };

const FAELLE: Readonly<Record<string, PrinterCheckSheetInput>> = {
  mm80: FALL_80,
  mm58: FALL_58,
  'mm58-umbruch': FALL_UMBRUCH,
  'mm58-pc437': FALL_PC437,
};

/** Was auf dem Papier ausserhalb der Pruefzeile steht, ist ASCII. */
const UEBERSCHRIFT = 'Kasseneck - Drucker verbinden';
const HINWEIS = 'Linie in einer Zeile? Sonst 58 mm waehlen.';
const PRUEFZEILE = 'Ä Ö Ü ä ö ü ß €';

const hex = (bytes: Uint8Array): string => {
  const teile: string[] = [];
  for (let i = 0; i < bytes.length; i += 32) teile.push(Array.from(bytes.subarray(i, i + 32), (b) => b.toString(16).padStart(2, '0')).join(''));
  return teile.join('\n') + '\n';
};
const flach = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const pfad = (name: string): URL => new URL(`../../fixtures/expected/printer-check-sheet.${name}`, import.meta.url);
const texte = (eingabe: PrinterCheckSheetInput): string[] =>
  printerCheckSheet(eingabe).blocks.map((b) => (b.kind === 'line' ? b.text.trim() : `<${b.kind}>`));

function finde(heu: Uint8Array, nadel: readonly number[], ab = 0): number {
  outer: for (let i = ab; i + nadel.length <= heu.length; i++) {
    for (let j = 0; j < nadel.length; j++) if (heu[i + j] !== nadel[j]) continue outer;
    return i;
  }
  return -1;
}

test('Prueffall: Bytes gleich den Dateien (80 mm mit Linie, 58 mm ohne, Umbruch, PC437)', () => {
  for (const [name, eingabe] of Object.entries(FAELLE)) {
    assert.equal(hex(printerCheckSheetBytes(eingabe)), readFileSync(pfad(`${name}.hex`), 'utf8'), name);
  }
});

test('Prueffall: Zeilen gleich lines.json, genau diese Faelle', () => {
  const datei = JSON.parse(readFileSync(pfad('lines.json'), 'utf8')) as Record<string, { input: unknown; sheet: unknown }>;
  assert.deepEqual(Object.keys(datei), Object.keys(FAELLE));
  for (const [name, eingabe] of Object.entries(FAELLE)) {
    assert.deepEqual(datei[name], { input: eingabe, sheet: JSON.parse(JSON.stringify(printerCheckSheet(eingabe))) }, name);
  }
});

test('Blatt: Ueberschrift aus dem Textkatalog als ASCII, Zahl doppelt gross, Pruefzeile mit Umlauten', () => {
  const blatt = printerCheckSheet(FALL_80);
  assert.equal(blatt.charsPerLine, CHARS_PER_PAPER_SIZE.mm80);
  const zeilen = blatt.blocks.flatMap((b) => (b.kind === 'line' ? [b] : []));
  // Am Bildschirm bleibt der Katalogtext mit Halbgeviertstrich, auf dem Bon steht er als ASCII.
  assert.ok(labelText('printer.check_title').includes('–'));
  assert.equal(escPosPrintableText(labelText('printer.check_title'), 'replacement'), UEBERSCHRIFT);
  assert.equal(zeilen[0]!.text.trim(), UEBERSCHRIFT);
  const zahl = zeilen.find((z) => z.text.trim() === '47');
  assert.ok(zahl, 'Zeile mit der Zahl');
  assert.ok(zahl.doubleSizeLead !== undefined && zahl.doubleSizeLead > 0);
  assert.equal(zeilen.filter((z) => z.doubleSizeLead !== undefined).length, 1);
  assert.ok(texte(FALL_80).includes(PRUEFZEILE));
  for (const z of zeilen) assert.equal(z.text.length, 48, JSON.stringify(z.text));
});

test('Blatt reihenfolge: Ueberschrift, Leerzeile, Zahl, Leerzeile, Pruefzeile, Modell, Linie, Hinweis', () => {
  assert.equal(escPosPrintableText(messageText('print.test_ruler_hint'), 'replacement'), HINWEIS);
  assert.deepEqual(texte(FALL_58), [UEBERSCHRIFT, '', '47', '', PRUEFZEILE, 'TM-T20III']);
  assert.deepEqual(texte(FALL_80), [UEBERSCHRIFT, '', '47', '', PRUEFZEILE, 'TM-T20III', '|' + '-'.repeat(46) + '|', HINWEIS]);
});

test('Linie: Zeichen je Zeile minus zwei Striche zwischen zwei Balken, je Papier', () => {
  const linie = (p: 'mm58' | 'mm80') => texte({ ...FALL_80, paperSize: p }).find((t) => t.startsWith('|'))!;
  assert.equal(linie('mm58'), '|' + '-'.repeat(30) + '|');
  assert.equal(linie('mm80'), '|' + '-'.repeat(46) + '|');
});

test('Ohne Modell fehlt die Modellzeile', () => {
  assert.deepEqual(texte({ ...FALL_58, model: null }), [UEBERSCHRIFT, '', '47', '', PRUEFZEILE]);
  assert.deepEqual(texte({ ...FALL_58, model: '   ' }), [UEBERSCHRIFT, '', '47', '', PRUEFZEILE]);
});

test('Bytes: Zahl in doppelter Groesse (GS ! 0x11), danach die Zahl, Pruefzeile mit echten Bytes der Tabelle', () => {
  const b = printerCheckSheetBytes(FALL_58);
  const gross = finde(b, [0x1d, 0x21, 0x11]);
  assert.ok(gross >= 0, 'GS ! 0x11');
  const zahl = finde(b, [0x34, 0x37, 0x0a], gross);
  assert.ok(zahl > gross, 'Zahl 47 nach GS ! 0x11');
  // Dazwischen nur FS . und ESC t n, kein Text.
  assert.deepEqual(Array.from(b.subarray(gross + 3, zahl)), [0x1c, 0x2e, 0x1b, 0x74, 0x10]);
  assert.ok(finde(b, [0xc4, 0x20, 0xd6, 0x20, 0xdc, 0x20, 0xe4, 0x20, 0xf6, 0x20, 0xfc, 0x20, 0xdf, 0x20, 0x80]) >= 0, 'Pruefzeile in WPC1252');
});

test('Zeichensatz: ausser ESC t n und der Pruefzeile sind die Bytes in jeder Tabelle gleich und ASCII', () => {
  const sonderzeichen: PrinterCheckSheetInput = { ...FALL_80, model: 'Café Señor Øre – „Küche“ € § ° ™ 😀' };
  for (const eingabe of [FALL_80, FALL_UMBRUCH, FALL_PC437, sonderzeichen]) {
    const ohne = (tabelle: (typeof CODE_TABLES)[number]): string => {
      const b = flach(printerCheckSheetBytes({ ...eingabe, codePage: tabelle.id }));
      const pruefzeile = flach(encodeForCodeTable(PRUEFZEILE, tabelle.id));
      assert.equal(b.split(pruefzeile).length, 2, `Pruefzeile genau einmal in ${tabelle.id}`);
      const escT = '1b74' + tabelle.escT.toString(16).padStart(2, '0');
      return b.replace(pruefzeile, '<pruefzeile>').split(escT).join('<esc t>');
    };
    const vorbild = ohne(CODE_TABLES[0]!);
    for (const tabelle of CODE_TABLES) assert.equal(ohne(tabelle), vorbild, tabelle.id);
    // Jede Zeile ausser der Pruefzeile ist druckbares ASCII: kein Zeichensalat bei einer anderen echten Tabelle.
    for (const zeile of texte(eingabe)) {
      if (zeile !== PRUEFZEILE) assert.match(zeile, /^[\x20-\x7e]*$/, zeile);
    }
  }
});

test('PC437: Modell und Hinweis werden vor dem Umbruch druckbar, die Pruefzeile steht in der Tabelle', () => {
  assert.deepEqual(texte(FALL_PC437), [
    UEBERSCHRIFT, '', '83', '', PRUEFZEILE,
    'Bondrucker Groesse 58 Kuechenbon', 'Xae', '|' + '-'.repeat(30) + '|',
    'Linie in einer Zeile? Sonst 58', 'mm waehlen.',
  ]);
  const b = printerCheckSheetBytes(FALL_PC437);
  const escT = finde(b, [0x1b, 0x74]);
  assert.deepEqual(Array.from(b.subarray(escT, escT + 3)), [0x1b, 0x74, 0x00], 'ESC t 0 (PC437)');
  // Umlaute je ein Byte, das fehlende Euro als EUR.
  assert.ok(finde(b, [0x8e, 0x20, 0x99, 0x20, 0x9a, 0x20, 0x84, 0x20, 0x94, 0x20, 0x81, 0x20, 0xe1, 0x20, 0x45, 0x55, 0x52, 0x0a]) >= 0);
});

test('codePage: Namen der Kassen werden ausdruecklich abgebildet, Unbekanntes wirft', () => {
  const golden = (name: string): string => readFileSync(pfad(`${name}.hex`), 'utf8');
  // Einstellung codePage der Geraete und des Druckerkatalogs (PosCodePage), PosCodeTable der Web-Kasse.
  assert.equal(hex(printerCheckSheetBytes({ ...FALL_80, codePage: 'CP1252' })), golden('mm80'));
  assert.equal(hex(printerCheckSheetBytes({ ...FALL_PC437, codePage: 'CP437' })), golden('mm58-pc437'));
  assert.deepEqual(printerCheckSheet({ ...FALL_PC437, codePage: 'CP437' }), printerCheckSheet(FALL_PC437));
  for (const tabelle of CODE_TABLES) {
    assert.doesNotThrow(() => printerCheckSheetBytes({ ...FALL_58, codePage: tabelle.id }), tabelle.id);
  }
  for (const falsch of ['cp437', 'cp1252', 'CP850', 'WPC1252', '', 'utf8', undefined, null]) {
    const codePage = falsch as unknown as PosCodeTable;
    assert.throws(() => printerCheckSheetBytes({ ...FALL_58, codePage }), RangeError, String(falsch));
    assert.throws(() => printerCheckSheet({ ...FALL_58, codePage }), RangeError, String(falsch));
  }
});

test('Modell: Steuerzeichen werden Leerzeichen, nie Befehle an den Drucker', () => {
  const mitSteuerzeichen = { ...FALL_80, model: 'TM\nT20\x1bp' };
  assert.deepEqual(texte(mitSteuerzeichen).slice(5, 6), ['TM T20 p']);
  const b = printerCheckSheetBytes(mitSteuerzeichen);
  assert.equal(finde(b, [0x1b, 0x70]), -1, 'kein ESC p (Lade)');
  assert.deepEqual(b, printerCheckSheetBytes({ ...FALL_80, model: 'TM T20 p' }));
  for (const c of [...Array.from({ length: 0x20 }, (_, i) => i), 0x7f]) {
    assert.deepEqual(texte({ ...FALL_58, model: `A${String.fromCharCode(c)}B` }).slice(5), ['A B'], `0x${c.toString(16)}`);
  }
  // Nur Steuerzeichen: keine Modellzeile.
  assert.deepEqual(texte({ ...FALL_58, model: '\x1b\x07\r\n\t' }), [UEBERSCHRIFT, '', '47', '', PRUEFZEILE]);
});

test('Modell: ganz ASCII, „Café“ druckt auf jeder Tabelle dieselben Bytes', () => {
  assert.deepEqual(texte({ ...FALL_58, model: 'Café' }).slice(5), ['Caf?']);
  assert.deepEqual(texte({ ...FALL_80, model: 'Café Señor Øre – „Küche“ € § ° ™ 😀' }).slice(5, 6), [
    'Caf? Se?or ?re - "Kueche" EUR Par. Grad TM',
  ]);
  const ohneEscT = (tabelle: (typeof CODE_TABLES)[number]): string => {
    const b = flach(printerCheckSheetBytes({ ...FALL_58, model: 'Café', codePage: tabelle.id }));
    return b.replace(flach(encodeForCodeTable(PRUEFZEILE, tabelle.id)), '<pruefzeile>').split('1b74' + tabelle.escT.toString(16).padStart(2, '0')).join('<esc t>');
  };
  for (const tabelle of CODE_TABLES) {
    const b = ohneEscT(tabelle);
    assert.equal(b, ohneEscT(CODE_TABLES[0]!), tabelle.id);
    assert.ok(b.includes('436166' + '3f' + '0a'), `Caf? in ${tabelle.id}`);
  }
});

test('Modell: auf 64 Zeichen gekappt, Bindestriche brechen wie im Dart-Zwilling', () => {
  // Gekappt wird nach dem Druckbarmachen: 64 mal ß sind 128 Zeichen ss, auf dem Papier stehen 64.
  const ss = texte({ ...FALL_80, model: 'ß'.repeat(64) }).slice(5, -2);
  assert.deepEqual(ss, ['s'.repeat(48), 's'.repeat(16)]);
  assert.ok(ss.join('').length <= 64);
  assert.deepEqual(texte({ ...FALL_80, model: 'X'.repeat(70) }).slice(5, 7), ['X'.repeat(48), 'X'.repeat(16)]);
  assert.deepEqual(texte({ ...FALL_58, model: 'X'.repeat(70) }).slice(5), ['X'.repeat(32), 'X'.repeat(32)]);
  assert.deepEqual(texte({ ...FALL_58, model: '  ' + 'Y'.repeat(64) + 'Z  ' }).slice(5), ['Y'.repeat(32), 'Y'.repeat(32)]);
  assert.deepEqual(texte({ ...FALL_58, model: 'TM-T20III-Kassendrucker-Kuechenbon-Serie-58' }).slice(5), [
    'TM-T20III-Kassendrucker-', 'Kuechenbon-Serie-58',
  ]);
});

test('Zahl: nur ganze Zahlen von 10 bis 99, sonst RangeError', () => {
  for (const gut of [10, 47, 99]) {
    assert.doesNotThrow(() => printerCheckSheet({ ...FALL_58, number: gut }));
    assert.doesNotThrow(() => printerCheckSheetBytes({ ...FALL_58, number: gut }));
  }
  for (const falsch of [9, 100, 0, -47, 47.5, Number.NaN, Number.POSITIVE_INFINITY, '47' as unknown as number]) {
    assert.throws(() => printerCheckSheet({ ...FALL_58, number: falsch }), RangeError, String(falsch));
    assert.throws(() => printerCheckSheetBytes({ ...FALL_58, number: falsch }), RangeError, String(falsch));
  }
});

test('nextPrinterCheckNumber: Grenzen', () => {
  assert.equal(nextPrinterCheckNumber(null, () => 0), 10);
  assert.equal(nextPrinterCheckNumber(null, () => 0.999999), 99);
  assert.equal(nextPrinterCheckNumber(10, () => 0), 11);
  assert.equal(nextPrinterCheckNumber(99, () => 0.999999), 98);
});

test('nextPrinterCheckNumber: Zufall ausserhalb von [0, 1) wird geklemmt, nicht Endliches wirft', () => {
  assert.equal(nextPrinterCheckNumber(null, () => -0.5), 10);
  assert.equal(nextPrinterCheckNumber(null, () => 1), 99);
  assert.equal(nextPrinterCheckNumber(null, () => 1.5), 99);
  assert.equal(nextPrinterCheckNumber(10, () => -3), 11);
  assert.equal(nextPrinterCheckNumber(99, () => 7), 98);
  for (const falsch of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => nextPrinterCheckNumber(null, () => falsch), RangeError, String(falsch));
    assert.throws(() => nextPrinterCheckNumber(47, () => falsch), RangeError, String(falsch));
  }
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
    UEBERSCHRIFT, '', '47', '', PRUEFZEILE,
    'Bonblitz Kassendrucker Serie 58', 'Modell X', '|' + '-'.repeat(30) + '|',
    'Linie in einer Zeile? Sonst 58', 'mm waehlen.',
  ]);
});
