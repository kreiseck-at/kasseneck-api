/**
 * Kassen-Einstellungen der Browser-Kasse und der Kassen-App in der Form des
 * Drahts `/api/v3` (Nachtrag Stufe 4, §11.7.2): Schluessel und Katalogwerte
 * englisch. Zwilling von `functions-kasse/kasse-settings-core.js` (Backend,
 * dort mit Validator und in der inneren, deutschen Form).
 *
 * Betriebsweit (`business`, am Konto) und je Geraet (`device`). Die
 * Standardwerte stehen hier UND im Backend; `fixtures/pos-settings-defaults.json`
 * ist aus dem Vertrags-Export abgeleitet (Antwort fuer ein Konto ohne
 * gespeicherte Einstellungen) und haelt beide deckungsgleich. Die innere Form
 * derselben Werte liegt unter `fixtures/stored/`. Trinkgeld ist bewusst AUS,
 * bis die Buchung geklaert ist (Spec kachel-kasse § 9).
 */
import { posVoucherSettingsFromWire, type PosVoucherSettings } from './gutschein.js';
import { posDepositSettingsFromWire, type DepositSettings } from './pfand.js';


/*
 * Jedes Enum steht als Liste zur Laufzeit da, der Typ leitet sich daraus ab
 * (`typeof LISTE[number]`). So gibt es die Werte nur einmal, und die Zwillinge
 * (Backend-Validator, Flutter-Paket) koennen gegen dieselben Listen pruefen,
 * statt sie abzuschreiben. Der Name der Liste ist der Feldname in
 * GROSSSCHRIFT (`tileStyle` -> `TILE_STYLE`): so fuehrt `fixtures/surface.json`
 * jede Liste unter dem Namen des Feldes, zu dem sie gehoert.
 */

export const THEME = ['clear', 'warm', 'night', 'contrast'] as const;
export type PosTheme = typeof THEME[number];
export const FONT_SIZE = ['S', 'M', 'L', 'XL'] as const;
export type PosFontSize = typeof FONT_SIZE[number];
export const WATERMARK = ['off', 'login', 'everywhere'] as const;
export type PosWatermark = typeof WATERMARK[number];
export const QUANTITY = ['off', 'x', 'kg'] as const;
export type PosQuantity = typeof QUANTITY[number];
export const TIP_MODE = ['amount', 'total', 'both'] as const;
export type PosTipMode = typeof TIP_MODE[number];
/**
 * Trinkgeld-Arten, die die Kasse anbietet (`business.tipKinds`): Prozent, Aufrunden
 * (der Gast zahlt auf einen runden Betrag) und Gesamt (der Gast nennt den Betrag, den er insgesamt zahlt).
 * `business.tipStart` ist die zuerst offene Art und liegt immer unter den angebotenen.
 */
export const TIP_KINDS = ['percent', 'round_up', 'total'] as const;
export type PosTipKind = typeof TIP_KINDS[number];
/** Die zuerst offene Trinkgeld-Art (`business.tipStart`): dieselben Werte wie [TIP_KINDS]. */
export const TIP_START = TIP_KINDS;
/**
 * Bar-Trinkgeld gleich behalten (`business.tipKeptMode`): `ask` = Schalter an der Kasse, vorbelegt mit
 * `tipKeptByDefault`; `always`/`never` = kein Schalter, die Kasse setzt die Wahl selbst. Entscheidung ueber [tipKeptFor].
 */
export const TIP_KEPT_MODE = ['ask', 'always', 'never'] as const;
export type PosTipKeptMode = typeof TIP_KEPT_MODE[number];
/** Dieselben drei Stufen fuer Kartentrinkgeld (`business.tipCardKeptMode`, Spec 2026-11-11-kartentrinkgeld). */
export const TIP_CARD_KEPT_MODE = TIP_KEPT_MODE;
/**
 * Art einer Rabatt-Vorlage (`business.discountPresets[].kind`): Prozent oder fester Betrag
 * (gespeichert `art`: `prozent | betrag`).
 */
export const DISCOUNT_PRESET_KIND = ['percent', 'amount'] as const;
export type PosDiscountPresetKind = typeof DISCOUNT_PRESET_KIND[number];

/**
 * Benannte Rabatt-Chips der Kasse: `kind` `percent` traegt `percentBp` (Basispunkte, 10 % = 1000), `amount` traegt
 * `amountCents` (Cent). Der Name steht auf dem Chip und als Text der Rabattzeile am Beleg; ohne Namen (`''`) bleibt
 * die Zeile „Rabatt“. Pruefen vor dem Schreiben: [checkDiscountPresets].
 */
export interface PosDiscountPreset {
  name: string;
  kind: PosDiscountPresetKind;
  percentBp?: number;
  amountCents?: number;
}

/** Breite der rechten Spalte (Korb) an diesem Geraet (`device.cartWidth`); in der schmalen Ansicht ohne Wirkung. */
export const CART_WIDTH = ['narrow', 'medium', 'wide'] as const;
export type PosCartWidth = typeof CART_WIDTH[number];
/**
 * Bildschirm wach halten an diesem Geraet (`device.keepScreenOn`): `always` solange die Kasse im Vordergrund ist (auch
 * auf dem Anmeldebildschirm), `signed_in` solange jemand angemeldet ist, `never` = das Geraet entscheidet.
 */
export const KEEP_SCREEN_ON = ['always', 'signed_in', 'never'] as const;
export type KeepScreenOn = typeof KEEP_SCREEN_ON[number];
/**
 * Woher die Kennung des Druckers an diesem Geraet stammt (`device.printerIdentitySource`): `escpos` = Statusabfrage
 * am Drucker, `mdns` = Ankuendigung im Netz. Ohne Katalog: innen und aussen dieselben Werte.
 */
export const PRINTER_IDENTITY_SOURCE = ['escpos', 'mdns'] as const;
export type PrinterIdentitySource = typeof PRINTER_IDENTITY_SOURCE[number];
export const CHECKOUT_MODE = ['page', 'panel'] as const;
export type PosCheckoutMode = typeof CHECKOUT_MODE[number];
/**
 * Kartenanbieter: Karte gibt es erst mit eingerichtetem Anbieter; 'external' = eigenes Terminal ohne Anbindung.
 * 'sumup' bindet nur die Kassen-App auf Android an (SumUp-SDK); Browser-Kasse und iOS kassieren damit wie 'external'.
 */
export const CARD_PROVIDER = ['none', 'external', 'gptom', 'hobex', 'mypos', 'stripe', 'sumup'] as const;
export type PosCardProvider = typeof CARD_PROVIDER[number];
export const RECEIPT_OUTPUT = ['qr', 'print', 'email', 'sms', 'ask'] as const;
export type PosReceiptOutput = typeof RECEIPT_OUTPUT[number];
export const LAYOUT = ['right', 'left', 'fullscreen'] as const;
export type PosLayout = typeof LAYOUT[number];
export const CATEGORY_POSITION = ['top', 'left'] as const;
export type PosCategoryPosition = typeof CATEGORY_POSITION[number];
export const TILE_HEIGHT = ['S', 'M', 'L'] as const;
export type PosTileHeight = typeof TILE_HEIGHT[number];
/**
 * `sdp` = Netzwerk ueber Epson Server Direct Print (der Drucker holt Jobs vom Backend, jeder Browser druckt).
 * `network` = Epson direkt per IP (ePOS). `connect` = Kasseneck Connect (lokaler
 * Agent auf dem Kassen-Rechner druckt fuer die Browser-Kasse).
 */
