// Stage A frontend Rev3 (finding F-1): "one appointment per customer per day", defined exactly like the database.
//
// An appointment occupies its day only while it is ACTIVE, which is what the booking_availability view contains:
//   * status 'confirmed', or
//   * status 'pending_payment' while its 30-minute hold is live BY THE DATABASE CLOCK.
// payment_rejected, expired, cancelled, completed and lapsed holds never block a day, so after a rejection or an expiry the
// customer can book that day again (the backend already allows it: Claude A's root-cause report, section 5).
//
// The customer is the signed-in (anonymous) identity, customer_id = auth user id — the key of the backend's row-level
// security and of the Stage A Rev6 server rule. Phone numbers are not verified and are not used: a phone rule would let
// anyone block another person's day by typing their number.
//
// The backend stays authoritative. This is the instant check before anything is written; the refusal that the Rev6
// server rule raises is recognised by isDayRuleRefusal() (SQLSTATE + hint) and shown in the customer's language.

const sameId = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);

/**
 * Instant pre-check over the bookings already on screen. Only CONFIRMED rows block here: whether a pending hold is still
 * live is decided by the database clock, which findActiveBookingOnDay() asks right after (never this device's clock).
 */
export function blocksDayLocally(b, { customerId, date, excludeId = null }) {
  if (!b || !customerId || !sameId(b.customerId, customerId)) return false;
  if (b.date !== date || sameId(b.id, excludeId)) return false;
  return b.status === 'confirmed';
}

/**
 * The database check, read-only, through the customer's own row-level security.
 * @returns {Promise<{ active: boolean, activeIds: Array, failed: boolean }>}  failed = could not be established (nothing is
 *          assumed; the caller refuses to continue and shows a generic retry message).
 */
export async function findActiveBookingOnDay(client, { customerId, date, excludeId = null }) {
  if (!customerId || !date) return { active: false, activeIds: [], failed: true };
  try {
    const { data, error } = await client
      .from('bookings')
      .select('id, status')
      .eq('customer_id', customerId)
      .eq('booking_date', date)
      .in('status', ['confirmed', 'pending_payment']);
    if (error || !Array.isArray(data)) return { active: false, activeIds: [], failed: true };
    const rows = data.filter((r) => r && !sameId(r.id, excludeId));
    const confirmed = rows.filter((r) => r.status === 'confirmed').map((r) => r.id);
    const pending = rows.filter((r) => r.status === 'pending_payment').map((r) => r.id);
    let live = [];
    if (pending.length) {
      const view = await client.from('booking_availability').select('id').in('id', pending);
      if (view.error || !Array.isArray(view.data)) return { active: confirmed.length > 0, activeIds: confirmed, failed: confirmed.length === 0 };
      const inView = view.data.map((r) => r && r.id);
      live = pending.filter((id) => inView.some((v) => sameId(v, id)));
    }
    const activeIds = [...confirmed, ...live];
    return { active: activeIds.length > 0, activeIds, failed: false };
  } catch {
    return { active: false, activeIds: [], failed: true };
  }
}

// The server rule of Stage A Rev6 (Claude A, FRONTEND_RPC_CONTRACT_REV6.md, verified on staging 2026-12-17): EVERY refusal of the
// rule - create_pending_booking, the customer's and the administrator's booking PATCH, approve_payment on a lapsed or expired
// hold, a direct insert - is HTTP 400 with SQLSTATE P0001 and the machine-readable hint below. The message differs per operation
// and is for display only (it may be translated later), so it is never parsed: the refusal is recognised by code + hint.
// Any other P0001 (e.g. "This time slot is not available.") is NOT this rule and is still shown as the server wrote it.
export const DAY_RULE_SQLSTATE = 'P0001';
export const DAY_RULE_HINT = 'kemekem:one_active_appointment_per_day';
export const isDayRuleRefusal = (error) => !!error && typeof error === 'object'
  && typeof error.code === 'string' && error.code.trim().toUpperCase() === DAY_RULE_SQLSTATE
  && error.hint === DAY_RULE_HINT;

/**
 * The owner-approved exemption (Stage A Rev6 contract s.1): bookings whose customer_id is an administrator - the shop's walk-ins
 * made through this website by a VERIFIED administrator - are not limited to one per day. The server exempts them by
 * customer_id in admin_users; the client pre-checks follow the same rule so they never block what the server allows.
 *   * a new booking by a verified administrator: its customer_id will be the administrator -> exempt;
 *   * a reschedule: exempt only when the booking being moved is the administrator's own (customer_id = the administrator);
 *     an administrator moving someone else's booking is checked (the server refuses that with its administrator message);
 *   * not verified (or the check has not finished), no user, or a booking that cannot be identified -> NOT exempt.
 */
export function isDayRuleExempt({ isVerifiedAdmin, userId, rescheduling = false, bookingCustomerId = null } = {}) {
  if (isVerifiedAdmin !== true || userId === null || userId === undefined || userId === '') return false;
  if (!rescheduling) return true;
  return sameId(bookingCustomerId, userId);
}
