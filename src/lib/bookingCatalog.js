// Stage A frontend Rev3 (observation O-2): the booking wizard may only offer, and the app may only WRITE, services and
// barbers that the DATABASE returned in this page session.
//
// Why: the public website starts with built-in sample content (services s1..s6, barbers b1..b3 such as "Dawit Mekonnen")
// and replaces it when the database answers. The booking and reschedule wizards used the same list, so a customer who was
// quick (or on a slow network, or right after a reload, or when the request failed) could choose a sample barber and the
// app wrote barber_id 'b1' into a real booking. The public sections keep their appearance; only the TRANSACTIONAL lists
// come from here.
//
// Pure helpers (no React, no module-level state) so every rule is unit-testable.

export const CATALOG_STATUS = Object.freeze({ LOADING: 'loading', READY: 'ready', ERROR: 'error' });
export const CATALOG_REQUEST_TIMEOUT_MS = 12000;   // a catalogue that has not arrived by then is treated as failed (Retry is offered)

const isId = (v) => (typeof v === 'string' && v.trim() !== '') || (typeof v === 'number' && Number.isFinite(v));
const isObj = (r) => r !== null && typeof r === 'object' && !Array.isArray(r);
const sameId = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);

// The same shapes the public sections use (App.jsx maps database rows exactly like this).
export const mapServiceRow = (s) => ({ id: s.id, name: s.name, desc: s.description, price: s.price, duration: s.duration, iconName: s.icon_name });
export const mapTeamRow = (b) => ({ id: b.id, name: b.name, role: b.role, bio: b.bio, img: b.img });

/**
 * Turns the two database answers into a catalogue, or refuses.
 * A failed request, a non-array answer or ONE record without an id and a name refuses the whole answer: a record we cannot
 * identify must never become a choosable item. An EMPTY list is a valid answer (the shop has no services/barbers online).
 * @returns {{ ok: true, services: object[], team: object[] } | { ok: false, reason: string }}
 */
export function readCatalog(servicesRes, teamRes) {
  for (const [label, res] of [['services', servicesRes], ['team', teamRes]]) {
    if (!res || res.error) return { ok: false, reason: `${label}: request failed` };
    if (!Array.isArray(res.data)) return { ok: false, reason: `${label}: unexpected answer` };
    const bad = res.data.findIndex((r) => !isObj(r) || !isId(r.id) || typeof r.name !== 'string' || r.name.trim() === '');
    if (bad !== -1) return { ok: false, reason: `${label}: record ${bad + 1} has no usable id or name` };
  }
  return { ok: true, services: servicesRes.data.map(mapServiceRow), team: teamRes.data.map(mapTeamRow) };
}

/**
 * Is a selection safe to write? 'any' is allowed for the barber only when the catalogue has barbers (it is resolved to a
 * real barber before anything is written).
 * @returns {{ ok: true } | { ok: false, reason: 'not-ready' | 'service' | 'barber' }}
 */
export function checkSelection(catalog, { serviceId, barberId } = {}) {
  if (!catalog || catalog.status !== CATALOG_STATUS.READY) return { ok: false, reason: 'not-ready' };
  if (!(catalog.services || []).some((s) => sameId(s.id, serviceId))) return { ok: false, reason: 'service' };
  if (barberId === 'any') return (catalog.team || []).length ? { ok: true } : { ok: false, reason: 'barber' };
  if (!(catalog.team || []).some((b) => sameId(b.id, barberId))) return { ok: false, reason: 'barber' };
  return { ok: true };
}

/** Booking is possible only with a ready catalogue that has at least one service and one barber. */
export const catalogUsable = (catalog) => !!catalog && catalog.status === CATALOG_STATUS.READY && (catalog.services || []).length > 0 && (catalog.team || []).length > 0;

/** Numbers catalogue requests so an older answer can never overwrite a newer one. */
export function createLatestOnly() {
  let last = 0;
  return { begin: () => ++last, isLatest: (n) => n === last };
}
