// Approve / reject a payment, with the outcome established from the authoritative records.
//
// Production functions (backend's verbatim copy): approve_payment(p_payment_id) and reject_payment(p_payment_id,
// p_reason) are admin-only SECURITY DEFINER procedures that SELECT the payment (status='pending'), then UPDATE the
// payment and its booking. They take NO row lock and the UPDATE is not guarded by `status='pending'`, so two admins
// (or two tabs, or a "retry" of a request that is still in flight) can both pass the check; the later transaction's
// values are the ones that stay. The frontend cannot fix that (see LIMITATIONS_AND_BACKEND_REQUIREMENTS.md, B2).
// What it does:
//   * refuses to start an action for a payment that is no longer pending (pre-read);
//   * calls `beforeSend` (the persistent unresolved-operation marker, paymentOpMarkers.js) right before the RPC and
//     does NOT send it when that fails;
//   * sends the RPC ONCE and never retries by itself;
//   * classifies the answer with rpcOutcome.js: only a recognised, authoritative database refusal is a rejection; a
//     connection error (SQLSTATE class 08), a gateway / timeout error, an unrecognised code, a malformed answer or NO
//     answer is UNCERTAIN — never success and never failure;
//   * reads the payment and booking back; THE RECORDS decide APPLIED / CONFLICT. A payment that still reads 'pending',
//     or that cannot be found, or that cannot be read, leaves the operation UNRESOLVED (a payment that is still
//     pending does not prove the request failed: it may still be on its way);
//   * a valid success answer whose records cannot be read back is UNVERIFIED, not APPLIED.

import { classifyRpcResult, callRpc, RPC_KIND } from './rpcOutcome.js';

export const PAYMENT_ACTION = Object.freeze({ APPROVE: 'approve', REJECT: 'reject' });

export const PAYMENT_OUTCOME = Object.freeze({
  APPLIED: 'applied',                 // the RECORD shows the decision this admin asked for
  ALREADY_DECIDED: 'already_decided', // not pending at the pre-read; no RPC was sent
  CONFLICT: 'conflict',               // the record shows the OPPOSITE decision (someone else, or a race)
  DECIDED: 'decided',                 // the record shows a decision, but the requested action is not known (corrupt marker)
  FAILED: 'failed',                   // the server refused authoritatively (nothing changed by this call), or no such payment
  NOT_SENT: 'not_sent',               // the safety marker could not be stored: the RPC was NOT sent
  UNVERIFIED: 'unverified',           // the server answered "success" but the records could not be read back
  UNCERTAIN: 'uncertain',             // not established — the operation stays UNRESOLVED
});

const EXPECTED = {
  approve: { payment: 'approved', booking: 'confirmed' },
  reject: { payment: 'rejected', booking: 'payment_rejected' },
};

/** True for the outcomes after which the unresolved-operation marker may be removed. */
export function settlesMarker(outcome) {
  const o = typeof outcome === 'string' ? outcome : outcome?.outcome;
  return o === PAYMENT_OUTCOME.APPLIED || o === PAYMENT_OUTCOME.CONFLICT || o === PAYMENT_OUTCOME.DECIDED
    || o === PAYMENT_OUTCOME.FAILED || o === PAYMENT_OUTCOME.ALREADY_DECIDED || o === PAYMENT_OUTCOME.NOT_SENT;
}

/** Reads payment + its booking (admin RLS). Never throws. A malformed row counts as unreadable. */
export async function readPaymentAndBooking(supabase, paymentId) {
  try {
    const p = await supabase.from('payments').select('*').eq('id', paymentId).maybeSingle();
    if (!p || typeof p !== 'object' || p.error) return { ok: false };
    const payment = p.data || null;
    if (!payment) return { ok: true, payment: null, booking: null };
    if (typeof payment !== 'object' || Array.isArray(payment) || String(payment.id) !== String(paymentId) || typeof payment.status !== 'string') return { ok: false };
    const b = await supabase.from('bookings').select('*').eq('id', payment.booking_id).maybeSingle();
    if (!b || typeof b !== 'object' || b.error) return { ok: false };
    const booking = b.data || null;
    if (booking && (typeof booking !== 'object' || Array.isArray(booking) || String(booking.id) !== String(payment.booking_id))) return { ok: false };
    return { ok: true, payment, booking };
  } catch {
    return { ok: false };
  }
}

