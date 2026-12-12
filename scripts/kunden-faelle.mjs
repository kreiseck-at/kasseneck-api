// Prueffaelle Kunde am Beleg: aus dem Backend (functions/test/unit/fixtures/kunde-am-beleg-faelle.json, Server rechnet
// und druckt danach) in die englische Draht-Form. `lines` ist receiptCustomerLines mit ausgeschriebenem Land; dazu die
// Faelle des Hinweises (receiptCustomerHint), gerechnet mit dem gebauten Paket. Der Dart-Zwilling muss dasselbe liefern.
// Aufruf: KASSENECK_BACKEND=<Backend-Checkout> npm run fixtures:kunden (bewusst, nie automatisch).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { receiptCustomerHint } from '../dist/esm/pos/index.js';

const backend = process.env.KASSENECK_BACKEND;
if (!backend) throw new Error('KASSENECK_BACKEND fehlt (Pfad zum Backend-Checkout)');
const quelle = JSON.parse(readFileSync(join(backend, 'functions/test/unit/fixtures/kunde-am-beleg-faelle.json'), 'utf8'));

const kunde = ({ uid, ...rest }) => ({ ...rest, ...(uid === undefined ? {} : { vatId: uid }) });
const lineCases = quelle.faelle.map((f) => ({ name: f.name, customer: kunde(f.kunde), print: f.drucken, amountCents: f.betragCents, lines: f.zeilen }));

const firma = { type: 'company', name: 'Max Hollerer GmbH', street: 'Lindengasse', houseNumber: '7', zip: '8010', city: 'Graz', country: 'AT', vatId: 'ATU12345675' };
const livia = { type: 'private', name: 'Livia Lindmayr', street: null, houseNumber: null, zip: null, city: null, country: 'AT', vatId: null };
const hinweise = [
  ['400,00 € ohne Kunden', null, false, 40000],
  ['400,01 € ohne Kunden', null, false, 40001],
  ['Kunde gewaehlt, aber nicht auf dem Beleg', livia, false, 40001],
  ['400,00 € mit Namen', livia, true, 40000],
  ['400,01 € ohne Anschrift', livia, true, 40001],
  ['Anschrift ohne Ort', { ...livia, street: 'Lindengasse', zip: '8010' }, true, 40001],
  ['Anschrift ohne Hausnummer genuegt', { ...livia, street: 'Dorf 1', zip: '8010', city: 'Graz' }, true, 40001],
  ['Privatperson ueber 10.000 € braucht keine UID', { ...livia, street: 'Dorf 1', zip: '8010', city: 'Graz' }, true, 2000000],
  ['Firma mit allem', firma, true, 1000001],
  ['Firma ohne UID bis 10.000,00 €', { ...firma, vatId: null }, true, 1000000],
  ['Firma ohne UID ueber 10.000,00 €', { ...firma, vatId: null }, true, 1000001],
  ['Rueckgabe', null, false, -50000],
];
const hintCases = hinweise.map(([name, customer, print, amountCents]) => ({ name, customer, print, amountCents, hint: receiptCustomerHint({ customer, print, amountCents }) }));

const ziel = new URL('../fixtures/customer-on-receipt-cases.json', import.meta.url);
writeFileSync(ziel, `${JSON.stringify({ lineCases, hintCases }, null, 2)}\n`);
console.log(`Kunde am Beleg geschrieben: ${lineCases.length} Zeilenfaelle, ${hintCases.length} Hinweisfaelle`);
