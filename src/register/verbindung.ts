import { KasseneckValidationError } from '../client/errors.js';
import type { InternerTransport } from '../client/aufrufe.js';

/**
 * Verbindungsprotokoll der Kasse (seit 1.48.0, nur unter `/api/v3`): die
 * Kasse schreibt lokal mit, wie es um ihre Verbindung steht, und schickt es
 * gesammelt an den Server (`reportRegisterConnectionLog`). Der Server legt es
 * je Geraet 30 Tage ab; der Admin liest es, um Probleme vor Ort zu klaeren.
 *
 * Inhalt nur Technik: keine Kundendaten, keine Betraege, keine IP-Adresse,
 * kein Token. Fehlerhafte Ereignisse verwirft der Server einzeln
 * (`dropped`), der Rest wird angenommen (`accepted`). Ein Bericht mit
 * falschem Kopf (Plattform, Fassung) oder ohne Ereignisse wird ganz
 * abgewiesen (`validation`, Feldfehler).
 *
 * Grenzen (Vertrag v3): 1 bis 200 Ereignisse je Bericht; `at` in
 * Millisekunden, hoechstens 72 h alt und hoechstens 5 min in der Zukunft;
 * `endpoint` nur Buchstaben (bis 64); `code` nur `a-z` und `_` (bis 48).
 */

/** Art eines Ereignisses. */
export type ConnectionLogKind =
  | 'call_failed'
  | 'calls'
  | 'foreground'
  | 'background'
  | 'offline'
  | 'online'
  | 'session_resumed'
  | 'session_ended';

/** Klasse eines gescheiterten Aufrufs; `http_<Status>` fuer eine Antwort ohne verwertbare Huelle. */
export type ConnectionErrorClass =
  | 'timeout'
  | 'no_connection'
  | 'dns'
  | 'tls'
  | 'token'
  | 'edge'
  | 'other'
  | `http_${number}`;

/** Ein Ereignis. Welche Felder gelten, haengt an `kind`; der Server verwirft ein Ereignis ohne seine Pflichtfelder. */
export interface ConnectionLogEvent {
  /** Zeitpunkt in Millisekunden seit 1970. */
  at: number;
  kind: ConnectionLogKind;
  /** `call_failed`: Name des Aufrufs (Pflicht). */
  endpoint?: string;
  /** `call_failed`: Klasse des Fehlers (Pflicht). */
  errorClass?: ConnectionErrorClass;
  /** `call_failed`: Dauer bis zum Scheitern (0–600 000 ms). */
  durationMs?: number;
  /** `call_failed`: nach wie vielen ms der naechste Versuch gelang (0–86 400 000). */
  retryOkAfterMs?: number;
  /** `calls`: Aufrufe im Zeitraum (Pflicht, 0–100 000). */
  total?: number;
  /** `calls`: davon gescheitert (Pflicht, hoechstens `total`). */
  failed?: number;
  /** `calls`: mittlere Dauer (0–600 000 ms). */
  medianMs?: number;
  /** `calls`: laengste Dauer (0–600 000 ms). */
  maxMs?: number;
  /** `session_ended`: Code der Abweisung, z. B. `session_ended`. */
  code?: string;
  /** `session_resumed`: wie lange die Sitzung weg war (0–43 200 000 ms). */
  afterMs?: number;
}

/** Ein Bericht: Kopf des Geraets und die Ereignisse seit dem letzten Bericht. */
export interface ConnectionLogReport {
  /** Fassung der Kasse (bis 32 Zeichen). */
  appVersion: string;
  platform: 'android' | 'ios' | 'web';
  /** Fassung des Betriebssystems bzw. Browsers (bis 32 Zeichen). */
  osVersion?: string;
  /** Geraetemodell (bis 64 Zeichen). */
  model?: string;
  events: ConnectionLogEvent[];
}

/** Ergebnis eines Berichts: angenommene und verworfene Ereignisse. */
export interface ConnectionLogResult {
  accepted: number;
  dropped: number;
}

/**
 * Bericht senden. Laeuft wie die Sitzungsaufrufe ueber `registerUserAuth`
 * (ID-Token und Kopfzeile `register-session`); ohne Sitzung am Geraet
 * antwortet der Server `session_ended`, ein Inhaber-Zugang bekommt
 * `register_user_only`. Eine Wiederholung nach verlorener Antwort zeigt die
 * Ereignisse hoechstens doppelt im Protokoll; gebucht wird nichts.
 */
export async function reportRegisterConnectionLog(
  transport: InternerTransport,
  report: ConnectionLogReport,
): Promise<ConnectionLogResult> {
  const daten = await transport<{ accepted?: unknown; dropped?: unknown }>(
    'reportRegisterConnectionLog',
    report as unknown as Record<string, unknown>,
  );
  const accepted = daten?.accepted;
  const dropped = daten?.dropped;
  if (!Number.isSafeInteger(accepted) || !Number.isSafeInteger(dropped)) {
    throw new KasseneckValidationError(
      'reportRegisterConnectionLog',
      'Antwort enthaelt keine Zahlen (data.accepted/data.dropped)',
      'response',
    );
  }
  return { accepted: accepted as number, dropped: dropped as number };
}