/**
 * Judges what the records say about an action that was requested. `state` comes from readPaymentAndBooking.
 * `action` may be null (a corrupt marker): any decision then counts as DECIDED.
 */
export function judgeState(action, state) {
  if (action !== null && !EXPECTED[action]) throw new TypeError(`unknown payment action: ${action}`);
  if (!state || !state.ok) return { outcome: PAYMENT_OUTCOME.UNCERTAIN, reason: 'records_unreadable' };
  // A SUCCESSFUL read that returns no payment is not "the payment is still pending" — it establishes nothing.
  if (!state.payment) return { outcome: PAYMENT_OUTCOME.UNCERTAIN, reason: 'payment_not_found' };
  const status = state.payment.status;
  if (status === 'approved' || status === 'rejected') {
    if (action === null) return { outcome: PAYMENT_OUTCOME.DECIDED, reason: `payment_is_${status}` };
    const want = EXPECTED[action];
    if (status === want.payment) {
      // The payment carries the requested decision. (The booking may legitimately have moved on — e.g. a customer
      // cancelled afterwards — so a different booking status is reported, not treated as failure.)
      return { outcome: PAYMENT_OUTCOME.APPLIED, bookingMatches: !!state.booking && state.booking.status === want.booking };
    }
    return { outcome: PAYMENT_OUTCOME.CONFLICT, reason: `payment_is_${status}` };
  }
  // 'pending' (or anything else): it does NOT prove that an earlier request failed.
  return { outcome: PAYMENT_OUTCOME.UNCERTAIN, reason: 'still_pending' };
}

/**
 * One action, once. Never throws for server / network problems, never retries.
 * @param beforeSend optional async () => (true | {ok:true} | false | {ok:false, reason}) — called after the pre-read and
 *                   immediately before the RPC; anything but success means the RPC is NOT sent (outcome NOT_SENT).
 * @returns {Promise<{outcome:string, reason?:string, error?:any, code?:string, payment?:object|null, booking?:object|null,
 *                    verified?:boolean, bookingMatches?:boolean, sent:boolean}>}
 */
