#!/usr/bin/env node
/**
 * Erzeugt `fixtures/foreign-tax-generated.json`: Belege mit Umsatzsteuer anderer Laender, gerechnet mit dem **echten
 * Backend-Code** (Zahlbetrag, Trinkgeld, Gutscheine, Storno) in derselben Reihenfolge wie `createReceipt` und
 * `cancelReceipt`. Die Satzlisten sind so gewaehlt, dass sich die Laender ueberschneiden (10 % in Oesterreich und in
 * Italien, 19 % in Oesterreich und in Deutschland): wer nach dem Satz allein zusammenfasst, rechnet hier falsch.
 *
 * Aufruf: `KASSENECK_BACKEND=../kasseneck node scripts/v3-ausland-generieren.mjs`. Fester Seed: zwei Laeufe gegen
 * denselben Backend-Stand ergeben dieselben Bytes. Das Backend wird nur gelesen.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const SEED = 20270102;
const ANZAHL = { due: 250, voucher: 120, cancellation: 250 };
const backend = resolve(process.env.KASSENECK_BACKEND ?? '../kasseneck');
const kern = (datei) => resolve(backend, 'functions/gemeinsam', datei);
const QUELLEN = ['beleg-ausland.js', 'beleg-toepfe.js', 'tip-core.js', 'zahlungen-core.js', 'gutschein-beleg.js', 'storno-core.js', 'storno-rabatt.js', 'storno-teilbetrag.js', 'rabatt-verteilung.js'];
const require = createRequire(kern('beleg-toepfe.js'));
const [, belegToepfe, tipCore, zahlungen, gutscheinBeleg, stornoCore, stornoRabatt, teilbetrag] = QUELLEN.map((d) => require(kern(d)));

// mulberry32: klein, deterministisch, ueberall gleich.
let a = SEED >>> 0;
function r() {
  a = (a + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const ganz = (min, max) => min + Math.floor(r() * (max - min + 1));
const eins = (liste) => liste[Math.floor(r() * liste.length)];
const ja = (p) => r() < p;

const MENGEN = [0.5, 0.25, 0.125, 0.333, 0.7, 1.5, 2.5];
const INLAND = [20, 10, 10, 13, 0, 19];
const AUSLAND = [
  { vatCountry: 'IT', vatRate: 10 }, { vatCountry: 'IT', vatRate: 10 }, { vatCountry: 'DE', vatRate: 19 }, { vatCountry: 'DE', vatRate: 7 },
  { vatCountry: 'CH', vatRate: 8.1 }, { vatCountry: 'CZ', vatRate: 12 }, { vatCountry: 'IT', vatRate: 0, vatExemption: 'international_transport' },
];
const BLOCK = { IT: { weg: 'registriert' }, DE: { weg: 'registriert' }, CH: { weg: 'registriert' }, CZ: { weg: 'oss' } };
const CODE = '5TD5-9ECF-5KN2';
const HEUTE = '2027-01-02';
const JETZT = 1_700_000_000_000;

const preis = () => (ja(0.3) ? ganz(1, 99) : ganz(1, 9000));
const inland = (menge) => ({ name: 'P', quantity: menge, priceCents: preis(), vatRate: eins(INLAND) });
const fahrt = (menge) => ({ name: 'F', quantity: menge, priceCents: preis(), kind: 'passenger_transport', ...eins(AUSLAND) });
/** Zwei bis fuenf Positionen, mindestens eine mit der Steuer eines anderen Landes. */
function korb({ ganzeMengen = false } = {}) {
  const menge = () => (!ganzeMengen && ja(0.4) ? eins(MENGEN) : ganz(1, 3));
  const items = [fahrt(menge())];
  for (let k = ganz(1, 4); k > 0; k--) items.push(ja(0.5) ? inland(menge()) : fahrt(menge()));
  return items;
}
const land = (p) => (p.vatCountry ? { steuerLand: p.vatCountry, ...(p.vatExemption ? { befreiung: p.vatExemption } : {}) } : {});
const tief = (x) => JSON.parse(JSON.stringify(x));
const innen = (items) => belegToepfe.interneForm(items.map((p) => ({
  name: p.name, quantity: p.quantity, unitPriceCents: p.priceCents, vatRate: p.vatRate, ...(p.kind ? { kind: p.kind } : {}), ...(p.articleId ? { articleId: p.articleId } : {}), ...land(p),
})), []).items;

