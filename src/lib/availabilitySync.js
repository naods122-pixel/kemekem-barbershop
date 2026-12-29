// Stage A correction: keep the customer's and the administrator's picture of BLOCKED and BOOKED slots faithful to the
// database. Pure helpers (no React, no module-level state) so every rule is unit-testable with a fake client.
//
// Rules implemented here:
//   * the database answer REPLACES what was held for the same barber/date scope — an empty answer clears it;
//   * a failed, malformed, slow or thrown request is reported as { ok:false } and NEVER read as "nothing is blocked";
//   * both queries for one availability picture succeed or the whole picture is refused (no half-fresh grids);
//   * Rev2: every individual record is validated — one malformed record makes the WHOLE answer { ok:false }, because a row we
//     cannot read might be exactly the one that blocks a slot (it must never be silently dropped and read as availability).

export const AVAILABILITY_REFRESH_MS = 20000;        // quiet refresh while the booking screen / blocked-slots admin tab is open
export const AVAILABILITY_REQUEST_TIMEOUT_MS = 12000; // a request that has not answered by then counts as failed
export const AVAILABILITY_STALE_AFTER_MS = 60000;     // quiet refreshes may fail for this long before the grid is withdrawn

export const slotKey = (barberId, date) => `${barberId}-${date}`;

// ── record validation (Rev2) ────────────────────────────────────────────────────────────────────────────────
const isId = (v) => (typeof v === 'string' && v.trim() !== '') || (typeof v === 'number' && Number.isFinite(v));
const isDateStr = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isTimeStr = (v) => typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v);
const isObj = (r) => r !== null && typeof r === 'object' && !Array.isArray(r);

// A blocked_slots record is usable only with a barber, a date and a time slot.
export const isValidBlockedRecord = (r) => isObj(r) && isId(r.barber_id) && isDateStr(r.blocked_date) && isTimeStr(r.time_slot);
// A booking_availability record is usable only with a barber and a time slot (id is optional: without it the row can never be
// mistaken for the booking being rescheduled, which is the safe side).
export const isValidBookedRecord = (r) => isObj(r) && isId(r.barber_id) && isTimeStr(r.time_slot);

// -> { ok:true } | { ok:false, reason }   (reason names the first bad record, never its content)
export function validateRecords(rows, isValid, label) {
  if (!Array.isArray(rows)) return { ok: false, reason: `${label}: malformed answer` };
  for (let i = 0; i < rows.length; i++) if (!isValid(rows[i])) return { ok: false, reason: `${label}: malformed record #${i + 1}` };
  return { ok: true };
}

// Strict version of groupBlockedRows for database answers: -> { ok:true, grouped } | { ok:false, reason }
export function parseBlockedRows(rows, label = 'blocked_slots') {
  const v = validateRecords(rows, isValidBlockedRecord, label);
  return v.ok ? { ok: true, grouped: groupBlockedRows(rows) } : v;
}

const isSlotRow = (r) => r && typeof r === 'object' && r.barber_id != null && r.blocked_date && r.time_slot;

// [{ barber_id, blocked_date, time_slot }, …] -> { "barberId-date": ["10:00", …] }  (duplicates and malformed rows dropped)
export function groupBlockedRows(rows) {
  const out = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isSlotRow(r)) continue;
    const key = slotKey(r.barber_id, r.blocked_date);
    if (!out[key]) out[key] = [];
    if (!out[key].includes(r.time_slot)) out[key].push(r.time_slot);
  }
  return out;
}

const sameList = (a = [], b = []) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

// Same keys and, per key, the same set of times (order of times is irrelevant).
export function sameSlotMap(a, b) {
  const ka = Object.keys(a || {}); const kb = Object.keys(b || {});
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameList(a[k], b[k]));
}

// Replace ONLY the entries named in scopeKeys by `fresh` (a key missing from `fresh` means "none": the entry is removed).
// Returns `prev` itself when nothing changes, so React state does not churn on every quiet refresh. Never mutates its input.
export function replaceSlotScope(prev, scopeKeys, fresh) {
  const base = prev || {}; let changed = false; const next = { ...base };
  for (const key of scopeKeys) {
    const want = fresh && fresh[key] && fresh[key].length ? [...fresh[key]] : null;
    const have = base[key] && base[key].length ? base[key] : null;
    if (!want && have) { delete next[key]; changed = true; }
    else if (want && !have) { next[key] = want; changed = true; }
    else if (want && have && !sameList(want, have)) { next[key] = want; changed = true; }
  }
  return changed ? next : prev;
}

// Which of `slots` can be chosen. A specific barber: not booked and not blocked for that barber. Any Available Barber:
// at least one REAL barber that is neither booked nor blocked for the slot.
export function computeAvailableSlots({ slots, barberId, date, teamIds, booked, blocked }) {
  const list = Array.isArray(slots) ? slots : [];
  if (barberId === 'any') {
    const ids = Array.isArray(teamIds) ? teamIds : [];
    return list.filter((slot) => ids.some((id) => {
      const k = slotKey(id, date);
      return !((booked && booked[k]) || []).includes(slot) && !((blocked && blocked[k]) || []).includes(slot);
    }));
  }
  const k = slotKey(barberId, date);
  const b = (booked && booked[k]) || []; const x = (blocked && blocked[k]) || [];
  return list.filter((slot) => !b.includes(slot) && !x.includes(slot));
}