export const PRINTER_TYPE = ['sdp', 'network', 'bluetooth', 'usb', 'connect'] as const;
export type PosPrinterType = typeof PRINTER_TYPE[number];
/** Terminal-Ansprache: direkt per IP oder ueber Kasseneck Connect (Agent leitet weiter). */
export const TERMINAL_VIA = ['direct', 'connect'] as const;
export type PosTerminalVia = typeof TERMINAL_VIA[number];
/** Art des Kartenterminals an dieser Kasse: keines oder Hobex HPS (JSON-REST am Geraet). */
export const TERMINAL_TYPE = ['none', 'hps'] as const;
export type PosTerminalType = typeof TERMINAL_TYPE[number];
export const PAPER_SIZE = ['mm58', 'mm80'] as const;
export type PosPaperSize = typeof PAPER_SIZE[number];
export const CODE_PAGE = ['CP1252', 'CP437'] as const;
export type PosCodePage = typeof CODE_PAGE[number];
export const CUT = ['partial', 'full', 'none'] as const;
export type PosCut = typeof CUT[number];
export const DRAWER_AUTO_OPEN = ['cash', 'always', 'never'] as const;
export type PosDrawerAutoOpen = typeof DRAWER_AUTO_OPEN[number];
/**
 * Mit welchem Befehl der Signatur-QR auf den Bon kommt.
 *
 * `raster` = der QR wird als Bild gerastert (GS v 0) und geht darum durch jeden
 * Drucker, der Bilder kann. `escpos` = der native QR-Befehl (GS ( k): schaerfer
 * und schneller, aber aeltere Geraete drucken dann gar keinen QR oder
 * Zeichensalat.
 *
 * `auto` ist die Vorgabe und heisst **unbestimmt**: an diesem Geraet hat noch
 * niemand am Papier entschieden. Jede Kasse bleibt dann bei ihrer bisherigen
 * Praxis, die Browser-Kasse beim ESC/POS-Befehl, die App beim Rasterbild.
 * Eine harte Vorgabe waere hier eine stille Umstellung des Altbestands
 * gewesen: jedes Geraet, das nie durch den Drucker-Wizard lief, druckte
 * ploetzlich anders, und ueber BLE kostet ein Rasterbild mehrere Sekunden je
 * Bon. Nur ein ausdruecklich gesetzter Wert aendert etwas.
 *
 * **Eine Geraete-Einstellung, keine des Betriebs:** derselbe Bon kommt an einer
 * Kasse sauber heraus und an der Nebenkasse nicht. Und sie ist nicht
 * kosmetisch: nach § 132a BAO ist der QR Teil des Belegs; wer den falschen
 * Modus stehen laesst, erteilt Belege ohne lesbare Signatur.
 */
export const QR_MODE = ['auto', 'raster', 'escpos'] as const;
export type PosQrMode = typeof QR_MODE[number];

/** Groesse des Kuerzel-Logos in der Kopfzeile der Kasse. */
export const LOGO_SIZE = ['S', 'M', 'L'] as const;
export type PosLogoSize = typeof LOGO_SIZE[number];
/** Schriftgroesse in den Chef-Einstellungen, getrennt von der Schrift der Kasse. */
export const SETTINGS_FONT_SIZE = ['S', 'M', 'L'] as const;
export type PosSettingsFontSize = typeof SETTINGS_FONT_SIZE[number];
/** Kachel-Optik: farbiger Streifen am Rand oder ganz gefuellte Kachel. */
export const TILE_STYLE = ['stripe', 'full'] as const;
export type PosTileStyle = typeof TILE_STYLE[number];
/** Automatisches Abmelden nach Minuten Ruhe; 0 = nie. */
export const AUTO_LOGOUT_MINUTES = [0, 1, 5, 15, 30] as const;
export type PosAutoLogoutMinutes = typeof AUTO_LOGOUT_MINUTES[number];
/** Rabatt am Beleg erlaubt. */
export const DISCOUNT = ['off', 'on'] as const;
export type PosDiscount = typeof DISCOUNT[number];
/** Seite des Wasserzeichens; ALT, abgeloest von watermarkX. */
export const WATERMARK_SIDE = ['left', 'center', 'right'] as const;
export type PosWatermarkSide = typeof WATERMARK_SIDE[number];
/** Deckkraft des Wasserzeichens in Prozent, bewusst Stufen, kein Schieberegler. */
export const WATERMARK_STRENGTH = [3, 6, 10, 16] as const;
export type PosWatermarkStrength = typeof WATERMARK_STRENGTH[number];
/** Groesse des Bild-Logos am Beleg. */
export const LOGO_SCALE = ['S', 'M', 'L', 'XL'] as const;
export type PosLogoScale = typeof LOGO_SCALE[number];
/** Groesse des Wasserzeichens, getrennt vom Beleg-Logo. */
export const WATERMARK_SCALE = ['S', 'M', 'L', 'XL'] as const;
export type PosWatermarkScale = typeof WATERMARK_SCALE[number];
/** Wie lange die Fertig-Seite stehen bleibt, in Sekunden; 0 = bis zum Tippen. */
export const DONE_SCREEN_SECONDS = [0, 3, 5, 10, 15, 30, 60] as const;
export type PosDoneScreenSeconds = typeof DONE_SCREEN_SECONDS[number];

/** Schalter-Landkarte: Steuersaetze / Trinkgeldstufen (Schluessel = Wert als Text, z. B. `'4.9'`). */
export type PosToggleMap = Record<string, boolean>;

/**
 * Ein Feld mit Wertemenge, offen fuer Werte, die dieses Paket (noch) nicht
 * kennt. Kommt vom Server ein neuer Wert (etwa `theme: 'sepia'`), bleibt er im
 * Modell stehen und geht bei einem Teil-Schreiben nie verloren (der Server
 * mischt); [unknownPosSettingValues] zeigt, welche Felder das betrifft.
 */
export type PosOpen<T extends string | number> = T | (T extends string ? (string & {}) : (number & {}));

