import type { KasseneckAuth } from '../client/auth.js';
import { KasseneckValidationError } from '../client/errors.js';
import type { InternerTransport } from '../client/aufrufe.js';
import { createTransport, type TransportOptions } from '../client/transport.js';
import { fromReceiptCompanyPayload, type ReceiptCompany, type ReceiptCompanyPayload } from '../models/receipt-company.js';
import type { PosSettings } from '../pos/settings.js';
import { posSettingsFromWire } from '../pos/client.js';
import { cashRegisterDepositFromWire, type CashRegisterDeposit } from '../pos/pfand.js';

/**
 * Die drei Aufrufe, die **ohne jede Identitaet** laufen: Kopplung eines
 * Geraets, Benutzerliste dieses Geraets, PIN-Anmeldung. Sie sind der Weg, auf
 * dem eine Identitaet ueberhaupt erst entsteht — vor ihnen gibt es weder
 * ID-Token noch Sitzung noch `api_key`.
 *
 * **Warum sie keine Anmeldung und keinen Transport entgegennehmen.** Alle
 * uebrigen Endpunkt-Aufrufe dieses Pakets bekommen einen fertigen
 * [KasseneckTransport] als ersten Parameter. Hier ginge das nur mit einer
 * anmeldungsfreien Anmeldung — und die muesste dann exportiert sein. Genau das
 * waere ein Schlupfloch: mit ihr liesse sich `createTransport` bzw.
 * `createKasseneckApi` bauen und damit **jeder** Aufruf des Pakets ohne
 * Anmeldung absetzen, auch `createReceipt`. Das Backend wiese das ab, aber ein
 * Paket, das den Weg anbietet, sagt damit, dass es ihn gibt.
 *
 * Deshalb nehmen diese drei nur die **Verbindungsangaben** (Basis-URL,
 * Zeitlimit, `fetch`) entgegen und bauen ihren Transport selbst — mit einer
 * Anmeldung, die diese Datei nicht verlaesst. Damit gibt es im ganzen Paket
 * keinen Weg, einen anmeldungsfreien Transport in die Hand zu bekommen.
 *
 * **Geheimnisse in der Nutzlast.** Diese drei Aufrufe fuehren Kopplungs-Code,
 * Geraetegeheimnis und PIN — nicht in Kopfzeilen, sondern im Rumpf. Der
 * Transport schuetzt seine Fehler von sich aus nur gegen die Werte, die er als
 * Kopfzeilen gesendet hat (siehe client/errors.ts, `causeDigest`); hier ist
 * diese Liste leer. Die Aufrufe nennen ihm ihre Geheimnisse deshalb
 * ausdruecklich, sonst kaeme ein bezeichner-foermiges Geraetegeheimnis ueber
 * die verdichtete Ursache eines Netzfehlers doch noch ins Protokoll.
 */

/**
 * Anmeldung, die keine ist: weder Kopfzeilen noch Zusatzparameter.
 *
 * **Nicht exportiert und niemals exportieren** — der Grund steht im
 * Modulkommentar. Pro Aufruf ein frisches Objekt, wie die echten Anmeldungen
 * es auch halten.
 */
const ohneAnmeldung: KasseneckAuth = () => ({ headers: {}, params: {} });

/**
 * Verbindungsangaben ohne Anmeldung — alles, was [TransportOptions] ausser der
 * Anmeldung fuehrt. Alle Felder sind wahlfrei: ohne Angabe gelten der Kassenweg
 * der Produktion ([POS_BASE_URL]), das Zeitlimit der Produktion und das
 * globale `fetch`. Die Web-Kasse gibt `posBaseUrl: '/api/v3'` (gleicher Ursprung).
 */
export type RegisterDeviceConnection = Omit<TransportOptions, 'auth'>;

/** Ausweis eines gekoppelten Geraets — Nachweis der beiden Folgeaufrufe. */
export interface RegisterDeviceCredentials {
  /** Kunde, unter dem das Geraet haengt (aus der Kopplung). */
  ownerUid: string;
  /** Dieses Geraet (aus der Kopplung). */
  deviceId: string;
  /** Geheimnis dieses Geraets; das Backend liefert es genau einmal aus. */
  deviceSecret: string;
}

/** Was das Geraet ueber sich sagt -- fuer das Panel (welches Geraet ist das?). Alles optional. */
export interface RegisterClientInfo {
  userAgent?: string;
  platform?: string;
  language?: string;
  /** IANA-Zeitzone, z. B. Europe/Vienna. */
  tz?: string;
  screen?: { w: number; h: number };
  /**
   * Welcher Build der Anwendung gerade laeuft (frei, z. B. "0.6.46+3120").
   * Bei einer Stoerungsmeldung die entscheidende Angabe: ohne sie laesst sich
   * ein alter Build im Browser-Cache weder belegen noch ausschliessen -- und
   * genau der steckt oft hinter "bei mir geht es aber". Das Backend kuerzt auf
   * 80 Zeichen (register-geraetedaten.js, clientAusParams).
   */
  app?: string;
}
/** Standort aus der Browser-Ortung (freiwillig); Grundlage der Standortsperre. */
export interface RegisterGeo {
  lat: number;
  lng: number;
  /** Genauigkeit in Metern. */
  acc?: number;
}
/** Angaben, die Kopplung und Login zusaetzlich mitschicken duerfen. */
export interface RegisterDeviceInfo {
  client?: RegisterClientInfo;
  geo?: RegisterGeo | null;
}

export interface PairRegisterDeviceOptions extends RegisterDeviceConnection, RegisterDeviceInfo {
  /**
   * Die Kasse ist schon auf einem anderen Geraet geoeffnet (BELEGT-Rueckfrage):
   * `true` uebernimmt sie hierher und widerruft das alte Geraet.
   */
  takeover?: boolean;
  /**
   * Achtstelliger Kopplungs-Code aus dem Panel. Er ist 15 Minuten gueltig,
   * genau **einmal** verwendbar und gilt fuer eine bestimmte Kasse.
   *
   * Gross-/Kleinschreibung und Leerzeichen an den Raendern sind gleichgueltig:
   * das Backend beschneidet und schreibt gross. Dieses Paket prueft das Format
   * **nicht** — es kennt das Alphabet nicht und wuerde eine spaetere Erweiterung
   * ausschliessen.
   */
  code: string;
  /** Bezeichnung dieses Geraets in der Geraeteliste; ohne Angabe "Kasse". */
  label?: string;
  /**
   * Kennung dieser Installation (UUID v4), die die Kasse einmal erzeugt und ueber eine Neukopplung hinweg behaelt.
   * Kein Geheimnis. Kommt dieselbe Installation an dieselbe Kasse zurueck, uebernimmt der Server ihre Einstellungen
   * (siehe [PairedRegisterDevice.inherited]). Die Form prueft der Server: eine Kennung, die keine UUID v4 ist,
   * uebergeht er still, die Kopplung gelingt dann ohne diese Uebernahme. Ohne Angabe geht das Feld nicht hinaus.
   */
  installationId?: string;
}

