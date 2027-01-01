# Änderungen

Was vor 0.7.0 geschah, steht in der Commit-Historie (`git log`); ab hier wird
es hier geführt. Ein Eintrag nennt die Änderung **und ihren Grund** —
nur der Grund überlebt den nächsten Umbau.

## 0.46.1 (unveröffentlicht)

Trinkgeld des Personals an einer Fahrt über die Grenze trug „AT 0%“. Das las sich wie ein Umsatz in Österreich; es ist in keinem Land Umsatz
des Betriebs.

- **Bon:** An seiner Zeile und in der Steuertabelle steht nur „0%“. Liegt daneben österreichischer Umsatz zu 0 %, bleibt die gemeinsame Zeile
  „AT 0%“. Das Trinkgeld des Inhabers folgt weiter Land und Satz der Fahrt. Ohne Auslandszeile ändert sich nichts.
- **Fixtures:** nur `ausland-rabatt-trinkgeld` geändert.

## 0.46.0 (unveröffentlicht)

Fahrt über die Grenze am Bon. Ein Beleg kann Streckenanteile mit der Umsatzsteuer eines anderen Landes tragen. Das Paket verwarf Land
und Befreiung: „DE 19 %“ stand als österreichischer Satz mit Kategorie E in der Steuertabelle, und der QR-Code zeigte etwas anderes.

- **Modell:** `ReceiptItem.vatCountry`, `vatExemption` und `kind: 'passenger_transport'`, `Receipt.foreignTax` (je Land `country`,
  `method`, `number`), `isForeignTaxItem`. Ein Land gilt nur, wenn der Beleg es in `foreignTax` führt; ein alter Beleg mit gleichnamigen
  Feldern an der Position bleibt, wie er ist.
- **Bon:** Mit einer solchen Position steht an jedem Satz das Land („DE 19%“, „AT 10%“), in eigener Spalte und je Zeile in der
  Steuertabelle. Darunter Leistungsort, Weg der Erklärung, Nummer des Landes und Befreiung (`foreignTaxNotices`).
- **Rabattgutschein:** Im Feld „Null“ liegen alle Länder zusammen. Der Anteil dieses Feldes geht in einer zweiten Stufe auf sie, wie am
  Server; gemeinsame Prüffälle in `fixtures/foreign-tax-cases.json`.
- **Senden:** `createReceipt` und der Stripe-Link lehnen solche Positionen ab. Die Wege dieser Linie kennen kein Land, der Server würde sie
  mit dem österreichischen Satz gleicher Höhe signieren.
- **Fixtures:** sieben neue (`ausland-*`), alle bestehenden unverändert.

## 0.45.1 (unveröffentlicht)

Monats- und Jahresbeleg nennen den Zeitraum, den sie abschließen. Der Server schließt einen Monat kurz nach Mitternacht am 1. des
Folgemonats, und die Zeile unter dem Titel nahm Monat und Jahr aus diesem Zeitstempel: Am Jahresbeleg 2026 stand „Nullbeleg 2027“, an
jedem Monatsbeleg der Folgemonat. Falsch war nur diese gedruckte Zeile; Signatur, DEP und Prüfung bei FinanzOnline sind nicht betroffen.

- **Monatsbeleg:** „Nullbeleg 11/2026“ für einen Beleg vom 01.12.2026, wie im Beispiel des BMF (FAQ zur RKSV, Frage 74). Bis zum 24. gilt
  der Vormonat, ab dem 25. der eigene Monat.
- **Jahresbeleg:** „Nullbeleg 2026“, darunter „zugleich Monatsbeleg 12/2026“ (Erlass 4.5.7). Aus dem Jänner gilt er dem Vorjahr, sonst dem
  eigenen Jahr. „Prüfung mit BMF-App“ entfällt: Kasseneck übermittelt den Beleg an FinanzOnline, dort wird er geprüft.
- **Ersatz-Jahresbeleg:** „Nullbeleg 2026 (Ersatzbeleg)“.
- **Fixtures:** nur `null-jahr` geändert; Prüffälle in `test/nullbeleg-zeitraum-faelle.json`.

## 0.45.0 (unveröffentlicht)

Zahlung auf eine Rechnung aus fremder Software. Wer seine Rechnungen im eigenen Programm schreibt und über die API kassiert, bekommt
denselben Zahlungsbeleg wie für eine Rechnung aus Kasseneck. Der Server kennt dabei weder Rechnung noch Zahlungseintrag; bisher fiel ein
Bezug ohne diese Kennungen weg, und am Bon fehlte „inkl. USt“.

- **Modell:** `Rechnungszahlung.extern` (nur `true` oder kein Feld). `invoiceId` und `paymentId` sind dann `null`; ohne `extern` bleiben sie Pflicht.
- **Layout:** unverändert, der Steuerhinweis kommt aus dem Bezug.
- **Fixtures:** `rechnungszahlung-fremd`, `rechnungszahlung-fremd-teilerstattung`; alle bestehenden Goldens unverändert.

## 0.44.0 (unveröffentlicht)

Rabattgutschein (`promo`) am Bon wie am signierten Beleg. Der Server nimmt Trinkgeld für Mitarbeiter, Pfand und Zahlungen auf
Rechnungen vor dem Abzug heraus und deckelt den Gutschein auf den Rest; der Bon rechnete mit dem ganzen Beleg. Steuertabelle und
QR-Code zeigten deshalb verschiedene Beträge, und ein Gutschein über dem Warenwert ergab ein falsches, teils negatives „Gesamt“.

- **Eine Rechnung:** `rabattwirkung` (`src/models/rabattgutschein.ts`) liefert den Abzug für Zwischensumme, „Gesamt“, Steuertabelle
  und Gutscheinzeile. Die Gutscheinzeile zeigt, was der Gutschein wirklich mindert (Gutschein 15,00 auf Ware um 10,00: `-10,00 €`).
- **Rest-Cent:** Er geht an den größten Satz, aber nur, bis dieser null ist, dann an den nächstgrößten; vorher konnte ein Satz auf
  -0,01 fallen. Bei gleich großen Sätzen entscheidet die feste Reihenfolge 20, 10, 13, 0 %, Sondersatz statt der Reihenfolge der Positionen.
- **Halbe Cent:** Mengen mit Nachkommastellen (0,5 x 0,35) werden je Satz auf ganze Cent gerundet, halbe weg von der Null, wie der
  Server sie signiert. `receiptSumCents` und `receiptSubSumCents` liefern damit immer ganze Cent.
- **Fixtures:** `rabattgutschein-trinkgeld`, `-ueber-ware`, `-pfand`, `-rest-cent`; alle bestehenden Goldens unverändert.

## 0.43.0 (veröffentlicht)

Geschäftsname (Fantasiename) im Belegkopf. Manche Betriebe treten unter einem anderen Namen auf als ihrem rechtlichen
(„Massage am Bach“ statt „Mirela Weinzierl“); der Beleg muss den Unternehmer aber weiter mit Namen und Adresse bezeichnen
(Registrierkassenerlass Abschnitt 4.6.1). Darum steht der Geschäftsname zusätzlich, nie statt des Namens.

- **Modell:** `ReceiptCompany.tradeName` (Kann-Feld), gelesen aus `trade_name`; leer oder `null` ergibt kein Feld.
- **Layout:** Mit Geschäftsnamen steht er fett über dem Firmennamen, der dann normal gesetzt wird. Ohne Geschäftsnamen,
  bei gleichem Namen (Groß/Klein und Leerzeichen egal) und auf Nullbelegen (alle Arten) bleibt der Kopf byte-gleich.
- **Fixtures:** `geschaeftsname`, `geschaeftsname-lang` (bricht auf 58 mm um), `geschaeftsname-gleich`,
  `geschaeftsname-nullbeleg`; alle bestehenden Goldens unverändert.

## 0.42.0 (veröffentlicht 30.11.2026)

Umsatzsteuer anderer Länder je Rechnungsposition (Stufe 1: Deutschland, Personenbeförderung). Das Backend vendort die 0.x-Linie;
eine Taxifahrt über die Grenze trägt für den deutschen Streckenanteil deutsche Umsatzsteuer, und die Rechnung muss beide Länder
getrennt ausweisen.

- **Vertrag:** Position mit `vatCountry` (ISO-Code, `^[A-Z]{2}$`, ohne Angabe `AT`) und `vatExemption` (z. B. `small_business`, nur mit
  `vatRate: 0`), beide optional. `VAT_RATES` ist die Vereinigung der Länder `[0, 4.9, 7, 10, 13, 19, 20]`; welcher Satz im Land am
  Leistungstag gilt, prüft der Server. `ITEM_KINDS` + `passenger_transport`. Sieben Fehlercodes hinten angehängt:
  `vat_country_not_supported`, `vat_country_not_registered`, `vat_rate_date_not_covered`, `vat_exemption_unknown`,
  `foreign_vat_kind_not_supported`, `mixed_tax_scheme`, `customer_address_required`. Im Schema steht das Muster als `pattern`.
- **Rechenkern:** `rechnungRechnen` gruppiert und rundet je (Land, Satz, Befreiung) statt nur je Satz. Positionen tragen dafür
  optional `steuerLand` und `befreiung` (gespeicherte Form). `byRate`- und `lines`-Einträge tragen `land` (und ggf. `befreiung`)
  nur bei einem anderen Land als AT; Reihenfolge: AT wie bisher absteigend, danach die anderen Länder nach Code, je Land absteigend.
  Der steuerfreie Fall der Rechnung (z. B. Kleinunternehmer) stellt nur die AT-Zeilen auf 0 %. Neuer Fehlercode `ungueltig` für ein
  Land, das kein Code aus zwei Großbuchstaben ist, oder eine leere Befreiung. Rechnungen nur mit AT rechnen byte-gleich wie bisher
  (alle Prüffälle unverändert, eigener Test mit ausdrücklichem `steuerLand: 'AT'`).
- **Texte:** Hinweise `steuer.ausland.DE.passenger_transport.{ort,registriert,oss,kleinunternehmer}`, `steuer.ausland.kasten` und
  die Summenzeilen `pdf.summe.ustLand`, `pdf.summe.befreitLand` in Deutsch und Englisch.

## 0.41.1 (unveröffentlicht)

SumUp Solo (Cloud-Zahlung) im Bon: Zwilling der Druckregel aus 1.x, damit das Backend (vendort 0.x) keine falschen Zeilen druckt.

- **Fix SumUp-Block bei `providerData.channel === 'cloud'`:** gedruckt wird nur, was da ist. Die Zeile „Zahlungstyp“ steht nur mit
  `paymentType` (statt „n/a“), „Gesamtbetrag“ nur bei lesbarem Betrag, keine Zeile mit „n/a“ oder leerem Wert. Ohne Transaktionscode
  UND ohne Kartenendziffern (Handbeleg einer ungeklärten Zahlung, Rückbuchungszeile am Storno) steht gar kein SumUp-Block da.
  `authCode` wird nie gedruckt. Zahlungen ohne `channel` (Bluetooth-SDK) bleiben byte-gleich.
- Neue Golden-Belege `karte-sumup-cloud`, `karte-sumup-cloud-hand`, `storno-sumup-cloud`; alle vorhandenen Goldens bleiben unverändert.

## 0.41.0 (unveröffentlicht)

SumUp in der Kassen-App (Stufe 1) und ein Fehler im SumUp-Block des Bons.

- **Kartenanbieter `sumup`** in `KARTENANBIETER` und im Vertrag (`oberflaeche.json`). Angebunden nur in der Kassen-App auf Android;
  Browser-Kasse und iOS kassieren damit wie `extern`.
- **Fix SumUp-Betrag:** `amount` im SumUp-Block ist Euro, wie SumUp ihn liefert und wie er am Beleg steht (`25`, `14.09`). Eine ganze
  Zahl wurde bisher als Cent gelesen (25 € → „0,25 EUR“). Zeichenketten mit Punkt (`"25.00"`) werden gelesen, sonst „-“. Die
  Testbelege mit SumUp tragen jetzt Euro, die Goldens bleiben byte-gleich.

## 0.40.0 (unveröffentlicht)

Zahlung auf Rechnung im Beleg, Zwilling der Bonzeilen und Vermerke von 1.38.0 (nur Lesen, Bon und Texte). Das Backend vendort die
0.x-Linie und setzt damit Bon, PDF und Rechnungsseite; es legt den Zahlungsbeleg an, 1.x liest ihn nur.

- **Lesen (innere Form, wie das Backend sie speichert):** Positionen mit `kind` `invoice_payment` (neu `isInvoicePaymentItem`) und
  am Beleg `rechnungszahlung`, je Rechnung ein Bezug `{ invoiceId, nummer, paymentId, kundeId, betragCents, teil, zahlungVom,
  steuerhinweis }` in der Reihenfolge der Positionen (neu `Receipt.rechnungszahlung`, Typ `Rechnungszahlung`). Ein unbrauchbarer Eintrag
  fällt beim Lesen weg. `steuerhinweis` ist dreiwertig: `inkl_ust` (die Rechnung weist USt aus), `null_prozent` (steuerfrei oder nicht
  steuerbar, auch Kleinunternehmer; Erlass 4.6.6: als 0 % ausweisen) und `siehe_rechnung` (Reverse Charge); unbekannt oder fehlend
  heißt kein Hinweis.
- **Bon:** Zahlung auf Rechnung ohne Satzkennzeichen und nie „0 %“, nicht in der Steuertabelle (ein reiner Zahlungsbeleg hat keine),
  darunter der Steuerhinweis: `inkl. USt` | `0 % USt` | `Steuerangaben siehe Rechnung`. „0 %“ steht nur bei `null_prozent`. Ein
  nacherfasster Zahlungsbeleg ohne „USt: Duplikat …“ (die Steuer steht auf der Rechnung). Zehn neue Goldens `rechnungszahlung-*`, alle
  bestehenden byte-gleich.
- **Vermerke:** neu `belegVermerke(beleg, { testKasse, testSignatur })` liefert `[{ art, titel, zeilen }]` (Testkasse, Testsignatur,
  Training, Storno, Nacherfassung, Signaturausfall, feste Reihenfolge). Der Bon setzt seine Blöcke aus denselben Bausteinen
  (`receipt/vermerke.ts`), damit Kassenteil und Zahlungsbestätigung der A4-Rechnung dieselben Worte tragen. Eine unbekannte Option wirft.
- **Rechnungstexte (de/en):** `pdf.bezahlt.text` jetzt „Diese Rechnung ist beglichen.“ (ohne „Es ist nichts weiter zu tun.“), neu
  `pdf.bezahlt.bar` / `pdf.bezahlt.karte` (`{datum}`), `kassenteil.*` (dazu `kassenteil.steuer.inkl_ust|null_prozent|siehe_rechnung`
  in der Rechnungssprache) und `bestaetigung.*` (Titel, Einleitung, Hinweis, Spalten).

## 0.39.0

Pfand und Leergut im Bon, Zwilling der Bonzeilen von 1.32.0 (nur Lesen und Bon). Das Backend vendort die 0.x-Linie und setzt
damit Bon, PDF und Bon-Check; bisher druckte es Pfand wie normale Ware. Senden und Einstellungen gibt es nur in 1.x.

- **Lesen (innere Form, wie das Backend sie speichert):** Positionen mit `kind` `pfand` / `pfand_rueckgabe` werden zu
  `ReceiptItem.kind` `deposit` / `deposit_return` mit `depositTypeId` (`pfandartId`), `depositFor` (`pfandZu`),
  `depositKind` (`pfandArt`: `einweg` → `single_use`, `mehrweg` → `reusable`), `perUnit` (`jeStueck`), `gtin`, `ean`,
  `ownFilling` (`eigen`), `codes`. Am Beleg `onPremises` (`vorOrt`) und `sharedReturnPoint { name, address }`
  (`pfandStelle { name, adresse }`). Neu `isDepositItem`, `isDepositReturnItem`, Typ `SharedReturnPoint`. Geschrieben wird
  wieder die innere Form.
- **Bon:** Pfandzeile unter ihrer Ware (nach deren Zusätzen, eingerückt wie ein Zusatz), Steuerzeile `Pfand, nicht
  steuerbar` unter der 0-%-Zeile bei Einwegpfand, Fußzeile `Leergut-Rückgabe: <Name>, <Adresse>`, reiner Leergutbeleg mit
  Überschrift `Leergut-Rückgabe` und `Bar ausgezahlt`. Neue Goldens `deposit` und `deposit-return`, Raster gleich wie in 1.x;
  alle übrigen unverändert.

## 0.38.0

Fremdgutscheine im Bon, Zwilling der Bonzeilen von 1.x (Fremdgutscheine). Das Backend vendort die 0.x-Linie und setzt damit
Bon, PDF und Mail; senden kann Fremdgutscheine nur 1.x.

- **Lesen:** `Voucher.source` (innen `quelle`, Wert `extern` → `external`) und `Voucher.number` (innen `nummer`), neu
  `isExternalVoucher`. Geschrieben wird wieder die innere Form.
