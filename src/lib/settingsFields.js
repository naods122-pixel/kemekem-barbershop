// Stage A frontend Rev3.4 – Rev3.4.4: administrator settings are saved only from values the database actually returned.
//
// Up to Rev3.3 the Settings tab had three weaknesses:
//   1. Its fields were filled in once, when they first appeared. A field that appeared before the database answer had
//      arrived kept the website's built-in default text, and leaving that field saved the default over the real value.
//      A failed read left the defaults in place and saving still worked.
//   2. Leaving a field saved it even when nothing had been changed, and every save wrote the WHOLE group (all of hero,
//      all of about or all of contact) as this browser last knew it. One stale copy could undo another session's change
//      to a different field of the same group, and tabbing through the contact fields re-saved the opening hours.
//   3. An emptied booking-fee field was converted to the number 0 and saved.
// Rev3.4.1 closes what Rev3.4 left open:
//   4. Two saves that read the same column before either had written could still lose one change (in one browser, or
//      across sessions), and an older save could land after a newer one. Saves now run one at a time, in order, and every
//      write to shop_settings is CONDITIONAL on the row's updated_at still being the value just read. (Rev3.4.1 re-read and
//      merged a write that changed no row a bounded number of times; Rev3.4.3 replaces that by point 7.) A change made
//      elsewhere to the SAME field is
//      never overwritten without the administrator leaving the field again. Rev3.4.2: an edit of that field that was
//      already waiting in the queue when the conflict was found is refused too: only an action taken after it overwrites.
//   5. A missing settings row counted as "loaded", a save could silently create it again, and an update that changed no
//      row was reported as saved. A missing row now keeps saving off, nothing is ever inserted, and success is shown only
//      when the database returned exactly the one row it changed.
//
// Rev3.4.3 implements the backend's O-P2 interface contract (CLAUDE_B_INTERFACE_CONTRACT_O-P2.md):
//   6. updated_at is the server's version token. It is kept as the EXACT string PostgREST returned and compared only for
//      equality (a JS Date keeps milliseconds and would never match a microsecond token). The website never creates one
//      and never sends updated_at. Every save of an existing row of shop_settings, payment_settings and payment_methods is
//      UPDATE … WHERE id = <id> AND updated_at = <token>, returning the row; never an upsert, never an insert.
//   7. A write that changed no row is never retried with a new token by itself (that would re-apply the administrator's
//      edit without asking). It is explained: sign-in expired, record missing, changed by someone else (conflict), or not
//      permitted; a lost answer (network, timeout) is checked by reading the row again. The administrator's text is kept
//      in every case, and only a new action (leaving the field again) saves it.
// Rev3.4.4 (independent review of Rev3.4.3):
//   8. The gallery queued a whole gallery computed when a button was pressed, so two rapid deletions wrote [B, C] and
//      then the stale [A, C] on the new token, restoring A. It now queues the OPERATION on one look (applyGalleryOperation),
//      applied to the gallery as known when its turn comes; a gallery change by someone else stops queued operations.
//   9. A request that did not answer in time is never reported as "not saved" because an immediate re-read still shows
//      the old version: the database may still apply it. Its outcome stays unknown.
//
// This module holds the decisions; App.jsx and the Settings tab only call it.

export const SETTINGS_LOAD = Object.freeze({ LOADING: 'loading', LOADED: 'loaded', FAILED: 'failed', MISSING: 'missing' });

