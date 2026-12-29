// Is a pending-payment hold still alive? — answered by the DATABASE clock, never by the visitor's device.
//
// Why: a device clock can be an hour (or a day) off. The previous release compared `created_at` with
// Date.now() and then WROTE status='expired' to the bookings table; ChatGPT showed that a clock one hour ahead
// expired a fresh booking. Nothing the app writes may depend on the visitor's clock.
//
// How, with no database change: the existing `booking_availability` view (readable by anon/authenticated, already
// used for availability) contains a booking only while it is 'confirmed' OR 'pending_payment' and younger than 30
// minutes by the database's own now(). So a booking that the bookings table still says is 'pending_payment' but
// that is ABSENT from the view has, by the server clock, run out of time. This is a read-only check.
//
// Failures never mark anything stale: if either read fails (or answers in an unexpected shape) the booking is
// simply left as it is.

const VIEW = 'booking_availability';
const CHUNK = 100;

/**
 * @param supabase  the shared client
 * @param ids       ids of bookings the app currently believes are pending_payment
 * @returns {Promise<{ staleIds: Array, liveIds: Array, failed: boolean }>}
 */
export async function findServerStaleHolds(supabase, ids) {
  const unique = [...new Set((ids || []).filter((x) => x !== null && x !== undefined))];
  const staleIds = [];
  const liveIds = [];
  let failed = false;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK);
    try {
      const [statusRes, viewRes] = await Promise.all([
        supabase.from('bookings').select('id, status').in('id', chunk),
        supabase.from(VIEW).select('id').in('id', chunk),
      ]);
      if (statusRes?.error || viewRes?.error || !Array.isArray(statusRes?.data) || !Array.isArray(viewRes?.data)) {
        failed = true;
        continue;
      }
      const inView = new Set(viewRes.data.map((r) => r.id));
      for (const row of statusRes.data) {
        if (row.status !== 'pending_payment') continue; // already decided some other way; not ours to label
        (inView.has(row.id) ? liveIds : staleIds).push(row.id);
      }
    } catch {
      failed = true;
    }
  }
  return { staleIds, liveIds, failed };
}

/** Read-only liveness of ONE booking by the database clock: true / false, or null when it cannot be established. */
export async function isHoldLiveOnServer(supabase, bookingId) {
  try {
    const { data, error } = await supabase.from(VIEW).select('id').eq('id', bookingId);
    if (error || !Array.isArray(data)) return null;
    return data.some((r) => r.id === bookingId);
  } catch {
    return null;
  }
}
