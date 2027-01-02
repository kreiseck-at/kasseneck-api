import { isForeignTaxItem, type Receipt } from '../models/index.js';

/**
 * Hinweise zur Umsatzsteuer anderer Laender auf dem Bon (Fahrt ueber die Grenze): Leistungsort, Weg der Erklaerung mit der
 * Nummer des Landes, Befreiung. Wortgleich mit dem Rechnungsblatt (`steuer.ausland.*` im Backend, dort haelt ein
 * Zwillingstest beide zusammen); nur der Leistungsort steht hier einmal fuer alle Laender. Fundstellen sind am
 * Gesetzestext geprueft, darum hier nie einen Satz aendern, ohne ihn dort zu aendern.
 */
interface LandTexte {
  name: string;
  registered: string;
  oss?: string;
  /** Kleinunternehmer im Land; `{nummer}` ist seine Identifikationsnummer. */
  small_business?: string;
  international_transport?: string;
}

const texte = (name: string, steuer: string, mehr: Partial<LandTexte> & { ohneOss?: true } = {}): LandTexte => {
  const { ohneOss, ...rest } = mehr;
  return {
    name,
    registered: `Die ${steuer} schuldet der leistende Unternehmer.`,
    ...(ohneOss ? {} : { oss: `Die ${steuer} wird über den One-Stop-Shop (OSS) erklärt.` }),
    ...rest,
  };
};

const LAENDER: Readonly<Record<string, LandTexte>> = {
  DE: texte('Deutschland', 'deutsche Umsatzsteuer', {
    registered: 'Die deutsche Umsatzsteuer schuldet der leistende Unternehmer (§ 13a Abs. 1 Nr. 1, § 13b Abs. 6 Nr. 2 UStG Deutschland).',
    small_business: 'In Deutschland gilt die Steuerbefreiung für Kleinunternehmer (§ 19 Abs. 1 und 4 UStG Deutschland). Kleinunternehmer-Identifikationsnummer: {nummer}.',
  }),
  IT: texte('Italien', 'italienische Umsatzsteuer', {
    international_transport: 'In Italien steuerfrei: grenzüberschreitende Personenbeförderung (Art. 49 Abs. 1 lit. a TU IVA).',
  }),
  CH: texte('Schweiz', 'Schweizer Mehrwertsteuer', {
    ohneOss: true,
    international_transport: 'In der Schweiz steuerbefreit: internationaler Busverkehr (Art. 43 Abs. 1 MWSTV).',
  }),
  LI: texte('Liechtenstein', 'liechtensteinische Mehrwertsteuer', {
    ohneOss: true,
    international_transport: 'In Liechtenstein steuerbefreit: internationaler Busverkehr (Art. 43 Abs. 1 MWSTV, LGBl. 2009 Nr. 340).',
  }),
  SI: texte('Slowenien', 'slowenische Umsatzsteuer'),
  HU: texte('Ungarn', 'ungarische Umsatzsteuer', {
    international_transport: 'In Ungarn steuerfrei: internationale Personenbeförderung (§ 105 Áfa tv.).',
  }),
  CZ: texte('Tschechien', 'tschechische Umsatzsteuer', {
    international_transport: 'In Tschechien steuerfrei: Personenbeförderung über die Grenze (§ 70 ZDPH).',
  }),
  SK: texte('Slowakei', 'slowakische Umsatzsteuer', {
    international_transport: 'In der Slowakei steuerfrei: Personenbeförderung über die Grenze (§ 46 Abs. 2 Zákon 222/2004).',
  }),
};

/**
 * Hinweise des Belegs, ein Text je Zeile; ohne Auslandszeile leer. Der Weg steht nur, wenn eine Position des Landes
 * steuerpflichtig ist, die Nummer bei einer Registrierung immer. Kennt das Paket ein Land noch nicht, stehen sein
 * Kennzeichen, der Leistungsort und die Nummer da.
 */
export function foreignTaxNotices(receipt: Receipt): string[] {
  const zeilen = receipt.items.filter(isForeignTaxItem);
  const laender = [...new Set(zeilen.map((it) => it.vatCountry!))];
  if (laender.length === 0) return [];
  const name = (land: string): string => LAENDER[land]?.name ?? land;
  const raus = [`Streckenanteil ${laender.map(name).join(', ')}: in Österreich nicht steuerbar (§ 3a Abs. 10 UStG 1994).`];
  for (const land of laender) {
    const t = LAENDER[land];
    const eintrag = receipt.foreignTax?.find((f) => f.country === land);
    const nummer = eintrag?.number ?? '';
    const methode = eintrag?.method;
    const desLandes = zeilen.filter((it) => it.vatCountry === land);
    if (desLandes.some((it) => it.vatExemption === undefined)) {
      if (methode === 'registered' && t) raus.push(t.registered);
      if (methode === 'oss' && t?.oss) raus.push(t.oss);
      if (methode === 'small_business' && t?.small_business) raus.push(t.small_business.replace('{nummer}', nummer));
    }
    if (methode === 'registered' && nummer !== '') raus.push(`Steuernummer ${name(land)}: ${nummer}`);
    if (t?.international_transport && desLandes.some((it) => it.vatExemption === 'international_transport')) raus.push(t.international_transport);
  }
  return raus;
}
