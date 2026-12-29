// An admin approve / reject, wrapped in the persistent unresolved-operation marker (paymentOpMarkers.js).
//
// Order of events (the whole point of Rev2):
//   0. confirm that the authenticated identity is still the administrator who started this (Rev3)
//   1. read the payment (pre-read, read-only)
//   2. inside ONE critical section (the app's authentication queue, so no sign-in / sign-out can run in the middle):
//        a. confirm the identity again, b. WRITE THE MARKER (scoped by administrator id + payment id, stamped with this
//        attempt's token) and read it back — if that fails, STOP: no RPC is sent, c. confirm the identity AGAIN
//        immediately before sending; if it changed, remove ONLY the marker this attempt wrote (nothing was sent) and stop,
//        d. send the RPC once, e. confirm the identity once more when the answer arrives
//   3. read the records back (only if the identity is unchanged) and judge the outcome
//   4. remove the marker ONLY when the outcome is settled by the records / by an authoritative refusal AND the marker still
//      carries this attempt's token; an uncertain or unverified outcome leaves the marker in place (across refresh,
//      sign-out and the same administrator's next sign-in). A marker with another token is never updated or removed.
//
// localStorage is NOT an atomic lock: nothing here serialises two tabs, two browsers or two administrators. The token
// check is best-effort protection against a stale writer; real concurrency safety needs the database (see
// LIMITATIONS_AND_BACKEND_REQUIREMENTS.md, B2).
//
// There is deliberately NO "allow a new attempt" function: while production approve_payment / reject_payment have no
// row lock and no status-guarded UPDATE, a new request for a payment whose earlier request may still be in flight is
// exactly what must not happen. The only way out of an unresolved marker is a READ that shows a decision.

import { runPaymentAction, checkPaymentOutcome, settlesMarker, PAYMENT_OUTCOME } from './adminPaymentActions.js';
import { MARKER_PHASE } from './paymentOpMarkers.js';

export const MARKER_STATE = Object.freeze({ NONE: 'none', REMOVED: 'removed', KEPT: 'kept', REMOVE_FAILED: 'remove_failed', EXISTING: 'existing', NOT_OWNER: 'not_owner' });

/** The authenticated user id according to the Supabase client (null when there is no session or it cannot be read). */
export async function currentAuthUserId(supabase) {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    const id = data?.session?.user?.id;
    return id === undefined || id === null || String(id) === '' ? null : String(id);
  } catch { return null; }
}

/**
 * @param getCurrentAdminId optional async () => id|null — the CURRENT authenticated identity (default: the client's own
 *                          session). It must equal `adminId` at the start, before the claim, immediately before the RPC and
 *                          again when the answer arrives; anything else (including "cannot tell") counts as a change.
 * @param runExclusive      optional (fn) => Promise — runs the critical section through the app's authentication queue.
 */