export const SETTINGS_NOT_LOADED_STATUS = 'Error: settings have not loaded. Nothing was saved.';
export const SETTINGS_ROW_MISSING_STATUS = 'Error: the settings record was not found. Nothing was saved and nothing was created.';
// Rev3.4.3: what an unsuccessful save tells the administrator (O-P2 contract §4–§5).
export const SETTINGS_ROW_CHANGED_STATUS = 'Error: these settings were just changed in another session. Nothing was saved; your text is kept. Leave the field again to save it.';
export const SETTINGS_SESSION_STATUS = 'Error: your sign-in has expired. Nothing was saved; your text is kept. Sign in again, then leave the field again to save it.';
export const SETTINGS_PERMISSION_STATUS = 'Error: this account is not allowed to change these settings. Nothing was saved; your text is kept.';
export const SETTINGS_UNKNOWN_STATUS = 'Error: the connection failed or the database did not answer in time, and it could not be confirmed whether the change was saved. Your text is kept; reload the page to check before saving again.';   // Rev3.4.4: also a timeout
export const SETTINGS_NOT_SAVED_STATUS = 'Error: the connection failed; the change was not saved. Your text is kept. Leave the field again to retry.';
export const SETTINGS_NO_VERSION_STATUS = 'Error: the settings record has no version token (the database is not prepared for this website version). Nothing was saved.';
export const SETTINGS_UNEXPECTED_STATUS = 'Error: the database gave an unexpected answer. Nothing was changed on this page.';
export const PAYMENT_SETTINGS_MISSING_STATUS = 'Error: payment settings are not configured (the record was not found). Nothing was saved.';
export const PAYMENT_METHOD_MISSING_STATUS = 'Error: this payment method was removed by another administrator. Nothing was saved; the list was reloaded.';

// How long one settings request may take before its outcome counts as unknown (it is then checked by reading again).
export const SETTINGS_REQUEST_TIMEOUT_MS = 15000;

// The conflict message names the value now stored (Rev3.4.2): the field itself keeps showing the administrator's text, so the
// message is where the administrator sees what the other session saved. Long text is shortened; a picture is not printed.
export function settingsConflictStatus(storedValue) {
  let shown;
  if (storedValue === null || storedValue === undefined || storedValue === '') shown = 'an empty value';
  else if (typeof storedValue === 'string' && storedValue.startsWith('data:')) shown = 'a different picture';
  else {
    const text = String(storedValue).replace(/\s+/g, ' ').trim();
    shown = `“${text.length > 80 ? `${text.slice(0, 79)}…` : text}”`;
  }
  return `Error: this field was just changed in another session to ${shown}. Nothing was saved; your text is kept. Leave the field again to save your text over it.`;
}


const GROUP_COLUMNS = Object.freeze({ shopName: 'shop_name', hero: 'hero', about: 'about', contact: 'contact' });

export const settingsColumnFor = (group) => {
  if (!Object.prototype.hasOwnProperty.call(GROUP_COLUMNS, group)) throw new Error(`Unknown settings group: ${group}`);
  return GROUP_COLUMNS[group];
};

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const norm = (v) => (v === undefined ? null : v);
const sameJson = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

// A read that answered with the row is 'loaded'. An answer WITHOUT the row is 'missing' (saving stays off: the row is
// never created by the website). A read that failed is 'failed', unless an earlier read already succeeded.
export function nextLoadState(prev, res) {
  if (res && !res.error) return res.data ? SETTINGS_LOAD.LOADED : SETTINGS_LOAD.MISSING;
  return prev === SETTINGS_LOAD.LOADED ? SETTINGS_LOAD.LOADED : SETTINGS_LOAD.FAILED;
}

// group: 'shopName' | 'hero' | 'about' | 'contact'. freshRow: the row from a read of that column just now.
export function buildSettingsPatch(group, key, value, freshRow) {
  const column = settingsColumnFor(group);
  if (column === 'shop_name') return { shop_name: value };
  const current = freshRow ? freshRow[column] : undefined;
  if (current !== undefined && current !== null && !isPlainObject(current)) {
    throw new Error(`shop_settings.${column} does not hold an object; nothing was saved`);
  }
  return { [column]: { ...(current || {}), [key]: value } };
}

export function applySettingsPatch(content, group, patch) {
  const column = settingsColumnFor(group);
  if (column === 'shop_name') return { ...content, shopName: patch.shop_name };
  return { ...content, [group]: { ...content[group], ...patch[column] } };
}

// The stored value of ONE field in a row (null when absent).
export function settingsKeyValue(row, group, key) {
  const column = settingsColumnFor(group);
  if (!row) return null;
  if (column === 'shop_name') return norm(row.shop_name);
  return isPlainObject(row[column]) ? norm(row[column][key]) : null;
}