const TOEPFE = ['amountRateStandard', 'amountRateReduced1', 'amountRateReduced2', 'amountRateZero', 'amountRateSpecial', 'amountRatOthers'];
/** Toepfe ohne Betrag fehlen, sonst waere die Datei doppelt so gross. */
const ergebnis = (due, t) => ({ dueCents: due, counterDeltaCents: t.zaehlerDeltaCents, bucketsCents: Object.fromEntries(TOEPFE.map((b) => [b, Math.round(t[b] * 100)]).filter(([, cents]) => cents !== 0)) });
function mitTrinkgeld(items, { tip, tipRecipient }) {
  if (tip == null) return items;
  const empfaenger = [{ registerUserId: 'ru', name: 'L', inhaber: tipRecipient === 'owner', cents: tip }];
  const gebaut = tipCore.buildTipItems({ tip: { cents: tip, paymentMethod: 'cash', recipients: null }, receiptItems: items, empfaenger, steuerAusland: BLOCK });
  if (gebaut.error) throw new Error(gebaut.error);
  return [...items, ...gebaut.items];
}
const trinkgeld = () => (ja(0.5) ? { tip: ganz(1, 900), tipRecipient: ja(0.7) ? 'owner' : 'staff' } : {});

// --- Zahlbetrag ------------------------------------------------------------------------------------------------------
function rechneZahlbetrag(input) {
  const items = mitTrinkgeld(innen(input.items), input);
  const { vouchers } = belegToepfe.interneForm([], tief(input.vouchers));
  const t = belegToepfe.belegToepfe(items, vouchers, BLOCK);
  return ergebnis(zahlungen.zahlbetragCents(t, vouchers, 'standard'), t);
}
const promo = (valueCents) => ({ action: 'redeem', type: 'promo', valueCents });
const due = [
  { name: 'same_rate_half_cents', input: { items: [{ name: 'P', quantity: 0.5, priceCents: 29, vatRate: 10 }, { name: 'F', quantity: 0.5, priceCents: 29, kind: 'passenger_transport', vatCountry: 'IT', vatRate: 10 }], vouchers: [] } },
  { name: 'same_rate_promo', input: { items: [{ name: 'P', quantity: 1, priceCents: 1000, vatRate: 10 }, { name: 'F', quantity: 1, priceCents: 1001, kind: 'passenger_transport', vatCountry: 'IT', vatRate: 10 }], vouchers: [promo(333)] } },
  { name: 'same_rate_owner_tip', input: { items: [{ name: 'P', quantity: 1, priceCents: 1000, vatRate: 10 }, { name: 'F', quantity: 1, priceCents: 1000, kind: 'passenger_transport', vatCountry: 'IT', vatRate: 10 }], vouchers: [], tip: 101, tipRecipient: 'owner' } },
  ...Array.from({ length: ANZAHL.due }, (_, i) => ({
    name: `due_${i}`,
    input: { items: korb(), vouchers: ja(0.4) ? [promo(ganz(1, 4000))] : ja(0.2) ? [{ action: 'redeem', type: 'value', valueCents: ganz(1, 500) }] : [], ...trinkgeld() },
  })),
].map((f) => ({ ...f, expected: rechneZahlbetrag(f.input) }));