export async function runPaymentAction({ supabase, action, paymentId, reason, beforeSend, afterSend, runExclusive }) {
  if (!EXPECTED[action]) throw new TypeError(`unknown payment action: ${action}`);

  const pre = await readPaymentAndBooking(supabase, paymentId);
  if (pre.ok) {
    if (!pre.payment) return { outcome: PAYMENT_OUTCOME.FAILED, reason: 'payment_not_found', payment: null, booking: null, sent: false };
    if (pre.payment.status !== 'pending') {
      return { outcome: PAYMENT_OUTCOME.ALREADY_DECIDED, reason: `payment_is_${pre.payment.status}`, payment: pre.payment, booking: pre.booking, sent: false };
    }
  }
  // (if the pre-read failed we still go on: the server function is the authority and refuses non-pending payments)

  // Rev3: everything from "may we send?" to "the answer arrived" runs as ONE critical section. The caller can pass
  // `runExclusive` (the app's authentication queue) so that no sign-in / sign-out can run in the middle of it.
  const critical = typeof runExclusive === 'function' ? runExclusive : (fn) => fn();
  const section = await critical(async () => {
    if (typeof beforeSend === 'function') {
      let r;
      try { r = await beforeSend(); } catch { r = { ok: false, reason: 'before_send_threw' }; }
      const ok = r === true || (r && typeof r === 'object' && r.ok === true);
      if (!ok) return { notSent: (r && typeof r === 'object' && r.reason) || 'before_send_refused' };
    }
    const { res: answer } = await callRpc(() => (action === PAYMENT_ACTION.APPROVE
      ? supabase.rpc('approve_payment', { p_payment_id: paymentId })
      : supabase.rpc('reject_payment', { p_payment_id: paymentId, p_reason: String(reason || '').trim() })));
    // The RPC has been sent. Was it still the same administrator when the answer came back?
    let sameAfter = true;
    if (typeof afterSend === 'function') {
      try { const v = await afterSend(); sameAfter = v === true || (v && typeof v === 'object' && v.ok === true); } catch { sameAfter = false; }
    }
    return { res: answer, sameAfter };
  });
  if (section.notSent !== undefined) {
    return { outcome: PAYMENT_OUTCOME.NOT_SENT, reason: section.notSent, payment: pre.ok ? pre.payment : null, booking: pre.ok ? pre.booking : null, sent: false };
  }
  const res = section.res;
  const c = classifyRpcResult(res);

  if (!section.sameAfter) {
    // The administrator changed while the request was in flight. Records read under another identity prove nothing about
    // this request, so none are read. A recognised refusal still means "nothing was changed"; anything else may have run.
    if (c.kind === RPC_KIND.REFUSED) return { outcome: PAYMENT_OUTCOME.FAILED, error: c.error, reason: c.reason, code: c.code, sent: true, payment: null, booking: null, identityChanged: true };
    return { outcome: PAYMENT_OUTCOME.UNCERTAIN, reason: 'identity_changed_after_send', error: c.error, answerReason: c.reason, code: c.code, sent: true, payment: null, booking: null, identityChanged: true };
  }

  const post = await readPaymentAndBooking(supabase, paymentId);
  const carry = { payment: post.ok ? post.payment : null, booking: post.ok ? post.booking : null, code: c.code, sent: true };

  if (c.kind === RPC_KIND.REFUSED) {
    // A recognised authoritative refusal: the function raised, its transaction rolled back. Show the current state anyway.
    return { outcome: PAYMENT_OUTCOME.FAILED, error: c.error, reason: c.reason, ...carry };
  }
  if (c.kind === RPC_KIND.OK) {
    if (!post.ok) return { outcome: PAYMENT_OUTCOME.UNVERIFIED, reason: 'success_answer_but_records_unreadable', verified: false, ...carry };
    const j = judgeState(action, post);
    // A success answer next to a record that still says 'pending' / has no payment is contradictory: not settled.
    return { ...j, verified: j.outcome === PAYMENT_OUTCOME.APPLIED || j.outcome === PAYMENT_OUTCOME.CONFLICT, ...carry };
  }
  // UNCERTAIN answer (connection error, gateway error, timeout, unrecognised code, malformed or missing answer):
  // the request may or may not have been executed. Only the records can say; if they cannot be read it stays UNCERTAIN.
  const j = judgeState(action, post);
  return { ...j, error: c.error, answerReason: c.reason, verified: j.outcome === PAYMENT_OUTCOME.APPLIED || j.outcome === PAYMENT_OUTCOME.CONFLICT, ...carry };
}

/**
 * Manual "check status" for an unresolved action: READ-ONLY.
 * `settled` is true only when the records show a decision; a pending payment, a missing payment or an unreadable
 * record never settles anything.
 */
export async function checkPaymentOutcome({ supabase, action, paymentId }) {
  const state = await readPaymentAndBooking(supabase, paymentId);
  const j = judgeState(action ?? null, state);
  const settled = j.outcome === PAYMENT_OUTCOME.APPLIED || j.outcome === PAYMENT_OUTCOME.CONFLICT || j.outcome === PAYMENT_OUTCOME.DECIDED;
  return { ...j, settled, payment: state.ok ? state.payment : null, booking: state.ok ? state.booking : null, readFailed: !state.ok, paymentMissing: state.ok && !state.payment };
}
