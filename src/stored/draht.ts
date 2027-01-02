import { KasseneckValidationError } from '../client/errors.js';
import { ARTIKEL_FELDER, KATALOGE, SCHEMAS, ZUSATZ_KATALOGE, type SchemaEintrag, type SchemaObjekt, type Wertverweis } from './vokabular.js';

/*
 * Gespeicherte Form (Firestore, innen, deutsch) -> Drahtform `/v3` (englisch),
 * Feld fuer Feld so, wie der Server antwortet. Paketintern: die oeffentlichen
 * Funktionen in `index.ts` lesen das Ergebnis mit den normalen Lesern des
 * Pakets, damit `./stored` und der Draht dasselbe Modell ergeben.
 *
 * Zwei Arten von Wissen stecken hier:
 *
 * - **Aus dem Vertrag** (`vokabular.ts`, erzeugt aus fixtures/v3): welche
 *   Schluessel wie heissen und welche Werte wie uebersetzt werden. Die
 *   Uebersetzung selbst ist der Zwilling von `schluessel` und `werteAbbilden`
 *   im Backend (functions/gemeinsam/api-vokabular-v3.js).
 * - **Zwillinge der Handler** (nicht im Vertrag, siehe die Kommentare je
 *   Stelle): was der Handler vor dem Rand am Dokument tut, etwa die
 *   Kachel-Vorgaben eines Artikels oder das Mischen der Tastenkarte.
 */

export type Objekt = Record<string, unknown>;
export const hat = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
export const istObjekt = (w: unknown): w is Objekt => w !== null && typeof w === 'object' && !Array.isArray(w);

/** Schema-Eintrag zerlegt: innerer Name, Unterschema (ohne `__`) und ob es eine Liste ist. */
export function regel(eintrag: SchemaEintrag): { innen: string; unter: SchemaObjekt | null; liste: boolean } {
  const liste = Array.isArray(eintrag);
  const kern = (liste ? (eintrag as readonly [SchemaObjekt])[0] : eintrag) as string | SchemaObjekt;
  if (typeof kern === 'string') return { innen: kern, unter: null, liste };
  const { __: innen, ...unter } = kern;
  return { innen: innen as string, unter: unter as SchemaObjekt, liste };
}

/**
 * Schluessel innen -> aussen (Zwilling von `schluessel(obj, schema, 'aus')`).
 * Kopiert, veraendert die Eingabe nie; ein Treffer wandert wie am Server ans
 * Ende des Objekts.
 */
function schluesselNachAussen(obj: unknown, schema: SchemaObjekt): unknown {
  if (!istObjekt(obj)) return obj;
  const raus: Objekt = { ...obj };
  for (const [aussen, eintrag] of Object.entries(schema)) {
    if (aussen === '__') continue;
    const { innen, unter, liste } = regel(eintrag);
    if (!hat(raus, innen)) continue;
    let wert = raus[innen];
    if (unter) {
      wert = liste ? (Array.isArray(wert) ? wert.map((e) => schluesselNachAussen(e, unter)) : wert) : schluesselNachAussen(wert, unter);
    }
    delete raus[innen];
    raus[aussen] = wert;
  }
  return raus;
}

/** Innere Namen einer Schema-Ebene (was der Server innen an dieser Stelle kennt). */
export function innereNamen(schema: SchemaObjekt): Map<string, string> {
  const raus = new Map<string, string>();
  for (const [aussen, eintrag] of Object.entries(schema)) if (aussen !== '__') raus.set(regel(eintrag).innen, aussen);
  return raus;
}

/** Wert an einem aeusseren Pfad (`a.b`, `a[].b`) abbilden (Zwilling von `anPfad`). */
function anPfad(obj: unknown, teile: readonly string[], fn: (w: unknown) => unknown): unknown {
  if (obj == null || teile.length === 0 || typeof obj !== 'object') return obj;
  const [kopf, ...rest] = teile as [string, ...string[]];
  const liste = kopf.endsWith('[]');
  const name = liste ? kopf.slice(0, -2) : kopf;
  if (!hat(obj, name)) return obj;
  const wert = (obj as Objekt)[name];
  let neu: unknown;
  if (liste) neu = Array.isArray(wert) ? wert.map((e) => (rest.length ? anPfad(e, rest, fn) : fn(e))) : wert;
  else neu = rest.length ? anPfad(wert, rest, fn) : fn(wert);
  return { ...(obj as Objekt), [name]: neu };
}