export function withTimeout(promise, ms, label = 'request') {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms); });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

const reason = (e) => (e && (e.message || e.code)) || String(e);

// One availability picture for the selected barber (or every real barber for Any Available Barber) and date.
//   -> { ok:true, scopeKeys, booked:{key:[times]}, blocked:{key:[times]} }  — booked has an entry (maybe []) per scope key
//   -> { ok:false, reason }
export async function fetchAvailabilitySnapshot({ client, barberId, date, teamIds, excludeBookingId, timeoutMs = AVAILABILITY_REQUEST_TIMEOUT_MS }) {
  try {
    const any = barberId === 'any';
    const ids = any ? (Array.isArray(teamIds) ? teamIds : []) : [barberId];
    const scopeKeys = ids.map((id) => slotKey(id, date));
    if (!ids.length) return { ok: true, scopeKeys: [], booked: {}, blocked: {} };

    const bookedQ = any
      ? client.from('booking_availability').select('id, barber_id, time_slot').in('barber_id', ids).eq('booking_date', date)
      : client.from('booking_availability').select('id, barber_id, time_slot').eq('barber_id', barberId).eq('booking_date', date);
    const blockedQ = any
      ? client.from('blocked_slots').select('barber_id, blocked_date, time_slot').in('barber_id', ids).eq('blocked_date', date)
      : client.from('blocked_slots').select('barber_id, blocked_date, time_slot').eq('barber_id', barberId).eq('blocked_date', date);
    const [bookedRes, blockedRes] = await Promise.all([withTimeout(bookedQ, timeoutMs, 'booking_availability'), withTimeout(blockedQ, timeoutMs, 'blocked_slots')]);

    if (!bookedRes || bookedRes.error) return { ok: false, reason: `booking_availability: ${reason(bookedRes && bookedRes.error) || 'no answer'}` };
    if (!blockedRes || blockedRes.error) return { ok: false, reason: `blocked_slots: ${reason(blockedRes && blockedRes.error) || 'no answer'}` };
    const bookedCheck = validateRecords(bookedRes.data, isValidBookedRecord, 'booking_availability');
    if (!bookedCheck.ok) return bookedCheck;
    const blockedCheck = validateRecords(blockedRes.data, isValidBlockedRecord, 'blocked_slots');
    if (!blockedCheck.ok) return blockedCheck;

    const booked = {};
    for (const key of scopeKeys) booked[key] = [];
    for (const row of bookedRes.data) {
      if (row.id != null && row.id === excludeBookingId) continue;   // the booking being rescheduled never blocks its own slot
      const key = slotKey(row.barber_id, date);
      if (Object.prototype.hasOwnProperty.call(booked, key) && !booked[key].includes(row.time_slot)) booked[key].push(row.time_slot);
    }
    // valid rows for other barbers/dates (a loose server filter) are ignored; malformed ones were refused above
    const blocked = groupBlockedRows(blockedRes.data.filter((r) => scopeKeys.includes(slotKey(r.barber_id, r.blocked_date))));
    return { ok: true, scopeKeys, booked, blocked };
  } catch (e) {
    return { ok: false, reason: reason(e) };
  }
}

// Every blocked slot (administrator list). -> { ok:true, grouped } | { ok:false, reason }
export async function fetchAllBlockedSlots({ client, timeoutMs = AVAILABILITY_REQUEST_TIMEOUT_MS }) {
  try {
    const res = await withTimeout(client.from('blocked_slots').select('*'), timeoutMs, 'blocked_slots');
    if (!res || res.error) return { ok: false, reason: `blocked_slots: ${reason(res && res.error) || 'no answer'}` };
    return parseBlockedRows(res.data, 'blocked_slots');
  } catch (e) {
    return { ok: false, reason: reason(e) };
  }
}

// After an administrator's delete: read the table back and say what the DATABASE says about that one slot.
//   { status:'unblocked',    grouped }  the slot is not in the (valid) answer
//   { status:'still-blocked', grouped } the delete was acknowledged but the row is still there (e.g. row-level security)
//   { status:'unverified',   reason }   the read failed, timed out, threw or was malformed: nothing is known — never "success"
export async function verifySlotUnblocked({ client, barberId, date, time, timeoutMs = AVAILABILITY_REQUEST_TIMEOUT_MS }) {
  const res = await fetchAllBlockedSlots({ client, timeoutMs });
  if (!res.ok) return { status: 'unverified', reason: res.reason };
  const still = (res.grouped[slotKey(barberId, date)] || []).includes(time);
  return { status: still ? 'still-blocked' : 'unblocked', grouped: res.grouped };
}

// Orders concurrent blocked-slot requests: only an answer to the NEWEST request that has not been superseded is applied,
// so a slow, older answer can never overwrite a newer one.
export function createRequestOrder() {
  let issued = 0; let applied = 0;
  return {
    begin() { issued += 1; return issued; },
    accept(id) { if (id > applied) { applied = id; return true; } return false; },
  };
}
