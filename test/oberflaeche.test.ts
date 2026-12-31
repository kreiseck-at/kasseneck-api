import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_CALLS, POS_CALLS, PUBLIC_CALLS, UNKNOWN_OUTCOME_CALLS, isPosCall, isPosOnlyCall } from '../src/client/aufrufe.js';
import { DEFAULT_BASE_URL, POS_BASE_URL } from '../src/client/transport.js';
import * as kasse from '../src/pos/index.js';
import { POS_SHORTCUT_ACTIONS, POS_BUSINESS_DEFAULTS, POS_DEVICE_DEFAULTS } from '../src/pos/index.js';
import { REGISTER_ERROR_CODES, REGISTER_PERMS } from '../src/register/index.js';
import * as partner from '../src/partner/index.js';
import * as rechnung from '../src/invoice/index.js';
import * as lager from '../src/inventory/index.js';

const vertrag = JSON.parse(
  readFileSync(new URL('../../fixtures/surface.json', import.meta.url), 'utf8'),
);

const veraltet = 'fixtures/surface.json ist veraltet — `npm run fixtures:oberflaeche` ausfuehren';

/*
 * Dieselbe Ableitung wie im Erzeuger: jede exportierte Konstante in
 * GROSSSCHRIFT, deren Wert eine Liste aus Text oder Zahlen ist, gehoert in den
 * Vertrag. So faellt ein neu angelegtes Enum schon in `npm test` auf und nicht
 * erst im Waechter der CI.
 */
const schluessel = (name: string) => name.toLowerCase().replace(/_(.)/g, (_, z: string) => z.toUpperCase());
const namensraum = kasse as unknown as Record<string, unknown>;
// `enums` = Wertemengen der Einstellungen (Schluessel = Feldname), `kasse` =
// alle uebrigen Listen des Kassen-Teils. Jede Liste steht in genau einem.
const felder = new Set<string>([...Object.keys(POS_BUSINESS_DEFAULTS), ...Object.keys(POS_DEVICE_DEFAULTS)]);
const enumListen = new Map<string, readonly (string | number)[]>();
const kasseListen = new Map<string, readonly (string | number)[]>();
for (const name of Object.keys(namensraum).sort()) {
  const wert = namensraum[name];
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) continue;
  if (!Array.isArray(wert)) continue;
  if (!wert.every((eintrag) => typeof eintrag === 'string' || typeof eintrag === 'number')) continue;
  // Die Tasten-Aktionen tragen einen eigenen Schluessel.
  if (wert === (POS_SHORTCUT_ACTIONS as readonly string[])) continue;
  (felder.has(schluessel(name)) ? enumListen : kasseListen).set(schluessel(name), wert as readonly (string | number)[]);
}

test('Golden: die Oberflaeche steht in fixtures/surface.json', () => {
  assert.deepEqual(Object.keys(vertrag), [
    'version', 'baseUrls', 'calls', 'routes', 'unknownOutcomeCalls', 'enums', 'registerPerms', 'registerErrorCodes', 'posShortcutActions', 'pos', 'partner', 'invoice', 'inventory',
  ], veraltet);
  assert.deepEqual(vertrag.routes, { public: [...PUBLIC_CALLS], pos: [...POS_CALLS] }, veraltet);
  assert.deepEqual(vertrag.unknownOutcomeCalls, [...UNKNOWN_OUTCOME_CALLS].sort(), veraltet);
  assert.deepEqual(vertrag.registerPerms, [...REGISTER_PERMS], veraltet);
  assert.deepEqual(vertrag.posShortcutActions, [...POS_SHORTCUT_ACTIONS], veraltet);
  assert.deepEqual(vertrag.registerErrorCodes, [...REGISTER_ERROR_CODES], veraltet);
});

test('Golden: die Aufrufe des Pakets, geteilt nach Weg (oeffentlich /v3, Kassenweg /api/v3)', () => {
  assert.deepEqual(vertrag.baseUrls, { public: DEFAULT_BASE_URL, pos: POS_BASE_URL }, veraltet);
  assert.equal(vertrag.baseUrls.public, 'https://api.kasseneck.at/v3');
  assert.equal(vertrag.baseUrls.pos, 'https://kasse.kasseneck.at/api/v3');
  assert.deepEqual(vertrag.calls.public, ALL_CALLS.filter((n) => !isPosOnlyCall(n)), veraltet);
  assert.deepEqual(vertrag.calls.pos, ALL_CALLS.filter((n) => isPosCall(n)), veraltet);
  // Jeder Aufruf des Pakets hat mindestens einen Weg; die Kasse ruft alle 28 des Kassenwegs.
  const beide = new Set<string>([...vertrag.calls.public, ...vertrag.calls.pos]);
  assert.deepEqual(ALL_CALLS.filter((n) => !beide.has(n)), []);
  assert.deepEqual([...vertrag.calls.pos].sort(), [...POS_CALLS].sort());
});