/**
 * Werte ueber die Kataloge des Vertrags abbilden (Zwilling von
 * `werteAbbilden`). Ein Wert, den der Katalog nicht kennt, bleibt woertlich
 * stehen, wie am Server.
 */
function werteNachAussen(obj: unknown, werte: Readonly<Record<string, Wertverweis>>): unknown {
  let raus = obj;
  for (const [pfad, verweis] of Object.entries(werte)) {
    const katalog = katalogVon(verweis);
    if (!katalog) throw new Error(`stored: Katalog ${(verweis as { $catalog?: string }).$catalog} fehlt im Vokabular`);
    raus = anPfad(raus, pfad.split('.'), (v) => (typeof v === 'string' && hat(katalog, v) ? katalog[v] : v));
  }
  return raus;
}

/** Zuordnung eines Wertverweises: benannter Katalog oder eingebettet. */
export function katalogVon(verweis: Wertverweis): Readonly<Record<string, string>> | undefined {
  const name = (verweis as { $catalog?: unknown }).$catalog;
  return typeof name === 'string' ? KATALOGE[name] : (verweis as Readonly<Record<string, string>>);
}

/** Englische Werte eines Katalogs (was an dieser Stelle hinaus darf). */
const aeussereWerte = (verweis: Wertverweis): ReadonlySet<string> => new Set(Object.values(katalogVon(verweis) ?? {}));

// ---- Belege -----------------------------------------------------------------

/**
 * Interne Marke der Storno-Reservierung: `stornoMarke` am Storno-Beleg,
 * `marke` im Bezug und in `cancellations[]`. Handler
 * (storno-core.ohneInterneBelegFelder) und Rand (ohneStornoMarke) nehmen sie
 * heraus; der Vertrag nennt die Namen nicht (nur `$function: belegJeKanal`).
 */
const STORNO_MARKE = 'stornoMarke';
const MARKE = 'marke';
const ohneMarke = (o: unknown): unknown => {
  if (!istObjekt(o) || !hat(o, MARKE)) return o;
  const { [MARKE]: _m, ...rest } = o;
  return rest;
};

/** Interne Felder eines Eintrags in `cancellations[]` (Zwilling von `EINTRAG_INTERN`): Marke und Pruefsumme des Wiederholungsschluessels. */
const EINTRAG_INTERN = [MARKE, 'idemPruefsumme'] as const;
const eintragOhneInternes = (o: unknown): unknown =>
  (istObjekt(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !(EINTRAG_INTERN as readonly string[]).includes(k))) : o);

/**
 * Interne Dokumentfelder eines Belegs, die keine Antwort traegt (Zwilling von
 * storno-core.INTERNE_BELEG_FELDER): der Lager-Standort der Kasse, den
 * createReceipt fuer die Lagerbuchung an den Beleg kopiert, Lade und Schicht,
 * in deren Kassenstand der Beleg zaehlt, sowie die EWP-Vormerkung.
 */
const INTERNE_BELEG_FELDER = ['lagerStandortId', 'ladeId', 'schichtId', 'ausserhalbSchicht', 'ewpVorOrt'] as const;

/** Rueckgabe-Wahl innen -> aussen (Katalog RUECKGABE; stored.test.ts vergleicht mit dem Vertrag). */
export const _RUECKGABE_NACH_AUSSEN: Readonly<Record<string, string>> = Object.freeze({ lager: 'restock', defekt: 'defective', entsorgt: 'disposed' });

/** Betraege einer Teilerstattung und Rabattanteil in `cancellations[].items[]`, innen -> aussen (Zwilling von `STORNO_ZEILE`). */
const STORNO_ZEILE: Readonly<Record<string, string>> = Object.freeze({ betragCents: 'amountCents', ausgleichCents: 'alreadyRefundedCents', rabattCents: 'discountCents' });