/**
 * Was die Kopplung von einem Vorgaenger derselben Kasse uebernommen hat (nur `/api/v3`): `printer` = nur den Drucker
 * eines Geraets derselben Art (Kassen-App oder Browser), bevorzugt des Geraets, das zuletzt damit gedruckt hat; `all` =
 * dieselbe Installation ([PairRegisterDeviceOptions.installationId]) kam wieder, sie erhaelt ihre Geraete-Einstellungen
 * ohne Kartenterminal und Kartenanbieter zurueck.
 */
export const PAIRING_INHERITED = Object.freeze(['printer', 'all'] as const);
/** Ein Wert aus [PAIRING_INHERITED]; ein kuenftiger Wert des Servers kommt als Text durch. */
export type PairingInherited = typeof PAIRING_INHERITED[number] | (string & {});

/**
 * Ergebnis der Kopplung: der vollstaendige Ausweis dieses Geraets.
 *
 * **Speicherformat der App bleibt, wie es ist** (Nachtrag §9, B2): wer den
 * Ausweis ablegt, bildet `companyName`/`cashregisterLabel` auf seine
 * bisherigen Felder ab (Web-Kasse: `betrieb`/`kasse`). Die Aufrufe dieses
 * Pakets lesen aus einem abgelegten Satz nur `ownerUid`, `deviceId`,
 * `deviceSecret` (und `cashregisterId` beim Login); weitere Felder eines alten
 * Satzes stoeren nicht.
 */
export interface PairedRegisterDevice extends RegisterDeviceCredentials {
  /** Kasse, an die die Kopplung dieses Geraet gebunden hat. */
  cashregisterId: string;
  /** Firmenname des Betriebs; Anzeige, kann leer sein. */
  companyName: string;
  /** Bezeichnung der Kasse (ohne Bezeichnung die Kassen-ID); Anzeige, kann leer sein. */
  cashregisterLabel: string;
  /** Die Kopplung gilt der Test-Umgebung des Betriebs (`kr_test_`-Konto). */
  testEnvironment: boolean;
  /**
   * Was der Server von einem Vorgaenger derselben Kasse uebernommen hat ([PAIRING_INHERITED]); `null` = nichts.
   * Die Kasse kann es kurz anzeigen („Drucker uebernommen“). Nur unter `/api/v3`; eine fehlende oder unlesbare
   * Angabe ist `null`, nie ein Fehler: der Kopplungs-Code ist dann schon verbraucht.
   */
  inherited: PairingInherited | null;
}

/**
 * Art eines Kassen-Benutzers: eine Person oder ein Geraet (Sammelkonto). Ein
 * kuenftiger, hier noch unbekannter Wert kommt unveraendert durch, statt still
 * zu "person" zu werden — beim Lesen ist dieses Paket tolerant.
 */
export type RegisterUserKind = 'person' | 'device' | (string & {});

/** Ein Kassen-Benutzer, wie ihn der Anmeldebildschirm zeigt. */
export interface RegisterUserSummary {
  id: string;
  /** Anzeigename; kann leer sein. */
  name: string;
  kind: RegisterUserKind;
  /**
   * Die PIN dieses Benutzers wurde noch nicht unter der aktuellen Regel des
   * Betriebs gesetzt: die Kasse zeigt ihm das Freifeld statt der Kaestchen.
   * Das Backend sendet das Feld nur, wenn es zutrifft; gelesen ist es immer da.
   */
  pinPolicyOutdated: boolean;
}

/** PIN-Regel des Betriebs: daraus baut die Kasse Kaestchen und Tastatur. */
export interface RegisterPinPolicy {
  /** Feste Stellenzahl (Backend: 3 bis 6). */
  length: number;
  /** `digits` (nur 0-9) oder `alphanumeric` (0-9 plus Kopplungs-Alphabet). */
  charset: 'digits' | 'alphanumeric' | (string & {});
}

/** Anmeldemodus des Geraets: Benutzerauswahl oder nur PIN. */
export type RegisterLoginMode = 'select_user' | 'pin';

/** Antwort von [listRegisterUsersForDevice]: Benutzer, Regel, Modus. */
export interface RegisterDeviceUsers {
  /** Im Modus `pin` bewusst leer — Namen haben am nur-PIN-Geraet nichts verloren. */
  users: RegisterUserSummary[];
  /**
   * Kassen-Einstellungen (betriebsweit + Geraet), gemischt mit den Standardwerten.
   * Ohne `vouchers`: die Antwort des Servers fuehrt den Block nicht, er kommt
   * mit `getPosSettings`; ein Vorgabe-Block waere erfunden.
   */
  settings: Omit<PosSettings, 'vouchers'>;
  /** Belegkopf-Daten des Betriebs (Name, Anschrift, UID, Fusszeilen), ohne Geheimnisse. */
  receiptHeader: ReceiptCompany | null;
  /**
   * `null`, wenn das Backend (noch) keine Regel nennt — dann zeigt die Kasse
   * das Freifeld, statt Kaestchen mit einer erratenen Stellenzahl.
   */
  policy: RegisterPinPolicy | null;
  loginMode: RegisterLoginMode;
  /** Der Betrieb verlangt die Ortung beim Login (Standortsperre an). */
  locationLock: boolean;
  /**
   * Darf die gebundene Kasse ueberhaupt Belege erstellen? `ready: false`
   * nennt den Grund als Menschentext (ausser Betrieb, keine Signaturkarte,
   * Startbeleg fehlt): die Kasse sperrt das Kassieren VOR dem ersten Beleg
   * statt an createReceipt zu scheitern. Fehlt das Feld, gilt bereit.
   * `stockLocationId`: Lager-Standort der Kasse, fehlt = Standard-Standort.
   * `deposit`: Pfand & Leergut der Kasse (Ruecknahme, Vorgaben); fehlt, solange der Betrieb kein Pfand eingeschaltet hat.
   * `cardTips`: Kartentrinkgeld laeuft an diesem Konto ueber die Kasse (Spec 2026-11-11-kartentrinkgeld, § 7): die
   * Kasse zeigt die Karten-Stufe, die Trinkgeld-Zeile nach dem Kassieren und „Mein Trinkgeld“. Nur `true`, sonst fehlt
   * es -- ohne bleibt die Kasse genau wie bisher.
   */
  cashregister?: { ready: boolean; reason?: string | null; stockLocationId?: string; deposit?: CashRegisterDeposit; cardTips?: true };
  /** Das Geraet haengt an der Test-Umgebung des Betriebs. */
  testEnvironment: boolean;
}

/**
 * Rechte eines Kassen-Benutzers (Backend: `perms`, Vorlagen `PERMS_KASSIER`
 * und `PERMS_CHEF`). Der Inhaber kann einzelne Rechte abweichend setzen,
 * deshalb sind weitere Schluessel zugelassen.
 *
 * **Ein fehlendes Recht gilt als nicht erteilt.** Die Oberflaeche soll im
 * Zweifel weniger anbieten, nicht mehr; die tatsaechliche Grenze zieht ohnehin
 * das Backend.
 */
/** Reichweite eines Rechts: keine | nur eigene Belege | alle. */
export type RegisterScope = 'none' | 'own' | 'all';

