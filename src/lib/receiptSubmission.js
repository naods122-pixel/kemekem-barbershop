// Safe receipt submission for the normal booking payment flow.
//
// WHAT THE BACKEND ALLOWS TODAY (backend's verbatim production copy and live inspection — not changed here):
//   * Storage bucket `payment-receipts` (private). Customers have INSERT and SELECT policies on objects whose first
//     folder is their own auth.uid(). There is NO UPDATE and NO DELETE policy, so `upsert: true` over an existing
//     path is refused, and a customer can never replace or remove an uploaded object.
//   * attach_receipt(payment, path, mime, size): stores the path when the payment has none; answers 'ok' when the
//     same path is already stored; answers 'already_submitted' when a DIFFERENT path is stored (it keeps the old one).
//     It takes no row lock, so two simultaneous calls with different paths can both read "no receipt yet" and the
//     later write wins. The frontend cannot prevent that; it can only detect it afterwards (record check below).
//
// WHAT THIS MODULE GUARANTEES ON THE FRONTEND SIDE
//   1. The customer's session is checked (a) before anything happens, (b) right before the upload and (c) right before
//      the attach RPC. If the signed-in user is not the user this submission was started for, NOTHING is sent.
//   2. The authoritative payment/booking records are read BEFORE anything is uploaded. If the booking is expired or
//      no longer pending, or a receipt is already on file, NOTHING is uploaded and nothing is attached.
//   3. Every upload goes to a NEW, unique, never-reused path with upsert:false. A storage conflict is an error, never
//      "proof the upload worked".
//   4. An object uploaded by an earlier, uncertain attempt is re-used ONLY when ALL of these hold: it was uploaded by
//      the same customer, for the same booking and the same payment, AND the SHA-256 of the bytes of the file selected
//      NOW equals the SHA-256 of the bytes that were uploaded. Name / size / date / type are never identity. If the
//      content identity cannot be established (no Web Crypto, unreadable file, size mismatch), the files are NOT
//      assumed to be identical: a new object is uploaded.
//   5. The RPC answer is classified (rpcOutcome.js: only a recognised, authoritative database refusal is a rejection;
//      a connection error, a gateway error, an unknown code or a missing answer is UNCERTAIN) and validated strictly
//      (bookingResults.js). After every answer, and after every uncertain transport result, the payment record is read
//      again and THE RECORD DECIDES whether this file is the receipt on file.
//   6. 'ok' from the server with a record that cannot be read back is UNVERIFIED — never an unconditional success.
//      'already_submitted' with a record that cannot be read back is EXISTING_UNVERIFIED (Rev3): the retry information is kept,
//      nothing is shown as submitted, and a VERIFIED existing receipt (kind EXISTING, verified:true) stays a different outcome.
//   7. No automatic retries. One call = at most one upload and one attach.

import { parseAttachResponse, ATTACH_KIND } from './bookingResults.js';
import { isHoldLiveOnServer } from './holdStatus.js';
import { classifyRpcResult, callRpc, RPC_KIND } from './rpcOutcome.js';

export const RECEIPT_BUCKET = 'payment-receipts';

export const RECEIPT = Object.freeze({
  ATTACHED: 'attached',            // this file is the receipt on the payment record (verified from the record)
  EXISTING: 'existing',            // another receipt is on file (VERIFIED from the record); it was kept; this file is NOT claimed as the receipt
  EXISTING_UNVERIFIED: 'existing_unverified', // the server said 'already_submitted' but the record could not be read back: NOT confirmed either way
  EXPIRED: 'expired',
  NOT_PENDING: 'not_pending',
  MALFORMED: 'malformed',          // the answer was unusable and the record could not settle it
  UNCERTAIN: 'uncertain',          // outcome not established (transport failure / unreadable or contradicting record)
  UNVERIFIED: 'unverified',        // the server said 'ok' but the record could not be read back: NOT a confirmed success
  FAILED: 'failed',                // a definite failure; nothing was attached by this call
  CANNOT_VERIFY: 'cannot_verify',  // the pre-upload record read failed; nothing was uploaded
  SESSION_CHANGED: 'session_changed', // the signed-in customer is no longer the one this submission belongs to
});