- **Bon:** statt der Code-Maske `Gutschein Nr. <Nummer>`; Einlösung Einzweck als Minuszeile in ihrem Satz, darunter nur mit
  `versteuertMit` `  Einzweck, versteuert mit <Beleg>` (ohne „Beleg“); Mehrzweck nach „Zwischensumme“; Auszahlung
  `Auszahlung Gutschein Nr. …`; nie „Rest am Gutschein“ (den Saldo kennt nur das fremde System). Verkauf: der Name der
  Position kommt vom Server (`(Mehrzweckgutschein)` bzw. `(Einzweckgutschein 20 %)`), ein Mehrzweck-Verkauf nur als Eintrag
  druckt `Gutschein Nr. <Nummer> (Mehrzweckgutschein)`. Neue Goldens `gutschein-fremd-einloesung` und
  `gutschein-fremd-verkauf`, Raster gleich `voucher-external-redeem`/`-sale` in 1.x; alle übrigen unverändert.

## 0.37.0

Zusatz-Kacheln, Zwilling von 1.27.0 (nur Bon und Position). Das Backend vendort die 0.x-Linie und setzt damit den Bon.

- **`ReceiptItem.addOnOf`**, innen `zusatzZu` (Draht `/api`, Firestore): Index der Hauptposition eines Zusatzes, gelesen
  und geschrieben nur als ganze Zahl ≥ 0.
- **Bon:** Zusätze stehen direkt unter ihrer Hauptposition (stabil, auch wenn der Beleg sie später listet), eingerückt mit
  „+ “; ein umbrochener Name läuft unter der Menge weiter. Das Raster bricht eine linke Spalte mit führenden Leerzeichen
  hängend um (wie schon Textzeilen). Neues Golden `zusaetze`, Raster gleich wie `add-ons` in 1.x; alle übrigen unverändert.

## 0.36.0

Nacherfassung händischer Belege, Zwilling von 1.18.0. Das Backend vendort die 0.x-Linie und setzt damit den Bon.

- **Block „NACHERFASSUNG“** unter dem Betriebskopf, wenn der Beleg `handbeleg` trägt (innere Form; unter `/v3` heißt das
  Feld `manualReceipt`): Art (nach Ausfall der Kasse bzw. Leistung außer Haus), Grund, Nummer und Tag des Handbelegs bzw.
  Bereich und Anzahl des Tagessammelbelegs, Hinweis „USt: Duplikat“ (Erlass 2019, 3.3 und 2.4.11; nicht bei
  Kleinunternehmern). Der Zeitstempel des Belegs bleibt der Zeitpunkt der Nacherfassung. Raster gleich wie in 1.x.
- **Nullbeleg nach Signaturausfall** (`zeroKind: outage_end`) druckt Beginn und Ende des Ausfalls aus `legalMessage`
  vor dem QR. Der Erlass (3.6.1) verlangt, dass sie aus dem Beleg hervorgehen; bisher standen sie nur im Belegdokument.

## 0.35.0

Bon-Feinschliff der Gutscheine, Zwilling von 1.14.0. Das Backend vendort die 0.x-Linie und setzt damit den Bon; die vier
Regeln gelten darum auch hier. Kein neuer Aufruf, keine neue API.

- **Eine Code-Maske am Bon.** Überall die kurze Form `····-XXXX`, abgeleitet aus dem Code-Ende (auch wenn ein alter
  Beleg die lange `····-····-XXXX` im Eintrag trägt). Ein Code ohne Maske (z. B. `GS-1`) bleibt, wie er ist; Masken in
  gespeicherten Positionsnamen werden nicht umgeschrieben. Das Feld `code` am Beleg bleibt unverändert.
- **Keine Zahlungsart-Zeile bei voller Gutschein-Deckung.** Trägt der Beleg eine Gutschein-Einlösung (nicht Verkauf,
  Auszahlung oder Aktionsgutschein) und ist der bezahlte Betrag 0, entfällt die Zeile `Zahlungsart:` (§ 132a Abs. 3 BAO:
  kein Pflichtinhalt, der Betrag bleibt). Bei mehreren Zahlungen entfallen 0-Cent-Zahlungen nur mit solcher Einlösung.
  Nullbelege ohne Gutschein bleiben unverändert.
- **Einzweck-Rest mit `€`** wie beim Mehrzweckgutschein.
- **„Aktionsgutschein“ statt „Promotionsgutschein“** in der Rabattzeile; ein gespeicherter Name mit dem alten Wort steht
  wie gespeichert.

## 0.34.0

Gutscheine der neuen Form (Mehrzweck, Einzweck, Leistung, Aktion) im Modell und im Beleg-Blatt. Das Backend vendort
die 0.x-Linie und setzt damit Bon, PDF und Mail; darum kommen hier genau die Teile hinzu, die es dafür braucht. Kein
neuer Kassenaufruf (`checkVoucher`), keine Gutschein-Rechte, -Einstellungen, -Texte und kein Zahlbetrag – die gibt es
nur in 1.x. Zwilling von 1.12.0.

- **Modell, Lesen und Schreiben der neuen Form.** `VoucherType` kennt `multi_purpose`, `single_purpose`, `service`,
  `promotion`, `VoucherAction` kennt `payout`; `Voucher` trägt die Felder der neuen Form (`amountCents`,
  `voucherType`, `codeSuffix`, `balanceAfterCents`, `taxedWith`, `exempt`, `zeroRateBucket` …), Positionen kennen
  `kind: 'voucher' | 'voucher_float'` (`isVoucherItem`, `isVoucherFloatItem`). Gelesen wird die interne Form, die
  das Backend ablegt (`type: 'einzweck'`, `art`, `betragCents`, `imNullTopf` …), ebenso die `/v3`-Form; geschrieben
  wird die interne. Grund: ein Beleg der neuen Form ließ sich bisher nur ohne seine Gutscheinangaben lesen, und
  `toReceiptPayload` warf an der unbekannten Gutscheinart.
- **Wunschprüfung wie der Server.** `voucherIsValid`, `checkVoucherCombinationError` und `createReceipt` bilden die
  Regeln von `gutschein-beleg` ab (Serverfelder und Gutschein-Positionen im Wunsch sind `voucher_invalid`, keine neue
  Form auf Schulungsbelegen, Auszahlung ohne Positionen). Grund: ein Wunsch, den der Server abweist, soll gar nicht
  erst hinausgehen.
- **Summen zählen jeden Betrag einmal.** `receiptSubSumCents`/`receiptSumCents` überspringen Einträge mit
  `zeroRateBucket` (ihr Betrag steht als Position im 0-%-Topf); Einzweck und Leistung zählen nur über ihre
  Positionen; die Auszahlung eines Wertgutscheins ohne `zeroRateBucket` mindert wie eine Einlösung. Grund: Vorfall
  16.10.2026, der Verkauf eines Wertgutscheins über 30 € zeigte „Gesamt 60,00“.
- **Beleg-Blatt laut Spec „Bon und Beleg“.** Verkauf mit Code an der Position (Mehrzweck mit „USt bei Einlösung“),
  Einlösung Einzweck/Leistung als Gutscheinzeile mit Vermerk („versteuert mit Beleg …“ bzw. „befreit verkauft
  (Kleinunternehmer)“) und Rest, Mehrzweck nach der Zwischensumme mit Rest, Auszahlung mit Grund. Zuordnung je Aktion
  und der Reihe nach bis zum Betrag, der Platzhalter `no-code` steht nie am Bon. Grund: der Bon soll zeigen, welcher
  Gutschein was gedeckt hat und was übrig bleibt, ohne Aufbereitung im Server.
- **Hängender Einzug.** Ein linksbündiger Text mit führenden Leerzeichen bricht im Zeichenraster und auf dem Bildschirm
  mit demselben Einzug um. Grund: lange Vermerke („  Grund: …“) stünden sonst auf 58 mm nicht unter ihrer Zeile.
- **Golden-Belege `gutschein-*` (8).** Die Raster gleichen denen von 1.12.0 Zeichen für Zeichen. Grund: der Bon des
  Servers soll derselbe sein wie der der Kassen.

Altbelege und Belege ohne Gutschein bleiben byte-gleich (bestehende Goldens unverändert). Am Server-Layout ändern
sich nur Belege mit Mehrzweck-Einträgen („Gutschein ····-5KNZ“ mit Rest statt „Wertgutschein ····-····-5KNZ –
Gutschein“).

## 0.33.1

`receiptSumCents`, `receiptSubSumCents` und das Bon-Layout zählen Wertgutscheine am Storno-Beleg mit umgekehrtem
Vorzeichen; neuer Helfer `receiptValueVoucherSign`. Grund: Das Backend spiegelt Wertgutscheine beim Vollstorno mit
unveränderter `action` und positivem Wert und dreht den Fluss dort um (`receiptDueCents` tat das schon). Der Storno
eines teils per Gutschein bezahlten Verkaufs (22,40, davon 17,50 Gutschein, 4,90 bar) zeigte „Gesamt −39,90“ statt
der zurückgezahlten −4,90; der Storno eines verkauften Wertgutscheins +30,00 statt −30,00.

Am Storno-Beleg mindert ein gespiegelter Promotionsgutschein `receiptSubSumCents`/`receiptSumCents` nicht mehr; das
Layout zeigt ihn als Bezug ohne Betrag. Grund: Das Backend nimmt den Rabatt dort über Ausgleichspositionen
(„Gutschein-Ausgleich“) zurück und verteilt einen Promo-Eintrag nur auf eine positive Topfsumme. Der Storno eines
Verkaufs über 34,30 mit 10,00 Aktion zeigte „Gesamt −34,30“ statt −24,30.

Andere Belege bleiben byte-gleich. Zwilling von 1.10.2.

## 0.33.0

Vertragsgleichstand mit dem Backend für die UID-Prüfung beim Ausstellen (Stufe 4). Eine Rechnung ohne Steuer,
die die UID des Kunden verlangt (ig. Lieferung, Reverse Charge), stellt das Backend nur noch mit einem Ergebnis
der UID-Prüfung am Ausstelltag aus.

- **Fehlercodes `vat_id_invalid` und `vat_id_check_pending`** am Ende von `INVOICE_ERROR_CODES`
  (bestehende Reihenfolge unverändert). `vat_id_check_pending` trägt `data.retryAfter` (Sekunden bis zum
  nächsten sinnvollen Versuch, mit demselben `idempotencyKey`). Grund: das Fremdsystem soll am Code
  entscheiden, ob es später wiederholt oder die Rechnung gar nicht ausstellen kann.
- **`issueInvoice.acceptVatIdRisk`** (optional, Wahrheitswert): stellt trotz offener Prüfung aus, der
  Aussteller trägt das Risiko. Eine ungültige UID sperrt auch damit. Schema `fixtures/rechnung-api.schema.json`
  und zwei Beispiele.
- **Rechnung `vatIdProof` / `vatIdRisk`** (`InvoiceVatIdProof`, `InvoiceVatIdRisk`): der eingefrorene
  UID-Nachweis (`checkedOn`, `source`, `level`, `code`) bzw. der Tag, an dem das Risiko übernommen wurde;
  sonst `null`.

## 0.32.2

Die Beleg-Fixtures, Goldens und Tests trugen die Seriennummer einer echten Signaturkarte
(Signaturkarten-Zeile, Maschinenlesbarer Code). Sie ist durch die erfundene `5A1C3E07` (gleiche Länge)
ersetzt, die Prüfsummen in `fixtures/manifest.json` sind neu erzeugt. Grund: in Fixtures stehen nur
erfundene Kennungen; Backend und Web führen denselben Ersatzwert. Am Code ändert sich nichts.

## 0.32.1

Halbgeviertstrich statt Geviertstrich in den sichtbaren Texten des Rechnungskatalogs
(`src/rechnung/texte.ts`, beide Sprachen): `pdf.lastschrift.warnung` („Bitte für Deckung sorgen – die
Kosten einer Rücklastschrift werden weiterverrechnet."), `pdf.fuss.hinweis`, der Reverse-Charge-Hinweis
und die Befreiungsgründe `einvoice.befreiung.kleinunternehmer`/`outsideScope`. Grund: deutsche Typografie
setzt als Gedankenstrich den Halbgeviertstrich mit Leerzeichen; der Geviertstrich stand nur hier.
Schlüssel, Platzhalter und alle übrigen Zeichen bleiben gleich; wer die Texte byteweise vergleicht
(PDF-/E-Rechnung-Goldens), zieht die fünf Sätze nach.

## 0.32.0

Vertragsgleichstand mit dem Backend für Lager-Kern Stufe 2. Das Backend vendort nur die 0.x-Linie und
prüft daran seine Zwillingstests; darum kommen hier genau die Teile hinzu, die es dafür braucht – kein
neuer Aufruf, kein neues Verhalten der Kasse. Die Kassen-Aufrufe des Lagers gibt es nur in 1.x (ab 1.2.0).

- **Storno-Code `rueckgabe_ungueltig`** am Ende von `CANCELLATION_ERROR_CODES` (Zwilling von
  `STORNO_FEHLERCODES`; unter `/v3` `invalid_return_disposition`). Grund: das Backend weist eine
  Rückgabe-Wahl außerhalb von `lager|defekt|entsorgt` mit diesem Code ab, und die Kasse entscheidet am Code.
- **Rechnungs-API:** `items[].articleId`, `stockLocationId` an `issueInvoice`, `returnDisposition`
  (`restock|defective|disposed`) an `cancelInvoice` und `createCreditNote`, dort auch je Position
  (`CreditNoteItemInput`, `GUTSCHRIFT_POSITION_FELDER`); Schema `fixtures/rechnung-api.schema.json` und
  sechs Beispiele. Grund: das Backend nimmt die Felder seit Stufe 2 an und vergleicht sein Schema in beide
  Richtungen mit dem vendorierten.

## 0.31.0

Texte und Einstellung für „Getrennt zahlen" an der Kasse (ein Tisch zahlt in Teilen, ein Beleg mit
mehreren Zahlungen). Nur Texte, eine Einstellung und eine Tasten-Aktion; kein Aufruf und kein
Rechenweg ändert sich.

- **`tenderedCents` an jeder Barzahlung**: die Doku an `ReceiptPaymentInput` und
  `PAYMENT_TENDERED_INVALID` sagte „höchstens an einer Zahlung“. Das Backend erlaubt jetzt jeder
  Barzahlung ihren eigenen gegebenen Betrag. Grund: beim getrennten Zahlen gibt jeder Gast selbst,
  der Bon zeigte Gegeben/Rückgeld aber nur beim letzten. Der Bon druckte schon je Zahlung; ein Test
  hält drei Barzahlungen mit je eigenem Rückgeld fest.
- **Neue Sätze in `MELDUNGEN`** unter `getrennt.*` (Hinweis zur Einstellung, Prüfungen der
  Teilzahlung, gesperrter Warenkorb, Rückbuchung bar/Terminal/Karte ohne Anbindung, angefangene
  Sitzung nach dem Neuladen) und unter `storno.*` (Rückgabe je Zahlung, Karten nach dem Storno von Hand gutschreiben).
  Grund: Browser-Kasse und Kassen-App sollen am Tresen dieselben Worte sagen; eine schon belastete
  Karte nennt in jedem Satz den Betrag, und keiner rät zum zweiten Kassieren.
- **`STORNO_ZAHLUNG_FEHLER`**: Zuordnung der Backend-Codes `STORNO_PAYMENTS_REQUIRED`,
  `STORNO_REFUND_EXCEEDS_PAYMENT`, `STORNO_REFUND_REFERENCE_REQUIRED`,
  `STORNO_REFUND_REFERENCE_UNKNOWN` und `PAYMENTS_SUM_MISMATCH` zu ihrem Satz, auch in
  `fixtures/kasse-texte.json` (`stornoZahlungFehler`). Grund: beide Kassen entscheiden am Code,
  nie am Wortlaut des Backends. `stornoZahlungFehler(code)` liefert den Schlüssel dazu, ein
  unbekannter Code fällt auf `storno.fehlgeschlagen` (wie `belegMailFehler`).
- **Neuer Storno-Code `STORNO_OUTCOME_UNKNOWN`** am Ende von `CANCELLATION_ERROR_CODES` (Zwilling
  von `STORNO_FEHLERCODES` in `functions/gemeinsam/storno-core.js`; unter `/v3`
  `cancellation_outcome_unknown`, `isCancellationErrorCode` prüft weiter exakt) mit dem Satz
  `storno.ergebnis_unklar`. Grund: der Storno-Beleg kann schon signiert sein, obwohl der Ausgang
  offen ist; wer dann noch einmal storniert, storniert womöglich doppelt. Der Satz rät darum,
  nicht zu wiederholen und die Belegliste später neu zu laden.