export interface RegisterUserPerms {
  /** Belege ausstellen. */
  sell: boolean;
  /** Belege stornieren (Schalter, gespiegelt aus cancelScope !== 'none'). */
  cancel: boolean;
  /** Artikelstamm bearbeiten. */
  articles: boolean;
  /** Beleglayout/Kassen-Einstellungen bearbeiten (Chef). */
  layout: boolean;
  /** Berichte ansehen. */
  reports: boolean;
  /** Eine belegte Kasse uebernehmen (nur Kassen-Chef). */
  takeover: boolean;
  /** Storno-Reichweite; fehlt bei Altbestand (dann zaehlt `cancel`: true = all). */
  cancelScope?: RegisterScope;
  /** Belege ansehen; fehlt bei Altbestand (= all). */
  receiptsScope?: RegisterScope;
  /** Kassenlade ohne Verkauf oeffnen. */
  drawer?: boolean;
  /** Rabatt geben. */
  discount?: boolean;
  /** Trinkgeld anderen zuweisen. */
  tipAssign?: boolean;
  /**
   * Lager: Standorte und Mengen sehen (listMyStockLocations, listMyStock).
   * Fehlt das Recht, gilt es als erteilt – anders als alle anderen
   * (siehe [stockViewOf]); ein ausdrueckliches `false` sperrt.
   */
  stockView?: boolean;
  /** Lager: Einkaufswerte sehen (`values` in listMyStock); gibt nur der Inhaber frei. */
  stockCosts?: boolean;
  /** Lager: Wareneingang, Umbuchen. */
  stockMove?: boolean;
  /** Lager: Abgang, Zustand, Gegenbuchung. */
  stockLoss?: boolean;
  /** Inventur: zaehlen. */
  stocktakeCount?: boolean;
  /** Inventur: abschliessen. */
  stocktakeClose?: boolean;
  /** Standort der Kasse waehlen (setMyCashregisterStockLocation). */
  stockLocation?: boolean;
  /** Gutschein verkaufen (fehlt bei altem Server: gilt wie beim Kassier, siehe [voucherPermsOf]). */
  voucherSell?: boolean;
  /** Gutschein einloesen (fehlt bei altem Server: gilt wie beim Kassier). */
  voucherRedeem?: boolean;
  /** Gutscheine verwalten, z. B. Etikett nachdrucken (fehlt: verweigert). */
  voucherManage?: boolean;
  /**
   * Leergut annehmen (Pfand & Leergut). Fehlt das Recht, gilt es als erteilt (Rollenvorgabe: Kassier und Chef) --
   * siehe [depositReturnOf]; ein ausdrueckliches `false` sperrt. Unter /v3 loest der Server es bei der Anmeldung auf.
   */
  depositReturn?: boolean;
  [weiteresRecht: string]: boolean | RegisterScope | undefined;
}

/**
 * Die **ausdruecklich benannten** Schluessel eines Typs; die einer
 * Index-Signatur bleiben draussen.
 *
 * Fuer [RegisterUserPerms] ist dieser Umweg noetig: wegen
 * `[weiteresRecht: string]` ist `keyof RegisterUserPerms` schlicht
 * `string | number`. Jede Pruefung dagegen — auch ein
 * `satisfies (keyof RegisterUserPerms)[]` — ginge deshalb ins Leere und
 * liesse jeden Namen durch. Erst die Umbenennung im `as`-Teil wirft die
 * Index-Signatur weg und laesst die benannten Rechte stehen.
 */
type BenannteSchluessel<T> = keyof {
  [K in keyof T as string extends K ? never : number extends K ? never : K]: unknown;
};

/** Ein Recht, das [RegisterUserPerms] namentlich fuehrt. */
type BenanntesRecht = BenannteSchluessel<RegisterUserPerms>;

/**
 * Alle Rechte-Schluessel, die dieses Paket kennt — die Zwillinge pruefen
 * dagegen, und ueber `fixtures/surface.json` steht die Liste im Vertrag.
 *
 * `satisfies` schliesst die eine Richtung: ein Name, den [RegisterUserPerms]
 * nicht fuehrt (Tippfehler, umbenanntes Recht), kommt hier nicht durch.
 * Die Gegenrichtung schliesst [_RechteVollstaendig] direkt darunter.
 */
export const REGISTER_PERMS = [
  'sell', 'cancel', 'articles', 'layout', 'reports', 'takeover',
  'cancelScope', 'receiptsScope', 'drawer', 'discount', 'tipAssign',
  'stockView', 'stockCosts', 'stockMove', 'stockLoss', 'stocktakeCount', 'stocktakeClose', 'stockLocation',
  'voucherSell', 'voucherRedeem', 'voucherManage', 'depositReturn',
] as const satisfies readonly BenanntesRecht[];

/**
 * Die Gegenrichtung: **jedes** benannte Recht muss in [REGISTER_PERMS] stehen.
 *
 * `Exclude<…>` ist genau die Menge der vergessenen Rechte. Ist sie leer, ist
 * das Argument `never` und alles gut; steht am Interface ein Recht mehr als in
 * der Liste, verlangt `AlleRechteGelistet` ein `never` und bekommt einen
 * Rechtenamen — der Bau bricht ab und nennt ihn:
 *
 *     Type '"kassensturz"' does not satisfy the constraint 'never'.
 *
 * Ohne diese Klammer waere [REGISTER_PERMS] eine handgepflegte Zweitliste:
 * ein neues Recht am Interface kompiliert klaglos, erreicht den Vertrag aber
 * nie — und bei Rechten heisst das, dass Backend und Flutter-Zwilling eine
 * Berechtigung nicht kennen, die es gibt.
 */
type AlleRechteGelistet<Vergessen extends never> = Vergessen;
type _RechteVollstaendig = AlleRechteGelistet<
  Exclude<BenanntesRecht, (typeof REGISTER_PERMS)[number]>
>;

/** Reichweite lesen, mit der Migration des Backends (register-auth.js). */
export function cancelScopeOf(perms: RegisterUserPerms | null | undefined): RegisterScope {
  if (!perms) return 'none';
  if (perms.cancelScope !== undefined) return ['none', 'own', 'all'].includes(perms.cancelScope) ? perms.cancelScope : 'none';
  return perms.cancel === true ? 'all' : 'none';
}
export function receiptsScopeOf(perms: RegisterUserPerms | null | undefined): RegisterScope {
  if (!perms) return 'none';
  if (perms.receiptsScope === undefined) return 'all';
  return ['none', 'own', 'all'].includes(perms.receiptsScope) ? perms.receiptsScope : 'none';
}

/**
 * Darf der Benutzer Standorte und Mengen sehen? Wie im Backend (lager-core):
 * ohne Schluessel gilt `stockView` als erteilt, ein ausdrueckliches `false`
 * sperrt; alle anderen Lager-Rechte gelten ohne Schluessel als verweigert.
 */
export function stockViewOf(perms: RegisterUserPerms | null | undefined): boolean {
  if (!perms) return false;
  return perms.stockView === undefined ? true : perms.stockView === true;
}

