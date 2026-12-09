import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';
import { renewRegisterSession, renewRegisterSessionResult, reportRegisterConnectionLog, connectionErrorClass, type ConnectionLogReport } from '../src/register/index.js';
import { KEEP_SCREEN_ON, posKeepScreenOn, POS_DEVICE_OPTIONAL_CHOICES } from '../src/pos/index.js';
import { LABELS, MESSAGES } from '../src/pos/texte.js';
import { createTransport, POS_BASE_URL, type FetchLike, type HttpRequestInit, type HttpResponseLike } from '../src/client/transport.js';
import { registerUserAuth } from '../src/client/auth.js';
import { KasseneckApiError, KasseneckAuthError, KasseneckHttpError, KasseneckNetworkError } from '../src/client/errors.js';

/**
 * Kasse und schlechtes Netz (Spec 2026-12-08-kasse-sitzung-netz): Sitzung fortsetzen (resume), Verbindungsbericht,
 * Fehlerklasse fuer das Protokoll, Geraete-Einstellung keepScreenOn. Namen aus dem Vertrags-Export
 * (fixtures/v3/v3-vokabular.json), nicht aus der Umsetzung abgeleitet.
 */

interface Aufruf { url: string; init: HttpRequestInit }

function antwort(rumpf: string): HttpResponseLike {
  return {
    status: 200,
    headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? 'application/json' : n.toLowerCase() === 'kasseneck-api-version' ? 'v3' : null) },
    text: async () => rumpf,
    arrayBuffer: async () => new TextEncoder().encode(rumpf).buffer,
  };
}
const erfolg = (daten: unknown) => antwort(JSON.stringify({ status: 'success', message: '', data: daten }));

function kasse(a: HttpResponseLike) {
  const aufrufe: Aufruf[] = [];
  const holen: FetchLike = async (url, init) => { aufrufe.push({ url, init }); return a; };
  const rufen = createTransport({
    auth: registerUserAuth({ getIdToken: () => 'eyJ-token', getSessionId: () => 'sess-1', cashregisterId: 'kasse-1' }),
    fetch: holen,
  });
  return { rufen, aufrufe };
}
const params = (a: Aufruf) => (JSON.parse(a.init.body) as { params: Record<string, unknown> }).params;

test('renew mit resume schickt params.resume true, ohne lässt es weg', async () => {
  const mit = kasse(erfolg({ expiresAt: 1_776_000_090_000, resumed: true }));
  assert.equal(await renewRegisterSession(mit.rufen, { resume: true }), 1_776_000_090_000);
  assert.equal(mit.aufrufe[0]?.url, `${POS_BASE_URL}/renewRegisterSession`);
  assert.deepEqual(params(mit.aufrufe[0]!), { resume: true, cashregisterId: 'kasse-1' });

  const ohne = kasse(erfolg({ expiresAt: 1_776_000_090_000 }));
  await renewRegisterSession(ohne.rufen);
  assert.deepEqual(params(ohne.aufrufe[0]!), { cashregisterId: 'kasse-1' });
  const falsch = kasse(erfolg({ expiresAt: 1_776_000_090_000 }));
  await renewRegisterSession(falsch.rufen, { resume: false });
  assert.deepEqual(params(falsch.aufrufe[0]!), { cashregisterId: 'kasse-1' });
});

// Die Erfolgsantworten der Verlaengerung aus dem Vertrags-Export (fixtures/v3/antworten/kasse.json).
interface Fall { case: string; response: { status: string; data?: unknown } }
const VERTRAG = JSON.parse(readFileSync(new URL('../../fixtures/v3/antworten/kasse.json', import.meta.url), 'utf8')) as {
  endpoints: Record<string, { cases: Fall[] }>;
};
const erfolgAus = (fall: string) => VERTRAG.endpoints['renewRegisterSession']!.cases.find((c) => c.case === fall)!.response.data;

test('renewRegisterSessionResult liest expiresAt und resumed aus dem Vertrag; renewRegisterSession bleibt bei der Zahl', async () => {
  const fortgesetzt = erfolgAus('resume_success') as { expiresAt: number };
  const mit = kasse(erfolg(fortgesetzt));
  assert.deepEqual(await renewRegisterSessionResult(mit.rufen, { resume: true }), { expiresAt: fortgesetzt.expiresAt, resumed: true });
  assert.deepEqual(params(mit.aufrufe[0]!), { resume: true, cashregisterId: 'kasse-1' });

  const einfach = erfolgAus('success') as { expiresAt: number };
  assert.deepEqual(await renewRegisterSessionResult(kasse(erfolg(einfach)).rufen), { expiresAt: einfach.expiresAt, resumed: false });
  // Ein unerwarteter Wert macht aus der Verlaengerung keinen Fehler: nur true zaehlt als fortgesetzt.
  assert.deepEqual(await renewRegisterSessionResult(kasse(erfolg({ ...einfach, resumed: 'ja' })).rufen), { expiresAt: einfach.expiresAt, resumed: false });
  assert.equal(await renewRegisterSession(kasse(erfolg(fortgesetzt)).rufen, { resume: true }), fortgesetzt.expiresAt);
  await assert.rejects(renewRegisterSessionResult(kasse(erfolg({ resumed: true })).rufen, { resume: true }), /Ablaufzeitpunkt/);
});