- **Aufteilung als eigener Schritt**: neue Beschriftungen `getrennt.weiter` („Weiter · {betrag}
  getrennt“), `getrennt.aufteilung`, `getrennt.zurueck_zahlart`, `getrennt.tab_positionen`,
  `getrennt.tab_betrag`, `getrennt.stueck_mehr`/`_weniger`,
  `getrennt.gegeben`, `getrennt.gegeben_rueckgeld` und die Sätze
  `getrennt.positionen_gesperrt` und `getrennt.positionen_waehlen`. Grund: Nutzertest – erst
  „Weiter“, dann je Zahlung nach Positionen (stückweise) oder als Betrag. Nach einer Zahlung als
  Betrag ist „Nach Positionen“ gesperrt, weil sich Beträge keinen Stücken zuordnen lassen; der
  Satz sagt das.
- **Zahlart je Zahlung, ein Knopf zum Hinzufügen**: `getrennt.zahlart` („Zahlart“),
  `getrennt.art_bar`/`getrennt.art_karte` („Bar“/„Karte“) als Umschalter oben in der Zahlung,
  `getrennt.zahlung_hinzufuegen` („Zahlung hinzufügen · {betrag}“) für den einen Knopf unten
  rechts und der Satz `getrennt.gegeben_fehlt` (Barzahlung ohne „Gegeben“ bei eingeschaltetem
  Rückgeld-Rechner, Wortlaut wie beim Abschluss). `getrennt.bar_kassieren`/`getrennt.karte_kassieren`
  und `getrennt.kassieren` („Zahlung {n} kassieren“) entfallen (noch nie veröffentlicht). Grund: Nutzertest – zwei Knöpfe, die sofort kassieren,
  lagen zu nah beieinander; jetzt wählt der Kassier die Zahlart wie jede andere Eingabe, und nur
  ein Knopf löst die Zahlung aus. Offen 0 macht aus demselben Knopf „Abschließen“.
- **Nach Positionen als Kacheln**: `getrennt.offene_positionen`, `getrennt.stueck_offen`
  („{n} offen“), `getrennt.stueck_gewaehlt` („{n} von {offen}“), `getrennt.nichts_gewaehlt` und
  `getrennt.alles_bezahlt`. `getrennt.stueck_bezahlt` entfällt (noch nie veröffentlicht): bezahlte
  Stück verschwinden aus der Auswahl. Grund: Nutzertest – in der großen Fläche stehen nur noch die
  offenen Produkte als Kacheln, der Kassier tippt dort an, was dieser Gast zahlt.
