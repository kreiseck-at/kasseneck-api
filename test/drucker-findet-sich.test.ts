import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  POS_BUSINESS_DEFAULTS,
  POS_DEVICE_DEFAULTS,
  POS_BUSINESS_OPTIONAL_FIELDS,
  POS_DEVICE_OPTIONAL_CHOICES,
  POS_DEVICE_OPTIONAL_TEXTS,
  POS_DEVICE_VALUES,
  PRINTER_IDENTITY_SOURCE,
  mergePosSettings,
  posPrinterSuggestionOff,
  posSettingsFromWire,
  setMyPosSettings,
  setMyRegisterDeviceSettings,
  type PosBusinessSettings,
  type PosDeviceSettings,
} from '../src/pos/index.js';
import { createTransport, apiKeyAuth, type FetchLike, type HttpResponseLike } from '../src/client/index.js';
import { isKasseneckValidationError } from '../src/client/errors.js';
import { fromStoredPosSettings, invalidStoredPosSettings } from '../src/stored/index.js';

/*
 * Drucker findet sich (Backend-Spec 2026-12-11-drucker-findet-sich, 1.4 und 1.6): was der Drucker ueber sich
 * verraet (`device.printerModel`, `device.printerSerial`, `device.printerIdentitySource`) und der Schalter
 * `business.printerSuggestionOff`. Alle vier sind optional: der Server sendet sie nur, wenn sie gespeichert sind.
 * Namen aus dem Vertrags-Export (fixtures/v3/v3-vokabular.json), nicht aus der Umsetzung abgeleitet.
 */

type Json = Record<string, any>;
const VOKABULAR = JSON.parse(readFileSync(new URL('../../fixtures/v3/v3-vokabular.json', import.meta.url), 'utf8')) as Json;

type Aufruf = { url: string; params: Record<string, unknown> };
function weg(antwort: unknown) {
  const aufrufe: Aufruf[] = [];
  const holen: FetchLike = async (url, init) => {
    aufrufe.push({ url, params: (JSON.parse(init.body) as { params: Record<string, unknown> }).params });
    const rumpf = JSON.stringify(antwort);
    const r: HttpResponseLike = {
      status: 200,
      headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? 'application/json' : n.toLowerCase() === 'kasseneck-api-version' ? 'v3' : null) },
      text: async () => rumpf,
      arrayBuffer: async () => new TextEncoder().encode(rumpf).buffer,
    };
    return r;
  };
  return { rufen: createTransport({ auth: apiKeyAuth({ apiKey: 'kr_test_X', cashregisterToken: 'cb_test_Y' }), fetch: holen }), aufrufe };
}

const SERIE_64 = 'X'.repeat(64);

test('Vertrag: die vier Felder stehen im Schema der Einstellungen, innen deutsch', () => {
  const schema = VOKABULAR.schemas.getKasseSettings.data;
  assert.equal(schema.business.printerSuggestionOff, 'druckerVorschlagAus');
  assert.equal(schema.device.printerModel, 'druckerModell');
  assert.equal(schema.device.printerSerial, 'druckerSerie');
  assert.equal(schema.device.printerIdentitySource, 'druckerKennungQuelle');
  // Die Quelle hat keinen Katalog: innen und aussen dieselben Werte.
  assert.equal('device.printerIdentitySource' in VOKABULAR.schemas.getKasseSettings.werte, false);
});

test('Listen: optional, nicht im Standard; Quelle escpos oder mdns', () => {
  assert.deepEqual([...POS_DEVICE_OPTIONAL_TEXTS], ['printerModel', 'printerSerial']);
  assert.deepEqual([...PRINTER_IDENTITY_SOURCE], ['escpos', 'mdns']);
  assert.ok((POS_DEVICE_OPTIONAL_CHOICES as readonly string[]).includes('printerIdentitySource'));
  assert.equal(POS_DEVICE_VALUES.printerIdentitySource, PRINTER_IDENTITY_SOURCE);
  assert.ok((POS_BUSINESS_OPTIONAL_FIELDS as readonly string[]).includes('printerSuggestionOff'));
  for (const feld of ['printerModel', 'printerSerial', 'printerIdentitySource']) assert.equal(feld in POS_DEVICE_DEFAULTS, false, feld);
  assert.equal('printerSuggestionOff' in POS_BUSINESS_DEFAULTS, false);
});

test('posPrinterSuggestionOff: fehlt die Einstellung, schlaegt die Kasse Drucker vor', () => {
  assert.equal(posPrinterSuggestionOff(undefined), false);
  assert.equal(posPrinterSuggestionOff(null), false);
  assert.equal(posPrinterSuggestionOff({}), false);
  assert.equal(posPrinterSuggestionOff(POS_BUSINESS_DEFAULTS), false);
  assert.equal(posPrinterSuggestionOff({ printerSuggestionOff: false }), false);
  assert.equal(posPrinterSuggestionOff({ printerSuggestionOff: true }), true);
  assert.equal(posPrinterSuggestionOff({ printerSuggestionOff: 'ja' } as unknown as Partial<PosBusinessSettings>), false);
});