/**
 * Zwilling von `rueckgabeUmbenennen` (Rand): `rueckgabe` heisst aussen
 * `returnDisposition`, an Ort und Stelle, ebenso die Betraege aus [STORNO_ZEILE];
 * ein Wert ausserhalb des Katalogs faellt weg (der Server schreibt dafuer eine Warnzeile).
 */
function rueckgabeUmbenennen(o: unknown): unknown {
  if (!istObjekt(o) || !(hat(o, 'rueckgabe') || Object.keys(STORNO_ZEILE).some((k) => hat(o, k)))) return o;
  const raus: Objekt = {};
  for (const [k, w] of Object.entries(o)) {
    if (k !== 'rueckgabe') { raus[hat(STORNO_ZEILE, k) ? STORNO_ZEILE[k]! : k] = w; continue; }
    if (typeof w === 'string' && hat(_RUECKGABE_NACH_AUSSEN, w)) raus.returnDisposition = _RUECKGABE_NACH_AUSSEN[w];
  }
  return raus;
}
const zeilenMitRueckgabe = (items: unknown): unknown => (Array.isArray(items) ? items.map(rueckgabeUmbenennen) : items);

/** Zwilling von `belegRueckgabeNachAussen`: Storno-Zeilen und Eintraege in `cancellations[]`. */
function belegRueckgabeNachAussen(beleg: Objekt): Objekt {
  const raus: Objekt = { ...beleg };
  if (Array.isArray(beleg.items)) raus.items = zeilenMitRueckgabe(beleg.items);
  if (Array.isArray(beleg.cancellations)) {
    raus.cancellations = beleg.cancellations.map((c) => (istObjekt(c) && Array.isArray(c.items) ? { ...c, items: zeilenMitRueckgabe(c.items) } : c));
  }
  return raus;
}

// ---- Gutschein-Eintraege am Beleg ---------------------------------------------

/**
 * Zwilling von `BELEG_GUTSCHEIN` (api-vokabular-v3): aussen -> innen. Sorte,
 * Sortenname und Auszahlung friert der Server beim Verkauf ueber eine Sorte
 * ein (Gutscheine Stufe 4b); die Auszahlung traegt dazu einen Wert aus dem
 * Katalog `GUTSCHEIN_AUSZAHLUNG` (erlaubt/nie).
 */
const BELEG_GUTSCHEIN: Readonly<Record<string, string>> = {
  voucherType: 'art', voucherId: 'gutscheinId', codeSuffix: 'codeEnde', amountCents: 'betragCents', vatRateBp: 'satzBp',
  article: 'artikel', articleId: 'artikelId', quantity: 'stueck', positions: 'positionen',
  balanceAfterCents: 'saldoNachCents', remainingQuantityAfter: 'stueckOffenNach', taxedWith: 'versteuertMit', exempt: 'befreit',
  reason: 'grund', zeroRateBucket: 'imNullTopf', typeId: 'sorteId', typeName: 'sorteName', payout: 'auszahlung',
  // Fremdgutschein: source external (GUTSCHEIN_QUELLE) und die Nummer des fremden Systems.
  source: 'quelle', number: 'nummer',
};
const BELEG_GUTSCHEIN_AUSSEN: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(BELEG_GUTSCHEIN).map(([aussen, innen]) => [innen, aussen]));
const GUTSCHEIN_ARTIKEL_AUSSEN: Readonly<Record<string, string>> = { satzBp: 'vatRateBp', preisCents: 'priceCents' };

function umbenannt(o: Objekt, namen: Readonly<Record<string, string>>): Objekt {
  return Object.fromEntries(Object.entries(o).map(([k, w]) => [hat(namen, k) ? namen[k]! : k, w]));
}