test('Golden: der Vertrag fuehrt JEDE Enum-Liste des Pakets, keine mehr und keine weniger', () => {
  assert.deepEqual(Object.keys(vertrag.enums).sort(), [...enumListen.keys()].sort(), veraltet);
  for (const [name, liste] of enumListen) {
    assert.deepEqual(vertrag.enums[name], [...liste], `${veraltet} (enums.${name})`);
  }
  assert.deepEqual(Object.keys(vertrag.pos ?? {}).sort(), [...kasseListen.keys()].sort(), veraltet);
  for (const [name, liste] of kasseListen) {
    assert.deepEqual(vertrag.pos[name], [...liste], `${veraltet} (pos.${name})`);
  }
  // Leer gegen leer waere gruen, ohne etwas zu pruefen.
  assert.ok(enumListen.has('theme') && kasseListen.has('posErrorCodes'), 'Einstellungs- oder Kassen-Listen fehlen');
});

/**
 * Dieselbe Ableitung fuer den Partner-Teil. Er kam eine Zeitlang nur als
 * Namensliste ueber den Vertrag — die 18 Aufrufe standen darin, die
 * Fehlercodes, die Webhook-Ereignisse, die drei Vertragswege und der
 * Wiederholungsplan nicht. Genau die pflegt der Zwilling von Hand nach.
 */
const partnerRaum = partner as unknown as Record<string, unknown>;
const partnerListen = new Map<string, readonly (string | number)[]>();
for (const name of Object.keys(partnerRaum).sort()) {
  const wert = partnerRaum[name];
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) continue;
  if (!Array.isArray(wert)) continue;
  if (!wert.every((eintrag) => typeof eintrag === 'string' || typeof eintrag === 'number')) continue;
  partnerListen.set(schluessel(name), wert as readonly (string | number)[]);
}

test('Golden: der Vertrag fuehrt JEDE Partner-Liste des Pakets, keine mehr und keine weniger', () => {
  assert.deepEqual(Object.keys(vertrag.partner ?? {}).sort(), [...partnerListen.keys()].sort(), veraltet);
  for (const [name, liste] of partnerListen) {
    assert.deepEqual(vertrag.partner[name], [...liste], `${veraltet} (partner.${name})`);
  }
  // Ohne diese Zusicherung koennte der Erzeuger den ganzen Abschnitt
  // weglassen und der Test bliebe gruen (leer gegen leer).
  assert.ok(partnerListen.size >= 4, 'der Partner-Teil traegt keine Listen mehr — dann prueft dieser Test nichts');
});

/**
 * Dieselbe Ableitung fuer die Rechnungs-API: Fehlercodes, Gutschrift-Gruende,
 * Steuerschemata. Die Feldbeschreibung selbst prueft rechnung-vertrag.test.ts
 * gegen das Schema; hier nur, was als Liste in die Oberflaeche geht.
 */
const rechnungRaum = rechnung as unknown as Record<string, unknown>;
const rechnungListen = new Map<string, readonly (string | number)[]>();
for (const name of Object.keys(rechnungRaum).sort()) {
  const wert = rechnungRaum[name];
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) continue;
  if (!Array.isArray(wert)) continue;
  if (!wert.every((eintrag) => typeof eintrag === 'string' || typeof eintrag === 'number')) continue;
  rechnungListen.set(schluessel(name), wert as readonly (string | number)[]);
}

test('Golden: der Vertrag fuehrt JEDE Rechnungs-Liste des Pakets, keine mehr und keine weniger', () => {
  assert.deepEqual(Object.keys(vertrag.invoice ?? {}).sort(), [...rechnungListen.keys()].sort(), veraltet);
  for (const [name, liste] of rechnungListen) {
    assert.deepEqual(vertrag.invoice[name], [...liste], `${veraltet} (invoice.${name})`);
  }
  // Leer gegen leer waere gruen, ohne etwas zu pruefen.
  assert.ok(rechnungListen.has('invoiceErrorCodes') && rechnungListen.has('creditNoteReasons'),
    'der Rechnungs-Teil traegt seine Codes nicht mehr — dann prueft dieser Test nichts');
});

/** Dieselbe Ableitung fuer die Lager-API (`./inventory`). */
const lagerRaum = lager as unknown as Record<string, unknown>;
const lagerListen = new Map<string, readonly (string | number)[]>();
for (const name of Object.keys(lagerRaum).sort()) {
  const wert = lagerRaum[name];
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) continue;
  if (!Array.isArray(wert)) continue;
  if (!wert.every((eintrag) => typeof eintrag === 'string' || typeof eintrag === 'number')) continue;
  lagerListen.set(schluessel(name), wert as readonly (string | number)[]);
}

