// Gemeinsame Prueffaelle des Pruefbons zum Verbinden eines Druckers fuer den
// Dart-Zwilling: die Zeilen (Bildschirm) und die ESC/POS-Bytes, vier Faelle:
// 80 mm mit Pruefzeile-Linie, 58 mm ohne, 58 mm mit langem Modellnamen
// (Umbruch) und 58 mm in PC437 mit einem Modell, das beim Druckbarmachen
// laenger wird. Geschrieben werden fuenf Dateien unter fixtures/expected/:
// printer-check-sheet.lines.json und je Fall printer-check-sheet.<fall>.hex.
// Aufruf: `npm run fixtures:pruefbon` (bewusst, nie automatisch). Nach dem
// Erzeugen von Hand gegen die Spec pruefen (zweistellige Zahl, GS ! 0x11,
// Umlaute der Pruefzeile in der Tabelle, alles andere ASCII).
import { writeFileSync } from 'node:fs';
import { printerCheckSheet, printerCheckSheetBytes } from '../dist/esm/receipt/index.js';

const hex = (bytes) => {
  const teile = [];
  for (let i = 0; i < bytes.length; i += 32) teile.push(Array.from(bytes.subarray(i, i + 32), (b) => b.toString(16).padStart(2, '0')).join(''));
  return teile.join('\n') + '\n';
};
const ziel = (name) => new URL(`../fixtures/expected/printer-check-sheet.${name}`, import.meta.url);

const faelle = {
  mm80: { number: 47, paperSize: 'mm80', codePage: 'wpc1252', model: 'TM-T20III', checkLine: true },
  mm58: { number: 47, paperSize: 'mm58', codePage: 'wpc1252', model: 'TM-T20III', checkLine: false },
  // Langer Modellname und Linie auf 58 mm: Modellzeile und Hinweis brechen um (gleicher Umbruch in npm und Dart).
  'mm58-umbruch': { number: 47, paperSize: 'mm58', codePage: 'wpc1252', model: 'Bonblitz Kassendrucker Serie 58 Modell X', checkLine: true },
  // Tabelle ausser WPC1252, Modell genau 32 Zeichen breit, das druckbar (oe, ue, ae) laenger wird und umbricht.
  'mm58-pc437': { number: 83, paperSize: 'mm58', codePage: 'pc437', model: 'Bondrucker Größe 58 Küchenbon Xä', checkLine: true },
};
const lines = {};
for (const [name, input] of Object.entries(faelle)) {
  lines[name] = { input, sheet: printerCheckSheet(input) };
  writeFileSync(ziel(`${name}.hex`), hex(printerCheckSheetBytes(input)));
}
writeFileSync(ziel('lines.json'), JSON.stringify(lines, null, 2) + '\n');
console.log(`Pruefbon-Prueffaelle geschrieben: lines.json, ${Object.keys(faelle).map((n) => `${n}.hex`).join(', ')}`);