test('Lesen: Modell und Seriennummer nur als druckbarer ASCII-Text bis 64 Zeichen, die Quelle als Text', () => {
  const gelesen = posSettingsFromWire({
    business: { printerSuggestionOff: true },
    device: { printerModel: 'TM-T20III (LAN)', printerSerial: SERIE_64, printerIdentitySource: 'escpos' },
  });
  assert.equal(gelesen.business.printerSuggestionOff, true);
  assert.equal(gelesen.device.printerModel, 'TM-T20III (LAN)');
  assert.equal(gelesen.device.printerSerial, SERIE_64);
  assert.equal(gelesen.device.printerIdentitySource, 'escpos');
  // Leer ist ein gueltiger Text (der Server sendet ihn so).
  assert.equal(mergePosSettings(POS_DEVICE_DEFAULTS, { printerModel: '' }).printerModel, '');
  // Ein neuer Wert des Servers fuer die Quelle bleibt stehen.
  assert.equal(mergePosSettings(POS_DEVICE_DEFAULTS, { printerIdentitySource: 'usb' as never }).printerIdentitySource, 'usb');
  for (const kaputt of ['X'.repeat(65), 'TM-T20Ä', 'TM\tT20', 7, null, true]) {
    const d = mergePosSettings(POS_DEVICE_DEFAULTS, { printerModel: kaputt, printerSerial: kaputt } as unknown as Partial<PosDeviceSettings>);
    assert.equal('printerModel' in d, false, String(kaputt));
    assert.equal('printerSerial' in d, false, String(kaputt));
  }
  for (const kaputt of ['', 7, null]) {
    const d = mergePosSettings(POS_DEVICE_DEFAULTS, { printerIdentitySource: kaputt } as unknown as Partial<PosDeviceSettings>);
    assert.equal('printerIdentitySource' in d, false, String(kaputt));
  }
  for (const kaputt of ['ja', 1, null]) {
    const b = mergePosSettings(POS_BUSINESS_DEFAULTS, { printerSuggestionOff: kaputt } as unknown as Partial<PosBusinessSettings>);
    assert.equal('printerSuggestionOff' in b, false, String(kaputt));
  }
});

test('setMyRegisterDeviceSettings: Kennung des Druckers geht hinaus, Unbrauchbares wirft vor dem Senden', async () => {
  const geraet = { printerModel: 'TM-T20III (LAN)', printerSerial: 'X5ZT000123', printerIdentitySource: 'mdns' } as const;
  const antwort = { status: 'success', message: '', data: { device: { ...POS_DEVICE_DEFAULTS, ...geraet } } };
  const { rufen, aufrufe } = weg(antwort);
  const stand = await setMyRegisterDeviceSettings(rufen, 'dev_pin', geraet);
  assert.deepEqual(aufrufe[0]!.params['device'], geraet);
  assert.equal(stand.printerSerial, 'X5ZT000123');
  assert.equal(stand.printerIdentitySource, 'mdns');
  // Leer setzt die Kennung zurueck (der Server speichert ''); 64 Zeichen sind erlaubt.
  const leer = weg(antwort);
  await setMyRegisterDeviceSettings(leer.rufen, 'dev_pin', { printerModel: '', printerSerial: SERIE_64 });
  assert.deepEqual(leer.aufrufe[0]!.params['device'], { printerModel: '', printerSerial: SERIE_64 });
  for (const kaputt of [
    { printerModel: 'X'.repeat(65) }, { printerSerial: 'Seriennr. Ä1' }, { printerSerial: null }, { printerModel: 7 },
    { printerIdentitySource: 'usb' }, { printerIdentitySource: null }, { printerIdentitySource: '' },
  ]) {
    const w = weg(antwort);
    await assert.rejects(setMyRegisterDeviceSettings(w.rufen, 'dev_pin', kaputt as unknown as Partial<PosDeviceSettings>), (e) => isKasseneckValidationError(e), JSON.stringify(kaputt));
    assert.equal(w.aufrufe.length, 0, JSON.stringify(kaputt));
  }
});

test('setMyPosSettings: printerSuggestionOff geht als Wahrheitswert hinaus, alles andere wirft vor dem Senden', async () => {
  const antwort = { status: 'success', message: '', data: { business: { ...POS_BUSINESS_DEFAULTS, printerSuggestionOff: true } } };
  const { rufen, aufrufe } = weg(antwort);
  const stand = await setMyPosSettings(rufen, { printerSuggestionOff: true });
  assert.deepEqual(aufrufe[0]!.params['business'], { printerSuggestionOff: true });
  assert.equal(posPrinterSuggestionOff(stand), true);
  const zwei = weg(antwort);
  await assert.rejects(setMyPosSettings(zwei.rufen, { printerSuggestionOff: 'ja' } as unknown as Partial<PosBusinessSettings>), (e) => isKasseneckValidationError(e));
  assert.equal(zwei.aufrufe.length, 0);
});

test('./stored: druckerModell, druckerSerie, druckerKennungQuelle und druckerVorschlagAus, Ungueltiges fehlt still', () => {
  const gelesen = fromStoredPosSettings({
    betrieb: { druckerVorschlagAus: true },
    geraet: { druckerModell: 'TM-T20III', druckerSerie: 'X5ZT 000123', druckerKennungQuelle: 'mdns' },
  });
  assert.equal(gelesen.business.printerSuggestionOff, true);
  assert.equal(gelesen.device.printerModel, 'TM-T20III');
  assert.equal(gelesen.device.printerSerial, 'X5ZT 000123');
  assert.equal(gelesen.device.printerIdentitySource, 'mdns');
  assert.equal(fromStoredPosSettings({ geraet: { druckerKennungQuelle: 'escpos', druckerModell: '' } }).device.printerModel, '');
  const kaputt = {
    betrieb: { druckerVorschlagAus: 'ja' },
    geraet: { druckerModell: 'X'.repeat(65), druckerSerie: 'Ä', druckerKennungQuelle: 'usb' },
  };
  const k = fromStoredPosSettings(kaputt);
  for (const feld of ['printerModel', 'printerSerial', 'printerIdentitySource']) assert.equal(feld in k.device, false, feld);
  assert.equal('printerSuggestionOff' in k.business, false);
  assert.deepEqual(invalidStoredPosSettings(kaputt), []);
});
