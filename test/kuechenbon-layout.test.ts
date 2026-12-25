import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { kitchenSlipLayout, type KitchenSlip } from '../src/pos/index.js';
import { eposPrintXml, escPosLayoutBytes, gridToText, receiptSheet, renderReceiptGrid } from '../src/receipt/index.js';

/** Kuechenbon der Lieferplattformen: `fixtures/kitchen-slip-cases.json` haelt Eingabe und Papier (32/48 Zeichen); Dart-Zwilling folgt. */
interface Fall { name: string; slip: KitchenSlip; grid32: string[]; grid48: string[] }
const FAELLE = JSON.parse(readFileSync(new URL('../../fixtures/kitchen-slip-cases.json', import.meta.url), 'utf8')).cases as Fall[];
const fall = (n: string): KitchenSlip => FAELLE.find((f) => f.name === n)!.slip;
const zeilen = (s: KitchenSlip, n: number): string[] => gridToText(renderReceiptGrid(kitchenSlipLayout(s), { charsPerLine: n })).split('\n').map((z) => z.trimEnd());

for (const f of FAELLE) {
  test(`Kuechenbon ${f.name}: 32 und 48 Zeichen wie aufgenommen`, () => {
    assert.deepEqual(zeilen(f.slip, 32), f.grid32);
    assert.deepEqual(zeilen(f.slip, 48), f.grid48);
  });
}

test('Kein Wort einer Notiz geht verloren, auf beiden Papieren', () => {
  const s = fall('long_notes');
  const soll = [s.kitchenNote!, ...s.otherNotes!, ...s.items.flatMap((i) => [i.name, ...i.notes!])].join(' ').split(/\s+/);
  for (const n of [32, 48]) {
    const papier = zeilen(s, n).join(' ').replace(/\s+/g, ' ');
    for (const wort of soll) assert.ok(papier.includes(wort), `${n}: ${wort}`);
  }
});

test('Notizen stehen fett, Zusaetze nicht', () => {
  const l = kitchenSlipLayout(fall('own_driver')).lines;
  const fett = (t: string): unknown => { const z = l.find((x) => x.kind === 'text' && x.text.includes(t)); return z?.kind === 'text' ? z.bold : null; };
  assert.equal(fett('ohne Zwiebel'), true);
  assert.equal(fett('Bitte ohne Koriander'), true);
  assert.equal(fett('Extra Hummus'), false);
});

test('Die Nummer steht doppelt gross: Blatt, Bondrucker, ePOS', () => {
  const l = kitchenSlipLayout(fall('own_driver'));
  const gross = receiptSheet(l).blocks.filter((b) => b.kind === 'line' && b.doubleSizeLead !== undefined);
  assert.deepEqual(gross.map((b) => (b.kind === 'line' ? [b.text.trim(), b.doubleSizeLead] : null)), [['4821', 32]]);
  const hex = Buffer.from(escPosLayoutBytes(l)).toString('hex');
  const an = hex.indexOf('1d2111');
  assert.ok(an > 0 && hex.indexOf('34383231', an) > an, 'GS ! 0x11 vor der Nummer');
  assert.ok(hex.indexOf('1d2100', an) > 0, 'danach wieder einfach');
  assert.match(eposPrintXml(l), /<text align="center"\/>\n<text width="2" height="2" em="true">4821&#10;<\/text>\n<text width="1" height="1" em="false"\/>\n<text align="left"\/>/);
});

test('Eine lange Nummer bricht um, statt ueber den Rand zu laufen', () => {
  const z = receiptSheet(kitchenSlipLayout({ ...fall('own_driver'), number: 'ABCDEFGHIJKLMNOPQRSTUVWX' })).blocks.filter((b) => b.kind === 'line' && b.doubleSizeLead !== undefined);
  assert.deepEqual(z.map((b) => (b.kind === 'line' ? b.text.trim() : '')), ['ABCDEFGHIJKLMNOP', 'QRSTUVWX']);
});