test('reportRegisterConnectionLog schickt events und liest accepted/dropped', async () => {
  const bericht: ConnectionLogReport = {
    appVersion: '1.0.28', platform: 'android', osVersion: '14', model: 'Tab A9',
    events: [
      { at: 1_776_000_000_000, kind: 'call_failed', endpoint: 'renewRegisterSession', errorClass: 'no_connection', durationMs: 10_000, retryOkAfterMs: 5_000 },
      { at: 1_776_000_001_000, kind: 'calls', total: 40, failed: 2, medianMs: 180, maxMs: 9_000 },
      { at: 1_776_000_002_000, kind: 'session_resumed', afterMs: 95_000 },
      { at: 1_776_000_003_000, kind: 'session_ended', code: 'session_ended' },
    ],
  };
  const k = kasse(erfolg({ accepted: 3, dropped: 1 }));
  assert.deepEqual(await reportRegisterConnectionLog(k.rufen, bericht), { accepted: 3, dropped: 1 });
  assert.equal(k.aufrufe[0]?.url, `${POS_BASE_URL}/reportRegisterConnectionLog`);
  const { cashregisterId, ...rest } = params(k.aufrufe[0]!);
  assert.equal(cashregisterId, 'kasse-1');
  assert.deepEqual(rest, bericht);
});

test('reportRegisterConnectionLog: eine Antwort ohne Zahlen ist ein Antwortfehler', async () => {
  const k = kasse(erfolg({ accepted: 'drei' }));
  await assert.rejects(reportRegisterConnectionLog(k.rufen, { appVersion: '1', platform: 'web', events: [] }), /accepted/);
});

test('connectionErrorClass: je Klasse ein Fall', () => {
  const netz = (timedOut: boolean, causeCode?: string) => new KasseneckNetworkError('renewRegisterSession', timedOut, 10_000, causeCode ? { causeCode } : {});
  assert.equal(connectionErrorClass(netz(true)), 'timeout');
  assert.equal(connectionErrorClass(netz(true, 'ENOTFOUND')), 'timeout');
  assert.equal(connectionErrorClass(netz(false, 'ENOTFOUND')), 'dns');
  assert.equal(connectionErrorClass(netz(false, 'EAI_AGAIN')), 'dns');
  for (const c of ['CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_SSL_WRONG_VERSION_NUMBER', 'EPROTO']) {
    assert.equal(connectionErrorClass(netz(false, c)), 'tls', c);
  }
  assert.equal(connectionErrorClass(netz(false, 'ECONNREFUSED')), 'no_connection');
  assert.equal(connectionErrorClass(netz(false)), 'no_connection');
  assert.equal(connectionErrorClass(new KasseneckHttpError('createReceipt', 503, 'text/html', 'server-error')), 'http_503');
  assert.equal(connectionErrorClass(new KasseneckHttpError('createReceipt', 200, 'text/html', 'not-json')), 'http_200');
  assert.equal(connectionErrorClass(new KasseneckAuthError('Token nicht erhalten')), 'token');
  for (const code of ['not_found', 'internal_translation_error', 'dialect_mismatch', 'response_translation_failed', 'route_missing']) {
    assert.equal(connectionErrorClass(new KasseneckApiError('createReceipt', 'x', {}, code)), 'edge', code);
  }
  assert.equal(connectionErrorClass(new KasseneckApiError('createReceipt', 'x', {}, 'session_expired')), 'other');
  assert.equal(connectionErrorClass(new KasseneckApiError('createReceipt', 'x', {}, 'validation')), 'other');
  assert.equal(connectionErrorClass(new Error('irgendwas')), 'other');
  assert.equal(connectionErrorClass('text'), 'other');
});

test('posKeepScreenOn ohne Wert → signed_in', () => {
  assert.deepEqual([...KEEP_SCREEN_ON], ['always', 'signed_in', 'never']);
  assert.ok((POS_DEVICE_OPTIONAL_CHOICES as readonly string[]).includes('keepScreenOn'));
  assert.equal(posKeepScreenOn(undefined), 'signed_in');
  assert.equal(posKeepScreenOn({}), 'signed_in');
  assert.equal(posKeepScreenOn({ keepScreenOn: '' }), 'signed_in');
  for (const w of KEEP_SCREEN_ON) assert.equal(posKeepScreenOn({ keepScreenOn: w }), w);
});

test('Texte: network.offline_retrying und die Beschriftungen von keepScreenOn', () => {
  assert.equal((MESSAGES as Record<string, { text: string } | undefined>)['network.offline_retrying']?.text, 'Keine Verbindung – die Kasse versucht es weiter.');
  for (const k of ['settings.keep_screen_on', 'settings.keep_screen_on_always', 'settings.keep_screen_on_signed_in', 'settings.keep_screen_on_never']) {
    assert.ok((LABELS as Record<string, { text: string } | undefined>)[k]?.text, k);
  }
});
