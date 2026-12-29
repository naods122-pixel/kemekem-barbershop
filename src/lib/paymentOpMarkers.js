// Persistent "unresolved financial operation" markers for the admin approve / reject actions.
//
// WHY: the production approve_payment / reject_payment functions take no row lock and their UPDATEs are not guarded by
// `status = 'pending'`. A second request for the same payment (after a page refresh, a second tab, a "retry" after a
// timeout) can therefore overwrite the first one. Whether an earlier request is still on its way to the database or
// already ran cannot be told from the browser. So:
//
//   * a marker is written to the browser's localStorage BEFORE the financial RPC is sent (claim), not after;
//   * it is scoped by ADMINISTRATOR identity and PAYMENT id (one storage key per pair), so it survives a refresh,
//     a sign-out and a later sign-in by the same administrator, and never locks (or unlocks) anybody else's session;
//   * it is removed only when the authoritative records SETTLE the operation (payment decided / server refused);
//     an unchanged "pending" payment does not settle it — it does not prove the earlier request failed;
//   * if the marker cannot be written (storage blocked / full / failing) or cannot be read back, the caller must NOT
//     send the RPC: protection that cannot be stored is not allowed to silently switch itself off;
//   * a corrupt marker counts as a marker (fail closed).
//
// Storage is injected for tests; the default is window.localStorage looked up lazily on every call.

const PREFIX = 'kemekem.payop.v2|';

export const MARKER_PHASE = Object.freeze({ SENDING: 'sending', UNRESOLVED: 'unresolved' });

export function markerKey(adminId, paymentId) {
  return `${PREFIX}${encodeURIComponent(String(adminId))}|${encodeURIComponent(String(paymentId))}`;
}

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function newToken() {
  const c = globalThis.crypto;
  try { if (c && typeof c.randomUUID === 'function') return c.randomUUID(); } catch { /* fall through */ }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

function parseMarker(raw, adminId, paymentId) {
  try {
    const m = JSON.parse(raw);
    if (m && typeof m === 'object' && m.v === 2 && String(m.adminId) === String(adminId) && String(m.paymentId) === String(paymentId)
        && (m.action === 'approve' || m.action === 'reject')) return m;
  } catch { /* corrupt */ }
  // Something is stored under this key but it is not a valid marker: that still means "an operation may be open".
  return { v: 2, corrupt: true, adminId: String(adminId), paymentId: String(paymentId), action: null, phase: MARKER_PHASE.UNRESOLVED, startedAt: null, token: null };
}

export function createPaymentMarkerStore(getStorage = defaultStorage) {
  const store = () => { try { return getStorage() || null; } catch { return null; } };

  /** @returns {{ok:true, marker:(object|null)} | {ok:false, reason:string}} */
  function get(adminId, paymentId) {
    const s = store();
    if (!s) return { ok: false, reason: 'storage_unavailable' };
    try {
      const raw = s.getItem(markerKey(adminId, paymentId));
      return { ok: true, marker: raw === null || raw === undefined ? null : parseMarker(raw, adminId, paymentId) };
    } catch { return { ok: false, reason: 'storage_unreadable' }; }
  }

  /** All markers of ONE administrator, keyed by payment id. */
  function listFor(adminId) {
    const s = store();
    if (!s) return { ok: false, reason: 'storage_unavailable', markers: {} };
    const prefix = `${PREFIX}${encodeURIComponent(String(adminId))}|`;
    const markers = {};
    try {
      for (let i = 0; i < s.length; i++) {
        const key = s.key(i);
        if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
        let paymentId;
        try { paymentId = decodeURIComponent(key.slice(prefix.length)); } catch { continue; }
        markers[paymentId] = parseMarker(s.getItem(key), adminId, paymentId);
      }
      return { ok: true, markers };
    } catch { return { ok: false, reason: 'storage_unreadable', markers: {} }; }
  }

  function write(marker) {
    const s = store();
    if (!s) return false;
    const key = markerKey(marker.adminId, marker.paymentId);
    const text = JSON.stringify(marker);
    try {
      s.setItem(key, text);
      return s.getItem(key) === text; // a silently dropped write must not count
    } catch { return false; }
  }

  /**
   * Writes the marker for an operation about to be sent. Refuses when a marker already exists or the store cannot be
   * read / written / read back — in all those cases the caller must not send the RPC.
   */
  function claim({ adminId, paymentId, action }) {
    if (adminId === null || adminId === undefined || adminId === '') return { ok: false, reason: 'no_admin_identity' };
    const cur = get(adminId, paymentId);
    if (!cur.ok) return { ok: false, reason: cur.reason };
    if (cur.marker) return { ok: false, reason: 'marker_exists', marker: cur.marker };
    const marker = { v: 2, adminId: String(adminId), paymentId: String(paymentId), action, phase: MARKER_PHASE.SENDING, startedAt: Date.now(), token: newToken() };
    if (!write(marker)) { try { store()?.removeItem(markerKey(adminId, paymentId)); } catch { /* ignore */ } return { ok: false, reason: 'storage_unwritable' }; }
    // another tab that claimed at the same moment would have replaced ours: only the holder of the stored token may send
    const back = get(adminId, paymentId);
    if (!back.ok || !back.marker || back.marker.token !== marker.token) return { ok: false, reason: 'claim_lost' };
    return { ok: true, marker };
  }

  function update(adminId, paymentId, patch) {
    const cur = get(adminId, paymentId);
    if (!cur.ok || !cur.marker || cur.marker.corrupt) return { ok: false, reason: cur.ok ? 'no_marker' : cur.reason };
    return { ok: write({ ...cur.marker, ...patch }) };
  }

  function remove(adminId, paymentId) {
    const s = store();
    if (!s) return { ok: false, reason: 'storage_unavailable' };
    try { s.removeItem(markerKey(adminId, paymentId)); return { ok: s.getItem(markerKey(adminId, paymentId)) === null }; } catch { return { ok: false, reason: 'storage_unwritable' }; }
  }

  // ── token-owned operations (Rev3) ────────────────────────────────────────────────────────────────────────────
  // A marker belongs to the ONE attempt whose claim wrote it (its `token`). Settling an attempt must never touch a
  // marker that another attempt (another tab, a later sign-in, ...) has written under the same key. NOTE: localStorage
  // has no compare-and-set, so "read, compare token, then write/remove" is best-effort protection against a stale
  // writer — it is NOT an atomic lock and does not serialise anything across tabs or browsers.

  /** Updates the marker only when it still carries `token`. A different token, a corrupt marker or no marker: nothing is written. */
  function updateOwned(adminId, paymentId, token, patch) {
    const cur = get(adminId, paymentId);
    if (!cur.ok) return { ok: false, reason: cur.reason };
    if (!cur.marker) return { ok: false, reason: 'no_marker' };
    if (cur.marker.corrupt || cur.marker.token !== token) return { ok: false, reason: 'not_owner' };
    return { ok: write({ ...cur.marker, ...patch, token: cur.marker.token }) };
  }

  /**
   * Removes the marker only when it still carries `token` (null matches only the corrupt marker that was read earlier).
   * No marker at all is success (`absent: true`). A marker with another token is left exactly as it is.
   */
  function removeOwned(adminId, paymentId, token) {
    const cur = get(adminId, paymentId);
    if (!cur.ok) return { ok: false, reason: cur.reason };
    if (!cur.marker) return { ok: true, absent: true };
    if (cur.marker.token !== token) return { ok: false, reason: 'not_owner' };
    return remove(adminId, paymentId);
  }

  return { get, listFor, claim, update, remove, updateOwned, removeOwned };
}
