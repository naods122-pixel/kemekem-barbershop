// Turns a Supabase/PostgREST error into text that is safe to show a customer or an administrator.
//
// The database functions and triggers explain a refusal with RAISE EXCEPTION, which PostgREST returns with
// SQLSTATE P0001 and the message text that was written on purpose for people ("This booking can no longer be
// confirmed (status: expired). Reject the payment instead."). Everything else — constraint names, missing
// permissions, network failures, anything with another code — can expose internals, so it is replaced by the
// caller's own fallback text.

const MAX_LENGTH = 240;

export function describeServerError(error, fallback) {
  if (!error || error.code !== 'P0001') return fallback;
  const raw = typeof error.message === 'string' ? error.message : '';
  // Control characters (code < 32, and 127) become spaces, then whitespace is collapsed.
  const text = Array.from(raw, (ch) => { const c = ch.charCodeAt(0); return c < 32 || c === 127 ? ' ' : ch; })
    .join('').replace(/\s+/g, ' ').trim();
  if (!text || text.length > MAX_LENGTH) return fallback;
  return text;
}