// --- Gutscheine ------------------------------------------------------------------------------------------------------
const ART = { mehrzweck: 'multi_purpose', einzweck: 'single_purpose', leistung: 'service', aktion: 'promotion' };
function gutscheinFall(art, items, { satzBp, betrag, positionen, rabattCents, kleinunternehmer = false, ...rest }) {
  const g = {
    art, status: 'aktiv', codeEnde: '5KN2', kleinunternehmer, gueltigkeit: { muster: 'unbefristet' }, saldoCents: 99999, ...(satzBp !== undefined ? { satzBp } : {}),
    ...(rabattCents ? { rabattCents } : {}), ...(positionen ? { stueck: 9, stueckOffen: 9, artikel: { id: 'item_mani', name: 'M', satzBp: 1000, preisCents: 3500 } } : {}),
  };
  const check = {
    type: ART[art], status: 'active', codeSuffix: '5KN2', balanceCents: 99999, ...(satzBp !== undefined ? { vatRateBp: satzBp } : {}), ...(rabattCents ? { discountCents: rabattCents } : {}),
    ...(positionen ? { remainingQuantity: 9, article: { id: 'item_mani', name: 'M', vatRateBp: 1000, priceCents: 3500 } } : {}), ...(kleinunternehmer ? { exempt: true } : {}),
  };
  const mit = (innenForm) => ({
    type: innenForm ? art : ART[art], action: 'redeem', code: CODE, ...(innenForm ? { gutscheinId: 'g' } : {}),
    ...(betrag ? { [innenForm ? 'betragCents' : 'amountCents']: betrag } : {}), ...(positionen ? { [innenForm ? 'positionen' : 'positions']: positionen } : {}),
  });
  const input = { items, vouchers: [mit(false)], voucherInfo: [{ code: CODE, check }], today: HEUTE, ...rest };
  const alle = mitTrinkgeld(innen(items), input);
  const plan = gutscheinBeleg.plane({ items: alle, vouchers: [mit(true)], gutscheine: { g }, sorten: {}, heute: HEUTE, receiptType: 'standard', kleinunternehmer: false, steuerAusland: BLOCK });
  if (plan.fehler) return { input, expected: { voucherError: plan.fehler } };
  const alt = plan.vouchers.filter((v) => v.type === 'value' || v.type === 'promo');
  return { input, expected: ergebnis(gutscheinBeleg.zahlbetrag(plan.items, plan.vouchers, 'standard', BLOCK), belegToepfe.belegToepfe(plan.items, alt, BLOCK)) };
}
const ZEHN = [{ name: 'P', quantity: 1, priceCents: 1000, vatRate: 10 }, { name: 'F', quantity: 1, priceCents: 3000, kind: 'passenger_transport', vatCountry: 'IT', vatRate: 10 }];
const MANI = [{ name: 'M', quantity: 1, priceCents: 3500, vatRate: 10, articleId: 'item_mani' }, { ...ZEHN[1], articleId: 'item_mani' }];
function zufallsGutschein() {
  const items = korb();
  const art = eins(['einzweck', 'einzweck', 'mehrzweck', 'aktion']);
  const summe = items.reduce((s, p) => s + Math.round(p.quantity * p.priceCents), 0);
  const ziel = eins(items);
  const betrag = ganz(1, Math.max(1, ja(0.6) ? Math.round(ziel.quantity * ziel.priceCents) : summe));
  if (art === 'aktion') return gutscheinFall(art, items, { rabattCents: betrag, ...trinkgeld() });
  const kleinunternehmer = art === 'einzweck' && ja(0.2);
  return gutscheinFall(art, items, { betrag, ...(art === 'einzweck' ? { satzBp: kleinunternehmer ? 0 : Math.round(ziel.vatRate * 100), kleinunternehmer } : {}), ...trinkgeld() });
}
const voucher = [
  { name: 'single_purpose_covers_austria', ...gutscheinFall('einzweck', ZEHN, { satzBp: 1000, betrag: 1000 }) },
  { name: 'single_purpose_never_abroad', ...gutscheinFall('einzweck', ZEHN, { satzBp: 1000, betrag: 1001 }) },
  { name: 'multi_purpose_covers_all', ...gutscheinFall('mehrzweck', ZEHN, { betrag: 4000 }) },
  { name: 'service_on_austrian_line', ...gutscheinFall('leistung', MANI, { positionen: [0] }) },
  { name: 'service_never_abroad', ...gutscheinFall('leistung', MANI, { positionen: [1] }) },
  ...Array.from({ length: ANZAHL.voucher }, (_, i) => ({ name: `voucher_${i}`, ...zufallsGutschein() })),
];