/**
 * Darf der Benutzer Leergut annehmen? Ohne Schluessel gilt das Recht als erteilt (Rollenvorgabe `Leergut annehmen`
 * ist fuer Kassier und Chef an, ein alter Server und `/api`-Antworten kennen es nicht); nur ein ausdrueckliches
 * `false` sperrt. Ohne Rechte-Objekt: nein.
 */
export function depositReturnOf(perms: Partial<RegisterUserPerms> | null | undefined): boolean {
  if (!perms) return false;
  return perms.depositReturn === undefined ? true : perms.depositReturn === true;
}

/** Die drei Gutschein-Rechte, aufgeloest (kein Schluessel fehlt mehr). */
export interface VoucherPerms {
  voucherSell: boolean;
  voucherRedeem: boolean;
  voucherManage: boolean;
}

/**
 * Gutschein-Rechte lesen. Das Backend loest sie bei der Anmeldung auf; ein
 * alter Server (und `/api`-Antworten) kennt sie nicht. Dann gilt je fehlendem
 * Schluessel die Vorgabe des Kassiers: verkaufen und einloesen ja, verwalten
 * nein. Ein ausdrueckliches `false` sperrt; was kein Wahrheitswert ist,
 * erteilt nichts.
 */
export function voucherPermsOf(perms: Partial<RegisterUserPerms> | null | undefined): VoucherPerms {
  const lies = (wert: unknown, vorgabe: boolean): boolean => (wert === undefined ? vorgabe : wert === true);
  return {
    voucherSell: lies(perms?.voucherSell, true),
    voucherRedeem: lies(perms?.voucherRedeem, true),
    voucherManage: lies(perms?.voucherManage, false),
  };
}

/** Der angemeldete Kassen-Benutzer. */
export interface RegisterUser {
  id: string;
  name: string;
  perms: RegisterUserPerms;
}

/** Ergebnis der PIN-Anmeldung. */
export interface RegisterUserSession {
  /**
   * Custom-Token des Anmeldediensts. Damit meldet der Verbraucher sich dort an
   * und bekommt das ID-Token, das `registerUserAuth` braucht; dieses Paket
   * kennt den Anmeldedienst nicht.
   */
  customToken: string;
  /** Laufende Sitzung — Kopfzeile `register-session` jedes weiteren Aufrufs. */
  sessionId: string;
  /**
   * Ablauf der Sitzung in Millisekunden seit 1970 (das Backend rechnet hier mit
   * `Date.now()`, nicht mit Wiener Wanduhrzeit). Die Sitzung lebt 90 Sekunden
   * und will alle 30 Sekunden erneuert werden.
   */
  expiresAt: number;
  user: RegisterUser;
}

export interface ListRegisterUsersForDeviceOptions
  extends RegisterDeviceConnection,
    RegisterDeviceCredentials {}

export interface RegisterUserLoginOptions extends RegisterDeviceConnection, RegisterDeviceCredentials, RegisterDeviceInfo {
  /** Kassen-Benutzer aus [listRegisterUsersForDevice]. */
  userId: string;
  /**
   * PIN dieses Benutzers. Das Format prueft dieses Paket **nicht**: eine zu
   * strenge Pruefung im Client sperrte Benutzer aus, deren PIN das Panel anders
   * gesetzt hat.
   */
  pin: string;
  /** Kasse, an der die Sitzung eroeffnet wird. */
  cashregisterId: string;
  /**
   * Eine belegte Kasse uebernehmen. Nur mit dem Recht `takeover` (Kassen-Chef);
   * die aelteste laufende Sitzung wird dabei verdraengt. Ohne das Recht bleibt
   * es bei der Abweisung `cashregister_in_use` (Daten `deviceLabel`,
   * `takeoverAllowed: false`, siehe [registerErrorDetails]).
   */
  takeover?: boolean;
  /**
   * Welche Sitzung soll weichen? Kennung aus [listRegisterSessionsForDevice].
   * Ohne Angabe verdraengt das Backend die aelteste -- so wie bisher.
   *
   * Eine Kennung, die nicht mehr laeuft, wird ABGEWIESEN statt still durch die
   * aelteste ersetzt: Wer waehlt, bekommt seine Wahl oder eine Fehlermeldung,
   * nie einen Unbeteiligten.
   */
  takeoverSessionId?: string;
}

export interface RegisterPinLoginOptions extends RegisterDeviceConnection, RegisterDeviceCredentials, RegisterDeviceInfo {
  /**
   * Die PIN allein — sie identifiziert UND authentifiziert (Geraete-Modus
   * `pin`; das Backend haelt PINs je Betrieb eindeutig). Das Format prueft
   * dieses Paket **nicht** — dieselbe Zurueckhaltung wie bei
   * [RegisterUserLoginOptions.pin].
   */
  pin: string;
  /** Kasse, an der die Sitzung eroeffnet wird. */
  cashregisterId: string;
  /** Wie [RegisterUserLoginOptions.takeover]. */
  takeover?: boolean;
  /** Wie [RegisterUserLoginOptions.takeoverSessionId]. */
  takeoverSessionId?: string;
}

/**
 * Geraet koppeln: der Kopplungs-Code wird gegen den dauerhaften Ausweis dieses
 * Geraets getauscht. **Ohne Anmeldung** — der Code ist der Nachweis.
 *
 * Er wird dabei verbraucht, auch wenn der Aufrufer das Ergebnis verliert: eine
 * unvollstaendige Antwort ist deshalb ein Fehler und kein halbes Geraet (siehe
 * [PairedRegisterDevice]).
 */
export async function pairRegisterDevice(options: PairRegisterDeviceOptions): Promise<PairedRegisterDevice> {
  const { code, label, client, geo, takeover, installationId, ...verbindung } = options;
  pflicht('pairRegisterDevice', 'code', code);

  // Der Code ist das Geheimnis dieses Aufrufs — siehe Modulkommentar. installationId ist keines.
  const daten = await transportFuer(verbindung)<Record<string, unknown>>(
    'pairRegisterDevice',
    { code, label, client, geo: geo ?? undefined, takeover: takeover === true ? true : undefined, installationId },
    undefined,
    [code],
  );
  const geerbt = daten?.['inherited'];

  return {
    deviceId: pflichtfeld('pairRegisterDevice', daten, 'deviceId'),
    deviceSecret: pflichtfeld('pairRegisterDevice', daten, 'deviceSecret'),
    ownerUid: pflichtfeld('pairRegisterDevice', daten, 'ownerUid'),
    cashregisterId: pflichtfeld('pairRegisterDevice', daten, 'cashregisterId'),
    companyName: text(daten?.['companyName']),
    cashregisterLabel: text(daten?.['cashregisterLabel']),
    testEnvironment: daten?.['testEnvironment'] === true,
    inherited: typeof geerbt === 'string' && geerbt !== '' ? geerbt : null,
  };
}

/**
 * Kassen-Benutzer dieses Betriebs auflisten — die Auswahl des
 * Anmeldebildschirms. **Ohne Anmeldung**; der Ausweis des Geraets ist der
 * Nachweis.
 *
 * Die Antwort traegt ausschliesslich Kennung, Name und Art: keine Rechte, keine
 * Kassen, keine Hashes. Gesperrte Benutzer fehlen bereits in der Antwort.
 */