export interface PosBusinessSettings {
  logoText: string; logoEnabled: boolean; logoSize: PosOpen<PosLogoSize>; watermark: PosOpen<PosWatermark>; color: string;
  theme: PosOpen<PosTheme>; fontSize: PosOpen<PosFontSize>; settingsFontSize: PosOpen<PosSettingsFontSize>; tileStyle: PosOpen<PosTileStyle>; clock: boolean;
  lockScreen: boolean;
  /** Fotos der Mitarbeiter am Anmeldebildschirm zeigen. */
  staffPhotos: boolean;
  autoLogoutMinutes: PosOpen<PosAutoLogoutMinutes>; logoutAfterSale: boolean;
  /** Schnelles Entsperren mit gemerkter PIN (lokal, Server-Login laeuft nach); aus = streng, jeder Login wartet. */
  fastLogin: boolean;
  showPrices: boolean; showVat: boolean; emoji: boolean; categoryColors: boolean; customAmountAllowed: boolean;
  /**
   * Steuersaetze an der Kasse. Unter `/v3` **immer die ganze Karte senden**
   * (Nachtrag §11.7.2): das Backend verlangt mindestens einen Satz an und
   * liest vor dem Pruefen nicht nach.
   */
  vatRates: PosToggleMap; quantity: PosOpen<PosQuantity>; note: boolean; search: boolean; discount: PosOpen<PosDiscount>;
  /** Bild-Logo (Download-URL aus dem Kasse-Upload); '' = Kuerzel verwenden. */
  logoImage: string;
  /** Seite des Wasserzeichens; ALT: abgeloest von watermarkX, bleibt fuers Mischen alter Staende. */
  watermarkSide: PosOpen<PosWatermarkSide>;
  /** Horizontale Lage der Wasserzeichen-MITTE in Prozent (-25 bis 125, darf ueber den Rand hinaus). */
  watermarkX: number;
  /** Vertikale Lage der Wasserzeichen-Mitte in Prozent (-25 bis 125). */
  watermarkY: number;
  /** Deckkraft des Wasserzeichens in Prozent, bewusst Stufen, kein Schieberegler. */
  watermarkStrength: PosOpen<PosWatermarkStrength>;
  /** Groesse des Bild-Logos am BELEG (Ansicht, PDF, Kopfzeile). */
  logoScale: PosOpen<PosLogoScale>;
  /** Groesse des Wasserzeichens, getrennt vom Beleg-Logo. */
  watermarkScale: PosOpen<PosWatermarkScale>;
  payCash: boolean; payCard: boolean; cardProvider: PosOpen<PosCardProvider>; tip: boolean; tipMode: PosOpen<PosTipMode>; tipSteps: PosToggleMap;
  /** Trinkgeld-Feinheit (App); kein Leser in der Web-Kasse, der Name ist Vertrag. */
  tipSplit: boolean;
  /** Rueckgeld-Rechner. */
  change: boolean;
  /** „Bar passend": schliesst den Betrag ohne Eintippen bar ab. */
  exactCash: boolean;
  checkoutMode: PosOpen<PosCheckoutMode>;
  /** Getrennt zahlen: dritter Knopf neben Bar und Karte, ein Beleg mit mehreren Zahlungen. */
  paySplit: boolean;
  /** Trinkgeld-Chips in Prozent (eine Nachkommastelle, max 5, eindeutig, Reihenfolge des Chefs). */
  tipChips: number[];
  /** Rabatt-Chips in Prozent, dieselben Regeln wie tipChips, vom Chef einstellbar. */
  discountChips: number[];
  receiptOutput: PosOpen<PosReceiptOutput>; doneScreenSeconds: PosOpen<PosDoneScreenSeconds>;
  /** Glas-Optik: Kacheln und Korb leicht durchscheinend (Wasserzeichen schimmert). */
  glass: boolean;
  /** Hilfetexte in den Chef-Einstellungen anzeigen. */
  hints: boolean;
  /**
   * Bar-Trinkgeld behaelt der Mitarbeiter gleich: Vorbelegung des Schalters
   * „gleich behalten“ beim Kassieren (je Verkauf aenderbar). Optional: der
   * Server sendet das Feld nur, wenn es gespeichert ist; fehlt es, gilt aus.
   * Lesen ueber [posTipKeptByDefault]. Siehe [POS_BUSINESS_OPTIONAL_FIELDS].
   */
  tipKeptByDefault?: boolean;
  /**
   * Ob die Kasse beim Bar-Trinkgeld fragt (`ask`) oder es immer (`always`) bzw. nie (`never`) gleich behalten
   * wird. Optional: der Server sendet das Feld nur, wenn es gespeichert ist; fehlt es (oder ist es unbekannt),
   * gilt `ask`. Lesen ueber [posTipKeptMode], entscheiden ueber [tipKeptFor].
   */
  tipKeptMode?: PosOpen<PosTipKeptMode>;
  /**
   * Kartentrinkgeld „gleich behalten“ (Spec 2026-11-11-kartentrinkgeld, § 4.1): die Mitarbeiterin nimmt den
   * Betrag beim Verkauf bar aus der Lade. Vorbelegung des Schalters bei Stufe `ask`. Optional wie
   * `tipKeptByDefault`; fehlt es, gilt aus. Wirkt nur an Konten mit Kartentrinkgeld ueber die Kasse
   * (`RegisterCashregisterInfo.cardTips`). Lesen ueber [posTipCardKeptByDefault].
   */
  tipCardKeptByDefault?: boolean;
  /**
   * Stufe fuer Kartentrinkgeld wie [tipKeptMode] (`ask` | `always` | `never`); fehlt es, gilt `ask`.
   * Lesen ueber [posTipCardKeptMode], entscheiden ueber [tipKeptFor] mit `method: 'card'`.
   */
  tipCardKeptMode?: PosOpen<PosTipKeptMode>;
  /**
   * Not-Aus „Mitarbeiter zahlen sich ihr Trinkgeld selbst aus“ (Spec 2026-11-11, § 4.6): fehlt es, gilt an.
   * `false` = eigenes Trinkgeld nur mit dem Recht `shift` auszahlbar (R49). Lesen ueber [posTipSelfPayout].
   */
  tipSelfPayout?: boolean;
  /**
   * SumUp-Haendlernummer, an die der Betrieb gebunden ist (Spec 2026-11-14-sumup-kasse). Optional: fehlt, solange keine
   * gebunden ist. Schreiben nimmt die Nummer oder `null` (Bindung loesen); eine andere Nummer bei bestehender Bindung
   * weist der Server mit `sumup_merchant_already_bound` ab. Siehe [POS_BUSINESS_OPTIONAL_IDS].
   */
  sumupMerchantCode?: string;
  /**
   * Benannte Rabatt-Chips (Prozent oder Betrag, hoechstens 5). Optional: der Server sendet das Feld nur, wenn es
   * gespeichert ist; dann sind die Vorlagen die Quelle der Chips und `discountChips` spiegelt ihre Prozentwerte fuer
   * aeltere Kassen. Fehlt es, gilt `discountChips`. Lesen ueber [posDiscountPresets]; eine Vorlage mit unbekannter
   * Art verwirft der Leser.
   */
  discountPresets?: PosDiscountPreset[];
  /**
   * Eigener Rabatt an der Kasse: `true` = neben den Rabatt-Chips das freie Feld (Betrag oder Prozent), `false` = nur
   * die Chips. Optional: der Server sendet das Feld nur, wenn es gespeichert ist; fehlt es, gilt `true` (wie bisher).
   * Lesen ueber [posCustomDiscountAllowed]. Siehe [POS_BUSINESS_OPTIONAL_FIELDS].
   */
  customDiscountAllowed?: boolean;
  /**
   * Gefundene Drucker nicht vorschlagen: `true` = die Kasse schlaegt nie einen Drucker vor, `false` = sie schlaegt vor.
   * Optional: der Server sendet das Feld nur, wenn es gespeichert ist; fehlt es, gilt `false`. Lesen ueber
   * [posPrinterSuggestionOff]. Siehe [POS_BUSINESS_OPTIONAL_FIELDS].
   */
  printerSuggestionOff?: boolean;
  /**
   * Kunden an der Kasse: Kunden waehlen, Notizen, Empfaenger am Beleg. Optional: der Server sendet das Feld nur, wenn es
   * gespeichert ist; fehlt es, gilt `false`. Lesen ueber [posCustomersEnabled]. Siehe [POS_BUSINESS_OPTIONAL_FIELDS].
   */
  customers?: boolean;
  /**
   * Warenkorb parken: Verkaeufe weglegen und spaeter weiterfuehren. Optional: der Server sendet das Feld nur, wenn es
   * gespeichert ist; fehlt es, gilt `false`. Lesen ueber [posParkCartsEnabled]. Siehe [POS_BUSINESS_OPTIONAL_FIELDS].
   */
  parkCarts?: boolean;
  /**
   * Angebotene Trinkgeld-Arten (nichtleere Teilmenge von [TIP_KINDS], Reihenfolge wie
   * gespeichert). Optional: der Server sendet das Feld nur, wenn es gespeichert ist; fehlt es,
   * gelten alle drei. Lesen ueber [posTipKinds]. `tipMode` folgt den Arten (der Server leitet ihn ab).
   */
  tipKinds?: PosOpen<PosTipKind>[];
  /** Zuerst offene Trinkgeld-Art; optional, fehlt sie, gilt Prozent (sonst die erste Art). Lesen ueber [posTipStart]. */
  tipStart?: PosOpen<PosTipKind>;
}