const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/**
 * Content identity of the selected file: `sha256:<hex>` of its BYTES, plus the bytes themselves (so that exactly the
 * hashed bytes are uploaded). `{ fingerprint: null }` when it cannot be established — never a metadata guess.
 */
export async function readFileIdentity(file) {
  try {
    if (!file || typeof file.arrayBuffer !== 'function') return { fingerprint: null, bytes: null, reason: 'no_arrayBuffer' };
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (!subtle || typeof subtle.digest !== 'function') return { fingerprint: null, bytes: null, reason: 'no_webcrypto' };
    const bytes = await file.arrayBuffer();
    if (!bytes || typeof bytes.byteLength !== 'number') return { fingerprint: null, bytes: null, reason: 'unreadable' };
    if (typeof file.size === 'number' && bytes.byteLength !== file.size) return { fingerprint: null, bytes: null, reason: 'size_mismatch' };
    const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return { fingerprint: `sha256:${Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('')}`, bytes };
  } catch {
    return { fingerprint: null, bytes: null, reason: 'unreadable' };
  }
}

/** `sha256:<hex>` of the file's bytes, or null when the content identity cannot be established. */
export async function fileFingerprint(file) {
  return (await readFileIdentity(file)).fingerprint;
}

export function defaultUniqueId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  if (c && typeof c.getRandomValues === 'function') {
    const b = c.getRandomValues(new Uint8Array(16));
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

/** `<uid>/<bookingId>/<paymentId>-<unique>.<ext>` — the first folder must be the user's id (storage policy). */
export function newReceiptPath({ userId, bookingId, paymentId, file, makeId = defaultUniqueId }) {
  const fromName = String(file?.name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
  const ext = MIME_EXT[file?.type] || fromName || 'bin';
  const id = String(makeId()).replace(/[^A-Za-z0-9-]/g, '');
  return `${userId}/${bookingId}/${paymentId}-${id}.${ext}`;
}

/** The signed-in user's id according to the client's own session. null when unknown. */
export async function currentSessionUserId(supabase) {
  try {
    const r = await supabase.auth.getSession();
    const id = r?.data?.session?.user?.id;
    return id === undefined || id === null ? null : String(id);
  } catch {
    return null;
  }
}

/** Reads the authoritative payment + booking rows (customer RLS: own rows only). Never throws; malformed rows are unreadable. */
export async function readPaymentState(supabase, bookingId, paymentId) {
  try {
    const [p, b] = await Promise.all([
      supabase.from('payments').select('*').eq('id', paymentId).maybeSingle(),
      supabase.from('bookings').select('*').eq('id', bookingId).maybeSingle(),
    ]);
    if (!p || !b || typeof p !== 'object' || typeof b !== 'object' || p.error || b.error) return { ok: false };
    const payment = p.data || null;
    const booking = b.data || null;
    if (payment && (typeof payment !== 'object' || Array.isArray(payment) || String(payment.id) !== String(paymentId))) return { ok: false };
    if (booking && (typeof booking !== 'object' || Array.isArray(booking) || String(booking.id) !== String(bookingId))) return { ok: false };
    return { ok: true, payment, booking };
  } catch {
    return { ok: false };
  }
}

/** A retry record is usable only for the same customer, booking and payment (and a path inside that folder). */
function retryBelongsHere(retry, { userId, bookingId, paymentId }) {
  return !!(retry && retry.uploaded && typeof retry.path === 'string'
    && String(retry.userId) === String(userId) && String(retry.bookingId) === String(bookingId) && String(retry.paymentId) === String(paymentId)
    && retry.path.startsWith(`${userId}/${bookingId}/${paymentId}-`));
}

function judgeBeforeUpload(state, bookingId, retryHere, sameContent) {
  const { payment, booking } = state;
  if (!payment || !booking || String(payment.booking_id) !== String(bookingId)) return { kind: RECEIPT.NOT_PENDING, reason: 'not_found' };
  if (booking.status === 'expired') return { kind: RECEIPT.EXPIRED, reason: 'booking_expired' };
  if (booking.status !== 'pending_payment') return { kind: RECEIPT.NOT_PENDING, reason: 'booking_not_pending' };
  if (payment.status !== 'pending') return { kind: RECEIPT.NOT_PENDING, reason: 'payment_not_pending' };
  if (payment.receipt_path) {
    // Our own earlier attempt may have landed after all (uncertain answer, then the customer pressed again). It is "this
    // file" only when the content identity of what is selected now equals what was uploaded then.
    if (retryHere && retryHere.path === payment.receipt_path) {
      return sameContent
        ? { kind: RECEIPT.ATTACHED, verified: true, reason: 'earlier_attempt_landed', path: retryHere.path }
        : { kind: RECEIPT.EXISTING, verified: true, reason: 'earlier_attempt_landed_other_or_unidentified_file', path: retryHere.path };
    }
    return { kind: RECEIPT.EXISTING, verified: true, reason: 'receipt_already_on_file' };
  }
  return null;
}

/**
 * One submission attempt. Never throws, never retries.
 * @param retry  the `retry` object returned by a previous UNCERTAIN / UNVERIFIED / FAILED(attach) attempt, or null. It is
 *               honoured only for the same customer, booking, payment AND file content (SHA-256).
 * @param getCurrentUserId  optional async () => id|null; defaults to the client's own session (supabase.auth.getSession).
 */
export async function submitReceipt({ supabase, userId, bookingId, paymentId, file, retry = null, makeId = defaultUniqueId, getCurrentUserId }) {
  const sessionIsStillOurs = async () => {
    try {
      const id = getCurrentUserId ? await getCurrentUserId() : await currentSessionUserId(supabase);
      return id !== null && id !== undefined && String(id) !== '' && userId !== null && userId !== undefined && String(id) === String(userId);
    } catch { return false; }
  };
  const scope = { userId, bookingId, paymentId };

  // 0. the customer this submission belongs to must still be the signed-in customer
  if (!(await sessionIsStillOurs())) return { kind: RECEIPT.SESSION_CHANGED, stage: 'start', retry };

  // 1. what is selected, by content (never by metadata)
  const identity = await readFileIdentity(file);
  const retryHere = retryBelongsHere(retry, scope) ? retry : null;
  const sameContent = !!(retryHere && identity.fingerprint && retryHere.fingerprint && retryHere.fingerprint === identity.fingerprint);

  // 2. authoritative state first — before a single byte is uploaded
  const pre = await readPaymentState(supabase, bookingId, paymentId);
  if (!pre.ok) return { kind: RECEIPT.CANNOT_VERIFY, stage: 'pre', retry };
  const verdict = judgeBeforeUpload(pre, bookingId, retryHere, sameContent);
  if (verdict) return { ...verdict, payment: pre.payment, booking: pre.booking, retry: null };

  // 3. the database clock (not this device's) must still call the hold alive; unknown (null) falls through because
  //    attach_receipt makes the final decision on the server.
  if ((await isHoldLiveOnServer(supabase, bookingId)) === false) {
    return { kind: RECEIPT.EXPIRED, reason: 'hold_over_by_server_clock', payment: pre.payment, booking: pre.booking, retry: null };
  }

  // 4. upload to a unique immutable path — or reuse the object this same customer already uploaded for this same
  //    booking+payment with byte-identical content
  let path;
  if (sameContent) {
    path = retryHere.path;
  } else {
    if (!(await sessionIsStillOurs())) return { kind: RECEIPT.SESSION_CHANGED, stage: 'upload', retry, payment: pre.payment, booking: pre.booking };
    path = newReceiptPath({ userId, bookingId, paymentId, file, makeId });
    // When the content identity is known, exactly the hashed bytes are uploaded.
    let body = file;
    if (identity.bytes && typeof Blob === 'function') { try { body = new Blob([identity.bytes], { type: file.type }); } catch { body = file; } }
    let uploadError = null;
    try {
      const res = await supabase.storage.from(RECEIPT_BUCKET).upload(path, body, { upsert: false, contentType: file.type });
      uploadError = res?.error || null;
    } catch (e) {
      uploadError = e || new Error('upload failed');
    }
    if (uploadError) {
      // Includes "already exists": that is a conflict, NOT a successful upload. Nothing was attached.
      return { kind: RECEIPT.FAILED, stage: 'upload', error: uploadError, payment: pre.payment, booking: pre.booking, retry: null };
    }
  }
  const nextRetry = { path, fingerprint: identity.fingerprint, userId, bookingId, paymentId, uploaded: true };

  // 5. the session is checked again immediately before the financial RPC
  if (!(await sessionIsStillOurs())) return { kind: RECEIPT.SESSION_CHANGED, stage: 'attach', path, retry: nextRetry, payment: pre.payment, booking: pre.booking };

  // 6. attach once
  const { res } = await callRpc(() => supabase.rpc('attach_receipt', {
    p_payment_id: paymentId,
    p_receipt_path: path,
    p_receipt_mime_type: file.type,
    p_receipt_size_bytes: file.size,
  }));
  const c = classifyRpcResult(res);

  // 7. the record, read again, is what settles it
  const post = await readPaymentState(supabase, bookingId, paymentId);
  const base = { path, payment: post.ok ? post.payment : null, booking: post.ok ? post.booking : null, retry: nextRetry, code: c.code };

  if (c.kind === RPC_KIND.REFUSED) return { ...base, kind: RECEIPT.FAILED, stage: 'attach', error: c.error };

  // Only a well-formed success answer is parsed; an uncertain answer's body is never trusted.
  const parsed = c.kind === RPC_KIND.OK ? parseAttachResponse(res.data) : null;
  if (parsed?.kind === ATTACH_KIND.EXPIRED) return { ...base, kind: RECEIPT.EXPIRED, reason: 'server_says_expired', retry: null };
  if (parsed?.kind === ATTACH_KIND.NOT_PENDING) return { ...base, kind: RECEIPT.NOT_PENDING, reason: 'server_says_not_pending', retry: null };

  if (post.ok) {
    const onFile = post.payment && post.payment.receipt_path;
    if (onFile === path) return { ...base, kind: RECEIPT.ATTACHED, verified: true, retry: null };
    if (onFile) {
      // Another receipt is the one on record. If the RPC had just said 'ok' for OUR path, something else won a race
      // (the RPC takes no lock): report it, never claim our file.
      return { ...base, kind: RECEIPT.EXISTING, verified: true, replaced: parsed?.kind === ATTACH_KIND.OK, reason: parsed?.kind === ATTACH_KIND.OK ? 'another_receipt_won_race' : 'receipt_already_on_file', retry: null };
    }
    if (post.booking && post.booking.status === 'expired') return { ...base, kind: RECEIPT.EXPIRED, reason: 'booking_expired_after', retry: null };
    if (post.booking && post.booking.status !== 'pending_payment') return { ...base, kind: RECEIPT.NOT_PENDING, reason: 'booking_not_pending_after', retry: null };
    // No receipt on the record although the booking is still pending.
    if (parsed?.kind === ATTACH_KIND.MALFORMED) return { ...base, kind: RECEIPT.MALFORMED, reason: parsed.reason };
    if (parsed) return { ...base, kind: RECEIPT.UNCERTAIN, reason: 'record_disagrees_with_answer' };
    return { ...base, kind: RECEIPT.UNCERTAIN, reason: 'not_on_record_yet' }; // the request may still arrive late
  }

  // The record could not be read back.
  if (parsed?.kind === ATTACH_KIND.OK) return { ...base, kind: RECEIPT.UNVERIFIED, verified: false, reason: 'server_ok_but_record_unreadable' };
  // 'already_submitted' only says that SOME receipt was on file when the server looked. Without the record we do not know
  // whose it is or whether it still is: not a submission, not a confirmed existing receipt. The retry information stays.
  if (parsed?.kind === ATTACH_KIND.ALREADY_SUBMITTED) return { ...base, kind: RECEIPT.EXISTING_UNVERIFIED, verified: false, reason: 'server_says_already_submitted_record_unreadable' };
  if (parsed?.kind === ATTACH_KIND.MALFORMED) return { ...base, kind: RECEIPT.MALFORMED, reason: parsed.reason };
  return { ...base, kind: RECEIPT.UNCERTAIN, reason: 'transport_failure_and_record_unreadable' };
}