/** Zwilling von `gutscheinEintragNachAussen`: ohne deutschen Schluessel/Wert dasselbe Objekt (Altbeleg). */
function gutscheinEintragNachAussen(v: unknown): unknown {
  if (!istObjekt(v)) return v;
  const art = KATALOGE.GUTSCHEIN_ART ?? {};
  const auszahlung = KATALOGE.GUTSCHEIN_AUSZAHLUNG ?? {};
  const quelle = ZUSATZ_KATALOGE.GUTSCHEIN_QUELLE ?? {};
  const typNeu = typeof v.type === 'string' && hat(art, v.type);
  if (!typNeu && !Object.keys(v).some((k) => hat(BELEG_GUTSCHEIN_AUSSEN, k))) return v;
  const raus: Objekt = {};
  for (const [k, w] of Object.entries(v)) {
    if (k === 'type') raus.type = typNeu ? art[w as string] : w;
    else if (k === 'art') raus.voucherType = typeof w === 'string' && hat(art, w) ? art[w] : w;
    else if (k === 'artikel') raus.article = istObjekt(w) ? umbenannt(w, GUTSCHEIN_ARTIKEL_AUSSEN) : w;
    else if (k === 'quelle') raus.source = typeof w === 'string' && hat(quelle, w) ? quelle[w] : w;
    else if (k === 'auszahlung') raus.payout = typeof w === 'string' && hat(auszahlung, w) ? auszahlung[w] : w;
    else raus[hat(BELEG_GUTSCHEIN_AUSSEN, k) ? BELEG_GUTSCHEIN_AUSSEN[k]! : k] = w;
  }
  return raus;
}

/** Zwilling von `belegGutscheineNachAussen`: `vouchers[]` eines Belegs an Ort und Stelle nach aussen. */
function belegGutscheineNachAussen(beleg: Objekt): Objekt {
  if (!Array.isArray(beleg.vouchers)) return beleg;
  const neu = beleg.vouchers.map(gutscheinEintragNachAussen);
  return neu.every((v, i) => v === (beleg.vouchers as unknown[])[i]) ? beleg : { ...beleg, vouchers: neu };
}

/**
 * Zwilling von `beleg-pruefangaben.alsIso`: leer (auch 0, '') -> null;
 * Firestore-Zeitstempel, Zahl oder Zeichenkette -> ISO-Zeitpunkt in UTC;
 * nicht lesbar -> null.
 */
function alsIso(ts: unknown): string | null {
  if (!ts) return null;
  let d: unknown = ts;
  if (typeof (d as { toDate?: unknown }).toDate === 'function') d = (d as { toDate: () => unknown }).toDate();
  if (typeof d === 'number' || typeof d === 'string') d = new Date(d);
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}

/**
 * Ein Belegdokument, wie Handler und Rand es vor der Uebersetzung sehen:
 * ohne Storno-Marke, Lager-Standort, Lade und Schicht (storno-core.ohneInterneBelegFelder,
 * Rand ohneStornoMarke). Alles andere bleibt woertlich, auch `pruefangaben` im
 * Beleg selbst (der Server reicht sie so durch). Wirft, wenn es kein
 * Belegdokument ist.
 */
export function _storedReceiptInner(doc: unknown, functionName: string): Objekt {
  if (!istObjekt(doc) || typeof doc.receiptId !== 'string') {
    throw new KasseneckValidationError(functionName, 'Kein Belegdokument (receiptId fehlt)', 'response');
  }
  const { [STORNO_MARKE]: _s, ...beleg } = doc;
  for (const feld of INTERNE_BELEG_FELDER) delete beleg[feld];
  if (hat(beleg, 'cancellationOf')) beleg.cancellationOf = ohneMarke(beleg.cancellationOf);
  if (Array.isArray(beleg.cancellations)) beleg.cancellations = beleg.cancellations.map(eintragOhneInternes);
  return beleg;
}

/**
 * Registrierdaten der Huelle aus den beim Ausstellen festgehaltenen
 * `pruefangaben` (Zwilling von `pruefangabenFuerBeleg`, erster Zweig): genau
 * die zwei Felder, je ueber [alsIso].
 */
export function pruefangabenDerHuelle(p: Objekt): Objekt {
  return { karteRegistriertAm: alsIso(p.karteRegistriertAm), kasseRegistriertAm: alsIso(p.kasseRegistriertAm) };
}

