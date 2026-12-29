// Booking time helpers (Release 1 — booking reliability).
//
// Two separate problems are solved here, both caused by treating a date-time as "the browser's local time":
//
//  1. bookings.created_at is `timestamp WITHOUT time zone` and holds UTC. PostgREST therefore sends it with no
//     offset ("2026-12-11T08:00:00.123456"). `new Date(thatString)` reads it as LOCAL time, so a browser in
//     Ethiopia (UTC+3) sees every hold as 180 minutes older than it is. parseDbTimestamp() reads an offset-less
//     value as UTC and leaves values that already carry an offset (Z, +00:00, +03:00 ...) exactly as they are.
//     Malformed values, including impossible offsets such as +99:99, give NaN.
//     IMPORTANT (Release 1 Rev1): nothing in the app WRITES anything based on this parser or on the visitor's
//     clock any more. A device clock can be wrong by minutes or hours; whether a hold is still alive is decided
//     by the database clock (see holdStatus.js). This parser is for reading/displaying database timestamps only.
//
//  2. "Today" and "is this appointment in the past" are decisions about the SHOP's calendar and clock
//     (Africa/Addis_Ababa), not the visitor's device. The shop calendar date is built from Intl formatToParts
//     (never from toISOString(), which is the UTC date, and never by string-splitting a locale format).
//
// Pure functions: every function takes `now` (a Date or epoch ms) so it can be tested for any time zone.
// Nothing here talks to the database.

export const SHOP_TIME_ZONE = 'Africa/Addis_Ababa';
// Ethiopia observes no daylight saving time; used ONLY if Intl cannot format the shop time zone at all.
const SHOP_FALLBACK_OFFSET_MINUTES = 180;

const pad2 = (n) => String(n).padStart(2, '0');

// ── 1. database timestamps ───────────────────────────────────────────────────

// YYYY-MM-DD[T| ]HH:MM[:SS[.ffffff]] followed by an optional offset: Z, +HH, +HHMM, +HH:MM
const DB_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * Epoch milliseconds for a database timestamp, or NaN when the value is not a date-time we can read.
 *  - no offset  -> UTC   (this is how PostgreSQL `timestamp without time zone` is used for created_at)
 *  - Z / offset -> honoured as written (timestamptz columns, and anything already converted)
 * Parsed by hand so the result does not depend on the browser's Date string parsing or on its time zone.
 */
export function parseDbTimestamp(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string') return NaN;
  const m = DB_TIMESTAMP.exec(value.trim());
  if (!m) return NaN;
  const [, y, mo, d, h, mi, s = '0', frac = '', zone] = m;
  const ms = frac ? Number((frac + '00').slice(0, 3)) : 0;
  const utc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), ms);
  // Date.UTC silently rolls impossible dates over (e.g. 2026-02-31); a database value never does.
  const check = new Date(utc);
  if (check.getUTCMonth() !== Number(mo) - 1 || check.getUTCDate() !== Number(d) || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return NaN;
  if (!zone || zone.toUpperCase() === 'Z') return utc;
  const sign = zone[0] === '-' ? -1 : 1;
  const digits = zone.slice(1).replace(':', '');
  const offH = Number(digits.slice(0, 2));
  const offM = Number(digits.slice(2) || 0);
  // Real UTC offsets run from -12:00 to +14:00 and minutes are 00-59. Anything else (e.g. +99:99) is not a time
  // zone: refuse the whole value instead of computing a wrong instant. (18:00 is the widest offset ISO 8601 /
  // java.time allow, so nothing legitimate is rejected.)
  if (offM > 59 || offH > 18 || (offH === 18 && offM !== 0)) return NaN;
  return utc - sign * (offH * 60 + offM) * 60000;
}

function toMs(now) {
  return now instanceof Date ? now.getTime() : Number(now);
}

// ── 2. the shop's calendar and clock ─────────────────────────────────────────

/** { year, month, day, hour, minute } (numbers) of `now` on the shop's wall clock. */
export function shopDateParts(now = Date.now(), timeZone = SHOP_TIME_ZONE) {
  const instant = new Date(toMs(now));
  if (Number.isNaN(instant.getTime())) throw new RangeError('shopDateParts: invalid date');
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
    const get = (type) => {
      const p = parts.find((x) => x.type === type);
      return p ? Number(p.value) : NaN;
    };
    const out = { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
    // Some engines report midnight as "24" even with hourCycle h23.
    if (out.hour === 24) out.hour = 0;
    if (Object.values(out).some((v) => !Number.isFinite(v))) throw new Error('incomplete parts');
    return out;
  } catch (err) {
    if (timeZone !== SHOP_TIME_ZONE) throw err;
    // Last resort for an engine without time zone support: the shop is a fixed UTC+3.
    const shifted = new Date(instant.getTime() + SHOP_FALLBACK_OFFSET_MINUTES * 60000);
    return {
      year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(), minute: shifted.getUTCMinutes(),
    };
  }
}

/** The shop's calendar date as YYYY-MM-DD — for <input type="date" min>. */
export function shopToday(now = Date.now(), timeZone = SHOP_TIME_ZONE) {
  const p = shopDateParts(now, timeZone);
  return `${String(p.year).padStart(4, '0')}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** The shop's wall clock as YYYY-MM-DDTHH:MM (lexicographically comparable). */
export function shopNowKey(now = Date.now(), timeZone = SHOP_TIME_ZONE) {
  const p = shopDateParts(now, timeZone);
  return `${shopToday(now, timeZone)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

/**
 * Has the appointment (booking_date "YYYY-MM-DD" + time_slot "HH:MM", both shop wall-clock values) started?
 * Same meaning as the old check — the appointment minute has begun — but on the shop's clock, so it gives the
 * same answer on every device. Unreadable input returns false (the booking stays visible).
 */
export function isShopAppointmentPast(dateStr, timeStr, now = Date.now(), timeZone = SHOP_TIME_ZONE) {
  if (typeof dateStr !== 'string' || typeof timeStr !== 'string') return false;
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const t = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!d || !t) return false;
  const hour = Number(t[1]);
  const minute = Number(t[2]);
  if (hour > 23 || minute > 59) return false;
  const apptKey = `${d[1]}-${d[2]}-${d[3]}T${pad2(hour)}:${pad2(minute)}`;
  return apptKey <= shopNowKey(now, timeZone);
}
