// Strict reading of what the attach_receipt RPC returned.
//
// The production function (backend's verbatim copy) is `RETURNS TABLE(result_status text, message text)` and
// answers with exactly ONE row:
//   'ok'                 the receipt path was stored now, or the very same path was already stored
//   'already_submitted'  a DIFFERENT receipt path is already stored on this payment — the new one was NOT used
//   'expired'            the 30-minute hold ran out (the function also marks the booking expired)
//   'error'              the booking is no longer pending_payment
// Anything else is not an answer we understand. A malformed answer is NEVER treated as success and NEVER as
// proof that nothing happened: the caller must look at the authoritative payment record (receiptSubmission.js).

export const ATTACH_KIND = Object.freeze({
  OK: 'ok',
  ALREADY_SUBMITTED: 'already_submitted',
  EXPIRED: 'expired',
  NOT_PENDING: 'not_pending',
  MALFORMED: 'malformed',
});

const KNOWN = { ok: ATTACH_KIND.OK, already_submitted: ATTACH_KIND.ALREADY_SUBMITTED, expired: ATTACH_KIND.EXPIRED, error: ATTACH_KIND.NOT_PENDING };

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @returns {{ kind: string, reason?: string }}  reason is only set for MALFORMED (for logs/tests, never shown).
 * Accepted shapes: an array with exactly one row, or a single row object. Rejected: empty, null, several rows
 * (even identical ones — a function that returns one row must not return two, and contradictory rows such as
 * ok + expired must never be resolved by picking one), non-objects, rows without a string result_status,
 * and statuses outside the four above.
 */
export function parseAttachResponse(data) {
  let rows;
  if (Array.isArray(data)) rows = data;
  else if (isPlainObject(data)) rows = [data];
  else return { kind: ATTACH_KIND.MALFORMED, reason: data == null ? 'no_data' : 'not_an_object' };

  if (rows.length === 0) return { kind: ATTACH_KIND.MALFORMED, reason: 'empty' };
  if (rows.length > 1) {
    const statuses = new Set(rows.map((r) => (isPlainObject(r) ? r.result_status : undefined)));
    return { kind: ATTACH_KIND.MALFORMED, reason: statuses.size > 1 ? 'contradictory_rows' : 'multiple_rows' };
  }
  const row = rows[0];
  if (!isPlainObject(row)) return { kind: ATTACH_KIND.MALFORMED, reason: 'row_not_an_object' };
  if (typeof row.result_status !== 'string') return { kind: ATTACH_KIND.MALFORMED, reason: 'status_missing' };
  const kind = Object.prototype.hasOwnProperty.call(KNOWN, row.result_status) ? KNOWN[row.result_status] : null;
  if (!kind) return { kind: ATTACH_KIND.MALFORMED, reason: 'unknown_status' };
  return { kind };
}