export async function runMarkedPaymentAction({ supabase, store, adminId, action, paymentId, reason, getCurrentAdminId, runExclusive }) {
  const whoAmI = typeof getCurrentAdminId === 'function' ? getCurrentAdminId : () => currentAuthUserId(supabase);
  const stillAdmin = async () => {
    try { const id = await whoAmI(); return id !== null && id !== undefined && String(id) !== '' && adminId !== null && adminId !== undefined && String(id) === String(adminId); } catch { return false; }
  };
  const notSent = (why) => ({ outcome: PAYMENT_OUTCOME.NOT_SENT, reason: why, sent: false, payment: null, booking: null, marker: MARKER_STATE.NONE, claimFailure: null });

  // 0. before anything is read or written
  if (!(await stillAdmin())) return notSent('identity_changed');

  let claimed = null;        // the marker THIS attempt wrote (carries this attempt's token)
  let claimFailure = null;
  let removedBecauseNotSent = null;
  let outcome;
  try {
    outcome = await runPaymentAction({
      supabase, action, paymentId, reason, runExclusive,
      beforeSend: async () => {
        if (!(await stillAdmin())) return { ok: false, reason: 'identity_changed' };                  // before claiming the marker
        const c = store.claim({ adminId, paymentId, action });
        if (!c.ok) { claimFailure = c; return { ok: false, reason: c.reason }; }
        claimed = c.marker;
        if (!(await stillAdmin())) {                                                                    // immediately before the RPC
          // Certain that nothing was sent: remove ONLY the marker this attempt wrote.
          removedBecauseNotSent = store.removeOwned(adminId, paymentId, claimed.token);
          return { ok: false, reason: 'identity_changed' };
        }
        return { ok: true };
      },
      afterSend: () => stillAdmin(),                                                                    // when the answer arrives
    });
  } catch (e) {
    // A programming error. If the marker was already written the RPC may have been sent: the marker STAYS.
    outcome = { outcome: PAYMENT_OUTCOME.UNCERTAIN, reason: 'internal_error', error: { message: String(e?.message || e), code: '' }, sent: claimed !== null, payment: null, booking: null };
  }

  let marker = claimFailure && claimFailure.reason === 'marker_exists' ? MARKER_STATE.EXISTING : MARKER_STATE.NONE;
  if (claimed) {
    if (outcome.outcome === PAYMENT_OUTCOME.NOT_SENT) {
      // nothing was sent: this attempt's own marker goes away (and only that one)
      const r = removedBecauseNotSent || store.removeOwned(adminId, paymentId, claimed.token);
      marker = r.ok ? MARKER_STATE.REMOVED : (r.reason === 'not_owner' ? MARKER_STATE.NOT_OWNER : MARKER_STATE.REMOVE_FAILED);
    } else if (settlesMarker(outcome)) {
      const r = store.removeOwned(adminId, paymentId, claimed.token);
      marker = r.ok ? MARKER_STATE.REMOVED : (r.reason === 'not_owner' ? MARKER_STATE.NOT_OWNER : MARKER_STATE.REMOVE_FAILED);
    } else {
      const r = store.updateOwned(adminId, paymentId, claimed.token, { phase: MARKER_PHASE.UNRESOLVED, lastOutcome: outcome.outcome, lastReason: outcome.reason || null, updatedAt: Date.now() });
      marker = r.ok || r.reason !== 'not_owner' ? MARKER_STATE.KEPT : MARKER_STATE.NOT_OWNER;
    }
  }
  return { ...outcome, marker, claimFailure };
}

/**
 * Read-only reconciliation of an unresolved marker. Never sends a financial RPC.
 * The marker is removed only when (a) the records show a decision, (b) the identity that is signed in now is still the
 * administrator the marker belongs to — before and after the read — and (c) the marker still carries the token that was read.
 */
export async function checkMarkedPayment({ supabase, store, adminId, paymentId, getCurrentAdminId }) {
  const whoAmI = typeof getCurrentAdminId === 'function' ? getCurrentAdminId : () => currentAuthUserId(supabase);
  const stillAdmin = async () => {
    try { const id = await whoAmI(); return id !== null && id !== undefined && String(id) !== '' && String(id) === String(adminId); } catch { return false; }
  };
  const idle = (reason, marker) => ({ outcome: PAYMENT_OUTCOME.UNCERTAIN, reason, settled: false, marker, payment: null, booking: null, readFailed: false, paymentMissing: false });
  const g = store.get(adminId, paymentId);
  if (!g.ok) return idle('marker_storage_unreadable', MARKER_STATE.KEPT);
  if (!g.marker) return { ...idle('no_marker', MARKER_STATE.NONE), settled: true };
  if (!(await stillAdmin())) return idle('identity_changed', MARKER_STATE.KEPT);
  const r = await checkPaymentOutcome({ supabase, action: g.marker.action, paymentId });
  if (!(await stillAdmin())) return { ...r, settled: false, reason: 'identity_changed', marker: MARKER_STATE.KEPT, payment: null, booking: null };
  let marker = MARKER_STATE.KEPT;
  if (r.settled) {
    const rm = store.removeOwned(adminId, paymentId, g.marker.token);
    marker = rm.ok ? MARKER_STATE.REMOVED : (rm.reason === 'not_owner' ? MARKER_STATE.NOT_OWNER : MARKER_STATE.REMOVE_FAILED);
  } else store.updateOwned(adminId, paymentId, g.marker.token, { phase: MARKER_PHASE.UNRESOLVED, lastCheckedAt: Date.now(), lastObservation: r.reason });
  return { ...r, marker };
}