test('Golden: der Vertrag fuehrt JEDE Lager-Liste des Pakets, keine mehr und keine weniger', () => {
  assert.deepEqual(Object.keys(vertrag.inventory ?? {}).sort(), [...lagerListen.keys()].sort(), veraltet);
  for (const [name, liste] of lagerListen) {
    assert.deepEqual(vertrag.inventory[name], [...liste], `${veraltet} (inventory.${name})`);
  }
  assert.ok(lagerListen.has('inventoryEndpoints') && lagerListen.has('inventoryWebhookEvents') && lagerListen.has('stockChangeCauses')
    && lagerListen.has('reservationStatuses') && lagerListen.has('inventoryWarningCodes'),
    'der Lager-Teil traegt seine Listen nicht mehr – dann prueft dieser Test nichts');
});

test('Die Vertragsdatei nennt die Paketversion', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(vertrag.version, pkg.version, veraltet);
});

/*
 * Die Aufruflisten der 1.x-Linie gegen den Backend-Vertrag `/v3`
 * (`fixtures/v3/v3-vokabular.json`, geholt mit `scripts/v3-vertrag-holen.mjs`).
 */
const vokabular = JSON.parse(
  readFileSync(new URL('../../fixtures/v3/v3-vokabular.json', import.meta.url), 'utf8'),
) as { endpoints: Record<string, string[]>; names: Record<string, string> };
const aussenName = new Map(Object.entries(vokabular.names).map(([aussen, innen]) => [innen, aussen]));

// Abrechnungs-API (Dauerauftraege, Einmalposten, Kundenvorschau; Server 2026-12): dieses Paket hat dafuer noch keinen
// Aufruf, sie geht bisher nur direkt ueber REST. Wer einen aufnimmt, streicht ihn hier.
const NOCH_OHNE_AUFRUF = ['createRecurringOrder', 'getRecurringOrder', 'listRecurringOrders', 'endRecurringOrder', 'createOneOffItem', 'getOneOffItem',
  'listOneOffItems', 'withdrawOneOffItem', 'previewCustomerBilling'];

test('v3: die Abrechnungs-Aufrufe stehen im Vertrag und noch nicht im Paket', () => {
  for (const name of NOCH_OHNE_AUFRUF) {
    assert.ok(vokabular.endpoints['public']!.includes(name), name);
    assert.ok(!(PUBLIC_CALLS as readonly string[]).includes(name), name);
  }
});

test('v3: PUBLIC_CALLS ist deckungsgleich mit endpoints.public (aeussere Namen, seit 1.34.0 mit unfixTerminal und listDepositTypes, seit 1.36.0 mit getEwpReport und setEwpExtraQuantities, seit 1.47.0 mit den acht Lieferungs-Aufrufen, seit 1.52.0 mit listStockLosses und getStockLossReport, seit 1.55.0 mit listVoucherTypes, checkVoucher und reprintVoucherLabel: 137)', () => {
  const erwartet = vokabular.endpoints['public']!.map((innen) => aussenName.get(innen) ?? innen).filter((name) => !NOCH_OHNE_AUFRUF.includes(name));
  assert.deepEqual([...PUBLIC_CALLS], erwartet);
  assert.equal(PUBLIC_CALLS.length, 137);
  // Unter /v3 geroutet ist genau die oeffentliche Liste.
  assert.deepEqual([...vokabular.endpoints['v3Routed']!].sort(), [...vokabular.endpoints['public']!].sort());
});

// Anmeldung der Taxi-App (Server 2026-12): nur das Dart-Paket ruft sie, die Taxi-App ist eine Flutter-App. Bewusst nicht
// in diesem Paket; wer einen davon aufnimmt, streicht ihn hier.
const NUR_TAXI_APP = ['checkTaxiPin', 'openTaxiSession', 'activateTaxiSession', 'getTaxiContext', 'unpairTaxiDevice', 'reportTaxiDuty', 'closeTaxiSession', 'changeTaxiPin',
  // Verwaltung durch den Inhaber am Chef-Handy (Dart 12.7.0)
  'listTaxiDrivers', 'saveTaxiDriver', 'deleteTaxiDriver', 'resetTaxiDriverPin', 'createTaxiDeviceCode', 'listTaxiDevices', 'removeTaxiDevice', 'requestTaxiCars', 'checkTaxiOwnerPin'];
const ohneTaxiApp = (namen: readonly string[]): string[] => namen.filter((name) => !NUR_TAXI_APP.includes(name));

