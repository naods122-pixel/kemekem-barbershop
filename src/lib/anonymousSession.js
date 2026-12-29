// Serialised anonymous-session bootstrap.
//
// Customers never see a login screen: the website keeps an invisible Supabase anonymous session so every
// booking has a stable customer id. Several things can ask for that session at once (the first getSession()
// result, the INITIAL_SESSION / SIGNED_OUT auth events, React StrictMode running effects twice) and the owner
// can sign in at the same moment. A getSession() re-check alone cannot make that safe — two callers can both
// see "no session" before either has signed in. This manager makes it safe by construction:
//
//   * every operation that can create or replace the session (the anonymous bootstrap AND the owner's password
//     sign-in, via exclusive()) runs one at a time, in order;
//   * concurrent ensure() calls are coalesced into the single pending bootstrap;
//   * the session is re-checked INSIDE the serialised step, so a bootstrap that waited behind an owner sign-in
//     (or behind another bootstrap) finds the session that now exists and signs nobody in;
//   * an existing session — anonymous or administrator — is never replaced.
//
// `auth` is supabase.auth (getSession, signInAnonymously). Nothing here talks to the database.

export function createAnonymousSessionManager({ auth, onSession, onFailure } = {}) {
  if (!auth || typeof auth.getSession !== 'function' || typeof auth.signInAnonymously !== 'function') {
    throw new TypeError('createAnonymousSessionManager: auth with getSession and signInAnonymously is required');
  }

  let tail = Promise.resolve();      // the queue: every step waits for the previous one to settle
  let pendingEnsure = null;          // the single not-yet-finished bootstrap, shared by all callers

  const enqueue = (step) => {
    const result = tail.then(step);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };

  async function bootstrap() {
    const { data, error } = await auth.getSession();
    if (error) throw error;
    const existing = data?.session?.user;
    if (existing) {
      onSession?.(existing, { created: false });
      return { status: 'existing', user: existing };
    }
    const res = await auth.signInAnonymously();
    if (res?.error) throw res.error;
    const user = res?.data?.user || res?.data?.session?.user || null;
    onSession?.(user, { created: true });
    return { status: 'created', user };
  }

  /** Make sure a session exists. Safe to call from anywhere, any number of times. Never rejects. */
  function ensure() {
    if (pendingEnsure) return pendingEnsure;
    const p = enqueue(bootstrap)
      .catch((err) => {
        onFailure?.(err);
        return { status: 'failed', error: err };
      })
      .finally(() => { if (pendingEnsure === p) pendingEnsure = null; });
    pendingEnsure = p;
    return p;
  }

  /**
   * Run `step` (for example the owner's signInWithPassword + admin check) while no anonymous bootstrap can run.
   * The step must not await ensure() (it would wait for itself). Rejects with the step's own error.
   */
  function exclusive(step) {
    return enqueue(step);
  }

  return { ensure, exclusive, isBusy: () => pendingEnsure !== null };
}

// ── One shared manager per auth client ───────────────────────────────────────────────────────────────────────
// The queue must outlive a component: if <App/> is unmounted and mounted again (React StrictMode, hot reload, a
// parent remount) a second manager would have a second queue and could race the first. getSharedAnonymousSessionManager
// keeps ONE manager per `auth` object; components attach their state setters with bind() and detach on unmount, so
// a finished bootstrap never calls into a component that is gone.
const registry = new WeakMap();

export function getSharedAnonymousSessionManager(auth) {
  let entry = registry.get(auth);
  if (!entry) {
    const handlers = new Set();
    const manager = createAnonymousSessionManager({
      auth,
      onSession: (user, info) => { for (const h of [...handlers]) h.onSession?.(user, info); },
      onFailure: (err) => { for (const h of [...handlers]) h.onFailure?.(err); },
    });
    entry = { manager, handlers };
    registry.set(auth, entry);
  }
  const { manager, handlers } = entry;
  return {
    ensure: manager.ensure,
    exclusive: manager.exclusive,
    isBusy: manager.isBusy,
    /** Attach { onSession, onFailure }; returns the function that detaches them. */
    bind(h) { handlers.add(h); return () => { handlers.delete(h); }; },
  };
}
