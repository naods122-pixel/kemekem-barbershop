// Classifies the answer of a financial RPC (attach_receipt / approve_payment / reject_payment).
//
// Rev1 treated EVERY error that carried a non-empty `code` as "the server definitely refused". That is wrong:
//   * SQLSTATE class 08 (08006 connection_failure, 08000, 08003, 08001 ...) means the CONNECTION broke — the function may
//     or may not have run and committed;
//   * PostgREST / gateway / proxy errors (HTTP 502, 503, 504, 408 ...) and many other codes say nothing about whether the
//     request was executed;
//   * a missing / undefined / malformed response says nothing at all — it is never success.
//
// Rev2 rule: a rejection is established ONLY by a RECOGNISED, AUTHORITATIVE database refusal — a code from the short
// allow-list below (the function itself raised, or the database refused the statement before changing anything) that
// does not come with a transport-level HTTP status. Everything else is UNCERTAIN, and the caller must establish the
// outcome from the authoritative records (never from the error text, never from the lack of a response).
//
// Nothing here is ever retried; this module only reads an answer.

export const RPC_KIND = Object.freeze({
  OK: 'ok',               // a well-formed success answer (every status field 2xx, `error` explicitly null)
  REFUSED: 'refused',     // a recognised, authoritative database refusal: the function raised / the statement was refused
  UNCERTAIN: 'uncertain', // transport failure, connection error, gateway error, unrecognised code, malformed / missing answer
});

/**
 * SQLSTATEs (and PostgREST codes) that mean "the database looked at the request and refused it; nothing was changed".
 * Deliberately short. Anything not listed is UNCERTAIN.
 *   P0001  raise_exception (what attach_receipt / approve_payment / reject_payment raise: 'Payment not found.', ...)
 *   42501  insufficient_privilege (RLS / function privilege)
 *   23502 23503 23505 23514   integrity constraint violations (statement refused)
 *   22001 22003 22P02         the argument values were rejected before anything ran
 *   42883  undefined_function   PGRST202  function not found in the schema cache
 */
export const AUTHORITATIVE_REFUSAL_CODES = Object.freeze(new Set([
  'P0001', '42501', '23502', '23503', '23505', '23514', '22001', '22003', '22P02', '42883', 'PGRST202',
]));

const STATUS_FIELDS_ERROR = ['status', 'statusCode', 'httpStatus'];
const STATUS_FIELDS_RESPONSE = ['status', 'statusCode', 'httpStatus'];

function parseStatus(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') { const m = /^\s*(\d{1,3})(?:\s|$)/.exec(v); return m ? Number(m[1]) : null; }
  return null;
}

/** EVERY HTTP-status-like value the answer carries (error.status, error.statusCode, res.status ...), not just the first. */
function allStatusesOf(error, res) {
  const out = [];
  if (error && typeof error === 'object') for (const k of STATUS_FIELDS_ERROR) { const n = parseStatus(error[k]); if (n !== null) out.push(n); }
  if (res && typeof res === 'object') for (const k of STATUS_FIELDS_RESPONSE) { const n = parseStatus(res[k]); if (n !== null) out.push(n); }
  return out;
}

/** A transport-level HTTP status: the answer came from the network / a gateway, not from the function. */
export function isTransportStatus(status) {
  if (status === null || status === undefined) return false;
  return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
}

/**
 * @param {*} res  whatever the client call returned (may be undefined, null, a string, an object without `error` ...)
 * @returns {{kind:string, reason:string, error:(object|null), code:string, status:(number|null)}}
 *
 * Rev3 strictness:
 *   * SUCCESS needs an explicit `error === null` (not undefined, not false, not 0, not ''), and no status field that is not 2xx.
 *   * a transport-failure status in ANY status field (error.status, error.statusCode, res.status ...) makes the answer
 *     UNCERTAIN, even when other fields disagree and even when the code is an authoritative refusal code.
 */
export function classifyRpcResult(res) {
  const uncertain = (reason, extra = {}) => ({ kind: RPC_KIND.UNCERTAIN, reason, error: null, code: '', status: null, ...extra });
  if (res === null || res === undefined || typeof res !== 'object') return uncertain('no_response');
  if (!('error' in res)) return uncertain('malformed_response', { status: allStatusesOf(null, res)[0] ?? null });
  const raw = res.error;

  if (raw === null) {
    const statuses = allStatusesOf(null, res);
    const bad = statuses.find((n) => n < 200 || n > 299);
    if (bad !== undefined) return uncertain('unexpected_http_status', { status: bad });
    return { kind: RPC_KIND.OK, reason: 'ok', error: null, code: '', status: statuses[0] ?? null };
  }
  // Present but not an explicit null: `undefined`, `false`, `0`, '' are not "no error" — the answer is malformed.
  if (raw === undefined || raw === false || raw === 0 || raw === '') return uncertain('malformed_error_field', { status: allStatusesOf(null, res)[0] ?? null });

  const error = typeof raw === 'object' ? raw : { message: String(raw), code: '' };
  const statuses = allStatusesOf(error, res);
  const transport = statuses.find(isTransportStatus);
  const code = typeof error.code === 'string' ? error.code.trim().toUpperCase() : '';
  const status = transport !== undefined ? transport : (statuses[0] ?? null);
  if (transport !== undefined) return { kind: RPC_KIND.UNCERTAIN, reason: 'transport_http_status', error, code, status };
  if (code === '') return { kind: RPC_KIND.UNCERTAIN, reason: 'no_error_code', error, code, status };
  if (code.startsWith('08')) return { kind: RPC_KIND.UNCERTAIN, reason: 'connection_exception', error, code, status };
  if (AUTHORITATIVE_REFUSAL_CODES.has(code)) return { kind: RPC_KIND.REFUSED, reason: 'authoritative_refusal', error, code, status };
  return { kind: RPC_KIND.UNCERTAIN, reason: 'unrecognised_error_code', error, code, status };
}

/** Wraps a client call so that a thrown exception (network failure, abort, ...) becomes an UNCERTAIN answer. */
export async function callRpc(fn) {
  try {
    return { res: await fn(), threw: false };
  } catch (e) {
    return { res: { data: null, error: { message: String(e?.message || e), code: '' } }, threw: true };
  }
}