- **`BESCHRIFTUNGEN` und `beschriftung()`**: ein zweiter Katalog für Knöpfe und Zeilennamen
  („Getrennt", „Zahlung {n}", „Offen", „Rest", „÷ {n}", „davon Trinkgeld {betrag}", „Wie
  zurückgeben?", „Alles bar", „Mehrere" …), in `fixtures/kasse-texte.json` unter `beschriftungen`.
  Grund: `MELDUNGEN` führt nur Sätze (die Wächter beider Kassen erkennen Sätze daran), „Rest" ist
  keiner – muss aber in beiden Kassen gleich heißen. Die Zahlarten folgen dem Bon
  („Kartenzahlung", „Barzahlung").
- **Vier weitere Sätze unter `getrennt.*`**: `sitzung_unlesbar` (eine auf dem Gerät abgelegte
  Sitzung lässt sich nicht mehr lesen – auf schon belastete Karten hinweisen, im Panel oder am
  Terminal nachsehen lassen), `ablage_fehlgeschlagen` (die Ablage schlägt fehl – vor dem
  Neuladen warnen, sonst verschwinden belastete Karten aus der Liste), `zu_viele_zahlungen`
  (höchstens 20 Zahlungen je Beleg) und `entkoppeln_offene_karten` (ein entkoppeltes Gerät hatte
  noch offene Kartenzahlungen – die Beträge stehen daneben, der Satz selbst bleibt ohne
  Platzhalter). Grund: die Ablage der Teilzahlung läuft rein lokal auf dem Gerät; geht sie
  verloren oder lässt sie sich nicht lesen, ist eine schon belastete Karte das teure Risiko, und
  der Satz muss zum Nachschauen anleiten statt zum Weiterkassieren zu verleiten.
- **Einstellung `zahlGetrennt`** (Betrieb, Standard `false`) und **Tasten-Aktion `getrennt`**
  (ohne Vorgabe-Taste). Grund: für Betriebe ohne Bedarf bleibt die Kasse, wie sie ist; eine
  unerprobte Vorgabe-Taste finge womöglich der Browser ab. Das Backend (`kasse-settings-core.js`)
  muss beide nachziehen, sonst verwirft sein Validator den Wert beim Speichern.
- **Vorgabe `kassierenModus` jetzt `'panel'`** (vorher `'seite'`): kassiert wird im Korb-Panel,
  die Kacheln bleiben stehen. Grund: Nutzertest – so bleibt der Kachelbereich beim Kassieren
  sichtbar, auch beim getrennten Zahlen. Ein gespeichertes `'seite'` bleibt; gespeichert werden
  aber nur geänderte Felder, darum wechselt jedes Konto, das den Schalter nie angefasst hat, mit
  dem Backend-Standard auf das Korb-Panel. Das Backend (`BETRIEB_STANDARD` in
  `kasse-settings-core.js`) und der Dart-Zwilling ziehen denselben Wert nach.
- **Texte, die bisher nur in der Browser-Kasse standen, jetzt im Katalog**: Sätze
  `kassieren.nichts_erfasst`, `kassieren.gegeben_fehlt`, `kassieren.gegeben_zu_wenig`,
  `kassieren.gesperrt` („Kassieren gesperrt: {grund}“), `trinkgeld.ueber_haelfte`,
  `sitzung.meldet_ab` („Kasse meldet in {sekunden} s ab …“), `abmelden.noch_einmal`,
  `kartenzahlung.terminal_bricht_ab` und `connect.entkoppeln_frage` (nur Web); Beschriftungen
  `kassieren.trinkgeld`, `kassieren.kein`, `kassieren.eigener_betrag`, `kassieren.passend`,
  `kassieren.gegeben_loeschen`, `kassieren.es_fehlen_noch`, `kassieren.rueckgeld`,
  `kartenzahlung.betrag_am_terminal`, `kartenzahlung.karte_vorhalten` („… · noch {zeit}“),
  `kopplung.neu_koppeln`, `abmelden.frage`, `abmelden.weiter_arbeiten`, `geraet.entkoppeln`,
  `connect.entkoppeln_bestaetigen` (nur Web), `storno.titel` („Storno zu {beleg}“),
  `meldung.ausblenden` („Meldung ausblenden: {meldung}“) und `meldung.warnung_ausblenden`
  („Verstanden – Warnung ausblenden: {meldung}“). Wortlaut wie bisher in der Browser-Kasse.
  Grund: Oberflächen-Vertrag – beide Kassen zeigen dieselben Wörter; das X an einer Meldung nennt
  jetzt, welche Meldung es ausblendet (in der Ecke stehen oft mehrere).
- **Halbgeviertstrich statt Geviertstrich** in allen sichtbaren Texten von `MELDUNGEN` (u. a.
  `abschluss.unklar`, `kartenzahlung.unklar`, `kartenzahlung.karte_gebucht_beleg_offen`,
  `connect.*`, `druck.*`) und in den Sätzen der Hobex-Antwortcodes (`transaction-response.ts`,
  auch `fixtures/hobex-hps-codes.json`): „ – “ statt „ — “. Nur das Zeichen ändert sich, kein
  Wortlaut und kein Schlüssel. Wer einen dieser Sätze wörtlich vergleicht, muss nachziehen.
  Grund: einheitliche Typografie am Bildschirm; der Geviertstrich wirkt dort wie ein
  Maschinenzeichen. Die Rechnungstexte (`rechnung/texte.ts`, PDF) bleiben unverändert.
- **`Cancellation` trägt `refundedByPayment`** (Zahlungs-ID auf positive Cent), Zwilling der
  gleichnamigen Backend-Ablage (`functions/gemeinsam/storno-core.js`). Die Lesung
  (`fromReceiptPayload`) behält nur ganzzahlige, nicht negative Werte, verwirft ungültige
  Einträge einzeln statt den ganzen Eintrag zu verwerfen, und lässt das Feld weg, wenn die
  Nutzlast es nicht trägt – bestehende Belege lesen sich unverändert. Auch am `pending`-Eintrag
  vorhanden. Grund: über alle Storno-Einträge darf je Zahlung nie mehr zurückgehen, als bezahlt
  wurde; ohne das Feld ließe sich das am Client nicht nachvollziehen.
- **Weitere Sätze in `MELDUNGEN`**: `getrennt.karte_bereits_zurueckgebucht` (das Terminal meldet
  eine Gutschrift, die hier noch als offene Rückbuchung steht), `abschluss.erledigen_frage` (nur erledigen, was wirklich in der Belegliste steht),
  `kartenzahlung.korb_gesperrt_karte_belastet` und `kartenzahlung.entkoppeln_karte_belastet`.
  Grund: jeder dieser Zustände ist eine schon belastete oder gutgeschriebene Karte ohne
  passenden Beleg – der teuerste Fehler am Tresen ist die doppelte Buchung, und kein Satz davon
  darf zum Wiederholen raten, ohne vorher den Terminal-Beleg zu nennen.
- **Weitere `BESCHRIFTUNGEN`**: `allgemein.abbrechen`, `abschluss.beleg_vorhanden`,
  `abschluss.erledigen`, `getrennt.karte_zurueckbuchen`, `getrennt.trotzdem_neu_koppeln`,
  `getrennt.zahlung_behalten`, `getrennt.klaeren`, `getrennt.wurde_belastet`,
  `getrennt.nicht_belastet`, `getrennt.erneut_zurueckbuchen`, `storno.differenz`. Grund: Knöpfe
  zu den neuen Sätzen oben, in beiden Kassen gleich beschriftet.
- **Storno eines Belegs mit mehreren Zahlungen: Karten gehen von Hand zurück.**
  `storno.karten_gutschreiben` steht nach dem gebuchten Storno über der Liste der Karten zum
  Abhaken (eine oder mehrere, mit oder ohne Anbindung); `storno.ergebnis_unklar_karten` ersetzt
  `storno.ergebnis_unklar`, wenn der gesendete Vorschlag Karten enthielt – erst die Belegliste
  neu laden, erst dann gutschreiben (`STORNO_ZAHLUNG_FEHLER` zeigt weiter auf
  `storno.ergebnis_unklar`, die Wahl trifft die Kasse am Vorschlag). Die Sätze und Knöpfe einer
  Gutschrift am Terminal VOR dem Senden (`storno.gutschrift_laeuft`,
  `storno.gutschrift_fehlgeschlagen`, `storno.gutschrift_unklar`,
  `storno.gutgeschrieben_nicht_gebucht`, `storno.gutschrift_pruefen`,
  `storno.extern_gutschreiben`, `storno.am_terminal_gutgeschrieben`,
  `storno.nicht_gutgeschrieben`) sind wieder entfernt; sie waren nie veröffentlicht. Grund:
  eine Gutschrift vor dem gebuchten Storno lässt Geld zurückgehen, ohne dass ein Storno-Beleg
  sicher entsteht; die automatische Gutschrift kommt als eigener Schritt mit
  Server-Unterstützung.
- **`storno.karten_nicht_abgehakt`**: wird die Liste der Karten nach dem gebuchten Storno
  geschlossen, obwohl nicht jede Karte abgehakt ist, fragt die Kasse einmal nach. Grund: eine
  vergessene Gutschrift fällt sonst erst dem Gast auf, und am Storno-Beleg sieht sie niemand mehr.

## 0.30.0

Mehrere Zahlungen je Beleg. Setzt ein Backend mit `payments` voraus (keck, live seit
2026-09-25); gegen einen älteren Server bleibt alles ohne `payments` wie bisher. Nichts bricht:
ein Beleg ohne Zahlungsliste liest, sendet und druckt sich byte-gleich wie in 0.29.0.

- **`Receipt` und `ReceiptSummary` tragen `payments` (`ReceiptPayment[]`), wenn der Server sie
  liefert**, je Zahlung Zahlart, `amountCents`, bei Bar `tenderedCents`/Rückgeld, bei Karte
  Anbieter und Terminaldaten, bei Stornos `refundOf`, dazu `tipCents` (Trinkgeld je Zahlung).
  Grund: ein Tisch zahlt mit zwei Karten und dem Rest bar, und das Einzelfeld `paymentMethod`
  konnte das nicht abbilden. Altbelege ohne Liste lesen sich unverändert (`payments` fehlt).
- **`KeckPaymentMethod.mixed` („Mehrere Zahlungsarten")**, nur zum Lesen. Der Server setzt ihn als
  `paymentMethod`, wenn die Zahlungen verschiedene Zahlarten haben; wer ihn selbst sendet, wird
  schon im Client abgewiesen. Grund: sonst wäre ein solcher Beleg für einen älteren Leser eine
  unbekannte Zahlart; zum Kassieren gibt es die Zahlungsliste.
- **`payments` bei `sellReceipt`, `createReceipt` und `cancelReceipt`**, mit Form- und
  Konfliktprüfung im Client (`payments` zusammen mit `paymentMethod` oder Kartenfeldern ergibt
  `PAYMENTS_CONFLICT`; `payments: null` gilt als nicht angegeben). Für `sellReceipt` gibt es den
  neuen Typ `SellReceiptWithPaymentsOptions`; `SellReceiptOptions` bleibt ein `interface` und
  bekommt nur das optionale `payments?: undefined`, damit bestehender Code unverändert kompiliert
  und die beiden Wege sich nicht mischen lassen. Beim Storno nennt `refundOf` die Zahlung des
  Originals, auf die zurückgezahlt wird.
- **`PAYMENT_ERROR_CODES` (18 Codes) und `isPaymentErrorCode`**, Zwilling von
  `ZAHLUNGS_FEHLERCODES` im Backend (gleiche Codes, gleiche Reihenfolge). `isPaymentErrorCode`
  erkennt auch die kleingeschriebene `/v3`-Schreibweise, weil `/v3` diese Codes 1:1 klein
  ausliefert. Grund: am Code entscheiden, nie am Text.
- **`CANCELLATION_ERROR_CODES` um vier `STORNO_…`-Codes ergänzt** (`STORNO_PAYMENTS_REQUIRED`,
  `STORNO_REFUND_EXCEEDS_PAYMENT`, `STORNO_REFUND_REFERENCE_REQUIRED`,
  `STORNO_REFUND_REFERENCE_UNKNOWN`) für die Rückzahlung je Zahlung. `isCancellationErrorCode`
  prüft weiter exakt: unter `/v3` heißen die Storno-Codes nach dem Vokabular anders (nicht bloß
  klein), die Namen kommen mit der Umstellung des Pakets auf `/v3`.
- **Beleg-Layout: bei mehr als einer Zahlung eine nummerierte Aufschlüsselung** unter „Gesamt:"
  („Zahlungsarten:", dann „1. Kartenzahlung", „2. Barzahlung" … samt Betrag; der Betrag bricht
  auf 58 mm nie). Darunter eingerückt „davon Trinkgeld", „Gegeben" und „Rückgeld" der jeweiligen
  Zahlung; die Kartenblöcke kommen je Zahlung in Zahlungsreihenfolge, jeweils mit derselben
  Nummer darüber. Grund: auf dem Bon muss nachvollziehbar sein, welcher Betrag wie bezahlt wurde
  und zu welcher Zahlung ein Terminal-Block gehört.
- **Bei genau einer Zahlung bleibt der Beleg wie bisher**, nur „davon Trinkgeld", „Gegeben" und
  „Rückgeld" stehen jetzt eingerückt unter „Zahlungsart:". Ohne Zahlungsliste ändert sich nichts:
  alle bisherigen Vertragsbeispiele (`fixtures/erwartet`) und der Bytestrom-Zwilling sind
  unverändert. Neu sind neun Beispiele `split-*`/`storno-split-*` (Karte+Karte+Bar,
  Tischrunde mit Trinkgeld, Rückgeld, langer Betrag, Voll- und Teilstorno).

## 0.29.0

- **Bricht `./partner` (und nur das): `PARTNER_FEHLER_CODES` ist jetzt durchgehend englisch,
  wie der Rest von `/v3`.** `zugang_nicht_erlaubt` → `access_not_allowed`, `kennung_fehlt` →
  `tax_number_missing`, `vertrag_offen` → `contracts_pending` (Sätze unverändert, nur der
  Schlüssel neu); die `RAT`-Tabelle und `partnerFehlerRat` folgen. Grund: 0.28.0 stellte den
  Partner-Teil auf `/v3` um, liess aber ein paar Codes, die der Server bis dahin noch roh
  durchreichte, unuebersetzt in ihrer `/v1`-Schreibweise stehen (siehe dessen Eintrag "Die
  Fehlercodes bleiben in dieser Stufe wie in `/v1`"): der Server schickt seit dieser Version
  wirklich nur noch englische Codes, und dieses Paket folgt.
- **`PARTNER_FEHLER_CODES` um neun Codes von `reportCustomerContract` ergänzt**: `kind_not_allowed`,
  `mode_not_allowed`, `power_of_attorney_missing`, `not_found`, `no_version`, `not_required`,
  `unknown_version`, `text_changed`, `already_accepted`, mit Handlungssatz. Der Katalog des
  Backends (`partner-core.FEHLER_KATALOG`, Fläche `api`/`beide`) führt sie für die Schnittstelle,
  obwohl dieses Paket `reportCustomerContract` selbst nicht anbietet: derselbe Grund wie bei den
  Portal-Codes: eine halbe Liste ist schlimmer als keine, und ein Code, den nur eine Seite kennt,
  ist für einen Aufrufer nicht von "gibt es nicht" zu unterscheiden.
- **`kein_partnerbetrieb` und `request_not_found` aus `PARTNER_FEHLER_CODES` entfernt.** Beide sind
  admin-only (`partner-endpoints.js`) und stehen gar nicht in `partner-core.FEHLER_KATALOG`; ein
  Partner-Aufruf konnte sie unter keinem Pfad je bekommen. Sie standen seit jeher versehentlich in
  der Liste; ein Aufrufer, der auf sie prüfte, prüfte auf einen Fall, der nie eintritt.
- `module_inactive`s Handlungssatz nennt jetzt `data.module`/`data.detail` statt `data.modul` (die
  Werte selbst, z. B. `cash_register`, waren mit 0.28.0 schon englisch, nur der Text hier hinkte
  nach).
- Neuer Typ `SignatureErrorCode` (`customer_not_found` | `incomplete` | `finanzonline_error`) für
  `SignaturAntrag.error.code` und `CustomerSignature.error.code` (bisher `string | null` ohne
  jeden Hinweis auf die möglichen Werte), nach demselben Muster wie `SignatureHistoryReason`.
- `PartnerFeldFehler.field`s Beispiele sind nicht mehr `address.land`/`tax_details.ustid` (Namen,
  die `/v3` als unbekanntes Feld abweist), sondern echte `/v3`-Pfade: `address.zip`,
  `taxDetails.taxNumber`, `contacts.0.email`.
- Die Tests lesen wieder echte `/v3`-Fehlerantworten: `scripts/partner-v3-antworten.cjs` schickt
  jeden Code aus `fehlerKatalogFuer('api')` jetzt durch denselben Fehlerzweig wie eine echte
  Antwort (`antwortNachAussen` statt der rohen Katalogwerte), und `getCustomerSignatureStatus`
  trägt in der Fixture einen zweiten, fehlgeschlagenen Antrag (`fon_fehler` → `finanzonline_error`)
  als Beleg dafür, dass `request.error.code` denselben Rand durchläuft wie jede Fehlerhülle.

## 0.28.0

- **Bricht `./partner` (und nur das): der Partner-Teil spricht jetzt die englische Partner-API
  `/v3`.** Vorgabe-Adresse ist `PARTNER_BASE_URL` (`https://api.kasseneck.at/v3`), `baseUrl` bleibt
  einstellbar. Grund: das Backend führt die Partner-API ab `/v3` durchgehend englisch (Feldnamen
  und jeder Wert, auf den ein Programm verzweigt), `/v1` ist abgekündigt (Kopfzeilen `Deprecation`
  und `Sunset`). `/v3` weist die deutschen Werte der `/v1` mit `validation` ab statt sie still zu
  übersetzen; ein Client, der weiter `einzel` oder `wien` schickt, bekäme nur noch Fehler.
  Minor-Sprung, weil 0.x: wer `./partner` benutzt, muss umstellen, alles andere nicht.
- Umbenannte Werte (alt → neu): `legalForm` `einzel`/`verein`/`sonstige` →
  `sole_proprietor`/`association`/`other`; `state` `burgenland` … `wien` → `AT-1` … `AT-9`;
  Kontaktrollen `geschaeftsfuehrung`/`buchhaltung`/`technik`/`kasse` →
  `management`/`accounting`/`technical`/`pos`; `avv.mode` `direkt`/`vollmacht`/`unterauftrag` →
  `direct`/`power_of_attorney`/`subprocessor`; Entgelt `entgelt {cents, rhythmus, test}` →
  `fee {cents, interval, test}` mit `monthly`/`yearly`/`once` (neu gelesen an
  `createPartnerCustomer` und `requestCustomerSignature`); Historiengründe
  `karte_eingetragen`/`fon` → `card_entered`/`finanzonline`; Zustellstatus
  `zugestellt`/`offen`/`fehlgeschlagen`/`verworfen` → `delivered`/`pending`/`failed`/`dropped`;
  `deletePartnerWebhook` liefert `{ webhookId, deleted }` statt nur der Kennung; Ereignisse
  `customer.terms_accepted`/`customer.avv_accepted` mit `kind` `terms`/`avv` und den englischen
  Quellen (`setup_link`, `process_link`, `partner_power_of_attorney`, `admin_paper`,
  `paper_upload`), beschrieben durch den neuen Typ `ContractAcceptedEventData`.
- Neue englische Typen `LegalForm`, `AustrianState`, `ContactRole`, `AvvMode`, `FeeInterval`,
  `PartnerFee`, `SignatureHistoryReason`, `WebhookApiVersion`, `WebhookDeliveryStatus`;
  `Rechtsform`, `Bundesland` und `KontaktRolle` bleiben als veraltete Aliase.
- **Webhooks tragen `apiVersion`** (`v1` oder `v3`; fehlt es, ist es ein Bestands-Webhook und damit
  `v1`). Die Sprache der Nutzlast folgt dem Webhook, nicht dem Pfad: ein unter `/v1` angelegter
  schickt weiter deutsch, bis er mit `updatePartnerWebhook(id, { apiVersion: 'v3' })` umgestellt
  wird; zurück gibt es nicht. `lastDelivery` ist jetzt das Objekt `{ at, status, statusCode }`,
  das der Server schon immer schickte (der Typ sagte `number`).
- Dabei berichtigt, was schon unter `/v1` englisch war und hier noch deutsch gelesen wurde (und
  darum leer blieb): `getCustomerSignatureStatus` liest `signature` statt `signatur` und neu
  `signatures[]` und `customerId`; ein Antrag trägt `kind` statt `art`, die Historie `from`/`to`
  statt `von`/`nach`; `requestCustomerSignature` sendet `kind` statt `art`;
  `sendPartnerWebhookTest` liest `event` statt `ereignis`; Zustellungen tragen
  `lastAttemptAt`/`nextAttemptAt`; `BetriebSteuer.uid` heißt `vatId` (ein `uid` wies der Server
  als unbekanntes Feld ab); Kassenschritt `signature` statt `signatur`, Kassenstatus
  `in_progress` statt `laeuft`.
- **`PARTNER_FEHLER_CODES` um `kennung_fehlt` und `vertrag_offen` ergänzt**, beide mit
  Handlungssatz. Grund: der Katalog des Backends (`partner-core.FEHLER_KATALOG`, Fläche `beide`)
  führt sie für die Schnittstelle; `kennung_fehlt` kommt aus `sendPartnerCustomerFonLink`,
  `vertrag_offen` live aus `activateCashregister`. Ein Code, den das Paket nicht kennt, sah für
  einen Aufrufer aus wie „gibt es nicht“.
- **Liste und Einzelsicht eines Betriebs führen `fon`, `avv` und `terms`** in der Form, die der
  Server schickt (`VertragStand`, `KundenFonStand`; die Einzelsicht zusätzlich `verifiedAt` und
  `linkSentTo`). Fehlen sie in der Antwort, bleibt es bei `null`. Der Kommentar an `AvvStand`
  behauptete, Verträge wirkten im Partner-Weg nicht mehr; tatsächlich geht live ohne AVV und
  Nutzungsvertrag keine Kasse live (`vertrag_offen`). Berichtigt, ebenso in `ablauf.ts`.
- `check:erreichbar` prüft die Partner-Aufrufe unter `/v3` (abgelesen aus der Partner-Fassade des
  Baus), alles andere weiter unter `/v1`. Ein `not_found` aus JSON gilt nicht mehr als erreichbar:
  unter `/v3` antwortet der Rand auf einen nicht gerouteten Namen selbst mit JSON.
- **Unverändert:** Belege, Rechnungen, Kasse, Druck, Zahlungen und React sprechen weiter `/v1`
  (`DEFAULT_BASE_URL`), bis es dort eine `/v3` gibt. Die Fehlercodes bleiben in dieser Stufe wie
  in `/v1`, ebenso die Prüfung der Webhook-Signatur. `reportCustomerVertrag` (unter `/v3`
  `reportCustomerContract`) führt dieses Paket nicht und bekommt es auch jetzt nicht.
- Die Tests lesen echte `/v3`-Antworten: `test/fixtures/partner-v3-antworten.json` entsteht aus
  den Sichten des Backends, durch dessen `/v3`-Rand gereicht (`scripts/partner-v3-antworten.cjs`).

## 0.27.3

- **`rechnungSummen` ist als veraltet markiert** (`@deprecated`), das Rechenergebnis bleibt
  unverändert. Grund: seit dem 23.09.2026, 17:05 Uhr stellt der Server jede neue Rechnung über den
  exakten Kern (`rechnungRechnen`) aus; `rechnungSummen` rechnet nach Weg 2 und liegt an
  Halbcent-Grenzen einen Cent je Satz daneben (21,35 € netto zu 10 %: 23,48 € statt 23,49 €). Auf
  den Kern umgestellt wird bewusst nicht: der Server schaltet ihn je Konto über `ganzzahlPflicht`,
  Entwürfe außerhalb des Ausstellens rechnet er teils weiter nach Weg 2, und
  `fixtures/rechnung-summen.json` prüfen Backend und Dart-Zwilling. Der Kopfkommentar behauptete
  noch, die Funktion rechne „genau so wie der Server“; das ist berichtigt, README ebenso.
- **`HpsRefundOptions`, `HpsCancelOptions`, `HpsConnectRefundOptions` und
  `HpsConnectCancelOptions` werden unter `…/payments` exportiert** (nur hinzugefügt). Die Aufrufe
  `refund`/`cancel` gab es dort schon, ihre Optionstypen nicht. Der Kopfkommentar von
  `src/payments/index.ts` sagte noch, Gutschrift und Storno gingen nur über die Flutter-App; das
  gilt seit Connect `/v1/terminal/refund` bzw. `/cancel` nicht mehr.
- § 131b Abs. 1 Z 3 steht in der **BAO**, nicht im UStG: an `INVOICE_PAYMENT_METHODS` und
  `PaymentInput.onSite` berichtigt (Wortlaut gegen das RIS geprüft). Ein Test hält künftig jede
  Zuordnung von § 131 ff. zum UStG in `src/` fest.

## 0.27.2

- **README auf Englisch** und jede Angabe gegen den Code geprüft. Anfragen kommen inzwischen auch
  aus dem Ausland, und auf npm ist Englisch die Erwartung. RKSV-Begriffe bleiben deutsch und
  werden beim ersten Vorkommen erklärt; ein Glossar am Ende nennt dieselben Begriffe wie der
  Dart-Zwilling. Eine kurze deutsche Einstiegsseite liegt als `README.de.md` im Repo.
- Dabei berichtigt: Beispiele, die nicht kompilierten (`business` statt `betrieb`, `automatic`
  statt `automatisch`, Einheit `'Std'`, optionale `logoUrl`), die Option `regelwerk` statt
  `layoutRegeln`, die Druckwege (WebUSB, ePOS, Druckaufträge gehören zum Paket), `refund` und
  `cancel` am HPS-Terminal, sechs statt drei anmeldungsfreie Aufrufe und § 131b **BAO**.
- `package.json`: Beschreibung englisch zuerst, weitere englische Schlagwörter.

## 0.27.1

- Drei Beispiele zum Mikropreis in `fixtures/rechnung-api-beispiele/`: der Sub-Cent-Fall
  (3.500.000 × 0,000004 € = 14,00 € netto), beide Preise gesetzt und kein Preis gesetzt. Sie sind
  zugleich die Prüfvektoren, die Server und Dart-Zwilling gegen ihre eigene Prüfung fahren — ein
  Beispiel, das nur in der Doku steht, veraltet unbemerkt.

## 0.27.0

- **Rechnungs-API: der Einzelpreis einer Position darf in Mikro-Euro stehen** (`unitPriceMicros`,
  10⁻⁶ €). Genau eines von `unitPriceCents` und `unitPriceMicros` — beide Felder sind dafür
  optional, und die neue Genau-eins-Regel am Positions-Objekt wird im JSON Schema zu
  `oneOf: [{required:['unitPriceCents']}, {required:['unitPriceMicros']}]`. Grund: Preise unterhalb
  eines Cents (Verbrauchsabrechnung, Stückpreise im Zehntelcent) mussten bisher schon beim
  Einreichen gerundet werden; der Rundungsfehler steckte danach in jeder Zeile.
  **Bricht die Form:** wer den Typ `IssueInvoiceItem` selbst baut, bekommt `unitPriceCents` jetzt
  als optionales Feld. Anfragen, die es setzen, bleiben unverändert gültig.
- Der Mikropreis deckt denselben Betragsbereich wie die Cent-Angabe (10¹² Mikro-Euro = 10⁸ Cent =
  10.000.000,00 €). Eine eigene Obergrenze wäre eine stille Bereichsänderung, je nachdem welches
  Feld ein Aufrufer benutzt.
- Die Menge reicht bis 10⁹ statt 10⁶, passend zu `quantityMilli` der gespeicherten Form.
- **Noch nicht enthalten:** `rechnungSummen` rechnet weiterhin wie bisher, nicht über den exakten
  Kern. Das gehört zum Stichtag der Umstellung (Schalter `ganzzahlPflicht`): solange der Server
  eine Rechnung nach dem alten Weg ausstellt, darf eine Vorschau im Aufrufer nicht schon exakt
  runden — sie zeigte sonst an Halbcent-Grenzen einen anderen Cent als die Rechnung.

## 0.26.0

- Beleg: Am Ende steht das Kasseneck-Logo als Bild statt der Zeile „erstellt mit Kasseneck".
  Das Raster entsteht beim Bauen in den beiden Druckmaßen (352 × 51 für 80 mm, 234 × 34 für 58 mm);
  zur Laufzeit wird nichts gerastert, damit beide Pakete denselben Bytestrom erzeugen.
- **ESC/POS: der Vorspann setzt den Druckbereich auf die Breite des Blatts** (`GS L 0` +
  `GS W`, acht Bytes hinter `ESC @`). `ESC a 1` mittelt nicht im Blatt, sondern in der
  Fläche des *Geräts*: Ein 58-mm-Blatt auf einem 80-mm-Drucker setzte den Text in die
  linken 384 Punkte, QR, Logo und Marke aber mittig in die 576 — alles Bildhafte stand
  gegenüber dem Text nach rechts gerückt. Am Gerät nachgestellt und behoben. Passen Gerät
  und Blatt zusammen (der Regelfall), ist der gesetzte Wert der Vorgabewert des Druckers
  und das Druckbild bleibt unverändert; die Bestandsschutz-Digests sind allein wegen
  dieser acht Bytes neu gezogen (Gegenprobe byteweise: sonst hat sich nichts verschoben).
  Der ePOS-Weg trägt denselben Bezugsfehler und ist noch offen — die ePOS-Print-Einheit
  des Prüfgeräts war nicht erreichbar, und ungeprüft geht dorthin nichts.
- `MARKE_TEXT` entfällt. Wer die Marke selbst gesetzt hat, nimmt jetzt den Blockart `marke`.
- ESC/POS: `row()` gibt der ersten Spalte am Drucker nur noch links, nie ihre eigentliche
  Ausrichtung — eine zentrierte oder rechtsbündige erste Spalte ließ den Drucker seine
  eigene Ausrichtung sonst auf jede weitere Spalte derselben Zeile anwenden (dieselbe
  Fehlerklasse wie der in 0.24.0/0.25.0 behobene Ausrichtungsfehler, eine Ebene tiefer).
  Die tatsächliche Ausrichtung fließt weiterhin in die von Hand berechnete Position ein.
- ESC/POS: ein `ESC a`, das der Drucker mitten in der Zeile (Spalte ab der zweiten)
  wortlos verwirft, gilt intern nicht mehr als gesetzt — eine spätere, echte Zeile hielt
  sich sonst fälschlich schon für umgestellt und unterließ den Befehl.
- Prüfung: Der Zwillingsabgleich am **Bytestrom** ist jetzt Teil der Test-Suite
  (`test/zwilling-bytestrom.test.ts`) statt eines Skripts von Hand. Vier SHA-256 über den
  fertigen Bon (58/80 mm, mit und ohne Marke) stehen wortgleich im Dart-Paket; wer in
  einem der beiden Pakete am Druckweg dreht, macht dort oder hier rot. Die bisherigen
  gemeinsamen Prüffälle deckten Raster, Zeilen und Blatt ab — alles Stufen vor den Bytes.

## 0.25.0

- ESC/POS: den Sofort-Reset der Ausrichtung direkt nach QR-Code, QR-Rasterbild und
  Logo-Rasterbild entfernt. Er behandelte nur ein Symptom: seit 0.24.0 steht `ESC a`
  ohnehin vor `ESC $`, und eine volle Zeile bekommt gar keinen Positionsbefehl mehr —
  der Ausrichtungsbefehl des naechsten Elements steht damit selbst immer am
  Zeilenanfang und gilt. Der erzeugte Bytestrom ist dadurch wieder deckungsgleich mit
  dem Dart-Zwilling; bisher war dieser Reset der einzige Unterschied zwischen beiden.

## 0.24.0

- ESC/POS: `ESC a` steht vor `ESC $`, eine volle Zeile bekommt keinen Positionsbefehl mehr.
  Der Drucker nimmt die Ausrichtung nur am Zeilenanfang an; bisher blieb nach dem QR-Code die
  Zentrierung stehen und zentrierte jede Zeile darunter ein zweites Mal.

## 0.23.0

### Rechnung: der Rechenkern in ganzen Zahlen

**Anlass:** Vier Umsetzungen (Server, dieses Paket, Dart, Panel) mussten dieselbe
Reihenfolge von Gleitkomma-Schritten nachbauen, damit Grenzfälle gleich runden.
Ein Cent Unterschied im Brutto-Modus hat das am 16.09.2026 sichtbar gemacht.

- **Neu: Unterpfad `@kreiseck/kasseneck-api/rechnung/rechnen`** — rein, ohne
  Transport, auch für den Browser. Darin:
  - `rechnungRechnen(positionen, { priceMode, taxScheme })` rechnet exakt in
    ganzen Zahlen (BigInt) und rundet einmal je USt-Satz. Preise in Millionstel
    Euro, Mengen in Tausendstel, Rabatt und Satz in Hundertstel-Prozent.
  - `positionAusEuro(item)` wandelt eine Euro-Position verlustfrei um oder
    nennt Feld und Grund.
  - `anteiligerPreis`, `satzSchluessel`, `satzText`, `preisText`.
  - `RechenFehler` mit `code` (`amount_too_large`, `kein_ganzzahlwert`,
    `ausserhalb`), Feld und Index.
- **Prüffälle im Paket:** `fixtures/rechnung-rechnen.json` (20 Fälle von
  Hand), `fixtures/rechnung-rechnen-zufall.json` (400 aus einer unabhängigen
  Referenz in Python) und `fixtures/position-aus-euro.json`. Server,
  Dart-Zwilling und Panel werden gegen dieselben Dateien prüfen.
- **Fehlerkatalog um zwei Codes erweitert:** `einvoice_unavailable` (zu dieser
  Rechnung entsteht keine E-Rechnung, Grund im `reason`) und
  `amount_too_large` (Betrag über der Grenze des Ganzzahlkerns) — beide hinten
  angehängt, damit gespeicherte Reihenfolgen gültig bleiben. Der Katalog geht
  dem Server bewusst voraus, damit Fremdsysteme beide Codes behandeln können,
  bevor der Server sie sendet; heute sendet der Server keinen von beiden,
  `amount_too_large` erst ab dessen Umstieg auf den Ganzzahlkern.
- **Unverändert:** `rechnungSummen`, `fixtures/rechnung-summen.json` und Form
  von Anfrage und Antwort der Rechnungs-API — der Fehlerkatalog wächst nur
  additiv (s. o.). Der Kern rundet an Halbcent-Grenzen richtig, `rechnungSummen`
  rechnet weiterhin wie der Server heute; beides wird in 0.24.0
  zusammengeführt. Wer schon vorab genau rechnen will, nimmt `previewInvoice`.

## 0.22.0

### Rechnung: Brutto bleibt Brutto, Hinweise kommen an, Probelauf

**Anlass:** Rückmeldung eines Shops zur Rechnungs-API (16.09.2026).

- **`issueInvoice` gab `notice` nicht weiter.** Der Typ sah die Liste vor, der
  Aufruf übernahm sie nie — eine ig. Lieferung meldete deshalb nie, dass eine
  Zusammenfassende Meldung fällig ist. Behoben.
- **`recordInvoicePayment` liefert `notice` jetzt als Liste** wie
  `issueInvoice` (bisher ein einzelnes Objekt). **Bricht die Form:** wer
  `result.notice.code` las, liest jetzt `result.notice?.[0]?.code`. Ein Server,
  der noch ein Objekt schickt, wird zur Liste gemacht.
- **Neu: `rechnungSummen(items, priceMode, taxScheme?)`** rechnet die Summen so,
  wie der Server sie ausstellt. Im Brutto-Modus ist das Brutto je Satz der
  vereinbarte Preis: Netto = round(B × 100 / (100 + Satz)), USt = B − Netto.
  Der Server rechnete bis dahin Netto und USt getrennt und setzte das Brutto neu
  zusammen — 14,79 € + 15,00 € zu 20 % wurden 29,80 €. Die Prüffälle stehen in
  `fixtures/rechnung-summen.json`; Server und Dart-Zwilling prüfen dagegen.
- **Neu: `previewInvoice(anfrage)`** — Probelauf von `issueInvoice`
  (`dryRun: true` im Vertrag): prüft und rechnet wie das Ausstellen, schreibt
  nichts fest und verbraucht den `idempotencyKey` nicht. Antwort `preview` mit
  Summen, Steuerfall samt Grund, Sprache, Marke, E-Rechnung — dazu die Hinweise.
- **`totals.byRate[]` trägt `grossCents`.** Die Summen sind auch bei
  Gutschriften positiv; das steht jetzt am Typ.
- **Texte:** `pdf.tabelle.einzelBrutto`, `pdf.tabelle.betragBrutto`,
  `pdf.summe.darinUst` — das PDF einer Brutto-Rechnung zeigt Brutto-Spalten,
  deren Zeilen die Summe ergeben. Dazu `pdf.position.rabatt`: ein Zeilenrabatt
  stand bisher nirgends auf dem Blatt, „2 × 24,90 = 44,82" ging für den Leser
  nicht auf.
- **Kennung als Text:** `getInvoice('…')` und `getCustomer('…')` werfen vor dem
  Senden `KasseneckValidationError` (`scope: 'request'`). Bisher wurde der Text
  Zeichen für Zeichen zu Feldern `0`, `1`, … und der Server konnte nur
  „Bitte Eingaben prüfen." antworten.
- **Feldfehler in der Meldung:** `KasseneckApiError.message` hängt bis zu fünf
  Einträge aus `errors[]` an (`[items[0].vatRate: …]`); `serverMessage` und
  `details` bleiben unverändert.

## 0.21.0

### Rechnung: Kataloge für den abgeleiteten Steuerfall

**Anlass:** Der Server leitet den Steuerfall jetzt selbst ab, statt ihn zu
glauben (Kundenland, Kundenart, UID, Ware oder Leistung).

- `taxScheme` ist in `issueInvoice` **optional**; eine Angabe prüft der Server
  gegen die Ableitung (`tax_scheme_mismatch`).
- Neue Fälle `domesticReverseCharge`, `oss` und `outsideScope`; Katalog der elf
  Gründe für den Übergang der Steuerschuld im Inland
  (`REVERSE_CHARGE_REASONS`, mit Fundstelle und Schwelle).
  `oss` steht im Katalog, **kann aber noch nicht ausgestellt werden** —
  die Ländersätze folgen.
- Positionen tragen `kind` (`goods`/`service`), weil ig. Lieferung und Reverse
  Charge sich genau daran unterscheiden.
- `notice` ist an `issueInvoice` eine **Liste**: eine bar bezahlte ig. Lieferung
  trägt zwei Hinweise zugleich.
- Die Rechnungssicht trägt `reverseChargeReason` und `taxCountry`; neuer
  Befreiungstext für den nicht steuerbaren Umsatz (E-Rechnung, BR-O-10).

## 0.20.0

### Rechnung: richtige Steuerhinweise, Barumsatz auch mit Karte

**Anlass:** drei Befunde aus einer Durchsicht an den Primärquellen.

- **Reverse Charge ist keine Steuerbefreiung.** Der Aufdruck hiess
  „Steuerfreie Leistung – Reverse Charge" und behauptete damit eine Befreiung,
  die es nicht gibt: der Umsatz bleibt steuerpflichtig, nur die Steuer schuldet
  der Empfänger. Das Gesetz trennt beides (§ 11 Abs. 1 Z 3 lit. e = Hinweis auf
  eine Befreiung, § 11 Abs. 1a = Hinweis auf die Steuerschuldnerschaft); Art. 226
  Nr. 11a MwSt-RL nennt den Begriff wörtlich. Jetzt:
  „Steuerschuldnerschaft des Leistungsempfängers."
- **Ig. Lieferung** bekommt denselben Kasten wie Reverse Charge, mit **beiden**
  UID-Nummern — Art. 11 Abs. 2 UStG verlangt sie auf der Rechnung. Der
  Textschlüssel `steuer.reverseCharge.uid` heisst darum jetzt `steuer.uidZeile`,
  neu sind `steuer.igLieferung.titel` und `steuer.igLieferung.text`
  (`steuer.igLieferung` entfällt).
- **`onSite` an der Zahlung.** Ein Barumsatz ist nicht nur Bargeld: als
  Barzahlung gilt auch die Karte **vor Ort** (§ 131b Abs. 1 Z 3 UStG), nicht
  aber dieselbe Karte im Internet. Weil `card`/`online` beides sein können,
  sagt es das Fremdsystem jetzt selbst — der Hinweis `cash_receipt_required`
  kommt bei `cash` immer und sonst nur mit `onSite: true`. `transfer` mit
  `onSite` wird abgewiesen.

## 0.19.0

### hobex HPS: TECS-Antwortcodes eingeordnet, Storno nach ausbleibender Host-Antwort

**Anlass:** hobex hat am 16.09.2026 bestätigt, dass das HPS die Codes der
TECS-Plattform durchreicht, und deren Liste geschickt. Zu `9908` (im Betrieb am
11.09.2026 gesehen, bisher unbekannt und damit offen): „ein Timeout wie jeder
andere. Richtigerweise sollte in dem Fall ein Storno nachgeschickt werden.“

- `HPS_CODES` führt jetzt 365 Codes; die TECS-Liste steht in
  `src/payments/hobex-hps/tecs-codes.ts`, eine Zeile je Code.
- `sendReversal` je Code und `needsReversal()`: bei ausbleibender oder
  unbrauchbarer Host-Antwort schickt `pay` genau einmal ein Storno
  (`/v1/terminal/cancel`) nach. Quittiert → `declined` mit
  `'voidedAfterHostFault'`; sonst Klärung wie bisher, ein späteres `9011`
  zählt ebenfalls als storniert. Gutschriften bekommen kein Storno (TECS:
  `9031`).
- `tecsTitle` je Code: der Titel in der TECS-Liste.
- `normalizeHpsCode()`: `0055` und `55` sind derselbe Code; `responseCode`
  kommt normalisiert an (`0000` → `0`), `raw` bleibt unverändert. Familien mit
  Platzhalter (`81xx`) werden gefunden.
- 16 neue Gründe in `HpsCodeReason` und `HPS_REASON_HINTS`, darunter
  `issuerDeclined`, `insufficientFunds`, `cardExpired`, `hostTimeout`,
  `approvedWithCondition`. **Kassen mit eigener Übersetzung brauchen dafür
  Texte.**
- Eine Genehmigung, die nicht `0` ist (`8`, `10`, `11`, `16`, `32`), bleibt
  offen und wird nie zur Ablehnung.
- `9900` ist jetzt `hostUncertain` (`internalError`) statt `noStatement`:
  gemessen kam er nach verarbeiteter Karte, und die Zwei-9027-Regel hätte
  daraus „nichts belastet“ gemacht.
- `fixtures/hobex-hps-codes.json` führt je Code zusätzlich `sendReversal` und
  `tecsTitle`.

## 0.18.0

### Rechnungs-API: bezahlte Rechnung und Zahlungen nachtragen

**Anlass:** Die API wird vor allem von Online-Shops benutzt, die **vor** der
Rechnung kassieren. Bisher entstand immer eine offene Rechnung — mit Giro-QR
und Fälligkeit auf dem Blatt, obwohl das Geld längst da war.

- `issueInvoice` nimmt `payment` (`method`, optional `amountCents`, `paidAt`,
  `reference`). Die Zahlung entsteht in **derselben** Transaktion wie das
  Festschreiben; ohne `amountCents` gilt der volle Bruttobetrag.
- Neuer Aufruf `recordInvoicePayment` für später eintreffende Zahlungen, mit
  **pflichtigem** `idempotencyKey` — ohne ihn bucht ein Wiederholungslauf nach
  einem Zeitlimit eine zweite Zahlung.
- `INVOICE_PAYMENT_METHODS` (`transfer`, `card`, `online`, `cash`);
  `Invoice.paidCents` und `Invoice.openCents`.
- Neue Fehlercodes `not_payable` (storniert oder Gutschrift) und
  `payment_exceeds_invoice` (mit `remainingCents`).
- Neu: **Hinweise** an einer erfolgreichen Antwort (`INVOICE_NOTICE_CODES`,
  `data.notice`). Bisheriger Fall: `cash_receipt_required`. Grund: eine
  Barzahlung ist ein Barumsatz und braucht einen Beleg (§ 132a BAO), bei
  Registrierkassenpflicht über die Registrierkasse — der Bezahlt-Vermerk ist
  Buchhaltung und ersetzt ihn nicht. Die Rechnung selbst ist bei jeder
  Zahlungsart erlaubt (§ 11 UStG), deshalb wird `cash` gebucht und nicht
  abgewiesen.

`reference` wird gespeichert, aber nicht gedruckt: die Rechnung wird sieben
Jahre aufbewahrt und vervielfältigt, und dem Empfänger nützt die Zahlungs-ID
des Shops nichts.

## 0.17.0

### Rechnungs-API: Sprache (de/en) und Marke je Rechnung

**Anlass:** Rechnungen waren fest Deutsch und trugen immer die Standardmarke.
Internationale Kunden bekamen deutsche Rechnungen, und wer mehrere Marken
führt, konnte sie über die API nicht wählen. Eine übersetzte Zweitrechnung mit
eigener Nummer wäre umsatzsteuerlich falsch (UStR Rz 1527) — deshalb eine
Sprache je Rechnung und die andere nur als gekennzeichnete Kopie (Rz 1528).

- `INVOICE_LANGUAGES` (`de`, `en`); Feld `language` am Kunden und an
  `issueInvoice`, `brandId` an `issueInvoice`; `Invoice.language` und
  `Invoice.brand`.
- Neuer Aufruf `listBrands()` → `[{ id, name, isDefault }]`.
- `getInvoicePdf(id, { language })`: in der anderen Sprache eine
  Übersetzungskopie (gleiche Nummer, Vermerk auf jeder Seite, ohne
  eingebettete E-Rechnung).
- Neue Fehlercodes `language_not_allowed` (Behörden nur Deutsch) und
  `brand_not_found` (angegebene Marke gibt es nicht — kein stiller Rückfall).
- **Einheiten als Katalog:** `INVOICE_UNITS` (49 Einheiten) mit UN/ECE-Code in
  `RECHNUNG_EINHEITEN_CODES`; `items[].unit` nimmt nur noch diese Schlüssel.
  Gedruckt wird das Kürzel in der Sprache der Rechnung; freier Text wie `"Std"`
  ist `validation`. Grund: „Stk" stand sonst auch auf englischen Rechnungen.
- Textkatalog `RECHNUNG_TEXTE` / `rechnungText()` und
  `fixtures/rechnung-texte.json`: alle Texte von Rechnung, Gutschrift und
  E-Rechnung in Deutsch und Englisch, Steuerhinweise mit Gesetzesstelle.

## 0.16.0

### Rechnungs-API: Freigabe und Einrichtung vor dem ersten Ausstellen

**Anlass:** Mit 0.15.0 konnte jedes Konto mit aktivem Modul Rechnung sofort
automatisiert Rechnungen mit fortlaufender Nummer ausstellen — auch mit einem
Probezeitraum, ohne Bankverbindung und mit dem ungewollten Standard-Nummernformat,
das sich mit der ersten Rechnung sperrt. Ein Fremdsystem erfuhr erst beim
Festschreiben, dass etwas fehlt.

- Neuer Aufruf `getInvoiceSetupStatus()` → `{ ready, environment, missing }`.
  Er läuft auch ohne Freigabe und vor der Live-Freischaltung, also genau dann,
  wenn man die Antwort braucht.
- `INVOICE_SETUP_REQUIREMENTS`: `module_active`, `api_enabled`, `live_enabled`,
  `business_name`, `address`, `vat_id`, `bank_account`, `number_format`.
- Neue Fehlercodes: `invoice_api_not_enabled` (Kasseneck hat die Rechnungs-API
  für das Konto nicht freigegeben; nur live) und `invoice_setup_incomplete`
  (`details.missing` wie im Status).

## 0.15.0

### Rechnungs-API: Rechnungen statt Belege, per `api_key`

**Anlass:** Fremdsysteme (Shops, Buchhaltungssoftware) konnten Rechnungen nur
über die Endpunkte des Panels anlegen — mit Anmeldung als Mensch, als Entwurf,
ohne geprüfte Eingabe und ohne Schutz vor einer doppelt ausgestellten Rechnung
nach einem Zeitlimit. Eine festgeschriebene Rechnung lässt sich aber nur per
Gutschrift zurücknehmen; ein Doppel ist also teuer.

- Neuer Unterpfad `@kreiseck/kasseneck-api/rechnung` mit `createRechnungApi`:
  Kunden (`createCustomer`, `getCustomer`, `updateCustomer`, `searchCustomers`),
  Rechnungen (`issueInvoice`, `cancelInvoice`, `createCreditNote`, `getInvoice`,
  `listInvoices`) und Dateien (`getInvoicePdf`, `getInvoiceXml`).
- Anmeldung `rechnungKeyAuth`: Kontoschlüssel als Bearer, **ohne**
  Kassen-Token — eine Rechnung entsteht am Konto, nicht an einer Kasse. Ein
  Partner-Schlüssel oder Kassen-Token wird ohne Netzaufruf abgewiesen.
- Der Vertrag steht als Daten in `src/rechnung/vertrag.ts` und wird als
  `fixtures/rechnung-api.schema.json` ausgeliefert (`npm run fixtures:rechnung`),
  dazu Beispielanfragen unter `fixtures/rechnung-api-beispiele/`. Grund: das
  Backend und der Dart-Zwilling prüfen gegen dieselbe Datei — die Feldliste
  kann nicht an drei Stellen auseinanderlaufen.
- `fixtures/oberflaeche.json` führt die elf Aufrufe und einen Abschnitt
  `rechnung` (Fehlercodes, Gutschrift-Gründe, Steuerschemata).
- `getInvoiceXml` liefert das XML als Text im gewohnten Umschlag statt als rohe
  Datei: so bleibt `einvoice_incomplete` ein gewöhnlicher Fehler mit
  `missing[]`, und der Transport braucht keinen dritten Leseweg.

## 0.14.0

### Das Beleg-Blatt: ein Beleg, der überall gleich aussieht

**Anlass:** Derselbe Beleg sah in der App, am Bon, in der Web-Kasse, im Panel
und im PDF verschieden aus. Das Raster war als einzige Wahrheit gedacht, aber
jeder Zeichner setzte Rahmen, Logo und QR selbst: das Panel stellte das Logo
über den Testkassen-Rahmen, das PDF legte es darauf, die App zeigte keins, der
Bon druckte Warnungen invers und doppelt hoch.

- `renderReceiptGrid` gibt Aufdrucke als drei Rasterzeilen aus (`====`, Text,
  `====`). ESC/POS und ePOS drucken sie als normale fette Zeilen — keine doppelte
  Höhe, kein Invertieren mehr. `grid32`/`grid48` der Belege mit Aufdruck ändern
  sich, das Zeilenmodell nicht.
- Bekannter Unterschied, bleibt so: ESC/POS druckt `EUR` statt `€` (die
  Ein-Byte-Codepage des Bondruckers kennt das Zeichen nicht). Bildschirm, PDF
  und ePOS zeigen `€`; die Zeilen sind dadurch am Bon an diesen Stellen anders
  gefüllt, das Raster bleibt gleich breit.
- Neu `belegBlatt(layout, { zeichen, logo, marke, qrGroesse })`: Reihenfolge
  (Aufdrucke oben, Leerzeile, Logo, Leerzeile, Beleg, Marke), Logo-Maß je Stufe
  S/M/L/XL (nie hochgerechnet), QR-Anteil wie am Drucker.
- Ein QR-Inhalt, der in keine QR-Version passt (Korrektur M, mehr als 2331
  Byte), bekommt im Blatt den Anteil 0, statt dass `belegBlatt` wirft. ESC/POS
  und ePOS lassen den QR dann weg und melden es über `qrFehler`; der Beleg steht
  ohne QR. Die Bildschirm-Ansicht ruft `renderQr` weiter mit der Nutzlast, damit
  die Oberfläche den fehlenden QR anzeigen kann (Papierbeleg-Hinweis). **Grund:** Ein Wurf riss jeden Zeichner mit — die Bon-Ansicht der
  Web-Kasse fiel ganz aus, Bon und PDF ebenso. Neu `qrPasstInVersion(nutzlast)`
  (`./printing`); `qrModulAnzahl` wirft weiter.
- Neu `logoRaster` (RGBA → einfarbiges Rasterbild), `escPosRasterBild`,
  `eposBildXml`; `escPosLayoutBytes` und `eposPrintXml` nehmen `logo` und `marke`.
- Neu `BelegBlattView` / `BelegBlattZeilen` (`./react`); `ReceiptLayoutView` ist
  `@deprecated`. `BelegBlattView` zeigt ein Logo ueber 4096x4096px (oder 0)
  ebenso wenig wie ein nicht geladenes -- neu `LOGO_PIXEL_MAX`,
  `logoPixelZulaessig` (`./receipt`). **Grund:** Bildschirm und Bon zeigen
  dasselbe Logo; das Druck-Kit lehnt ein zu grosses Logo beim Rastern fuer
  den Bon schon ab (dieselbe Grenze), der Bildschirm bisher nicht -- ein
  5000x1200px-Logo erschien am Bildschirm und im PDF, aber nie auf dem
  gedruckten Beleg.
- Neu `ReceiptWithCompany.logoStufe` (aus `logo_skala` der Beleg-Antwort,
  Vorgabe `M`): Panel und App kannten die Logo-Stufe des Betriebs bisher nicht.
- `createPrintJob` nimmt `logo` und `marke`: der Netzwerk-Drucker (Connect)
  druckt dasselbe Blatt wie USB, Bluetooth und ePOS direkt. Neu
  `rasterZeilenBase64` (gemeinsam für ePOS-`<image>` und den Druckjob).
- Goldens `erwartet/<name>.blatt32.json`/`.blatt48.json`,
  `erwartet/logo-probe.raster32.txt` (mit Teiltransparenz) und
  `erwartet/logo-probe-hoch.raster32.txt` (höhenbegrenzt) für den Dart-Zwilling.
- `escPosRasterBild` wirft bei einer Bildhöhe über 65535 Punkten (`GS v 0` trägt
  die Höhe in zwei Bytes).

### Achtung: Brüche

- **Aufdrucke im Raster.** `renderReceiptGrid` gibt jeden Aufdruck als drei
  Zeilen `kind:'banner'` aus (`====`, Text, `====`). *Umstellen:* eigene
  Rahmen oder Sonderstile für Aufdrucke entfernen (sie stünden sonst doppelt)
  und nicht annehmen, dass die erste `banner`-Zeile die einzige ist — der Text
  steht in der mittleren.
- **`ReceiptWithCompany.logoStufe` ist Pflicht.** `getReceiptWithCompany` füllt
  es selbst. *Umstellen:* von Hand gebaute Objekte (Tests, Vorschauen) brauchen
  `logoStufe: 'M'`.
- **QR-Vorgabe `auto` deckelt bei 6 Punkten je Modul (vorher 4)** — in npm und
  Dart dasselbe. Am ESC/POS-Bon wird der QR ohne ausdrückliche Wahl größer
  (80 mm: rund 55 % statt 37 % der Breite). *Umstellen:* wer die alte Größe
  will, stellt `qrGroesse: 'klein'`.
- **Nativer ESC/POS-QR mit Fehlerkorrektur M (vorher L)**, wie ePOS, Bildweg
  und Blatt — der Kasten am Bildschirm ist damit genau der gedruckte QR.
  Manche Nutzlasten brauchen eine Version mehr. *Umstellen:* den alten
  Bytestrom liefert `qrCorrection: 'L'` (zusammen mit `qrGroesse: 'klein'`).
- **ePOS-Vorgabe `qrGroesse` ist `auto`** (vorher `mittel`). Derselbe Wert,
  kein Byte anders; nur wer die Vorgabe ausliest oder dokumentiert, merkt es.

## 0.13.2

### Die Paketseite erklaert, wofuer das Paket da ist

**Anlass:** Wer auf npm landet, sah eine Wand aus Technik und nirgends, worum
es geht. Die Seite traegt jetzt das Kasseneck-Logo, einen englischen Einzeiler
fuer Besucher von aussen, und eine Tabelle, welche Pflichten einer
oesterreichischen Registrierkasse wo erledigt werden — mit Verweisen auf die
Wissensseiten und einem ausdruecklichen Hinweis, dass hier kein Rechtsrat steht
und die Verantwortung beim Unternehmer bleibt. Kopf und Fuss nennen Kreiseck
als Absender und verlinken dorthin. Am Code aendert sich nichts.

### Der Vertrag nennt keinen Anmeldedienst mehr beim Namen

**Anlass:** Die Doku sprach an 16 Stellen von einem bestimmten Anbieter,
obwohl das Paket ihn gar nicht kennt: `registerUserAuth` bekommt eine Funktion,
die ein Token liefert — woher es stammt, geht das Paket nichts an. Ein
Implementierungsdetail im Vertrag bindet beide Seiten grundlos aneinander;
jetzt steht dort "ID-Token des Anmeldediensts". Damit verschwindet der Name
auch aus den ausgelieferten Typdeklarationen.

## 0.13.1

### Der 404 beim Abbruch wird benannt, nicht als Abriss gefuehrt

**Anlass:** Am Produktivterminal (TID 3556988, Firmware 2.3.9) antwortet der
Abbruch mit HTTP 404, am Testgeraet nie. Bisher war das im Nachweis nicht von
einem Leitungsabriss zu unterscheiden -- und `steps` ist der Text, der im
Belastungsstreit gelesen wird. Zwilling: kasseneck_api 6.12.1.

- **`NOT_FOUND_HTTP_STATUS`** und **`HpsConnectTerminalError.isNotFound`**
  (wie `isTerminalBusy`: liest bevorzugt `terminalHttpStatus`).
- Der Abbruch schreibt beide Lesarten hin, ohne eine zu behaupten: das
  Terminal kennt entweder den Vorgang nicht oder den Endpunkt nicht. Welche
  zutrifft, ist ungemessen (bei hobex angefragt).
- **Verhalten unveraendert:** weiter klaeren, nie ein Ausgang.

## 0.13.0

### Beleg per E-Mail an den Gast (`sendReceiptEmail`)

**Anlass:** Der Endpunkt ist im Backend live (keck#361), beide Kassen haben den
Weg gebaut — hinter einer Schnittstelle, hinter der nichts stand, weil kein
Paket den Aufruf kannte. Verschickt wird ein **Link auf die öffentliche
Belegseite**, kein PDF im Anhang: die Belegseite führt dasselbe Zeilenmodell
wie Bildschirm und Bon, ein mitgeschicktes PDF wäre dieselbe Sache ein zweites
Mal, nur unveränderlich veraltet. Der Beleg selbst bleibt unberührt (BAO §131 /
RKSV); das Versandprotokoll führt das Backend neben ihm.

- **`sendReceiptEmail({ fullReceiptId, to, sprache? })`** — auch auf der
  Fassade `createKasseneckApi`. Antwort: `{ to, at, via }` — Adresse in der
  protokollierten Form, Zeitpunkt als ISO mit Wiener Zonenoffset, Versandweg
  (`eigen`, `plattform`, `plattform-fallback`; fehlt er, ist `via` `null` und
  nicht etwa ein Fehler — er sagt etwas über den Weg, nichts über den Erfolg).
- **Kein `cashregisterId` in den Optionen.** Die Kasse kommt aus der Anmeldung:
  beim Gerät über die Kopfzeile `cashregister-token`, beim Kassen-Benutzer über
  den Parameter, den `registerUserAuth` ohnehin setzt. Eine dritte Stelle wäre
  nur eine Gelegenheit, eine andere Kasse zu behaupten als die, an der man
  angemeldet ist — und das Backend nimmt den Belegpfad aus der angemeldeten.
- **`RECEIPT_EMAIL_ERROR_CODES`**, Typ `ReceiptEmailErrorCode` und der Wächter
  `isReceiptEmailErrorCode`: `adresse_ungueltig`, `beleg_nicht_gefunden`
  (auch für einen Beleg einer fremden Kasse — das Backend gibt darüber bewusst
  keine Auskunft), `zu_oft` (5 Mails je Beleg in 24 Stunden, 30 je Kasse und
  Stunde) und `versand_fehlgeschlagen`. Die Codes kommen unverändert als
  `KasseneckApiError.code` heraus; das Paket legt keine eigenen an. **Am Code
  entscheiden, nie am deutschen Text.**
- Die Adresse prüft das Paket **nicht** selbst — nur leer/fehlend wird vor dem
  Senden abgewiesen (`fullReceiptId`, `to`; beides getrimmt, weil es von Hand
  ins Feld kommt). Eine zweite, eigene Adressregel könnte strenger sein als die
  des Backends und eine gültige Adresse abweisen, ohne dass es auffällt.
- `sendReceiptEmail` steht in `AUFRUFE` und damit in
  `fixtures/oberflaeche.json` — der Zwilling `kasseneck_api` (Dart) prüft
  dagegen.

## 0.12.0

### Storno mit Kartendaten der Erstattung

**Anlass:** sastre zieht vom alten Storno-Weg (`createCancelReceipt`, ohne
Bezug) auf `cancelReceipt` um. Bei einer Kartenerstattung haengt sastre heute
die Terminaldaten der Gutschrift/Aufhebung an den Stornobeleg -- ueber den
neuen Endpunkt ging das bisher nicht, der Kartenblock fiele vom Storno-Bon.
Backend: keck#371.

- **`cancelReceipt` nimmt `creditCardProvider`, `cardPaymentId` und
  `cardPaymentData` an** -- die Daten der ERSTATTUNG, nie der Originalzahlung.
  Nur bei Rueckzahlweg Karte: ein ausdruecklich anderer `paymentMethod` wird
  schon hier abgewiesen, ohne Angabe entscheidet das Backend an der
  Zahlungsart des Originals. Ein unbekannter Kartenanbieter geht gar nicht erst
  raus.
- Ohne Kartendaten aendert sich nichts.
- `package-lock.json` traegt wieder die Paketversion (stand seit 0.11.0 auf
  0.10.0).

## 0.11.0

### Die QR-Modulgröße wird gerechnet, nicht gesetzt — samt Notausgang und Modell 1

**Anlass:** Am echten Beleg fehlte der QR-Code, die Probe im Drucker-Wizard
druckte ihn. Der native QR-Befehl bekommt eine Modulgröße in Druckpunkten mit
und rechnet nicht nach, ob das Symbol samt Ruhezone auf die Rolle geht. Ein
Beleg-QR mit realer RKSV-Nutzlast hat 57 Module, mit Ruhezone also 65; bei
sechs Punkten je Modul sind das 390 Druckpunkte, und ein 58-mm-Kopf hat 384.
Zu breit heißt bei den meisten Geräten nicht „abgeschnitten", sondern **gar
kein QR**. Der Befund stammt aus dem Flutter-Zwilling `kasseneck_api` (dort
6.9.0), der fest mit sechs Punkten druckte; dieses Paket druckt seit jeher mit
vier und war davon nicht betroffen. Die Regel ist trotzdem dieselbe — sie
deckelt auch eine bewusst gewählte größere Modulgröße gegen den Papierrand ab.

- **Neu `…/printing`: die Rechenregel, rein und ohne Drucker.**
  `qrModulAnzahl(nutzlast)` gibt die Modulanzahl bei Fehlerkorrektur **M**
  (konservativ: der native Befehl druckt mit L, das braucht nie mehr Module);
  `qrGroesseBerechnen({ papierbreitePunkte, moduleAnzahl, groesse })` und
  `qrGroesseFuer({ nutzlast, papierbreitePunkte, groesse })` geben ein
  `QrGroesse` mit `punkte` (`null` = passt nicht), `module`, `breitePunkte`,
  `unterMindestmass` und `passt`. Dazu `QrModulGroesse`, `QR_MODUL_DECKEL`,
  `QR_RUHEZONE_MODULE` (4), `QR_MINDEST_PUNKTE` (4), `QR_AUSNAHME_PUNKTE` (3),
  `QR_HOECHST_PUNKTE` (8) und `QR_DRUCK_PUNKTE` (58 mm = 384, 80 mm = 576 —
  die echte Kopfbreite, nicht die Spaltenbreite 372/558).
- **`escPosQrCode` rechnet, wenn keine feste `size` mitkommt.** `groesse` ist
  ein **Deckel**, keine Vorgabe: gedruckt wird die größte Größe, die noch
  passt, höchstens aber der Deckel. `auto` deckelt beim Bestandswert dieses
  Pakets (4), `klein` 4, `mittel` 6, `gross` 8. **Ohne ausdrückliche Wahl
  ändert sich kein Byte** — nur dort, wo heute gar nichts herauskommt, rechnet
  die Regel herunter. (Im Flutter-Zwilling deckelt `auto` bei 6, weil dort 6
  der Bestandswert ist; die Regel ist dieselbe, der Bestand nicht.)
- **`EscPosDocument.qrFehler` / `.qrAusweich`.** `qrFehler` heißt „Beleg ohne
  QR" — das Symbol passt auch mit der Ausnahmegröße nicht, und ein Befehl, von
  dem man weiß, dass er nichts druckt, täuscht nur einen Ausdruck vor.
  `qrAusweich` heißt „gedruckt, aber nicht auf dem eingestellten Weg" — unter
  der Mindestgröße oder als Bild. Das eine gehört dem Kunden gesagt, das
  andere dem Chef. `escPosReset` räumt beide weg.
- **Neu `…/receipt`: `escPosLayoutErgebnis`** gibt `{ bytes, qrFehler,
  qrAusweich }`; `escPosLayoutBytes` bleibt unverändert und gibt weiter nur
  die Bytes. Neue Optionen `qrGroesse`, `qrModus` (`QrPrintMode`) und
  `qrMatrix`.
- **Der Notausgang.** Passt das Symbol nativ nicht aufs Papier und ist ein
  `qrMatrix` mitgegeben, geht der QR als Rasterbild hinaus (`GS v 0`) statt
  gar nicht — ein Pflichtbeleg ohne QR ist der schlechteste aller Ausgänge.
  Das Raster kommt vom Aufrufer: dieses Paket rechnet keine QR-Codes und
  verarbeitet keine Bilder. Dafür neu `escPosQrRaster`, `qrRasterPunkte` und
  der Typ `QrMatrix`.
- **Modell 1.** `qrCodeBytes(..., { modell1: true })` bzw. `qrModus:
  'nativeModel1'` stellt den Wahlbefehl `GS ( k 04 00 31 41 31 00` voran. Für
  günstige Drucker, die nur diesen älteren Symboltyp beherrschen; belegt ist
  eines, das bei Modell 2 unter dem Code eine „0" ausgibt — das Parameterbyte
  `0x30` des Druckbefehls, das es nicht als Befehl erkennt. Ohne ausdrückliche
  Wahl geht **gar kein** Modellbefehl hinaus, wie bisher.
- **Derselbe Fehler im ePOS-Weg — und dort ist er der akute.** `eposPrintXml`
  setzte `<symbol … width="6">` fest, unabhängig von der Papierbreite: 57
  Module plus Ruhezone sind bei sechs Punkten 390 Druckpunkte, ein 58-mm-Kopf
  hat 384, und der Epson lässt ein zu breites Symbol weg. **Genau daran fehlte
  am echten Beleg der QR.** Jetzt gilt dieselbe Regel — Untergrenze 4,
  Ausnahme 3 mit Meldung, darunter kein `<symbol>`. Der Bestandswert dieses
  Wegs ist 6, deshalb ist die Vorgabe hier der Deckel `mittel`; ohne
  ausdrückliche Wahl ändert sich nur dort etwas, wo heute gar nichts
  herauskommt. Neu `eposPrintXmlErgebnis` (`{ xml, qrFehler, qrAusweich }`) und
  die Optionen `qrGroesse` an `eposPrintXml` und `eposDirectPrint`; `qrBreite`
  bleibt, ist jetzt aber ausdrücklich die **feste** Größe und schaltet die
  Rechnung ab.
- **Bestandsschutz als Golden-Test.** Zwei feste SHA-256 über den gesamten
  Bytestrom eines Belegs (58 und 80 mm) und zwei weitere über das vollständige
  ePOS-XML halten fest, dass sich ohne Wahl kein Byte ändert. Dazu prüft `test/paket-inhalt.test.ts`, dass die Dateiliste des
  Pakets eine Positivliste bleibt und im mitgelieferten `fixtures/` nichts
  Örtliches liegt.

## 0.10.0

### Die Antwortcodeliste von hobex — jeder Code eingeordnet, jeder Ausgang mit Grund

**Anlass:** hobex hat am 11.09.2026 die Antwortcodeliste der HPS-Anwendung
geschickt. Drei der Codes kamen seit dem 28.08.2026 im Betrieb vor (`100004`,
`100005`, `100015`) und waren bis jetzt ungedeutet. Jede Zahlung damit lief in
die Klaerung und endete erst ueber die Zwei-9027-Regel. Zwilling:
`kasseneck_api` 6.10.0 (6.9.0 war inzwischen vergeben), Begruendungen dort in
`doc/kartenzahlung.md`.

- **`HPS_CODES`** fuehrt alle 31 Codes der Liste zusammen mit den gemessenen:
  Code, hobex-Titel, Bedeutung, Wirkung (`effect`), Grund (`reason`) und
  Quelle (`source`). `isConclusive` liest seine Positivliste daraus.
  `HPS_MEASURED_CODES` bleibt als abgekuendigter Name fuer dieselbe Tabelle.
- **Was vor dem Host scheitert, ist eine Ablehnung** (Kartenlesen, EMV-Kernel,
  Eingaben am Geraet, Geraetezustand, fehlerhafte Anfrage) -- `declined`, ohne
  Abbruch und ohne Statusabfrage. Dazu `100029`: das Terminal storniert laut
  hobex selbst.
- **Neu: `effect: 'hostUncertain'`** (`isHostUncertain`) fuer `100006`,
  `100007`, `100023`, `100024`, `100026`, `100027`, `100999`. Der Host war
  beteiligt, das Terminal storniert nicht selbst. Die Zwei-9027-Regel greift
  hier **nicht**; die Klaerung endet nach zwei Abfragen ohne Neues als
  `unresolved`, nur ein `'0'` entscheidet danach noch, und ein Abbruchversuch
  entfaellt. Bei einer Aufhebung entscheidet ein unveraendertes `'0'` auf die
  Originalzahlung dann ebenfalls nichts.
- **`rejectsRequest` / `isConclusiveAsStatus`:** zehn Codes weisen die Anfrage
  selbst ab (`9002`, `100001`, `100008`, `100108`, `100009`, `100010`,
  `100013`, `100018`, `100022`, `100998`). Auf eine Zahlung sind sie deren
  Ablehnung, auf eine Statusabfrage sagen sie nichts ueber den gesuchten
  Vorgang (gemessen fuer `100108`). Die Klaerung liest den Status deshalb
  ueber `isConclusiveAsStatus` -- sonst haette ein gesperrtes Terminal eine
  verlorene Zahlung als "nicht belastet" ausgewiesen.
- **`HpsPaymentResult.reason`** traegt fuer jeden Ausgang den Grund, den Satz
  fuer den Bediener gibt `HPS_REASON_HINTS`. Gesetzt, wo entschieden wurde:
  bestaetigter Abbruch `aborted`, HTTP 409 `terminalBusy`, eine ueber die
  Zwei-9027-Regel geklaerte Zahlung mit dem Grund ihres eigenen Codes.
  `isHostUncertainResult` sagt einer spaeteren Nachfrage, dass ein `9027` dort
  nicht "nicht belastet" heisst.
- `hpsCodeInfo`, `hpsCodeReason` und die Namen aller neuen Codes
  (`CARD_READ_FAILED_CODE` usw.) sind exportiert.
- Der Nachweis nennt bei einer Ablehnung den hobex-Titel mit
  (`Terminal: abgelehnt (100015 "Card declined")`).
- `fixtures/hobex-hps-codes.json` fuehrt je Code zusaetzlich `title`,
  `effect`, `reason`, `source` und die Saetze je Grund (`gruende`).

## 0.9.4

### `qrModus` faengt bei `auto` an — sonst stellte die Vorgabe den Altbestand um

**Anlass:** 0.9.3 gab `qrModus` die harte Vorgabe `raster`. Die Browser-Kasse
druckt den Signatur-QR aber seit jeher ueber den nativen ESC/POS-Befehl; jedes
Geraet, das nie durch den Drucker-Wizard laeuft, haette damit ploetzlich ein
Rasterbild gedruckt — ueber BLE mehrere Sekunden je Bon, und niemand haette
etwas umgestellt.

- **`QR_MODUS` fuehrt jetzt `auto` als ersten Wert**, und
  `KASSE_GERAET_STANDARD.qrModus` steht darauf. `auto` heisst *unbestimmt*: an
  diesem Geraet hat noch niemand am Papier entschieden, jede Kasse bleibt bei
  ihrer bisherigen Praxis (Browser-Kasse ESC/POS, App Rasterbild). Nur ein
  ausdruecklich gesetzter Wert aendert etwas.
- Wer `KasseQrModus` erschoepfend auswertet, bekommt einen dritten Fall.

## 0.9.3

### `qrModus` am Geraet: mit welchem Befehl der Signatur-QR auf den Bon kommt

**Anlass:** Der Drucker-Wizard laesst zwei Probedrucke machen — einen QR als
Rasterbild, einen ueber den nativen ESC/POS-Befehl — und fragt, welcher lesbar
war. Diese Antwort musste bisher nirgends hin: die Kassen druckten fest im
Rastermodus. An Geraeten, die GS v 0 nicht koennen, kam damit ein Bon ohne
lesbaren QR heraus, und das ist nach § 132a BAO keine Belegerteilung — der
Ausfall faellt am Tresen niemandem auf.

- `QR_MODUS` (`raster` | `escpos`) als Laufzeitliste und Typ `KasseQrModus`.
- `KasseSettingsGeraet.qrModus`, Vorgabe `raster` — der bisherige Weg bleibt
  damit fuer jedes bestehende Geraet unveraendert.
- **Am Geraet und nicht am Betrieb:** welchen Befehl ein Thermodrucker
  versteht, entscheidet das Modell an dieser einen Kasse.

## 0.9.2

### Sechzehn Saetze: einen Beleg weitergeben, und der Drucker-Wizard

**Anlass:** Ein alter Beleg soll sich weitergeben lassen — Link kopieren,
teilen, per E-Mail senden — und der Drucker richtet sich kuenftig ueber einen
Wizard ein, der erst testet und bestaetigen laesst und dann speichert. Beides
entsteht **gleichzeitig** in der Browser-Kasse und in der Kassen-App. Ohne
diese Schluessel haetten beide Seiten dieselben sieben Lagen unabhaengig
formuliert, und der Kassier haette zwei verschiedene Woerter fuer dieselbe
Sache gelesen — genau das, wogegen es diesen Katalog gibt.

- **Beleg weitergeben:** `beleg.link_kopiert`, `beleg.teilen_text`
  (`betrieb`, `nummer`, `betrag`, `link`), `beleg.nicht_teilbar`,
  `beleg.test_hinweis_teilen`.
- **Per E-Mail senden:** `beleg.mail_gesendet` (`an`) und die vier Ausgaenge
  `beleg.mail_adresse_ungueltig`, `beleg.mail_zu_oft`,
  `beleg.mail_fehlgeschlagen`, `beleg.mail_nicht_gefunden`.
- **Drucker-Wizard** (beide Kassen, deshalb ohne `nur`):
  `druck.wizard_verbinden` (`name`), `druck.wizard_testdruck_frage`,
  `druck.wizard_qr_frage`, `druck.wizard_qr_keiner_hinweis`,
  `druck.wizard_nichts_gekommen`, `druck.wizard_gespeichert` (`name`),
  `druck.wizard_abgebrochen`.

**Neu: `BELEG_MAIL_FEHLER` und `belegMailFehler(code)`** — die Zuordnung vom
`code` des Backends (`adresse_ungueltig`, `zu_oft`, `versand_fehlgeschlagen`,
`beleg_nicht_gefunden`) auf den Satz. Grund: die vier Ausgaenge verlangen vom
Kassier vier verschiedene Handlungen, und beide Kassen sollen am **Code**
entscheiden statt an einer Formulierung, die sich im Backend jederzeit aendern
darf. Ein unbekannter Code faellt auf `beleg.mail_fehlgeschlagen` zurueck — ein
leerer Schirm waere schlimmer als ein zu allgemeiner Satz. Die Zuordnung steht
als `belegMailFehler` mit in `fixtures/kasse-texte.json`, weil die App den
Katalog aus dem Tarball liest und das Web die Quelle direkt importiert.

Bewusst ein Objekt und **keine** Liste in Grossschrift: der
Oberflaechen-Vertrag liest jede exportierte Liste als Enum der
Kasseneinstellungen ein, und der Dart-Zwilling schickt deren Werte durch
`KasseSettings.aus`. Fehlercodes haetten dort nichts verloren.

**Abweichung von der Vorlage, bewusst:** `beleg.mail_nicht_gefunden` sagt
„Dieser Beleg wurde nicht gefunden — er konnte nicht gesendet werden." und
nicht denselben Satz wie das schon vorhandene `beleg.nicht_gefunden`. Dort
scheitert das Oeffnen, hier das Senden; der Kassier steht vor einem Adressfeld
und muss lesen, dass nichts hinausgegangen ist. Ein Satz zweimal im Katalog
faellt ohnehin schon seit 0.9.1 im Test auf.

**Neue abgeleitete Pruefungen:** kein Satz zum Weitergeben eines Belegs ist an
eine Seite gebunden; der Teilen-Text traegt den Link, und zwar am Schluss;
jeder platzhalterlose `beleg.mail_`-Satz haengt an genau einem Backend-Code (und
kein Code an zweien); der einzige `beleg.mail_`-Satz mit Platzhalter ist der
ueber das Gelingen; jeder Satz des Wizards gilt auf beiden Seiten.

`FEHLERREGELN` bleibt unveraendert: die Codes sind die Verfeinerung **eines**
Aufrufs (`sendReceiptEmail`), keine neue Art, einen Transportfehler
einzuordnen.

## 0.9.1

### Elf Saetze fuer die vier Ausgaenge einer Kartenzahlung und das Terminal-Protokoll

**Anlass:** Die Kassen-App bekommt GP Tom mit denselben vier Ausgaengen, die
die Browser-Kasse schon kennt — geglueckt, abgebrochen, gescheitert, unklar —
und dazu ein Terminal-Protokoll. Beide Kassen duerfen nur Katalogsaetze zeigen;
ohne diese Schluessel haette die App eigene Formulierungen erfunden, und der
Kassier haette am Tresen zwei verschiedene Woerter fuer dieselbe Lage gelesen.

**Grund fuer die Auswahl:** Der teuerste Fehler an der Kasse ist die zweite
Belastung derselben Karte. Deshalb tragen die neuen Saetze zu den unsicheren
Ausgaengen alles, was der Kassier braucht, um NICHT zu wiederholen: Betrag,
Kennung und den Hinweis auf den Terminal-Beleg.

- **GP Tom** (nur App, wie die uebrigen `gptom.`-Saetze): `gptom.abgelehnt` und
  `gptom.abgelehnt_mit_code` (das Terminal hat entschieden — sicher nichts
  gebucht), `gptom.nicht_geoeffnet` (die App liess sich nicht starten),
  `gptom.zeit_abgelaufen` / `gptom.zeit_abgelaufen_mit_kennung` (Frist abgelaufen
  ist **kein** Abbruch: die Karte kann belastet sein).
- **Karte gebucht, Beleg fehlt:** `kartenzahlung.karte_gebucht_beleg_offen` und
  `kartenzahlung.karte_gebucht_korb_geaendert`, beide mit `betrag` und `kennung`.
  Der zweite nennt die Entscheidung, die er verlangt: Beleg erstellen oder am
  Terminal stornieren und hier verwerfen.
- **Warteschirm:** `kartenzahlung.wartet_auf_terminal`.
- **Terminal-Protokoll:** `protokoll.leer`, `protokoll.kopiert` — ohne `nur`,
  weil an dem Satz nichts plattformgebunden ist.

**Neue abgeleitete Pruefungen** statt einer gepflegten Liste: kein Satz steht
zweimal im Katalog; jeder `gptom.`-Satz gilt nur in der App; jede Fassung
`…_mit_kennung` ist ihre Grundfassung plus dem Anker und teilt deren `nur`;
jeder unklare Ausgang warnt vor dem zweiten Kassieren.

`FEHLERREGELN` bleibt unveraendert — die neuen Saetze sind Ausgaenge einer
Kartenzahlung, keine neue Art, einen Transportfehler einzuordnen.

## 0.9.0

### Alle Kartenzahlungsbloecke im Belegmodell — nicht nur Hobex

**Anlass:** Am Bon aus der Flutter-App standen bei einer Stripe-Zahlung Marke,
letzte vier Ziffern, 3-D Secure, Betrag, Zahlzeitpunkt und Referenz. Dasselbe
Blatt als PDF geoeffnet sagte nur „Zahlungsart: Kartenzahlung". Betroffen waren
vier der sieben Anbieter: GP Tom, SumUp, myPOS und Stripe.

**Ursache:** Bis 0.8.0 trug dieses Modell nur den Hobex-Block, begruendet damit,
die uebrigen Anbieter druckten „in ihren eigenen Apps". Das Argument gilt fuer
die Frage, wer das TERMINAL bedient — nicht dafuer, was auf dem BELEGDOKUMENT
steht. Aus der einen Regel wurde beim Bau des Zeilenmodells die andere. Im
Backend hatte die vorherige PDF-Erzeugung (`generateReceiptPdf`) alle sieben
Anbieter; mit der Umstellung auf dieses Modell fielen vier still weg.

- Neu: `gpTomBlock`, `sumupBlock`, `myposBlock`, `stripeBlock` — Zeile fuer
  Zeile portiert aus `print_paper.dart` des Dart-Zwillings, inklusive der
  Eigenheiten: GP Tom schreibt `transactionType` im Plugin-`toMap` mit
  Tippfehler (`transacitonType`), myPOS liefert den Zeitpunkt als
  `YYMMDDhhmmss` ohne Trenner, Stripe kennt neben Karte auch EPS.
- `stripeReceiptLines` wird exportiert, wie im Dart-Paket: Druck und Anzeige
  sollen dieselbe Quelle haben, nicht zwei.
- Ein myPOS-Zeitpunkt, der nicht wie `YYMMDDhhmmss` aussieht, wird
  **unveraendert** durchgereicht statt zerschnitten — eine halb geratene
  Uhrzeit auf einem Beleg ist schlimmer als ein roher Wert.
- Ein unbekannter Anbieter ergibt weiterhin keinen Block, still und ohne
  Fehler: ein Beleg muss sich immer zeigen lassen.

### Neun Golden-Belege fuer Kartenzahlungen

**Anlass:** Von den 22 Golden-Belegen trug **keiner** eine Kartenzahlung.
Deshalb konnte der Verlust der vier Bloecke passieren, ohne dass irgendetwas
rot wurde.

- Neu: `karte-hobex-hps`, `karte-hobex-cloud`, `karte-gptom`, `karte-gptom-ios`,
  `karte-sumup`, `karte-mypos`, `karte-stripe`, `karte-stripe-eps`,
  `karte-eigener`. Die Paare decken beide Zweige ab, wo es welche gibt
  (Unterschriftsfeld ja/nein, Karte gegen EPS, Tippfehler-Schluessel).
- Neu: eine Pruefung, die die Anbieterliste **aus dem Enum** nimmt statt aus
  einer Handliste — wer einen Anbieter aufnimmt, wird rot, bis ein Golden-Beleg
  dazuliegt. Sie fand beim ersten Lauf sofort zwei weitere Luecken
  (`gpTomIos`, `hobexCloudApi`).
- Neu: eine zweite Pruefung, dass ein Beleg MIT Terminaldaten auch wirklich
  einen Block traegt. Ein Golden-Beleg allein beweist nur, dass die Datei da
  ist.

## 0.7.2

### `55` („PIN falsch") ist eine gemessene Host-Ablehnung → `declined`

**Anlass:** Vorfall vom 02.09.2026 am Produktivterminal 3556988 (HPS 1.11.4,
Firmware 2.3.9), vom Dart-Zwilling `kasseneck_api` 6.4.0 übernommen — die
erste echte Host-Ablehnung, die je beobachtet wurde. Die Zahlung antwortete
direkt mit `55`, die Statusabfrage danach elfmal in Folge ebenfalls. Als
Wissenslücke kostete der Code 90 s Klärung ins Budget, `unresolved`, einen
stehenden Merker und eine Rückfrage an den Bediener — für eine falsch
getippte PIN.

- Neu: `WRONG_PIN_CODE`, in `HPS_MEASURED_CODES` als schlüssig geführt.
- Bewusst **keine** Familienregel für zweistellige Host-Codes: ISO 8583 führt
  dort auch Genehmigungen (`08`, `10`, `11`, `85`). Die Zwei-`9027`-Regel
  greift bei Host-Codes nicht (der Status antwortet mit dem Code selbst);
  ungemessene Host-Codes enden weiterhin bei `unresolved`.
- `fixtures/hobex-hps-codes.json` neu erzeugt; die Vertragsdatei nennt jetzt
  unter `ergaenztAn`, welcher Code von welchem Gerät stammt.

### Neu: `HpsPaymentResult.lastResponse` und Terminal-Klartext im Nachweis

Am 02.09.2026 sah der Bediener bei einer Antwort `55` „PIN falsch" nur
„Ausgang unklar", musste raten und buchte die abgelehnte Zahlung als bezahlt;
75 EUR Umsatz waren weg. Der Klartext hätte die Entscheidung getragen.

- `lastResponse`: die letzte Terminal-Antwort bei `unresolved`, auch wenn sie
  nichts entschied — Material für Anzeige und Katalog, nie ein Beleg.
  `response` bleibt bei `unresolved` weiterhin ungesetzt.
- Der Nachweis nennt bei einem unbekannten Code den Klartext des Terminals:
  `Terminal nennt einen unbekannten Code (55) "PIN falsch"`.

## 0.7.0

### Neu: Unterpfad `./partner` — die Partner-API

Alles, was ein Partner-Softwarehaus über die Kasseneck-Schnittstelle tut, in
einem eigenen Unterpfad. Er liegt bewusst **nicht** in der Wurzel: der
Partner-Schlüssel gehört auf einen Server (er kann Betriebe anlegen und deren
Geheimnisse holen), und die Kassen-Seite des Pakets soll ihn nicht in ein
Browser-Bündel ziehen.

Neue öffentliche Symbole:

- **Anmeldung und Fassade** — `partnerKeyAuth`, `partnerKeyEnv`,
  `createPartnerApi`, `PartnerApi`, `PartnerApiOptions`, `PartnerKeyAuthOptions`.
- **Betriebe** — `createPartnerCustomer`, `listPartnerCustomers`,
  `getPartnerCustomer`, `sendPartnerCustomerFonLink`, `getPartnerInfo`.
- **Signatur und Kassen** — `requestCustomerSignature`,
  `getCustomerSignatureStatus`, `createCustomerCashregister`,
  `activateCashregister`, `listCustomerCashregisters`, `getCustomerCredentials`.
- **Webhooks** — `createPartnerWebhook`, `listPartnerWebhooks`,
  `updatePartnerWebhook`, `deletePartnerWebhook`, `sendPartnerWebhookTest`,
  `listPartnerWebhookDeliveries`, `parseWebhookEvent`,
  `verifyWebhookSignature`, `parseSignatureHeader`, `PARTNER_WEBHOOK_EVENTS`,
  `istPartnerWebhookEvent`, `WEBHOOK_UMSCHLAG_FELDER` und die Konstanten
  `WEBHOOK_SIGNATURE_HEADER`,
  `WEBHOOK_EVENT_HEADER`, `WEBHOOK_DELIVERY_HEADER`, `WEBHOOK_TOLERANCE_SEC`,
  `WEBHOOK_RETRY_PLAN_SEC`, `WEBHOOK_MAX_ATTEMPTS`, `WEBHOOK_TIMEOUT_MS`,
  `WEBHOOK_LIMIT`.
- **Ablauf und Fehler** — `PARTNER_ABLAUF`, `naechsterSchritt`,
  `PARTNER_FEHLER_CODES`, `PARTNER_PORTAL_FEHLER_CODES`,
  `istPartnerFehlerCode`, `istPartnerPortalFehlerCode`, `istPartnerFehler`,
  `partnerFehlerCode`, `partnerFehlerRat`, `partnerFeldFehler`,
  `partnerWartezeitSek`, `SCOPE_CREDENTIALS`.
- **Betriebsdaten** — `BETRIEB_FELDER`, `unbekannteBetriebsfelder`,
  `PARTNER_ENVS`.
- **Geheimnisse** — `KasseneckSecret`, `SECRET_MASKE`.
- Dazu die Typen der Nutzlasten (`Betrieb`, `Kunde`, `Kasse`, `SignaturAntrag`,
  `CustomerCredentials`, …).

Warum die einzelnen Entscheidungen so gefallen sind:

- **`KasseneckSecret` statt `string` für die Zugangsdaten eines Betriebs.**
  `getCustomerCredentials` liefert den `api_key` des Betriebs und die Token
  seiner Kassen; wer sie hat, kann in seinem Namen Belege signieren, und ein
  Beleg ist nach RKSV nicht zurücknehmbar. Ein `string` in einem Antwortobjekt
  landet aber in `console.log`, in `JSON.stringify` und im Rumpf eines
  Fehlerberichts. Der Klartext liegt deshalb in einer `WeakMap` neben der
  Instanz — am Objekt hängt kein Feld, das ihn trägt — und `toString`,
  `toJSON`, `Symbol.toPrimitive` sowie der Node-Inspektor zeigen eine Maske.
  Heraus kommt man nur über `.reveal()`; genau diese Stellen findet eine Suche.
- **Die Signaturprüfung liegt fertig im Paket, nicht als Beispiel in der Doku.**
  Sie ist der Teil, den Integratoren am häufigsten falsch bauen, und ein Fehler
  fällt dort nie auf: eine zu lasche Prüfung lässt jeden durch und meldet nichts.
  Umgesetzt mit WebCrypto statt `node:crypto`, damit das Paket weiterhin ohne
  Laufzeitabhängigkeit auskommt — deshalb ist sie asynchron.
- **`env` bei `createPartnerCustomer`.** Ohne Angabe entscheidet der Schlüssel.
  Ein **Live**-Schlüssel darf `env:"test"` verlangen — das ist der vorgesehene
  Weg, die ganze Kette zu proben, ohne sich einen zweiten Schlüssel zu holen.
  Umgekehrt nie: ein Test-Schlüssel mit `env:"live"` bekommt `live_not_allowed`,
  und es entsteht nichts. Der Client prüft das **nicht** selbst vor: der Server
  ist die eine Wahrheit, und ein zweiter Torwächter im Paket wäre der, der
  irgendwann veraltet.
- **Verträge wirken im Partner-Weg nicht mehr** (Backend-Stand 2026-08-31).
  Keine Antwort führt `avv`, `naechsteSchritte` kennt keinen AVV-Schritt, und
  bei der Inbetriebnahme gibt es kein `vertrag_offen` mehr. Weggefallen sind
  deshalb `reportCustomerVertrag`, `vertragOffenRat`, `vertragOffenRatFuer`,
  `AVV_MODI`, `AVV_STATUS`, `avvErfuellt`, `avvSperrt`, `avvStatusText`,
  `istAvvModus`, die Option `avvModus` und der Ablaufschritt `avv`. Der Typ
  `AvvStand` **bleibt** und wird weiterhin gelesen, wenn eine Antwort ihn doch
  führt — vorausgesetzt wird er nirgends. `customer.avv_accepted` steht nicht
  mehr in `PARTNER_WEBHOOK_EVENTS`: es ist ein internes Ereignis, das ein
  Partner weder abonnieren noch proben kann, und ein Name in dieser Liste, den
  niemand bestellen kann, ist ein Versprechen ohne Deckung.
- **Der Fehlerkatalog ist vollständig** — 28 Codes der Schnittstelle
  (`PARTNER_FEHLER_CODES`) und 12 des Partner-Portals
  (`PARTNER_PORTAL_FEHLER_CODES`), jeder mit Handlungssatz. Quelle ist
  `docs/api/fehlercodes.json` im Backend. Ein Code, den nur eine Seite kennt,
  ist für einen Aufrufer nicht von „gibt es nicht" zu unterscheiden; eine halbe
  Liste ist deshalb schlimmer als keine.
- **`test: true` im Webhook-Umschlag.** `sendPartnerWebhookTest` nimmt jetzt ein
  `event` und löst damit **jedes abonnierte Ereignis** mit glaubwürdiger
  Nutzlast aus — eine Leitungsprobe beweist nichts über die Behandlung des
  Ernstfalls. Damit eine Probe nicht für echt gehalten wird, trägt sie
  `test: true` im Umschlag; `PartnerWebhookEvent.test` führt das Feld und ist
  bei echten Ereignissen `false`. Die Zeile `if (ereignis.test) return;` gehört
  an den Anfang jedes Handlers — ohne sie schreibt jemand seinem Kunden, die
  Kasse sei fertig.
- **Betriebsdaten werden streng geprüft.** Das Backend weist ein unbekanntes
  Feld ab, statt es stillschweigend zu verwerfen, und nennt den vollen Pfad
  (`address.land`, `contacts.0.rolle`). Der Typ `Betrieb` führt deshalb genau
  die Liste aus `partner-core.BETRIEB_FELDER`, und `unbekannteBetriebsfelder`
  beantwortet dieselbe Frage zur Laufzeit — für Daten aus Datenbank oder
  Formular, die nie durch die Typprüfung gelaufen sind. Abgewiesen wird hier
  nichts: die Wahrheit bleibt der Server, sonst blockierte ein alter Client ein
  neues Feld.
- **`createCustomerCashregister` ohne `name`, mit `signaturId`.** Kassennamen
  vergibt Kasseneck (sie sind gleich der `cashregisterId`); ein gesendetes
  `name` wäre ein `validation`-Fehler. Dafür bezieht sich **jede** Kasse auf
  eine Signatur: ohne eine einzige `signature_missing`, bei mehreren
  `signature_ambiguous` ohne `signaturId`. `requestCustomerSignature` nimmt
  `weitere`, um eine zusätzliche Signatur zu beantragen (höchstens zehn,
  `signature_limit`).
- **`getPartnerInfo().partner.darfZugangEinrichten`** und `zugang.einladen` mit
  Vorgabe **false**: ein Zugang zum Kundenpanel legt einen Login auf eine fremde
  Adresse an und schickt eine Mail dorthin. Fehlt das Feld, gilt NEIN — eine
  Berechtigung, die nicht ausdrücklich dasteht, hat man nicht.

### Geändert: `KasseneckApiError` trägt `code` und `details`

Bisher blieb vom `data` einer Fehlerantwort nichts übrig. Die Partner-API legt
ihre Entscheidung aber nicht in den Text, sondern in `data.code`
(`live_not_allowed`, `signature_not_ready`, `activation_failed` samt
`data.schritt`); ohne diese Felder müsste ein Aufrufer die deutsche `message`
nach Zeichenketten durchsuchen — die Art Kopplung, die beim nächsten
Formulierungsschliff still bricht.

Die Nutzlast wird dabei **gesiebt** (`fehlerDetails`) und nicht durchgereicht:
höchstens vier Ebenen tief, 50 Einträge je Ebene, Zeichenketten bis 300 Zeichen,
nur bezeichner-förmige Schlüssel — und kein Wert, der mit einem der gesendeten
Geheimnisse überlappt. Damit gilt dieselbe Zusage wie für `causeDigest`.

Additiv: der dritte Konstruktorparameter hat einen Vorgabewert, bestehende
Aufrufer und `catch`-Zweige bleiben unverändert.

### Vertrag

`AUFRUFE` und damit `fixtures/oberflaeche.json` führen 18 Aufrufe mehr (die
Partner-Endpunkte). Der Flutter-Zwilling `kasseneck_api` und die
Hosting-Weiterleitungen in `kasseneck-web` lesen diese Liste — beide müssen
nachziehen, sonst laufen die Aufrufe in Produktion auf die HTML-Seite statt auf
die Function.

**Neuer Abschnitt `partner` in der Vertragsdatei.** Der Partner-Teil wäre sonst
als reine Namensliste über den Vertrag gegangen: die Aufrufe hätte er geführt,
die Fehlercodes, die Webhook-Ereignisse, die Betriebsfelder, die Umgebungen,
die Felder des Webhook-Umschlags und den Wiederholungsplan nicht — und genau
die pflegt der Zwilling von Hand nach. Ein Fehlercode, den nur eine Seite kennt,
hätte auf der anderen keinen Handlungssatz und wäre für einen Aufrufer nicht von
„gibt es nicht" zu unterscheiden. `scripts/oberflaeche.mjs` liest den
Partner-Namensraum genauso ab wie den Kassen-Namensraum; eine neu angelegte
Liste landet damit von selbst im Vertrag statt still zu fehlen.

**Und die Gegenrichtung: `test/fixtures/dart-partner.json`.** Der Vertrag in
`fixtures/` wird drüben geprüft — dieses Repo sähe eine Lücke erst im nächsten
Zwillingslauf im anderen Repo, an einem anderen Tag. Der eingecheckte Abzug der
Dart-Seite (dasselbe Muster wie `dart-enums.json`, samt `_quelle`) macht
`npm test` hier rot, sobald ein Fehlercode, ein Ereignis, ein Betriebsfeld, eine
Umgebung oder die Marke `test` nur in einer der beiden Sprachen ankommt.