/** Aktionen der Kasse, die eine Taste bekommen koennen (Schluessel von `device.shortcuts`). */
export const POS_SHORTCUT_ACTIONS = [
  'checkout', 'complete', 'cancel', 'customAmount', 'cash', 'card', 'exactAmount', 'receipts', 'undoLast',
  'settings', 'logout', 'tip', 'fullscreen', 'clearTendered', 'clearCart', 'splitPayment',
  'shiftStatus', 'openDrawer', 'voucherPayout',
] as const;
export type PosShortcutAction = typeof POS_SHORTCUT_ACTIONS[number];
/** Tastenkarte: Aktion -> Tasten (`Mod+F`, `Enter`, `Escape`, `F5` ...; `Mod` = ⌘ auf dem Mac, Strg sonst). */
export type PosShortcutMap = Record<PosShortcutAction, string[]>;
export const POS_SHORTCUT_DEFAULTS: Readonly<PosShortcutMap> = Object.freeze({
  checkout: ['Enter'], complete: ['Enter'], cancel: ['Escape'],
  // Mod+F gehoert dem Vollbild; Betrag frei liegt auf D. Bar bleibt auf B
  // (Entscheidung vom 21.8., der Tausch von 0.6.25 ist zurueck).
  customAmount: ['Mod+D'], cash: ['Mod+B'], card: ['Mod+K'], exactAmount: ['Mod+P'],
  // NICHT Mod+E: das faengt Chrome auf dem Mac selbst ab („Auswahl fuer
  // Suche verwenden"), am Geraet belegt. J wie Journal laesst er durch.
  receipts: ['Mod+J'], undoLast: ['Mod+Backspace'],
  // NICHT Mod+T: die Taste ist im Browser reserviert (neuer Tab) und kommt
  // nie bei der Seite an. Mod+G laesst Chrome durch.
  settings: ['Mod+S'], logout: ['Mod+L'], tip: ['Mod+G'],
  fullscreen: ['Mod+F'],
  // Mod+C = Kopieren des Browsers; im Kassieren-Schritt ist Kopieren fern,
  // und die Bindung gilt nur dort (Bar + Rueckgeld-Rechner an).
  clearTendered: ['Mod+C'],
  // Bewusst DIESELBE Taste wie clearTendered: die beiden leben in
  // verschiedenen Momenten (Korb vor dem Kassieren, Gegeben-Feld darin),
  // der Verteiler laesst die nicht zustaendige Aktion durchfallen.
  clearCart: ['Mod+C'],
  // Bewusst ohne Vorgabe: jede freie Mod-Taste ist in irgendeinem Browser
  // belegt oder am Geraet unerprobt. Der Chef vergibt sie, wenn er sie braucht.
  splitPayment: [],
  // Ebenso ohne Vorgabe: Kassenstand, Kassenlade und Gutschein auszahlen. Der
  // Server fuehrt sie nicht in seiner Vorgabekarte; fehlen sie in einer
  // Antwort, heisst das „keine Taste“ (leere Liste), nie eine geratene Taste.
  shiftStatus: [], openDrawer: [], voucherPayout: [],
});

/**
 * Aktionen, die sich eine Taste teilen duerfen (Backend `TASTEN_PAARE`): sie
 * leben in verschiedenen Momenten, der Verteiler laesst die nicht zustaendige
 * durchfallen. Jede andere Doppelbelegung weist der Server ab, und dieses
 * Paket schon vor dem Senden.
 */
export const POS_SHORTCUT_SHARED_PAIRS: readonly (readonly [PosShortcutAction, PosShortcutAction])[] = Object.freeze([
  ['checkout', 'complete'],
  ['clearTendered', 'clearCart'],
] as const);

const darfTeilen = (a: string, b: string): boolean =>
  POS_SHORTCUT_SHARED_PAIRS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/**
 * Die erste Doppelbelegung einer Tastenkarte: `{ action, key, heldBy }` oder
 * `null`. Geprueft wird die ganze Karte, so wie der Server sie nach dem
 * Speichern haelt (er selbst prueft nur die gesendeten Eintraege).
 */
export function posShortcutConflict(shortcuts: Readonly<Record<string, readonly string[] | undefined>>): { action: string; key: string; heldBy: string } | null {
  const belegt = new Map<string, string>();
  for (const aktion of Object.keys(shortcuts)) {
    const tasten = shortcuts[aktion];
    if (!Array.isArray(tasten)) continue;
    for (const t of tasten) {
      const vorher = belegt.get(t);
      if (vorher !== undefined && vorher !== aktion && !darfTeilen(vorher, aktion)) return { action: aktion, key: t, heldBy: vorher };
      belegt.set(t, aktion);
    }
  }
  return null;
}

export interface PosDeviceSettings {
  layout: PosOpen<PosLayout>; categoryPosition: PosOpen<PosCategoryPosition>; extraColumns: number; tileHeight: PosOpen<PosTileHeight>; touch: boolean;
  /** Tastenbelegung dieses Geraets (Vorgabe POS_SHORTCUT_DEFAULTS, je Aktion mischbar). */
  shortcuts: PosShortcutMap;
  printerEnabled: boolean; printerType: PosOpen<PosPrinterType>; printerIp: string; printerPort: number; printerBluetoothId: string;
  /** Klartextname des gemerkten Druckers; sonst stuende dort eine nackte Bluetooth-Adresse. */
  printerName: string;
  /** Kennung des Netzwerk-Druckers (Server Direct Print) aus `listMyPrinters`; '' = keiner gewaehlt. */
  printerId: string;
  /** ePOS Device-ID bei `printerType 'network'` (Epson direkt per IP), Vorgabe `local_printer`. */
  printerDeviceId: string;
  /** Kennung des Druckers im lokalen Kasseneck-Connect-Agenten, bei `printerType 'connect'`. */
  connectPrinterId: string;
  paperSize: PosOpen<PosPaperSize>; codePage: PosOpen<PosCodePage>; cut: PosOpen<PosCut>;
  /** Befehl fuer den Signatur-QR auf dem Bon; 'auto' = unbestimmt, der Drucker-Wizard probiert beide aus. */
  qrMode: PosOpen<PosQrMode>;
  drawerEnabled: boolean; drawerAutoOpen: PosOpen<PosDrawerAutoOpen>;
  /**
   * Lade dieses Geraets (Schichtbetrieb). Optional: der Server sendet das
   * Feld nur, wenn eine Lade zugeordnet ist; fehlt es, gilt die Hauptlade der
   * Kasse. Beim Schreiben entfernt `null` die Zuordnung. Siehe
   * [POS_DEVICE_OPTIONAL_FIELDS].
   */
  drawerId?: string | null;
  /** Breite der rechten Spalte; optional, fehlt sie, gilt `narrow`. Lesen ueber [posCartWidth]. */
  cartWidth?: PosOpen<PosCartWidth>;
  /** Bildschirm wach halten; optional, fehlt sie, gilt `signed_in`. Lesen ueber [posKeepScreenOn]. */
  keepScreenOn?: PosOpen<KeepScreenOn>;
  /**
   * Hinweis an den Druckknoepfen, wenn der Drucker auf die Statusabfrage nicht antwortet. Optional: der Server sendet
   * das Feld nur, wenn es gespeichert ist; fehlt es, gilt an. Lesen ueber [posPrinterHint]. Siehe [POS_DEVICE_OPTIONAL_SWITCHES].
   */
  printerHint?: boolean;
  /**
   * Modell, das der Drucker ueber sich verraet (druckbarer ASCII-Text, hoechstens 64 Zeichen, '' = keines). Optional:
   * der Server sendet das Feld nur, wenn es gespeichert ist. Gehoert zur Adresse des Druckers und kommt immer vom
   * selben Geraet wie sie. Siehe [POS_DEVICE_OPTIONAL_TEXTS].
   */
  printerModel?: string;
  /**
   * Seriennummer, die der Drucker ueber sich verraet (Form wie [printerModel]). Daran erkennt der Server den Drucker
   * wieder, wenn die Kasse eine neue Adresse meldet (`reportMyPrinterAddress`).
   */
  printerSerial?: string;
  /** Woher Modell und Seriennummer stammen ([PRINTER_IDENTITY_SOURCE]); optional wie [printerModel]. */
  printerIdentitySource?: PosOpen<PrinterIdentitySource>;
  terminalIp: string; terminalPort: number; terminalVia: PosOpen<PosTerminalVia>;
  /** Art des Terminals ('none' = Kartenzahlung ohne Terminal-Anbindung gesperrt, sofern payCard an). */
  terminalType: PosOpen<PosTerminalType>;
  /** Tastenmarken (die kleinen Kuerzel an den Knoepfen) anzeigen. */
  shortcutHints: boolean;
  /** Terminal-ID aus dem Hobex-Vertrag (ohne fuehrende Null); noetig fuer Diagnose und Zahlung. */
  terminalTid: string;
}

export interface PosSettings {
  business: PosBusinessSettings;
  device: PosDeviceSettings;
  /** Gutschein-Verkauf der Kasse (Block `vouchers`); ohne Block ist Verkaufen aus. */
  vouchers: PosVoucherSettings;
  /** Pfand & Leergut (Block `deposit`); fehlt, solange der Betrieb kein Pfand eingeschaltet hat. */
  deposit?: DepositSettings;
  /** Kartenterminal-Zugang (Block `cardTerminal`); fehlt, solange an diesem Geraet kein angebundenes Terminal gilt. */
  cardTerminal?: PosCardTerminal;
}

/**
 * Zugang zu einem angebundenen Kartenterminal (Spec 2026-11-14-sumup-kasse). Der Server liefert den SumUp-Affiliate-Key
 * nur an ein Geraet, an dem der Kartenanbieter `sumup` gilt.
 */