/**
 * „Geraet entkoppeln“ an der Kasse selbst: das Geraet weist sich mit seinem
 * Geheimnis aus und sperrt sich im Backend — damit sieht das Panel den
 * Widerruf und keine Sitzung laeuft nach. Idempotent: ein schon gesperrtes
 * Geraet meldet Erfolg. Danach das Geraet lokal vergessen.
 */
export async function unpairRegisterDevice(options: ListRegisterUsersForDeviceOptions): Promise<void> {
  const { ownerUid, deviceId, deviceSecret, ...verbindung } = options;
  const name = 'unpairRegisterDevice';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);
  await transportFuer(verbindung)<Record<string, unknown>>(name, { ownerUid, deviceId, deviceSecret }, undefined, [deviceSecret]);
}

/** Eingabe von [reportMyTerminalAddress]: Ausweis des Geraets plus die Adresse, unter der das Terminal geantwortet hat. */
export interface ReportMyTerminalAddressOptions extends RegisterDeviceConnection, RegisterDeviceCredentials {
  /** Terminal-ID (TID) der Kasse; der Server schreibt nur, wenn sie zur Einrichtung dieses Geraets passt. */
  tid: string;
  /** IPv4-Adresse, unter der das Terminal antwortet. */
  host: string;
  /** Port, 1 bis 65535. */
  port: number;
}

/** Antwort von [reportMyTerminalAddress]: ob der Server die Adresse geaendert hat (`false` = war schon so). */
export interface ReportedTerminalAddress {
  changed: boolean;
}

/**
 * Meldet still, dass das Kartenterminal der Kasse unter einer neuen Adresse
 * antwortet (nur Kassenweg `/api/v3`, Ausweis des Geraets wie bei
 * [listRegisterUsersForDevice]; keine Sitzung einer Person noetig).
 *
 * Der Server schreibt genau zwei Felder (IP und Port des Terminals) und nur,
 * wenn die TID zur Einrichtung dieses Geraets passt; jede Aenderung steht im
 * Kassen-Protokoll. Antwort `{ changed }`. Wiederholen ist gefahrlos: dieselbe
 * Adresse noch einmal meldet `changed: false`. Die Kasse zeigt dazu nichts an.
 *
 * Fehlercodes: `terminal_id_mismatch`, `invalid_terminal_address`,
 * `too_many_changes` (heute zu oft geaendert), dazu `device_not_paired`.
 * Geprueft wird hier nur die Form; die Adresse beurteilt der Server.
 */
export async function reportMyTerminalAddress(options: ReportMyTerminalAddressOptions): Promise<ReportedTerminalAddress> {
  const { ownerUid, deviceId, deviceSecret, tid, host, port, ...verbindung } = options;
  const name = 'reportMyTerminalAddress';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);
  pflicht(name, 'tid', tid);
  pflicht(name, 'host', host);
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new KasseneckValidationError(name, 'port muss eine ganze Zahl von 1 bis 65535 sein', 'request');
  }
  const daten = await transportFuer(verbindung)<{ changed?: unknown }>(
    name,
    { ownerUid, deviceId, deviceSecret, tid, host, port },
    undefined,
    [deviceSecret],
  );
  if (typeof daten?.changed !== 'boolean') {
    throw antwortfehler(name, 'Antwort enthaelt kein changed');
  }
  return { changed: daten.changed };
}

/** Eingabe von [reportMyPrinterAddress]: Ausweis des Geraets plus Seriennummer und Adresse des gefundenen Druckers. */
export interface ReportMyPrinterAddressOptions extends RegisterDeviceConnection, RegisterDeviceCredentials {
  /**
   * Seriennummer, die der Drucker ueber sich verraet (ESC/POS-Abfrage oder mDNS). Geht wie uebergeben hinaus; der
   * Server vergleicht sie mit der gespeicherten `printerSerial` ohne Gross/klein und Leerzeichen.
   */
  serial: string;
  /** IPv4-Adresse im lokalen Netz, unter der der Drucker antwortet. */
  host: string;
  /** Port, 1 bis 65535 (ESC/POS ueblich 9100). */
  port: number;
}

/**
 * Antwort von [reportMyPrinterAddress]: ob der Server eine Adresse geaendert hat (`false` = war schon so) und an wie
 * vielen Geraeten. `devices` zaehlt das meldende Geraet mit: dieselbe Kasse mit zwei Geraeten am selben Drucker
 * liefert `2`, wenn beide umgestellt wurden; ohne Aenderung `0`.
 */
export interface ReportedPrinterAddress {
  changed: boolean;
  devices: number;
}

/**
 * Meldet still, dass der Netzwerk-Drucker dieses Geraets unter einer neuen Adresse antwortet (nur Kassenweg
 * `/api/v3`, Ausweis des Geraets wie bei [reportMyTerminalAddress]; keine Sitzung einer Person noetig).
 *
 * Der Server schreibt nur IP und Port des Druckers, nie die Seriennummer, und nur, wenn die Seriennummer zum
 * gespeicherten Netzwerk-Drucker dieses Geraets passt. Andere Geraete derselben Kasse mit demselben Drucker stellt er
 * gleich mit um; jede Aenderung steht im Kassen-Protokoll. Wiederholen ist gefahrlos: dieselbe Adresse noch einmal
 * meldet `changed: false`. Die Kasse zeigt dazu nichts an.
 *
 * Fehlercodes: `printer_serial_mismatch` (an diesem Geraet ist kein eingeschalteter Netzwerk-Drucker mit dieser
 * Seriennummer gespeichert), `invalid_printer_address` (keine Adresse im eigenen Netz oder Port ausserhalb),
 * `too_many_changes` (heute zu oft geaendert, hoechstens 20 Mal je Geraet und Wiener Tag), dazu `device_not_paired`.
 * Geprueft wird hier nur die Form; die Adresse beurteilt der Server.
 */
export async function reportMyPrinterAddress(options: ReportMyPrinterAddressOptions): Promise<ReportedPrinterAddress> {
  const { ownerUid, deviceId, deviceSecret, serial, host, port, ...verbindung } = options;
  const name = 'reportMyPrinterAddress';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);
  pflicht(name, 'serial', serial);
  pflicht(name, 'host', host);
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new KasseneckValidationError(name, 'port muss eine ganze Zahl von 1 bis 65535 sein', 'request');
  }
  const daten = await transportFuer(verbindung)<{ changed?: unknown; devices?: unknown }>(
    name,
    { ownerUid, deviceId, deviceSecret, serial, host, port },
    undefined,
    [deviceSecret],
  );
  if (typeof daten?.changed !== 'boolean') {
    throw antwortfehler(name, 'Antwort enthaelt kein changed');
  }
  const geraete = daten.devices;
  if (typeof geraete !== 'number' || !Number.isSafeInteger(geraete) || geraete < 0) {
    throw antwortfehler(name, 'Antwort enthaelt kein gueltiges devices');
  }
  return { changed: daten.changed, devices: geraete };
}