// What one save does with the row it has just read (fresh) and the row this browser last read or wrote (known):
//   'missing'   no row: nothing is written and nothing is created
//   'unchanged' the field already holds this value: nothing to write
//   'conflict'  the field was changed elsewhere since this browser last saw it: nothing is written
//   'write'     write the patch (this field's key merged into the fresh column)
export function decideSettingsWrite(group, key, value, fresh, known) {
  if (!fresh) return { action: 'missing' };
  const freshValue = settingsKeyValue(fresh, group, key);
  if (sameJson(freshValue, value)) return { action: 'unchanged' };
  if (!sameJson(freshValue, settingsKeyValue(known, group, key))) return { action: 'conflict' };
  return { action: 'write', patch: buildSettingsPatch(group, key, value, fresh) };
}

// Rev3.4.2: the fields ('<group>.<key>') of ONE column whose stored value differs between two rows (e.g. this browser's last
// copy and the row just read). Used to stop edits of those fields that were queued before the change became known.
export function changedSettingsFields(column, before, after) {
  if (column === 'shop_name') return sameJson(before && before.shop_name, after && after.shop_name) ? [] : ['shopName.shopName'];
  const b = before && isPlainObject(before[column]) ? before[column] : {};
  const a = after && isPlainObject(after[column]) ? after[column] : {};
  return [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !sameJson(b[k], a[k])).sort().map((k) => `${column}.${k}`);
}

// Rev3.4.3: the four settings columns of shop_settings and the group each belongs to.
export const SETTINGS_COLUMNS = Object.freeze(['shop_name', 'hero', 'about', 'contact']);
export const settingsGroupFor = (column) => (column === 'shop_name' ? 'shopName' : column);

// A version token is the exact, non-empty string the server returned. It is never parsed, formatted or created here.
export const isVersionToken = (t) => typeof t === 'string' && t.length > 0;

// Value equality that does not depend on the key order the database returns jsonb in; numbers compare as numbers.
const canonical = (v) => {
  if (v === undefined || v === null) return 'null';
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
};
export const sameStoredValue = (a, b) => (typeof b === 'number' && a !== null && a !== undefined && a !== '' ? Number(a) === b : canonical(a) === canonical(b));

// Whether a row read from the server holds every value of a patch (used after a lost answer).
export const rowHolds = (row, patch) => !!row && Object.keys(patch).every((k) => sameStoredValue(row[k], patch[k]));

// The business columns (not id, not updated_at) whose value differs between two copies of one row.
export function changedRowColumns(before, after) {
  const b = before || {}; const a = after || {};
  return [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => k !== 'id' && k !== 'updated_at' && !sameStoredValue(b[k], a[k])).sort();
}

// O-P2 contract §4: what the answer to ONE conditional update means.
//   'saved' (exactly one row back) | 'zero-rows' | 'too-many' | 'session' | 'session-or-permission' (42501 on shop_settings:
//   decided by the sign-in state) | 'permission' | 'unknown' (no HTTP answer, status 0: network failure or timeout) | 'failed'
export function classifyWriteResult(res, table) {
  if (!res) return 'unknown';
  const { error, data } = res; const status = Number(res.status) || 0;
  if (error) {
    const code = String(error.code || '');
    if (status === 401 || code === 'PGRST301' || code === 'PGRST303') return 'session';
    if (code === '42501') return table === 'shop_settings' ? 'session-or-permission' : 'permission';
    if (status === 403) return 'permission';
    return status === 0 ? 'unknown' : 'failed';   // status 0: no HTTP answer (network failure, abort/timeout): outcome unknown
  }
  if (!Array.isArray(data)) return 'failed';
  if (data.length === 1) return 'saved';
  return data.length === 0 ? 'zero-rows' : 'too-many';
}

// O-P2 contract §4, 0-row procedure step 2 (after the sign-in check): the row read again decides.
export function interpretZeroRows({ row, readError, sentToken }) {
  if (readError) return 'unknown';
  if (!row) return 'missing';
  return row.updated_at !== sentToken ? 'conflict' : 'permission';
}

// O-P2 contract §4, lost answer: saved only if the version moved AND the row holds exactly what was sent.
// Rev3.4.4: a request that did not answer in time may still be applied after an immediate re-read, so an unchanged version
// then proves nothing: its outcome stays 'unknown' (never 'not-saved').
export function interpretUnknownOutcome({ row, readError, sentToken, patch, timedOut = false }) {
  if (readError) return 'unknown';
  if (!row) return 'missing';
  if (row.updated_at === sentToken) return timedOut ? 'unknown' : 'not-saved';
  return rowHolds(row, patch) ? 'saved' : 'conflict';
}