export interface PosCardTerminal {
  sumup?: { affiliateKey: string };
}

/** `cardTerminal` aus einer Antwort lesen; unbrauchbar oder ohne Inhalt → `null`. */
export function posCardTerminalFromWire(value: unknown): PosCardTerminal | null {
  const block = value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  const sumup = block && block.sumup !== null && typeof block.sumup === 'object' ? (block.sumup as Record<string, unknown>) : null;
  const key = sumup && typeof sumup.affiliateKey === 'string' ? sumup.affiliateKey : '';
  return key ? { sumup: { affiliateKey: key } } : null;
}

export const POS_BUSINESS_DEFAULTS: Readonly<PosBusinessSettings> = Object.freeze({
  // Das Petrol der Marke: die Aktionsfarbe des Design-Systems (Rolle `brand`).
  logoText: 'K', logoEnabled: true, logoSize: 'M', watermark: 'login', color: '#136B6B',
  theme: 'clear', fontSize: 'M', settingsFontSize: 'S', tileStyle: 'stripe', clock: true,
  lockScreen: true, staffPhotos: true, autoLogoutMinutes: 0, logoutAfterSale: false, fastLogin: true,
  showPrices: true, showVat: false, emoji: true, categoryColors: true, customAmountAllowed: true,
  vatRates: { 20: true, 13: true, 10: true, 4.9: true, 0: true, 19: false },
  quantity: 'x', note: false, search: false, discount: 'off',
  payCash: true, payCard: false, paySplit: false, cardProvider: 'none', tip: false, tipMode: 'both',
  tipSteps: { 5: true, 10: true, 15: false, 20: false }, tipSplit: true, change: true,
  tipChips: [5, 10], exactCash: false, checkoutMode: 'panel',
  // 'ask' = Fertig-Seite bietet QR und Bon an, sicherster Standard.
  receiptOutput: 'ask', doneScreenSeconds: 0,
  logoImage: '', watermarkSide: 'center', watermarkX: 50, watermarkY: 50, watermarkStrength: 6, logoScale: 'M', watermarkScale: 'M',
  glass: true, hints: true,
  discountChips: [5, 10, 15, 20],
});

export const POS_DEVICE_DEFAULTS: Readonly<PosDeviceSettings> = Object.freeze({
  layout: 'right', categoryPosition: 'top', extraColumns: 0, tileHeight: 'M', touch: false,
  shortcuts: { ...POS_SHORTCUT_DEFAULTS },
  printerEnabled: false, printerType: 'sdp', printerIp: '', printerPort: 9100, printerBluetoothId: '', printerName: '',
  printerId: '', printerDeviceId: 'local_printer', connectPrinterId: '',
  paperSize: 'mm80', codePage: 'CP1252', cut: 'partial', qrMode: 'auto',
  drawerEnabled: false, drawerAutoOpen: 'cash',
  terminalIp: '', terminalPort: 8080, terminalTid: '', terminalVia: 'direct',
  terminalType: 'none', shortcutHints: true,
});

/**
 * Optionale Geraete-Einstellungen: ohne Standardwert, der Server sendet sie
 * nur, wenn sie gesetzt sind (Backend `GERAET_OPTIONAL`). Sie fehlen darum in
 * [POS_DEVICE_DEFAULTS]; [mergePosSettings] uebernimmt sie, wenn sie als
 * Kennung kommen, und der Schreibweg nimmt sie als Kennung oder `null`
 * (Zuordnung entfernen).
 */
export const POS_DEVICE_OPTIONAL_FIELDS = Object.freeze(['drawerId'] as const);

/** Form einer optionalen Kennung (Backend `ladeKennung`). */
const OPTIONALE_KENNUNG = /^[A-Za-z0-9_-]{1,64}$/;

/** Gilt dieser Wert fuer ein optionales Feld? Lesen: nur eine Kennung; Schreiben: auch `null`. */
export function _optionalerWert(wert: unknown, schreiben: boolean): boolean {
  return (schreiben && wert === null) || (typeof wert === 'string' && OPTIONALE_KENNUNG.test(wert));
}

const OPTIONALE: ReadonlySet<string> = new Set(POS_DEVICE_OPTIONAL_FIELDS);

/**
 * Optionale Geraete-Schalter: ohne Standardwert, der Server sendet sie nur, wenn sie gespeichert sind (Backend
 * `GERAET_OPTIONAL`, Wahrheitswert). [mergePosSettings] uebernimmt sie nur als Wahrheitswert; der Schreibweg nimmt nur
 * `true`/`false`.
 */
export const POS_DEVICE_OPTIONAL_SWITCHES = Object.freeze(['printerHint'] as const);

const OPTIONALE_GERAETE_SCHALTER: ReadonlySet<string> = new Set(POS_DEVICE_OPTIONAL_SWITCHES);

/**
 * Optionale Geraete-Texte: was der Drucker ueber sich verraet (Backend `GERAET_OPTIONAL.druckerModell`/`.druckerSerie`,
 * Pruefer `kennungstext`). Ohne Standardwert, der Server sendet sie nur, wenn sie gespeichert sind, auch als ''.
 * [mergePosSettings] uebernimmt sie nur in der Form [_druckerKennungstext]; der Schreibweg nimmt nur diese Form
 * (kein `null`: '' setzt die Kennung zurueck).
 */
export const POS_DEVICE_OPTIONAL_TEXTS = Object.freeze(['printerModel', 'printerSerial'] as const);

/** Druckbares ASCII (Leerzeichen bis Tilde), 0 bis 64 Zeichen. */
const DRUCKER_KENNUNGSTEXT = /^[\x20-\x7E]{0,64}$/;

/** Hat der Wert die Form einer Drucker-Kennung (Modell, Seriennummer)? */
export function _druckerKennungstext(wert: unknown): boolean {
  return typeof wert === 'string' && DRUCKER_KENNUNGSTEXT.test(wert);
}

const OPTIONALE_GERAETE_TEXTE: ReadonlySet<string> = new Set(POS_DEVICE_OPTIONAL_TEXTS);

/**
 * Optionale Betriebs-Einstellungen (Schalter): ohne Standardwert, der Server
 * sendet sie nur, wenn sie gespeichert sind (Backend `BETRIEB_OPTIONAL`).
 * [mergePosSettings] uebernimmt sie nur als Wahrheitswert; der Schreibweg
 * nimmt nur `true`/`false`.
 */
export const POS_BUSINESS_OPTIONAL_FIELDS = Object.freeze(['tipKeptByDefault', 'customDiscountAllowed', 'tipCardKeptByDefault', 'tipSelfPayout', 'printerSuggestionOff', 'customers', 'parkCarts'] as const);

const OPTIONALE_SCHALTER: ReadonlySet<string> = new Set(POS_BUSINESS_OPTIONAL_FIELDS);

/**
 * Optionale Betriebs-Kennungen (Backend `BETRIEB_OPTIONAL`, z. B. `sumupHaendler`): ohne Standardwert, der Server sendet
 * sie nur, wenn sie gesetzt sind. [mergePosSettings] uebernimmt eine gueltige Nummer; der Schreibweg nimmt sie oder
 * `null` (loesen).
 */
export const POS_BUSINESS_OPTIONAL_IDS = Object.freeze(['sumupMerchantCode'] as const);

/** Form der SumUp-Haendlernummer (Backend `sumup-kasse-core.HAENDLER_MUSTER`, dort gross geschrieben). */
const SUMUP_HAENDLER = /^[A-Za-z0-9]{4,20}$/;

/** Gilt dieser Wert fuer eine optionale Betriebs-Kennung? Lesen: nur eine Nummer; Schreiben: auch `null`. */
export function _optionaleBetriebsKennung(wert: unknown, schreiben: boolean): boolean {
  return (schreiben && wert === null) || (typeof wert === 'string' && SUMUP_HAENDLER.test(wert));
}

const OPTIONALE_BETRIEBS_KENNUNGEN: ReadonlySet<string> = new Set(POS_BUSINESS_OPTIONAL_IDS);