/** Antwort von [countPlatformOrdersForDevice]: nur Zahl und Zeitpunkt, keine Kennung, kein Name, keine Gerichte. */
export interface PlatformOrderCount {
  /** `false`: die Kasse dieses Geraets gehoert zu keinem verbundenen Lokal. */
  connected: boolean;
  /** Bestellungen, die auf Annehmen oder Ablehnen warten und deren Frist noch laeuft. */
  pending: number;
  /** Zeitpunkt der juengsten davon; aendert er sich, ist eine neue dazugekommen. */
  lastCreatedAt: string | null;
}

/**
 * Wie viele Bestellungen der Lieferplattformen warten, fuer eine Kasse, an der niemand angemeldet ist (nur Kassenweg
 * `/api/v3`, Ausweis des Geraets wie bei [listRegisterUsersForDevice]). Die Kasse ergibt sich aus dem Geraet. Dieser Aufruf
 * zaehlt nicht als Anwesenheit: automatisch angenommen wird nur, solange eine angemeldete Kasse fragt.
 *
 * Fehlercodes: `module_inactive` (das Modul ist nicht gebucht), `device_not_paired`.
 */
export async function countPlatformOrdersForDevice(options: RegisterDeviceConnection & RegisterDeviceCredentials): Promise<PlatformOrderCount> {
  const { ownerUid, deviceId, deviceSecret, ...verbindung } = options;
  const name = 'countPlatformOrdersForDevice';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);
  const daten = await transportFuer(verbindung)<{ connected?: unknown; pending?: unknown; lastCreatedAt?: unknown }>(
    name, { ownerUid, deviceId, deviceSecret }, undefined, [deviceSecret],
  );
  if (typeof daten?.connected !== 'boolean') throw antwortfehler(name, 'Antwort enthaelt kein connected');
  const wartend = daten.pending;
  if (typeof wartend !== 'number' || !Number.isSafeInteger(wartend) || wartend < 0) throw antwortfehler(name, 'Antwort enthaelt kein gueltiges pending');
  return { connected: daten.connected, pending: wartend, lastCreatedAt: typeof daten.lastCreatedAt === 'string' ? daten.lastCreatedAt : null };
}

/** Eingabe von [reportMyRegisterClient]: Ausweis des Geraets plus die Bau-Kennung der laufenden Kasse. */
export interface ReportMyRegisterClientOptions extends RegisterDeviceConnection, RegisterDeviceCredentials {
  /** Bau-Kennung der Kasse, z. B. `1.39.0/2026-11-13T18:20Z` (Browser) oder `kasse-app/1.0.3+34` (App). */
  app: string;
}

/** Antwort von [reportMyRegisterClient]: ob der Server die Kennung geschrieben hat (`false` = unveraendert und jung genug). */
export interface ReportedRegisterClient {
  written: boolean;
}

/**
 * Meldet still, welche Fassung der Kasse auf diesem Geraet laeuft (nur
 * Kassenweg `/api/v3`, Ausweis des Geraets wie bei [listRegisterUsersForDevice];
 * keine Sitzung einer Person noetig). Gedacht fuer den Start, nach der
 * Anmeldung und einen Takt von etwa 15 Minuten.
 *
 * Der Server schreibt die kuerzbare Kennung nur, wenn sie sich geaendert hat
 * oder die letzte Meldung mindestens 10 Minuten alt ist; sonst `written: false`.
 * Wiederholen ist gefahrlos. Die Kasse zeigt dazu nichts an.
 *
 * Fehlercodes: `device_not_paired` (falsches Geheimnis, unbekanntes oder
 * gesperrtes Geraet), `server_error`. Geprueft wird hier nur die Form.
 */
export async function reportMyRegisterClient(options: ReportMyRegisterClientOptions): Promise<ReportedRegisterClient> {
  const { ownerUid, deviceId, deviceSecret, app, ...verbindung } = options;
  const name = 'reportMyRegisterClient';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);
  pflicht(name, 'app', app);
  const daten = await transportFuer(verbindung)<{ written?: unknown }>(
    name,
    { ownerUid, deviceId, deviceSecret, app },
    undefined,
    [deviceSecret],
  );
  if (typeof daten?.written !== 'boolean') {
    throw antwortfehler(name, 'Antwort enthaelt kein written');
  }
  return { written: daten.written };
}

/** Eine laufende Sitzung an einer Kasse -- Zeile in der Auswahl. */
export interface RegisterSession {
  id: string;
  deviceId: string | null;
  /**
   * Name des Geraets; `null`, wenn es keinen hat (unter `/v3` sendet das
   * Backend dann `null` statt des frueheren Ersatzes „Kasse"). Die Oberflaeche
   * waehlt ihren eigenen Ersatztext.
   */
  deviceLabel: string | null;
  startedAt: number | null;
  expiresAt: number | null;
  /** Laeuft diese Sitzung auf DIESEM Geraet? */
  own: boolean;
  /**
   * Wer angemeldet ist. Fehlt an einem nur-PIN-Geraet: Dort zeigt schon die
   * Benutzerliste keine Namen, und was dort nicht steht, darf hier nicht
   * durch die Hintertuer kommen. `undefined` heisst „wird nicht genannt",
   * nicht „hat keinen Namen".
   */
  userName?: string;
}

/** Was eine Kasse gerade haelt -- Lizenzzahl und laufende Sitzungen. */
export interface RegisterSessionOverview {
  /** Wie viele Sitzungen gleichzeitig laufen duerfen. */
  licenses: number;
  /** Aelteste zuerst: oben steht, was das Backend ohne Wahl verdraengen wuerde. */
  sessions: RegisterSession[];
}

export interface ListRegisterSessionsForDeviceOptions
  extends RegisterDeviceConnection, RegisterDeviceCredentials {}

/**
 * Welche Sitzungen haelt diese Kasse gerade?
 *
 * Fuer den Anmeldebildschirm: Sind alle Lizenzplaetze belegt, muss eine
 * weichen -- und der Kassier soll sehen, WELCHE, statt dass das Backend still
 * die aelteste nimmt. Die Wahl geht dann als
 * [RegisterUserLoginOptions.takeoverSessionId] mit.
 *
 * Ausgewiesen wird sich ueber das Geraete-Geheimnis, wie bei
 * [listRegisterUsersForDevice]: An diesem Punkt gibt es weder Sitzung noch
 * Token. Die Kasse bestimmt das Backend aus dem Geraet, nicht aus dem Aufruf.
 */
