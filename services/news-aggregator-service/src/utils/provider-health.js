/**
 * Provider health, judged only from what real requests did.
 *
 * It used to run a live "test" search against every provider every 30 seconds. Brave, Tavily, NewsAPI and SerpAPI
 * are metered, so each probe spent monthly quota, and the probe landed right before a real search, which put two
 * Brave requests inside its one-second window (429). Nothing here ever calls a provider.
 *
 * - a provider is usable when it is configured and not cooling down;
 * - a few failures in a row start a cooldown, then it gets another go;
 * - a hard failure (bad key, quota used up: error.hard) starts a long cooldown at once;
 * - a rate-limit answer (error.rateLimited) is the caller's pacing, not a sick provider, so it never counts.
 */
export function createHealthTracker({
  providers,
  failuresBeforeCooldown = 3,
  cooldownMs = 5 * 60_000,
  hardCooldownMs = 60 * 60_000,
  now = Date.now,
  store,
} = {}) {
  // With a store, a long pause outlives a restart, so a spent allowance is not asked again.
  const state = store?.get('provider-pauses')?.value ?? {};
  const entry = (name) => (state[name] ??= { consecutiveFailures: 0, coolingUntil: 0, lastError: null, lastOutcomeAt: null });

  const isHealthy = (name) => {
    const p = providers?.[name];
    if (!p) return false;
    if (typeof p.isConfigured === 'function' && !p.isConfigured()) return false;
    return now() >= entry(name).coolingUntil;
  };

  const recordSuccess = (name) => {
    const e = entry(name);
    e.consecutiveFailures = 0;
    e.coolingUntil = 0;
    e.lastError = null;
    e.lastOutcomeAt = now();
  };

  const recordFailure = (name, error) => {
    if (error?.rateLimited) return;
    const e = entry(name);
    e.consecutiveFailures += 1;
    e.lastError = error?.message ?? String(error);
    e.lastOutcomeAt = now();
    if (error?.hard) {
      e.coolingUntil = now() + (error.pauseMs ?? hardCooldownMs);
      store?.set('provider-pauses', state);
    }
    else if (e.consecutiveFailures >= failuresBeforeCooldown) e.coolingUntil = now() + cooldownMs;
  };

  const snapshot = () =>
    Object.fromEntries(
      Object.keys(providers ?? {}).map((name) => {
        const e = entry(name);
        return [name, {
          healthy: isHealthy(name),
          consecutiveFailures: e.consecutiveFailures,
          coolingUntil: e.coolingUntil ? new Date(e.coolingUntil).toISOString() : null,
          lastError: e.lastError,
          lastOutcomeAt: e.lastOutcomeAt ? new Date(e.lastOutcomeAt).toISOString() : null,
        }];
      }),
    );

  return { isHealthy, recordSuccess, recordFailure, snapshot };
}