// --- Storno ----------------------------------------------------------------------------------------------------------
/** Ein Storno wie in cancelReceipt mit `prorateDiscount: true`. `wunsch` undefined = alles, was offen ist. */
function storniere(beleg, wunsch) {
  const eintraege = stornoCore.aktiveEintraege(beleg, JETZT);
  const rest = stornoCore.restmengen(beleg, JETZT);
  const { mengen: mengenWunsch, betraege } = teilbetrag.teile(wunsch);
  const gewaehlt = betraege.length && !mengenWunsch.length ? rest.map(() => 0) : stornoCore.pruefeWunsch(rest, mengenWunsch);
  const { mengen, rabattCents } = stornoRabatt.plane(beleg.items, { eintraege, rest, mengen: gewaehlt, betraege, anteilig: true, steuerAusland: BLOCK });
  const teil = teilbetrag.plane(beleg, { eintraege, rest, mengen, betraege, rabattCents });
  if (teil === teilbetrag.KEIN_TEILBETRAG) stornoRabatt.pruefeBezahlt(beleg.items, { eintraege, mengen, rabattCents, steuerAusland: BLOCK });
  const positionen = [
    ...stornoCore.stornoPositionen(beleg.items, mengen.map((q, i) => (rabattCents[i] === undefined ? q : 0)), beleg),
    ...stornoRabatt.positionen(beleg.items, rabattCents, BLOCK), ...teil.positionen,
  ];
  const items = mengen.map((quantity, index) => ({ index, quantity, ...(rabattCents[index] !== undefined ? { rabattCents: rabattCents[index] } : {}), ...teil.felder[index] }))
    .filter((x) => x.quantity !== 0 || x.betragCents > 0 || x.rabattCents > 0);
  return {
    refundCents: 0 - stornoCore.stornoZahlbetrag(positionen, [], BLOCK),
    discountCents: beleg.items.map((it, i) => (!stornoRabatt.istRabattzeile(it) ? 0 : rabattCents[i] !== undefined ? rabattCents[i] : Math.round(mengen[i] * -it.priceOneCents))),
    eintrag: { receiptId: 's', at: JETZT, by: null, note: null, items },
  };
}
/** Was je Position als Betrag ginge: der Server nennt es, wenn jemand zu viel verlangt. */
function erstattbar(beleg) {
  const lage = { eintraege: stornoCore.aktiveEintraege(beleg, JETZT), rest: stornoCore.restmengen(beleg, JETZT), mengen: beleg.items.map(() => 0) };
  for (let index = 0; index < beleg.items.length; index++) {
    try {
      teilbetrag.plane(beleg, { ...lage, betraege: [{ index, betragCents: 1e12 }] });
    } catch (fehler) {
      const rest = fehler.remainingCents ?? fehler.daten?.remainingCents ?? fehler.extra?.remainingCents ?? fehler.details?.remainingCents;
      if (rest) return rest;
    }
  }
  return beleg.items.map(() => 0);
}
const nachAussen = ({ index, quantity, rabattCents, betragCents, ausgleichCents }) => ({
  index, quantity, ...(rabattCents !== undefined ? { discountCents: rabattCents } : {}), ...(betragCents !== undefined ? { amountCents: betragCents } : {}), ...(ausgleichCents !== undefined ? { alreadyRefundedCents: ausgleichCents } : {}),
});
function zufallsWunsch(beleg) {
  const rest = stornoCore.restmengen(beleg, JETZT);
  const frei = erstattbar(beleg);
  const raus = [];
  beleg.items.forEach((it, index) => {
    if (it.kind === 'discount' || ja(0.45)) return;
    if (frei[index] > 0 && ja(0.4)) raus.push({ index, betragCents: ganz(1, frei[index]) });
    else if (rest[index] >= 1) raus.push({ index, quantity: ganz(1, Math.floor(rest[index])) });
  });
  return raus.length ? raus : undefined;
}
function stornoBeleg() {
  const items = korb({ ganzeMengen: ja(0.7) });
  if (ja(0.7)) {
    // Nachlass je Gruppe, wie ihn `distributeDiscount` baut; selten mehr, als eine Position traegt.
    for (const p of [eins(items), ...(ja(0.5) ? [eins(items)] : [])]) {
      const hoechstens = Math.round(p.quantity * p.priceCents);
      const { vatCountry, vatExemption, vatRate } = p;
      if (hoechstens > 1) items.push({ name: 'R', quantity: 1, priceCents: -ganz(1, Math.ceil(hoechstens / 2)), vatRate, kind: 'discount', ...(vatCountry ? { vatCountry } : {}), ...(vatExemption ? { vatExemption } : {}) });
    }
  }
  return items;
}
function stornoFall(name, items, wuensche) {
  let beleg = { receiptType: 'standard', items: innen(items), cancellations: [], steuerAusland: BLOCK };
  const frueher = wuensche.slice(0, -1);
  for (const w of frueher) beleg = { ...beleg, cancellations: [...beleg.cancellations, storniere(beleg, w(beleg)).eintrag] };
  const wunsch = wuensche.at(-1)(beleg);
  const s = storniere(beleg, wunsch);
  return {
    name,
    items,
    cancellations: beleg.cancellations.map((e) => e.items.map(nachAussen)),
    cancel: wunsch === undefined ? null : wunsch.map(({ index, quantity, betragCents }) => ({ index, ...(betragCents ? { amountCents: betragCents } : { quantity }) })),
    expected: { remaining: stornoCore.restmengen(beleg, JETZT), refundableAmountsCents: erstattbar(beleg), discountCents: s.discountCents, refundCents: s.refundCents },
  };
}
const fest = (w) => () => w;
const ZEHN_RABATT = [...ZEHN, { name: 'R', quantity: 1, priceCents: -300, vatRate: 10, kind: 'discount', vatCountry: 'IT' }];
const cancellation = [
  stornoFall('amount_abroad_leaves_austria', ZEHN, [fest([{ index: 1, betragCents: 3000 }]), fest([{ index: 0, betragCents: 1000 }])]),
  stornoFall('discount_abroad_stays_abroad', ZEHN_RABATT, [fest([{ index: 0, quantity: 1 }])]),
  stornoFall('discount_goes_with_its_ride', ZEHN_RABATT, [fest([{ index: 1, quantity: 1 }])]),
  stornoFall('half_cents_per_country', [{ name: 'P', quantity: 0.5, priceCents: 29, vatRate: 10 }, { name: 'F', quantity: 0.5, priceCents: 29, kind: 'passenger_transport', vatCountry: 'IT', vatRate: 10 }], [fest(undefined)]),
];
for (let i = 0; cancellation.length < ANZAHL.cancellation; i++) {
  try {
    cancellation.push(stornoFall(`cancellation_${i}`, stornoBeleg(), Array.from({ length: ganz(1, 3) }, () => zufallsWunsch)));
  } catch (fehler) {
    // Was der Server ablehnt (alles schon storniert, mehr als bezahlt), ist kein Rechenfall.
    if (fehler.name !== 'StornoFehler') throw fehler;
  }
}

// JSON kennt kein -0; der Vergleich im Test soll dieselben Zahlen sehen.
const ohneMinusNull = (x) => JSON.parse(JSON.stringify(x, (_k, v) => (Object.is(v, -0) ? 0 : v)));
const kopf = {
  _note: 'Erzeugt von scripts/v3-ausland-generieren.mjs mit dem echten Backend-Code. Nicht von Hand pflegen.',
  _source: Object.fromEntries(QUELLEN.map((d) => [d, createHash('sha256').update(readFileSync(kern(d))).digest('hex')])),
  seed: SEED,
};
const liste = (name, faelle) => `  "${name}": [\n${faelle.map((c) => `    ${JSON.stringify(ohneMinusNull(c))}`).join(',\n')}\n  ]`;
writeFileSync(
  new URL('../fixtures/foreign-tax-generated.json', import.meta.url),
  `${JSON.stringify(kopf, null, 2).replace(/\n}$/, '')},\n${[liste('due', due), liste('voucher', voucher), liste('cancellation', cancellation)].join(',\n')}\n}\n`,
);
console.log(`${due.length} Zahlbetrag, ${voucher.length} Gutschein (${voucher.filter((v) => v.expected.voucherError).length} abgelehnt), ${cancellation.length} Storno`);
