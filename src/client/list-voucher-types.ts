import { posVoucherSettingsFromWire, type PosVoucherSettings } from '../pos/gutschein.js';
import { KasseneckValidationError } from './errors.js';
import type { InternerTransport } from './aufrufe.js';

/**
 * Gutschein-Sorten des Betriebs lesen (`listVoucherTypes`, nur unter `/v3`, API-Schluessel).
 * Der Aufruf braucht **kein Kassen-Token**: er gilt dem Betrieb, nicht einer Kasse
 * (wie [listDepositTypes]). Eingerichtet werden die Sorten im Kundenbereich; hier wird nur gelesen.
 *
 * Die Antwort ist der Block `vouchers` aus `getKasseSettings` und geht durch denselben
 * Leser wie an der Kasse ([posVoucherSettingsFromWire]): `types` ist, was sich verkaufen
 * laesst, `returnType` die Sorte fuer die Rueckgabe als Gutschein (fehlt sie, gibt es
 * keine). Nichts zu verkaufen ist kein Fehler (`typeSale: false`).
 *
 * Anders als beim Laden der Kassen-Einstellungen hat dieser Aufruf nur diesen einen
 * Zweck: fehlt der Block oder ist er kein Objekt, wirft er [KasseneckValidationError]
 * (Richtung `response`) statt still „verkauft nichts“ zu melden.
 */
export async function listVoucherTypes(transport: InternerTransport): Promise<PosVoucherSettings> {
  const daten = await transport<Record<string, unknown> | null>('listVoucherTypes', {});
  if (daten === null || typeof daten !== 'object' || Array.isArray(daten) || !('vouchers' in daten)) {
    throw antwortfehler('Antwort enthaelt keinen Gutscheinblock (data.vouchers fehlt)');
  }
  const block = daten['vouchers'];
  if (block === null || typeof block !== 'object' || Array.isArray(block)) throw antwortfehler('data.vouchers ist kein Objekt');
  return posVoucherSettingsFromWire(block);
}

function antwortfehler(grund: string): KasseneckValidationError {
  return new KasseneckValidationError('listVoucherTypes', grund, 'response');
}