/**
 * Optionale Betriebs-Einstellungen mit Wertemenge (Backend `BETRIEB_OPTIONAL`, Katalog
 * `KASSE_BETRIEB_WERTE.tipKinds[]`, `.tipStart` und `.tipKeptMode`): ohne Standardwert, der Server sendet sie nur,
 * wenn sie gespeichert sind. [mergePosSettings] uebernimmt sie, wenn sie die Form haben
 * (`tipKinds` eine nichtleere Liste von Texten, `tipStart` ein Text); den Wert prueft der Schreibweg.
 */
export const POS_BUSINESS_OPTIONAL_CHOICES = Object.freeze(['tipKinds', 'tipStart', 'tipKeptMode', 'tipCardKeptMode'] as const);

/**
 * Optionale Betriebs-Listen aus Objekten (Backend `BETRIEB_OPTIONAL.rabattVorlagen`): ohne Standardwert, der Server
 * sendet sie nur, wenn sie gespeichert sind (auch als leere Liste). Der Leser uebernimmt die Eintraege, die die Form
 * einer Vorlage haben ([_vorlagenLesen]); eine Vorlage mit unbekannter Art faellt weg.
 */
export const POS_BUSINESS_OPTIONAL_LISTS = Object.freeze(['discountPresets'] as const);

/** Die lesbaren Vorlagen einer Liste vom Draht oder aus dem Speicher; keine Liste -> `null` (Feld fehlt). */
export function _vorlagenLesen(wert: unknown): PosDiscountPreset[] | null {
  if (!Array.isArray(wert)) return null;
  const raus: PosDiscountPreset[] = [];
  for (const e of wert) {
    if (e === null || typeof e !== 'object' || Array.isArray(e)) continue;
    const v = e as Record<string, unknown>;
    if (typeof v.name !== 'string') continue;
    if (v.kind === 'percent' && Number.isSafeInteger(v.percentBp)) raus.push({ name: v.name, kind: 'percent', percentBp: v.percentBp as number });
    else if (v.kind === 'amount' && Number.isSafeInteger(v.amountCents)) raus.push({ name: v.name, kind: 'amount', amountCents: v.amountCents as number });
  }
  return raus;
}

/**
 * Optionale Geraete-Einstellungen mit Wertemenge (Backend `GERAET_OPTIONAL`, Kataloge `KASSE_GERAET_WERTE.cartWidth` und
 * `.keepScreenOn`; `printerIdentitySource` ohne Katalog, Werte [PRINTER_IDENTITY_SOURCE]).
 */
export const POS_DEVICE_OPTIONAL_CHOICES = Object.freeze(['cartWidth', 'keepScreenOn', 'printerIdentitySource'] as const);

/** Hat der Wert die Form eines optionalen Wahlfeldes? Texte, die der Server neu einfuehren koennte, bleiben (kein Altwert 0.x). */
export function _optionalerWahlwert(feld: string, wert: unknown): boolean {
  if (feld === 'tipKinds') {
    return Array.isArray(wert) && wert.length > 0 && wert.every((x) => typeof x === 'string' && !_istAltwert0x('tipKinds', x));
  }
  return typeof wert === 'string' && wert !== '' && !_istAltwert0x(feld, wert);
}

const OPTIONALE_WAHL: ReadonlySet<string> = new Set([...POS_BUSINESS_OPTIONAL_CHOICES, ...POS_DEVICE_OPTIONAL_CHOICES]);

/** Wirksame Trinkgeld-Arten: die gespeicherten, sonst alle drei. */
export function posTipKinds(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): PosOpen<PosTipKind>[] {
  const k = business?.tipKinds;
  return Array.isArray(k) && k.length > 0 ? [...k] : [...TIP_KINDS];
}

/** Wirksame Start-Art: die gespeicherte, wenn sie angeboten wird, sonst Prozent (oder die erste angebotene Art). */
export function posTipStart(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): PosOpen<PosTipKind> {
  const arten = posTipKinds(business);
  const start = business?.tipStart;
  if (typeof start === 'string' && arten.includes(start)) return start;
  return arten.includes('percent') ? 'percent' : arten[0]!;
}

/** Wirksame Breite der rechten Spalte; ohne Angabe `narrow`. */
export function posCartWidth(device: Readonly<Partial<PosDeviceSettings>> | null | undefined): PosOpen<PosCartWidth> {
  const w = device?.cartWidth;
  return typeof w === 'string' && w !== '' ? w : 'narrow';
}

/**
 * Wirksame Einstellung „Bildschirm wach“; ohne Angabe `signed_in`. Ein Wert, den dieses Paket nicht kennt (neuer
 * Serverwert), gilt ebenfalls als `signed_in`: die Kasse muss ihn umsetzen koennen.
 */
export function posKeepScreenOn(device: Readonly<Partial<PosDeviceSettings>> | null | undefined): KeepScreenOn {
  const w = device?.keepScreenOn;
  return (KEEP_SCREEN_ON as readonly string[]).includes(w as string) ? (w as KeepScreenOn) : 'signed_in';
}

/** Hinweis „Drucker antwortet nicht“ an den Druckknoepfen an? Fehlt die Einstellung, gilt ja. */
export function posPrinterHint(device: Readonly<Partial<PosDeviceSettings>> | null | undefined): boolean {
  return device?.printerHint !== false;
}

/** Schlaegt die Kasse gefundene Drucker nie vor? Fehlt die Einstellung, gilt nein (sie schlaegt vor). */
export function posPrinterSuggestionOff(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): boolean {
  return !!business && business.printerSuggestionOff === true;
}

/** Bar-Trinkgeld „gleich behalten“ vorbelegt? Fehlt die Einstellung, gilt aus. */
export function posTipKeptByDefault(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): boolean {
  return !!business && business.tipKeptByDefault === true;
}

/** Darf an der Kasse ein eigener Rabatt (Betrag oder Prozent) eingetippt werden? Fehlt die Einstellung, gilt ja. */
export function posCustomDiscountAllowed(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): boolean {
  return business?.customDiscountAllowed !== false;
}

/** Wirksame Stufe „Trinkgeld gleich behalten“: die gespeicherte, wenn sie bekannt ist, sonst `ask`. */
export function posTipKeptMode(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): PosTipKeptMode {
  const m = business?.tipKeptMode;
  return (TIP_KEPT_MODE as readonly unknown[]).includes(m) ? (m as PosTipKeptMode) : 'ask';
}

/** Kartentrinkgeld „gleich behalten“ (bar aus der Lade) vorbelegt? Fehlt die Einstellung, gilt aus. */
export function posTipCardKeptByDefault(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): boolean {
  return !!business && business.tipCardKeptByDefault === true;
}

/** Wirksame Stufe fuer Kartentrinkgeld: die gespeicherte, wenn sie bekannt ist, sonst `ask`. */
export function posTipCardKeptMode(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): PosTipKeptMode {
  const m = business?.tipCardKeptMode;
  return (TIP_KEPT_MODE as readonly unknown[]).includes(m) ? (m as PosTipKeptMode) : 'ask';
}

/** Zahlen sich Mitarbeiter ihr Trinkgeld selbst aus (Not-Aus)? Fehlt die Einstellung, gilt ja. */
export function posTipSelfPayout(business: Readonly<Partial<PosBusinessSettings>> | null | undefined): boolean {
  return business?.tipSelfPayout !== false;
}

/** Zahlart des Trinkgelds, nach der die Stufe gilt: bar (`tipKeptMode`) oder Karte (`tipCardKeptMode`). */
export type TipPaymentKind = 'cash' | 'card';

/** Ergebnis von [tipKeptFor]: zeigt die Kasse den Schalter, und wird das Trinkgeld gleich behalten? */
export interface TipKeptDecision {
  showSwitch: boolean;
  kept: boolean;
}

/**
 * Die eine Regel fuer Web-Kasse und Kassen-App beim Trinkgeld: `ask` zeigt den Schalter, gewaehlt ist
 * `wanted` (die Wahl am Schalter, ein Wahrheitswert), sonst die Vorbelegung (`tipKeptByDefault` bzw. bei Karte
 * `tipCardKeptByDefault`); `always` bzw. `never` zeigen keinen Schalter und behalten gleich bzw. lassen offen, eine
 * Schalterwahl zaehlt dann nicht. `kept` geht als `tip.keptByEmployee` an den Beleg (der Server erzwingt die Stufe
 * dort nicht). `method` waehlt die Stufe der Zahlart: ohne Angabe bar wie bisher, `'card'` die Karten-Stufe
 * (Spec 2026-11-11-kartentrinkgeld, § 4.1) -- „gleich behalten“ heisst bei Karte: bar aus der Lade nehmen.
 */