export async function listRegisterSessionsForDevice(
  options: ListRegisterSessionsForDeviceOptions,
): Promise<RegisterSessionOverview> {
  const { ownerUid, deviceId, deviceSecret, ...verbindung } = options;
  const name = 'listRegisterSessionsForDevice';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);

  const daten = await transportFuer(verbindung)<{ licenses?: unknown; sessions?: unknown }>(
    name,
    { ownerUid, deviceId, deviceSecret },
    undefined,
    [deviceSecret],
  );

  const liste = daten?.sessions;
  if (!Array.isArray(liste)) {
    throw antwortfehler(name, 'Antwort enthaelt keine Sitzungsliste (data.sessions fehlt)');
  }
  const sessions = liste.map((eintrag): RegisterSession => {
    const roh = (typeof eintrag === 'object' && eintrag !== null ? eintrag : {}) as Record<string, unknown>;
    return {
      // Ohne Kennung waere die Zeile nicht waehlbar -- eine Schaltflaeche, die
      // nichts tun kann, ist schlimmer als keine.
      id: pflichtfeld(name, roh, 'id'),
      deviceId: typeof roh['deviceId'] === 'string' && roh['deviceId'] ? roh['deviceId'] : null,
      deviceLabel: text(roh['deviceLabel']) || null,
      startedAt: typeof roh['startedAt'] === 'number' ? roh['startedAt'] : null,
      expiresAt: typeof roh['expiresAt'] === 'number' ? roh['expiresAt'] : null,
      own: roh['own'] === true,
      // Nur uebernehmen, wenn wirklich einer kam: ein leerer String stuende
      // in der Oberflaeche als namenlose Zeile, statt die Spalte wegzulassen.
      ...(typeof roh['userName'] === 'string' && roh['userName'] ? { userName: roh['userName'] } : {}),
    };
  });
  const licenses = typeof daten?.licenses === 'number' && daten.licenses > 0 ? daten.licenses : 1;
  return { licenses, sessions };
}

export async function listRegisterUsersForDevice(
  options: ListRegisterUsersForDeviceOptions,
): Promise<RegisterDeviceUsers> {
  const { ownerUid, deviceId, deviceSecret, ...verbindung } = options;
  const name = 'listRegisterUsersForDevice';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);

  const daten = await transportFuer(verbindung)<{ users?: unknown; policy?: unknown; loginMode?: unknown; settings?: unknown; receiptHeader?: unknown; locationLock?: unknown; cashregister?: unknown; testEnvironment?: unknown }>(
    name,
    { ownerUid, deviceId, deviceSecret },
    undefined,
    [deviceSecret],
  );

  const liste = daten?.users;
  if (!Array.isArray(liste)) {
    throw antwortfehler(name, 'Antwort enthaelt keine Benutzerliste (data.users fehlt)');
  }
  const users = liste.map((eintrag): RegisterUserSummary => {
    const roh = (typeof eintrag === 'object' && eintrag !== null ? eintrag : {}) as Record<string, unknown>;
    return {
      // Ein Eintrag ohne Kennung ist nicht anmeldbar — ihn anzuzeigen hiesse,
      // dem Kassier eine Schaltflaeche zu geben, die nichts tun kann.
      id: pflichtfeld(name, roh, 'id'),
      name: text(roh['name']),
      kind: typeof roh['kind'] === 'string' && roh['kind'] ? (roh['kind'] as RegisterUserKind) : 'person',
      pinPolicyOutdated: roh['pinPolicyOutdated'] === true,
    };
  });
  const settingsRoh = daten?.settings;
  const { vouchers: _keinBlock, ...settings } = posSettingsFromWire(
    settingsRoh !== null && typeof settingsRoh === 'object' ? (settingsRoh as { business?: unknown; device?: unknown }) : null,
  );
  const kopf = daten?.receiptHeader;
  const receiptHeader = kopf && typeof kopf === 'object' ? fromReceiptCompanyPayload(kopf as ReceiptCompanyPayload) : null;
  return {
    users,
    policy: regel(daten?.policy),
    // Nur `pin` heisst nur-PIN; alles andere (auch ein kuenftiger Wert) zeigt
    // die Auswahl: die Namen stehen dann in `users`, und das Backend weist
    // eine Anmeldung ohne Auswahl ohnehin mit `login_mode_select_user` ab.
    loginMode: daten?.loginMode === 'pin' ? 'pin' : 'select_user',
    settings,
    receiptHeader,
    locationLock: daten?.locationLock === true,
    // Fehlt das Feld, bleibt es undefined: dann gilt bereit.
    ...(kasseBereit(daten?.cashregister) ? { cashregister: kasseBereit(daten?.cashregister)! } : {}),
    testEnvironment: daten?.testEnvironment === true,
  };
}

function kasseBereit(wert: unknown): { ready: boolean; reason?: string | null; stockLocationId?: string; deposit?: CashRegisterDeposit; cardTips?: true } | undefined {
  if (typeof wert !== 'object' || wert === null || Array.isArray(wert)) return undefined;
  const roh = wert as Record<string, unknown>;
  if (typeof roh['ready'] !== 'boolean') return undefined;
  const standort = roh['stockLocationId'];
  return {
    ready: roh['ready'],
    reason: typeof roh['reason'] === 'string' ? roh['reason'] : null,
    ...(typeof standort === 'string' && standort !== '' ? { stockLocationId: standort } : {}),
    ...(cashRegisterDepositFromWire(roh['deposit']) ? { deposit: cashRegisterDepositFromWire(roh['deposit'])! } : {}),
    // Nur ein echtes `true` schaltet die Oberflaeche um; alles andere (fehlt, false, Muell) laesst sie wie bisher.
    ...(roh['cardTips'] === true ? { cardTips: true as const } : {}),
  };
}

/** Die Regel aus der Antwort — oder `null`, wenn keine brauchbare kommt. */
function regel(wert: unknown): RegisterPinPolicy | null {
  if (typeof wert !== 'object' || wert === null || Array.isArray(wert)) return null;
  const roh = wert as Record<string, unknown>;
  const length = roh['length'];
  const charset = roh['charset'];
  if (typeof length !== 'number' || !Number.isInteger(length) || length < 1) return null;
  if (typeof charset !== 'string' || charset === '') return null;
  return { length, charset: charset as RegisterPinPolicy['charset'] };
}

/**
 * Kassen-Benutzer per PIN anmelden. **Ohne Anmeldung** — dieser Aufruf
 * erzeugt sie: das Custom Token der Antwort wird zum ID-Token, die `sessionId`
 * zur Kopfzeile `register-session`. Beides zusammen ergibt `registerUserAuth`.
 *
 * Das Backend prueft in dieser Reihenfolge: Geraet, Benutzer, Sperre, PIN,
 * Kassenzuweisung, Kopplungsbindung, Lizenzplatz. Fehlversuche zaehlen und
 * sperren gestaffelt (ab dem fuenften 30 Sekunden, ab dem neunten 15 Minuten).
 */
export async function registerUserLogin(options: RegisterUserLoginOptions): Promise<RegisterUserSession> {
  const { ownerUid, deviceId, deviceSecret, userId, pin, cashregisterId, takeover, takeoverSessionId, client, geo, ...verbindung } = options;
  const name = 'registerUserLogin';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);
  pflicht(name, 'userId', userId);
  pflicht(name, 'pin', pin);
  pflicht(name, 'cashregisterId', cashregisterId);

  const daten = await transportFuer(verbindung)<Record<string, unknown>>(
    name,
    {
      ownerUid,
      deviceId,
      deviceSecret,
      userId,
      pin,
      cashregisterId,
      // Nur die ausdrueckliche Uebernahme geht mit: das Backend prueft auf
      // `=== true`, und ein mitgesendetes `false` waere nur Rauschen.
      takeover: takeover === true ? true : undefined,
      // Leerer String heisst „nichts gewaehlt" und gehoert nicht in die
      // Nutzlast -- das Backend wiese ihn sonst als unbekannte Sitzung ab.
      takeoverSessionId: takeoverSessionId ? takeoverSessionId : undefined,
      client, geo: geo ?? undefined,
    },
    undefined,
    [pin, deviceSecret],
  );

  return sitzungAusAntwort(name, daten);
}