// The message for an unsuccessful outcome (a conflict on a field is named by settingsConflictStatus instead).
export function settingsFailureStatus(kind) {
  switch (kind) {
    case 'conflict': return SETTINGS_ROW_CHANGED_STATUS;
    case 'missing': return SETTINGS_ROW_MISSING_STATUS;
    case 'session': return SETTINGS_SESSION_STATUS;
    case 'permission': return SETTINGS_PERMISSION_STATUS;
    case 'unknown': return SETTINGS_UNKNOWN_STATUS;
    case 'not-saved': return SETTINGS_NOT_SAVED_STATUS;
    case 'no-version': return SETTINGS_NO_VERSION_STATUS;
    case 'too-many': return SETTINGS_UNEXPECTED_STATUS;
    default: return 'Error saving modifications.';
  }
}

// A write is a success only when the database returned exactly the one row it changed.
export const updatedOneRow = (rows) => Array.isArray(rows) && rows.length === 1;

// Runs tasks one at a time, in the order they were queued. A failed task never blocks the ones after it.
export function createSerialQueue() {
  let tail = Promise.resolve();
  return (task) => {
    const run = tail.then(task, task);
    tail = run.then(() => undefined, () => undefined);
    return run;
  };
}

export function parseBookingAmount(raw) {
  if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return { ok: false, reason: 'empty' };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { ok: false, reason: 'invalid' };
  return { ok: true, value: n };
}

export function sameSettingValue(stored, next) {
  if (typeof next === 'number') return stored !== null && stored !== undefined && stored !== '' && Number(stored) === next;
  return String(stored ?? '') === String(next ?? '');
}

// Rev3.4.4: the gallery (recent looks). What the administrator did to ONE look is queued, and applied when its turn comes
// to the gallery as then stored, so rapid changes compose (two deletions delete both; two additions add both) instead of
// the later one writing a gallery computed before the earlier one was saved. Returns { looks } to write, { unchanged: true }
// when the gallery already holds the result (nothing is written), or { error }. A look being edited that is no longer in
// the gallery is never added back.
export const GALLERY_LIMIT = 10;
export const GALLERY_CHANGED_STATUS = 'Error: the gallery or the shop settings were just changed in another session. Nothing was saved; the gallery now shows what is stored. Repeat your change if it is still needed.';
export const GALLERY_LIMIT_STATUS = 'Error: the gallery already holds 10 looks. Nothing was saved; delete a look first.';
export const GALLERY_LOOK_MISSING_STATUS = 'Error: this look is no longer in the gallery. Nothing was saved and nothing was added back.';
export const GALLERY_INVALID_STATUS = 'Error: this gallery change is incomplete. Nothing was saved.';

export function applyGalleryOperation(looks, op) {
  const list = Array.isArray(looks) ? looks : [];
  const idOf = (l) => (l && typeof l === 'object' ? l.id : undefined);
  if (!op || typeof op !== 'object') return { error: 'invalid' };
  if (op.type === 'delete') {
    if (typeof op.id !== 'string' || !op.id) return { error: 'invalid' };
    return list.some((l) => idOf(l) === op.id) ? { looks: list.filter((l) => idOf(l) !== op.id) } : { unchanged: true };
  }
  const look = op.look;
  if ((op.type !== 'add' && op.type !== 'edit') || !look || typeof look !== 'object' || typeof look.id !== 'string' || !look.id) return { error: 'invalid' };
  const at = list.findIndex((l) => idOf(l) === look.id);
  if (at < 0) {
    if (op.type === 'edit') return { error: 'not-found' };
    if (list.length >= GALLERY_LIMIT) return { error: 'limit' };
    return { looks: [...list, look] };
  }
  if (sameStoredValue(list[at], look)) return { unchanged: true };   // e.g. the same new look's Save pressed twice
  return { looks: list.map((l, i) => (i === at ? look : l)) };
}

export function galleryFailureStatus(error) {
  switch (error) {
    case 'limit': return GALLERY_LIMIT_STATUS;
    case 'not-found': return GALLERY_LOOK_MISSING_STATUS;
    default: return GALLERY_INVALID_STATUS;
  }
}