/**
 * Steuerhinweis der Zahlung auf Rechnung: innen `steuerhinweis` (`inkl_ust` | `null_prozent` | `siehe_rechnung`),
 * aussen `taxNote` (`incl_vat` | `zero_percent` | `see_invoice`). Der Vertrags-Export kennt die Umbenennung und den
 * Wertekatalog inzwischen; diese Zeile bleibt trotzdem, weil sie bewusst deutsche UND englische Werte annimmt
 * (Huellen kommen innen wie aussen vor). Ein anderer oder fehlender Wert ergibt keinen Hinweis; das alte Feld
 * `includesVat` faellt weg.
 */
const STEUERHINWEIS_AUSSEN: Readonly<Record<string, string>> = {
  inkl_ust: 'incl_vat', null_prozent: 'zero_percent', siehe_rechnung: 'see_invoice',
  incl_vat: 'incl_vat', zero_percent: 'zero_percent', see_invoice: 'see_invoice',
};
function rechnungszahlungNachAussen(beleg: Objekt): Objekt {
  if (!Array.isArray(beleg.invoicePayments)) return beleg;
  const invoicePayments = beleg.invoicePayments.map((e) => {
    if (!istObjekt(e)) return e;
    const { steuerhinweis, taxNote, includesVat: _alt, ...rest } = e;
    const roh = steuerhinweis ?? taxNote;
    const aussen = typeof roh === 'string' && hat(STEUERHINWEIS_AUSSEN, roh) ? STEUERHINWEIS_AUSSEN[roh] : undefined;
    return aussen === undefined ? rest : { ...rest, taxNote: aussen };
  });
  return { ...beleg, invoicePayments };
}

/** Wege in `steuerAusland`, innen -> aussen (Zwilling von `beleg-ausland.WEGE`; der Vertrag kennt sie nicht, am Server baut eine Funktion das Feld). */
export const _WEGE_NACH_AUSSEN: Readonly<Record<string, string>> = Object.freeze({
  registriert: 'registered', oss: 'oss', kleinunternehmer: 'small_business', befreit: 'exempt', unbekannt: 'unknown',
});

/**
 * Zwilling von `belegAuslandNachAussen` und `beleg-ausland.nachAussen`: die Abbildung je Land wird die Liste `foreignTax`,
 * nach Land sortiert. Ein Land mit unbekanntem Weg bleibt stehen, sonst zaehlte seine Position als oesterreichisch.
 */
function belegAuslandNachAussen(beleg: Objekt): Objekt {
  if (!hat(beleg, 'steuerAusland')) return beleg;
  const { steuerAusland, ...raus } = beleg;
  if (!istObjekt(steuerAusland) || Object.keys(steuerAusland).length === 0) return raus;
  const foreignTax = Object.keys(steuerAusland).sort().map((country) => {
    const { weg, nummer } = istObjekt(steuerAusland[country]) ? steuerAusland[country] : ({} as Objekt);
    return {
      country,
      method: typeof weg === 'string' && hat(_WEGE_NACH_AUSSEN, weg) ? _WEGE_NACH_AUSSEN[weg] : 'unknown',
      ...(typeof nummer === 'string' && nummer ? { number: nummer } : {}),
    };
  });
  return { ...raus, foreignTax };
}

/**
 * Eine Beleg-Huelle der inneren Form (`receipt`, Betriebsfelder, `kopfId`,
 * `pruefangaben`, `testKasse` ...) in die Drahtform von `getReceipt` unter
 * `/api/v3` (Kanal `app`: Anbieterdaten bleiben).
 */
export function _receiptEnvelopeToWire(huelle: Objekt): Objekt {
  const schema = SCHEMAS.getReceipt;
  const draht = werteNachAussen(schluesselNachAussen(huelle, schema.data), schema.werte) as Objekt;
  return istObjekt(draht.receipt) ? { ...draht, receipt: belegAuslandNachAussen(rechnungszahlungNachAussen(belegGutscheineNachAussen(belegRueckgabeNachAussen(draht.receipt)))) } : draht;
}

/**
 * Ein Belegdokument (`users/{uid}/cashregisters/{id}/receipts/{id}`) in der
 * Form von `data.receipt` einer `/api/v3`-Antwort (Kanal `app`: Anbieterdaten
 * bleiben). Wirft, wenn es kein Belegdokument ist.
 */