export function tipKeptFor(business: Readonly<Partial<PosBusinessSettings>> | null | undefined, wanted?: boolean | null, method: TipPaymentKind = 'cash'): TipKeptDecision {
  const karte = method === 'card';
  const stufe = karte ? posTipCardKeptMode(business) : posTipKeptMode(business);
  if (stufe === 'always') return { showSwitch: false, kept: true };
  if (stufe === 'never') return { showSwitch: false, kept: false };
  const vorbelegt = karte ? posTipCardKeptByDefault(business) : posTipKeptByDefault(business);
  return { showSwitch: true, kept: typeof wanted === 'boolean' ? wanted : vorbelegt };
}

/**
 * Die Wertemenge je Feld, soweit das Feld eine hat: dagegen prueft der
 * Schreibweg vor dem Senden (ein deutscher Wert wie `'nacht'` geht so gar
 * nicht erst hinaus). Die Wahrheit ueber Gueltigkeit hat weiter das Backend.
 */
export const POS_BUSINESS_VALUES: Readonly<Partial<Record<keyof PosBusinessSettings, readonly (string | number)[]>>> = Object.freeze({
  logoSize: LOGO_SIZE, watermark: WATERMARK, theme: THEME, fontSize: FONT_SIZE, settingsFontSize: SETTINGS_FONT_SIZE,
  tileStyle: TILE_STYLE, autoLogoutMinutes: AUTO_LOGOUT_MINUTES, quantity: QUANTITY, discount: DISCOUNT,
  cardProvider: CARD_PROVIDER, tipMode: TIP_MODE, checkoutMode: CHECKOUT_MODE, receiptOutput: RECEIPT_OUTPUT,
  doneScreenSeconds: DONE_SCREEN_SECONDS, watermarkSide: WATERMARK_SIDE, watermarkStrength: WATERMARK_STRENGTH,
  logoScale: LOGO_SCALE, watermarkScale: WATERMARK_SCALE, tipKinds: TIP_KINDS, tipStart: TIP_START, tipKeptMode: TIP_KEPT_MODE,
  tipCardKeptMode: TIP_KEPT_MODE,
});

/** Wie [POS_BUSINESS_VALUES] fuer die Geraete-Einstellungen. */
export const POS_DEVICE_VALUES: Readonly<Partial<Record<keyof PosDeviceSettings, readonly (string | number)[]>>> = Object.freeze({
  layout: LAYOUT, categoryPosition: CATEGORY_POSITION, tileHeight: TILE_HEIGHT, printerType: PRINTER_TYPE,
  paperSize: PAPER_SIZE, codePage: CODE_PAGE, cut: CUT, qrMode: QR_MODE, drawerAutoOpen: DRAWER_AUTO_OPEN,
  terminalVia: TERMINAL_VIA, terminalType: TERMINAL_TYPE, cartWidth: CART_WIDTH, keepScreenOn: KEEP_SCREEN_ON,
  printerIdentitySource: PRINTER_IDENTITY_SOURCE,
});

/** Eigene Eigenschaft, nie eine geerbte (`toString`, `constructor`, `__proto__`). */
const eigen = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Werte der inneren Form (0.x, deutsch), die unter einem Feldnamen stehen
 * koennten, den auch die Drahtform traegt. Wichtig sind `layout` und
 * `terminalVia` (innen und aussen gleich benannt); die Tabelle fuehrt aber jeden
 * Katalog, damit ein zwischengespeicherter Mischstand nie einen deutschen Wert
 * ins englische Modell traegt. Ein Test haelt sie deckungsgleich mit den
 * Katalogen des Vokabulars (innere Werte ohne die gleichlautenden).
 */
const ALTWERTE_0X: Readonly<Record<string, readonly (string | number)[]>> = Object.freeze({
  watermark: ['aus', 'anmeldung', 'ueberall'],
  theme: ['klar', 'nacht', 'kontrast'],
  tileStyle: ['streifen', 'voll'],
  quantity: ['aus'],
  discount: ['aus', 'an'],
  cardProvider: ['keiner', 'extern'],
  tipMode: ['betrag', 'gesamt', 'beides'],
  checkoutMode: ['seite'],
  receiptOutput: ['druck', 'mail', 'fragen'],
  watermarkSide: ['links', 'mitte', 'rechts'],
  layout: ['rechts', 'links', 'vollbild'],
  categoryPosition: ['oben', 'links'],
  printerType: ['netz', 'bt'],
  drawerAutoOpen: ['bar', 'immer', 'nie'],
  terminalVia: ['direkt'],
  terminalType: ['keins'],
  tipKinds: ['prozent', 'aufrunden', 'gesamt'],
  tipStart: ['prozent', 'aufrunden', 'gesamt'],
  tipKeptMode: ['fragen', 'immer', 'nie'],
  tipCardKeptMode: ['fragen', 'immer', 'nie'],
  cartWidth: ['schmal', 'mittel', 'breit'],
  keepScreenOn: ['immer', 'angemeldet', 'nie'],
});

/** Tasten-Aktionen der inneren Form (0.x). */
const ALTAKTIONEN_0X: ReadonlySet<string> = new Set([
  'kassieren', 'abschliessen', 'abbrechen', 'frei', 'bar', 'karte', 'passend', 'belege', 'letzteZurueck',
  'einstellungen', 'abmelden', 'trinkgeld', 'vollbild', 'gegebenLeeren', 'korbLeeren', 'getrennt',
]);

/** Ein Wert der inneren Form 0.x fuer dieses Feld? (paketintern, fuer die Meldung der Vorab-Pruefung) */
export function _istAltwert0x(feld: string, wert: unknown): boolean {
  const alte = eigen(ALTWERTE_0X, feld) ? ALTWERTE_0X[feld] : undefined;
  return !!alte && alte.includes(wert as string | number);
}

/** Nur fuer den Test: die beiden Tabellen der inneren Form. */
export const _ALTFORM_0X = Object.freeze({ werte: ALTWERTE_0X, aktionen: [...ALTAKTIONEN_0X] });

/**
 * Standard + stored. Landkarten (`vatRates`, `tipSteps`, `shortcuts`)
 * werden je Schluessel gemischt, damit neue Saetze beim Altbestand ankommen;
 * Schluessel, die der Standard nicht fuehrt, bleiben draussen, ausser einer
 * optionalen Geraete-Einstellung ([POS_DEVICE_OPTIONAL_FIELDS]) mit gueltiger
 * Kennung und einem optionalen Betriebs-Schalter
 * ([POS_BUSINESS_OPTIONAL_FIELDS]) oder Geraete-Schalter ([POS_DEVICE_OPTIONAL_SWITCHES]) als Wahrheitswert und einem
 * optionalen Geraete-Text ([POS_DEVICE_OPTIONAL_TEXTS]) in der Form einer Drucker-Kennung.
 *
 * **Immer** (unabhaengig davon, welches Standard-Objekt uebergeben wird, auch
 * eine Kopie oder das einer zweiten Paketkopie) faellt ein Wert der inneren
 * Form 0.x auf den Standard zurueck (`layout: 'rechts'`, `terminalVia:
 * 'direkt'`), und deutsche Tasten-Aktionen (`kassieren`) kommen nicht in die
 * Tastenkarte. Ein unbekannter **englischer** Wert (`theme: 'sepia'`) bleibt
 * dagegen stehen: er kann ein neuer Wert des Servers sein.
 */