test('v3: die ausgenommenen Aufrufe der Taxi-App stehen im Vertrag und nicht im Paket', () => {
  for (const name of NUR_TAXI_APP) {
    assert.ok(vokabular.endpoints['register']!.includes(name) && vokabular.endpoints['registerInternal']!.includes(name), name);
    assert.ok(!(POS_CALLS as readonly string[]).includes(name) && !(PUBLIC_CALLS as readonly string[]).includes(name), name);
  }
});

test('v3: POS_CALLS ist deckungsgleich mit endpoints.register (96, seit 1.45.0 mit getCardSdkToken, seit 1.47.0 mit den acht Lieferungs-Aufrufen, seit 1.48.0 mit dem Verbindungsprotokoll, seit 1.52.0 mit reportMyPrinterAddress, seit 1.53.0 mit den sechs Kunden-Aufrufen, seit 1.60.0 mit Warenkorb parken, seit 1.61.0 mit den Bestellungen der Lieferplattformen)', () => {
  assert.deepEqual([...POS_CALLS], ohneTaxiApp(vokabular.endpoints['register']!));
  assert.equal(POS_CALLS.length, 96);
});

test('v3: nur ueber den Kassenweg gehen genau die 83 Namen aus endpoints.registerInternal (seit 1.55.0 ohne Gutschein pruefen und nachdrucken)', () => {
  const intern = ohneTaxiApp(vokabular.endpoints['registerInternal']!);
  const alle = new Set<string>([...PUBLIC_CALLS, ...POS_CALLS, ...intern]);
  const nurKasse = [...alle].filter((name) => isPosOnlyCall(name)).sort();
  assert.deepEqual(nurKasse, intern.sort());
  assert.equal(nurKasse.length, 83);
  assert.equal(isPosOnlyCall('checkVoucher'), false);
  assert.equal(isPosOnlyCall('reprintVoucherLabel'), false);
  // Das Verbindungsprotokoll (1.48.0) gibt es nur am Kassenweg.
  assert.ok(isPosOnlyCall('reportRegisterConnectionLog'));
  // Die Terminal-Adresse melden (1.39.0) gibt es nur am Kassenweg.
  assert.ok(isPosOnlyCall('reportMyTerminalAddress'));
  // Die Drucker-Adresse melden (1.52.0) ebenso.
  assert.ok(isPosOnlyCall('reportMyPrinterAddress'));
  assert.ok(isPosOnlyCall('reportMyRegisterClient'));
  // Die Kasseninfo fuer die Pruefung (1.23.0) und der Connect-Bestand (1.24.0) gibt es nur am Kassenweg.
  assert.ok(isPosOnlyCall('getRegisterInspectionInfo'));
  assert.ok(isPosOnlyCall('reportConnectState'));
  for (const name of ['listMyStockLocations', 'listMyStock', 'setMyCashregisterStockLocation']) assert.ok(isPosOnlyCall(name), name);
  // Inventur zaehlen (1.8.0) gibt es nur am Kassenweg, die Inventur der Lager-API nur oeffentlich.
  for (const name of ['listMyStocktakes', 'listMyStocktakeItems', 'listMyStocktakeCounts', 'recordMyStocktakeCount', 'voidMyStocktakeCount']) {
    assert.ok(isPosOnlyCall(name), name);
  }
  assert.equal(isPosOnlyCall('recordStocktakeCount'), false);
  // Lieferungen (1.47.0): die My-Aufrufe nur am Kassenweg, die der Lager-API nur oeffentlich.
  for (const name of ['listMyInboundDeliveries', 'getMyInboundDelivery', 'listMyInboundDeliveryCounts', 'startMyInboundDelivery', 'recordMyInboundDeliveryCounts', 'voidMyInboundDeliveryCount', 'closeMyInboundDelivery', 'learnMyArticleCode']) {
    assert.ok(isPosOnlyCall(name), name);
  }
  assert.equal(isPosOnlyCall('recordInboundDeliveryCounts'), false);
  // Schicht, Kassenstand und Lade-Protokoll (1.9.0) gibt es nur am Kassenweg.
  for (const name of ['getMyDrawerState', 'openMyShift', 'recordMyCashMovement', 'logMyDrawerOpenings', 'getMyShiftReport', 'closeMyShift']) {
    assert.ok(isPosOnlyCall(name), name);
  }
});

test('v3: jeder Aufruf des Pakets steht in PUBLIC_CALLS oder POS_CALLS', () => {
  const bekannt = new Set<string>([...PUBLIC_CALLS, ...POS_CALLS]);
  assert.deepEqual(ALL_CALLS.filter((name) => !bekannt.has(name)), []);
});
