import { KasseneckValidationError } from '../client/errors.js';
import type { InternerTransport } from '../client/aufrufe.js';

/**
 * Die beiden Aufrufe der **laufenden** Kassen-Sitzung. Anders als die drei in
 * pairing.ts haben sie eine Identitaet: sie laufen ueber `registerUserAuth`
 * (ID-Token als Bearer, Sitzung als Kopfzeile `register-session`) und nehmen
 * darum einen fertigen [KasseneckTransport] entgegen wie jeder andere
 * Endpunkt-Aufruf dieses Pakets.
 *
 * Beide fuehren **keinen einzigen Parameter**: welche Sitzung gemeint ist,
 * steht im Token und in der Kopfzeile. Der Parameter `cashregisterId`, den man
 * im Rumpf sieht, kommt aus der Anmeldung.
 *
 * Das Backend setzt fuer beide `allowRegisterUser`; mit `apiKeyAuth` sind sie
 * nicht erreichbar (dieses Paket bildet das nicht nach — wer darf, entscheidet
 * das Backend).
 */

/**
 * Sitzung verlaengern und den neuen Ablaufzeitpunkt liefern (Millisekunden
 * seit 1970).
 *
 * Die Sitzung lebt 90 Sekunden; die Browser-Kasse erneuert alle 30. Ist sie
 * bereits beendet oder uebernommen, antwortet das Backend mit dem Code
 * `session_expired` bzw. `session_ended` (siehe [isRegisterError]); dann hilft
 * nur eine neue Anmeldung ueber `registerUserLogin` oder `registerPinLogin`.
 *
 * `resume: true` (seit 1.48.0, nur unter `/api/v3`): ist die Sitzung nur
 * abgelaufen, weil das Netz weg war, setzt das Backend sie fort, solange
 * niemand sie uebernommen hat, der Platz frei ist und die letzte Verlaengerung
 * hoechstens 12 Stunden her ist. Sonst kommt `session_expired`,
 * `session_ended` oder `cashregister_in_use` (mit `deviceLabel` und
 * `takeoverAllowed` wie bei der Anmeldung). Die Antwort traegt dann
 * `resumed: true`; dieser Aufruf liefert wie immer nur den Ablaufzeitpunkt —
 * wer wissen will, ob fortgesetzt wurde, nimmt [renewRegisterSessionResult].
 */
export async function renewRegisterSession(transport: InternerTransport, options: { resume?: boolean } = {}): Promise<number> {
  return (await renewRegisterSessionResult(transport, options)).expiresAt;
}

/** Ergebnis von [renewRegisterSessionResult]. */
export interface RegisterSessionRenewal {
  /** Neuer Ablaufzeitpunkt (Millisekunden seit 1970). */
  expiresAt: number;
  /** `true`, wenn das Backend eine schon abgelaufene Sitzung fortgesetzt hat (nur mit `resume`). */
  resumed: boolean;
}

/**
 * Wie [renewRegisterSession], liefert aber auch, ob das Backend die Sitzung
 * fortgesetzt hat (`resumed`, seit 1.48.0). Fehlt das Feld oder ist es nicht
 * `true`, gilt die Verlaengerung als gewoehnlich — nie als Fehler: die
 * Verlaengerung ist der Aufruf, der auch an einer harmlosen Vertragsaenderung
 * nicht scheitern darf.
 */
export async function renewRegisterSessionResult(
  transport: InternerTransport,
  options: { resume?: boolean } = {},
): Promise<RegisterSessionRenewal> {
  const params = options.resume === true ? { resume: true } : undefined;
  const daten = await transport<{ expiresAt?: unknown; resumed?: unknown }>('renewRegisterSession', params);
  const expiresAt = daten?.expiresAt;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) {
    // Ohne brauchbaren Ablaufzeitpunkt weiss die Kasse nicht, wann sie das
    // naechste Mal erneuern muss — das ist ein Antwortfehler und kein Erfolg.
    throw new KasseneckValidationError(
      'renewRegisterSession',
      'Antwort enthaelt keinen Ablaufzeitpunkt (data.expiresAt fehlt)',
      'response',
    );
  }
  return { expiresAt, resumed: daten?.resumed === true };
}

/**
 * Sitzung beenden und den Lizenzplatz sofort freigeben — der regulaere Weg des
 * Abmeldens.
 *
 * Das Backend antwortet mit `{ok:true}`; dieser Aufruf prueft das Feld
 * **nicht**: dass der Vorgang gelang, sagt bereits die Erfolgshuelle, die der
 * Transport auswertet. Eine zweite Pruefung derselben Aussage braeche nur an
 * einer harmlosen Vertragsaenderung — ausgerechnet beim Abmelden, dem Aufruf,
 * der auch dann durchgehen soll, wenn sonst nichts mehr geht.
 */
export async function endRegisterSession(transport: InternerTransport): Promise<void> {
  await transport('endRegisterSession');
}