export function mergePosSettings<T extends object>(standard: Readonly<T>, stored: Partial<T> | null | undefined): T {
  const out = JSON.parse(JSON.stringify(standard)) as Record<string, unknown>;
  if (stored && typeof stored === 'object') {
    for (const key of Object.keys(stored)) {
      if (!eigen(out, key)) {
        // Optionale Geraete-Einstellung (ohne Standardwert): nur als Kennung;
        // optionaler Betriebs-Schalter: nur als Wahrheitswert.
        const wert = (stored as Record<string, unknown>)[key];
        if (OPTIONALE.has(key) && _optionalerWert(wert, false)) out[key] = wert;
        if (OPTIONALE_SCHALTER.has(key) && typeof wert === 'boolean') out[key] = wert;
        if (OPTIONALE_BETRIEBS_KENNUNGEN.has(key) && _optionaleBetriebsKennung(wert, false)) out[key] = wert;
        if (OPTIONALE_GERAETE_SCHALTER.has(key) && typeof wert === 'boolean') out[key] = wert;
        if (OPTIONALE_GERAETE_TEXTE.has(key) && _druckerKennungstext(wert)) out[key] = wert;
        if (OPTIONALE_WAHL.has(key) && _optionalerWahlwert(key, wert)) out[key] = Array.isArray(wert) ? [...wert] : wert;
        if (key === 'discountPresets') {
          const liste = _vorlagenLesen(wert);
          if (liste !== null) out[key] = liste;
        }
        continue;
      }
      const wert = (stored as Record<string, unknown>)[key];
      const alt = out[key];
      if (alt && typeof alt === 'object' && !Array.isArray(alt) && wert && typeof wert === 'object' && !Array.isArray(wert)) {
        const neu: Record<string, unknown> = {};
        for (const k of Object.keys(wert)) {
          if (key === 'shortcuts' && ALTAKTIONEN_0X.has(k)) continue;
          if (k === '__proto__') continue;
          neu[k] = (wert as Record<string, unknown>)[k];
        }
        out[key] = { ...(alt as Record<string, unknown>), ...neu };
      } else if (wert !== undefined) {
        const alte = eigen(ALTWERTE_0X, key) ? ALTWERTE_0X[key] : undefined;
        if (alte && alte.includes(wert as string | number)) continue;
        out[key] = wert;
      }
    }
  }
  return out as T;
}

/**
 * Einen gespeicherten oder zwischengespeicherten Stand `{business, device}`
 * lesen: gemischt mit den Standardwerten, ohne Werte und Tasten-Aktionen der
 * inneren Form 0.x (siehe [mergePosSettings]). Der Weg fuer jeden Stand, den
 * ein Verbraucher selbst abgelegt hat; ein Stand in der inneren Form ergibt
 * die Standardwerte, nie einen deutschen Wert und nie einen Absturz.
 */
/** `{ deposit }`, wenn der Block lesbar ist, sonst nichts: ohne Block fehlt das Feld am Modell. */
function pfandBlock(wert: unknown): { deposit?: DepositSettings } {
  const deposit = posDepositSettingsFromWire(wert);
  return deposit ? { deposit } : {};
}

export function sanitizePosSettings(stored: unknown): PosSettings {
  const roh = stored !== null && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  const teil = (k: string): Record<string, unknown> | null => {
    const w = eigen(roh, k) ? roh[k] : undefined;
    return w !== null && typeof w === 'object' && !Array.isArray(w) ? (w as Record<string, unknown>) : null;
  };
  return {
    business: mergePosSettings(POS_BUSINESS_DEFAULTS, teil('business') as Partial<PosBusinessSettings> | null),
    device: mergePosSettings(POS_DEVICE_DEFAULTS, teil('device') as Partial<PosDeviceSettings> | null),
    vouchers: posVoucherSettingsFromWire(eigen(roh, 'vouchers') ? roh['vouchers'] : undefined),
    ...pfandBlock(eigen(roh, 'deposit') ? roh['deposit'] : undefined),
    ...kartenterminalBlock(eigen(roh, 'cardTerminal') ? roh['cardTerminal'] : undefined),
  };
}

/** `{ cardTerminal }`, wenn der Block lesbar ist, sonst nichts. */
function kartenterminalBlock(wert: unknown): { cardTerminal?: PosCardTerminal } {
  const cardTerminal = posCardTerminalFromWire(wert);
  return cardTerminal ? { cardTerminal } : {};
}

/**
 * Die Felder, deren Wert dieses Paket nicht kennt (neuer Wert des Servers),
 * als Pfade (`business.theme`, `device.printerType`). Die Oberflaeche kann sie
 * als „vom Server, hier nicht einstellbar" zeigen; sie bleiben erhalten, solange
 * nur geaenderte Felder geschrieben werden ([posSettingsChanges]).
 */
export function unknownPosSettingValues(settings: PosSettings): string[] {
  const raus: string[] = [];
  const pruefe = (teil: 'business' | 'device', block: object, mengen: Readonly<Record<string, readonly (string | number)[] | undefined>>) => {
    for (const k of Object.keys(mengen)) {
      const erlaubt = mengen[k];
      if (!erlaubt || !eigen(block, k)) continue;
      const wert = (block as Record<string, unknown>)[k];
      // Eine Liste (tipKinds): unbekannt, sobald ein Eintrag fremd ist.
      if (Array.isArray(wert)) {
        if (wert.some((e) => !erlaubt.includes(e as string | number))) raus.push(`${teil}.${k}`);
        continue;
      }
      if (!erlaubt.includes(wert as string | number)) raus.push(`${teil}.${k}`);
    }
  };
  pruefe('business', settings.business, POS_BUSINESS_VALUES);
  pruefe('device', settings.device, POS_DEVICE_VALUES);
  // Tasten-Aktionen, die dieses Paket nicht kennt (eine kuenftige des Servers).
  const bekannt: ReadonlySet<string> = new Set(POS_SHORTCUT_ACTIONS);
  const tasten = eigen(settings.device, 'shortcuts') ? settings.device.shortcuts : undefined;
  if (tasten && typeof tasten === 'object') {
    for (const aktion of Object.keys(tasten)) if (!bekannt.has(aktion)) raus.push(`device.shortcuts.${aktion}`);
  }
  return raus;
}

/**
 * Was sich zwischen zwei Staenden eines Teils geaendert hat, als Nutzlast fuer
 * `setMyPosSettings` bzw. `setMyRegisterDeviceSettings`: **nur geaenderte
 * Felder** (der Server mischt, ein nicht geaenderter, hier unbekannter Wert
 * geht so nie verloren). `vatRates` geht bei einer Aenderung als ganze Karte
 * (Nachtrag §11.7.2), `shortcuts` ebenfalls ganz, aber nur mit den Aktionen,
 * die dieses Paket kennt: so sieht die Doppelbelegungspruefung des Servers die
 * ganze Belegung, und eine unbekannte Aktion bleibt per Mischen am Server
 * stehen. `tipSteps` geht nur mit den geaenderten Eintraegen.
 */
export function posSettingsChanges<T extends object>(before: Readonly<T>, after: Readonly<T>): Partial<T> {
  const raus: Record<string, unknown> = {};
  const gleich = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const k of Object.keys(after)) {
    if (k === '__proto__') continue;
    const neu = (after as Record<string, unknown>)[k];
    const alt = eigen(before, k) ? (before as Record<string, unknown>)[k] : undefined;
    if (gleich(alt, neu)) continue;
    if (k === 'shortcuts' && neu && typeof neu === 'object' && !Array.isArray(neu)) {
      const bekannt: ReadonlySet<string> = new Set(POS_SHORTCUT_ACTIONS);
      const ganz: Record<string, unknown> = {};
      for (const aktion of Object.keys(neu)) if (bekannt.has(aktion)) ganz[aktion] = (neu as Record<string, unknown>)[aktion];
      raus[k] = ganz;
      continue;
    }
    if (k !== 'vatRates' && neu && typeof neu === 'object' && !Array.isArray(neu) && alt && typeof alt === 'object' && !Array.isArray(alt)) {
      const teil: Record<string, unknown> = {};
      for (const e of Object.keys(neu)) {
        if (e === '__proto__') continue;
        const a = eigen(alt, e) ? (alt as Record<string, unknown>)[e] : undefined;
        if (!gleich(a, (neu as Record<string, unknown>)[e])) teil[e] = (neu as Record<string, unknown>)[e];
      }
      if (Object.keys(teil).length) raus[k] = teil;
      continue;
    }
    raus[k] = neu;
  }
  return raus as Partial<T>;
}