export function _storedReceiptToWire(doc: unknown, functionName = 'fromStoredReceipt'): Objekt {
  return _receiptEnvelopeToWire({ receipt: _storedReceiptInner(doc, functionName) }).receipt as Objekt;
}

// ---- Artikel ------------------------------------------------------------------

/**
 * Zwilling von `kachelAttribute` (article-groups-core): sichtbar, wenn nicht
 * ausdruecklich aus; Reihenfolge ganzzahlig ab 0, sonst 0.
 */
function kachelAttribute(e: unknown): Objekt {
  const k = istObjekt(e) ? e : {};
  return {
    sichtbar: typeof k.sichtbar === 'boolean' ? k.sichtbar : true,
    sort: Number.isInteger(k.sort) && (k.sort as number) >= 0 ? k.sort : 0,
  };
}

/**
 * Nur bekannte Felder hinaus (Zwilling von `nurBekannte`): ein Feld, das
 * kein Schreibweg kennt, und ein Katalogwert, den der Katalog nicht kennt,
 * fallen weg; `undefined` ebenso.
 */
function nurBekannte(obj: Objekt, erlaubt: ReadonlySet<string>, werte: Readonly<Record<string, ReadonlySet<string>>> = {}): Objekt {
  const raus: Objekt = {};
  for (const [k, w] of Object.entries(obj)) {
    if (w === undefined || !erlaubt.has(k)) continue;
    if (hat(werte, k) && w !== null && !werte[k]!.has(w as string)) continue;
    raus[k] = w;
  }
  return raus;
}

/**
 * Ein Artikeldokument (`users/{uid}/articles/{id}`) in der Form eines
 * Eintrags von `listMyArticles` unter `/api/v3`. Vor dem Rand ergaenzt der
 * Handler `groupId`/`revenueGroupId` (fehlt -> `null`) und die Kachel
 * (article-endpoints.js listMyArticles); das steht nicht im Vertrag.
 */
export function _storedArticleToWire(id: string, doc: unknown, functionName = 'fromStoredArticle'): Objekt {
  if (typeof id !== 'string' || id === '' || !istObjekt(doc)) {
    throw new KasseneckValidationError(functionName, 'Kein Artikeldokument (id oder Daten fehlen)', 'response');
  }
  const a = doc;
  const handler: Objekt = {
    id, ...a, groupId: a.groupId || null, revenueGroupId: a.revenueGroupId || null, kasse: kachelAttribute(a.kasse),
    create_time: undefined, update_time: undefined,
  };
  const schema = SCHEMAS.listMyArticles;
  const huelle = werteNachAussen(schluesselNachAussen({ articles: [handler] }, schema.data), schema.werte) as { articles: Objekt[] };
  const artikel = huelle.articles[0]!;
  const katalog = (pfad: string): ReadonlySet<string> => aeussereWerte(schema.werte[pfad]!);
  const raus = nurBekannte(artikel, new Set(ARTIKEL_FELDER), {
    quantityRule: katalog('articles[].quantityRule'), e1aGroup: katalog('articles[].e1aGroup'),
    externalVoucher: katalog('articles[].externalVoucher'),
  });
  if (istObjekt(raus.tile)) {
    const kachel = regel(regel(schema.data.articles as SchemaEintrag).unter!.tile as SchemaEintrag).unter!;
    raus.tile = nurBekannte(raus.tile, new Set(Object.keys(kachel)));
  }
  if (istObjekt(raus.reference)) {
    const referenz = regel(regel(schema.data.articles as SchemaEintrag).unter!.reference as SchemaEintrag).unter!;
    raus.reference = nurBekannte(raus.reference, new Set(Object.keys(referenz)), { mode: katalog('articles[].reference.mode') });
  }
  // Gelernte Codes (Lieferungen): je Eintrag nur code und factor (ohne undefined, wie am Draht), was kein Objekt ist, faellt weg.
  if (Array.isArray(raus.additionalCodes)) {
    const felder = new Set(['code', 'factor']);
    raus.additionalCodes = raus.additionalCodes.filter(istObjekt).map((z) => nurBekannte(z, felder));
  }
  return raus;
}