/**
 * Kassen-Benutzer allein mit der PIN anmelden (Geraete-Modus `pin`). **Ohne
 * Anmeldung** — wie [registerUserLogin], nur ohne Benutzerauswahl: das Backend
 * ermittelt den Benutzer ueber die betriebsweit eindeutige PIN. Fehlversuche
 * zaehlen und sperren dort am **Geraet**, nicht an einem Benutzer.
 */
export async function registerPinLogin(options: RegisterPinLoginOptions): Promise<RegisterUserSession> {
  const { ownerUid, deviceId, deviceSecret, pin, cashregisterId, takeover, takeoverSessionId, client, geo, ...verbindung } = options;
  const name = 'registerPinLogin';
  pflicht(name, 'ownerUid', ownerUid);
  pflicht(name, 'deviceId', deviceId);
  pflicht(name, 'deviceSecret', deviceSecret);
  pflicht(name, 'pin', pin);
  pflicht(name, 'cashregisterId', cashregisterId);

  const daten = await transportFuer(verbindung)<Record<string, unknown>>(
    name,
    {
      ownerUid,
      deviceId,
      deviceSecret,
      pin,
      cashregisterId,
      // Nur die ausdrueckliche Uebernahme geht mit — wie bei registerUserLogin.
      takeover: takeover === true ? true : undefined,
      // Leerer String heisst „nichts gewaehlt" und gehoert nicht in die
      // Nutzlast -- das Backend wiese ihn sonst als unbekannte Sitzung ab.
      takeoverSessionId: takeoverSessionId ? takeoverSessionId : undefined,
      client, geo: geo ?? undefined,
    },
    undefined,
    [pin, deviceSecret],
  );

  return sitzungAusAntwort(name, daten);
}

/** Die Sitzungsantwort beider Anmeldewege — ein Vertrag, eine Lesart. */
function sitzungAusAntwort(name: string, daten: Record<string, unknown> | null | undefined): RegisterUserSession {
  const roherBenutzer = daten?.['user'];
  if (typeof roherBenutzer !== 'object' || roherBenutzer === null || Array.isArray(roherBenutzer)) {
    throw antwortfehler(name, 'Antwort enthaelt keinen Benutzer (data.user fehlt)');
  }
  const benutzer = roherBenutzer as Record<string, unknown>;
  const expiresAt = daten?.['expiresAt'];
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) {
    throw antwortfehler(name, 'Antwort enthaelt keinen Ablaufzeitpunkt (data.expiresAt fehlt)');
  }

  return {
    customToken: pflichtfeld(name, daten, 'customToken'),
    sessionId: pflichtfeld(name, daten, 'sessionId'),
    expiresAt,
    user: {
      id: pflichtfeld(name, benutzer, 'id'),
      name: text(benutzer['name']),
      perms: rechte(benutzer['perms']),
    },
  };
}

/**
 * Transport ohne Anmeldung; `auth` steht zuletzt und ist damit nicht zu
 * ueberschreiben. Ohne eigene Basis gehen diese Aufrufe an den Kassenweg: sie
 * sind reine Kassenaufrufe, der Transport leitet sie dorthin.
 */
function transportFuer(verbindung: RegisterDeviceConnection): InternerTransport {
  return createTransport({ ...verbindung, auth: ohneAnmeldung });
}

/**
 * Pflichtangabe des Aufrufers. Die Meldung nennt das **Feld**, nie seinen Wert
 * — das Feld heisst `pin`, `deviceSecret` oder `code`.
 */
function pflicht(functionName: string, feld: string, wert: unknown): void {
  if (typeof wert !== 'string' || wert.trim() === '') {
    throw new KasseneckValidationError(functionName, `${feld} fehlt`, 'request');
  }
}

/**
 * Pflichtfeld der Antwort. Auch hier wandert **nichts aus der Antwort** in die
 * Meldung; genannt wird nur, welches Feld fehlt.
 */
function pflichtfeld(functionName: string, daten: Record<string, unknown> | null | undefined, feld: string): string {
  const wert = daten?.[feld];
  if (typeof wert !== 'string' || wert === '') {
    throw antwortfehler(functionName, `Antwort enthaelt kein Feld "${feld}"`);
  }
  return wert;
}

/**
 * Rechte lesen: Schalter werden zu Wahrheitswerten, alles Fehlende gilt als
 * nicht erteilt.
 *
 * **Reichweiten sind keine Schalter.** `cancelScope` und `receiptsScope`
 * tragen `none | own | all`; wer sie mit `=== true` liest, macht aus jedem
 * `own` ein `false` — und [cancelScopeOf] liest daraus dann `none`. Der Kassier
 * saehe seine eigenen Belege nicht mehr und der Chef koennte nicht stornieren,
 * obwohl das Backend beides erlaubt. Diese beiden Felder kommen deshalb als
 * Text durch, aber nur mit bekanntem Inhalt: ein unbekannter Wert wird nicht
 * zur Reichweite erhoben (die Grenze zieht ohnehin das Backend, die Oberflaeche
 * soll im Zweifel weniger anbieten).
 */
function rechte(wert: unknown): RegisterUserPerms {
  const roh = (typeof wert === 'object' && wert !== null && !Array.isArray(wert) ? wert : {}) as Record<
    string,
    unknown
  >;
  const gelesen: Record<string, boolean | RegisterScope> = {};
  for (const [name, inhalt] of Object.entries(roh)) {
    gelesen[name] = REICHWEITEN_FELDER.has(name) ? reichweite(inhalt) : inhalt === true;
  }
  return {
    sell: false,
    cancel: false,
    articles: false,
    layout: false,
    reports: false,
    takeover: false,
    ...gelesen,
  };
}

/** Felder, die eine Reichweite tragen statt eines Schalters. */
const REICHWEITEN_FELDER: ReadonlySet<string> = new Set(['cancelScope', 'receiptsScope']);

/** Bekannte Reichweite oder `none` — dieselbe Zurueckhaltung wie [cancelScopeOf]. */
function reichweite(wert: unknown): RegisterScope {
  return wert === 'own' || wert === 'all' || wert === 'none' ? wert : 'none';
}

/** Leere Zeichenkette statt `undefined` — Anzeigefelder duerfen leer sein. */
const text = (wert: unknown): string => (typeof wert === 'string' ? wert : '');

/** Die Antwort meldete Erfolg, trug aber nicht, was der Aufruf zusagt. */
function antwortfehler(functionName: string, grund: string): KasseneckValidationError {
  return new KasseneckValidationError(functionName, grund, 'response');
}
