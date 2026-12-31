// Who may spend the AssetFeed key's credits, and for what.
// The route is reachable from the whole docker network, so a caller has to present the internal service key:
// without it nothing is asked of the vendor and no credit is spent. The AssetFeed key itself stays in this
// service and is never sent anywhere. Only a plain ticker is looked up, so the route cannot be used to ask the
// vendor for anything else.
import crypto from 'node:crypto';

/** A ticker: letters, digits, a dot or a dash, up to 12 characters. */
const TICKER = /^[A-Z0-9.-]{1,12}$/;

// The keys are compared through their digests, so the comparison takes the same time for every key of every
// length and the answer cannot be read off the time the check took.
export function sameKey(a, b) {
  const digest = value => crypto.createHash('sha256').update(String(value ?? ''), 'utf8').digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

/**
 * What the AssetFeed route does with a request.
 * Returns the symbol to look up, or the status and body to answer with.
 */
export function checkAssetFeedAccess({ key, providedKey, symbol } = {}) {
  if (!key) {
    // No internal key on this side means no AssetFeed source at all.
    return {
      status: 503,
      body: {
        success: false,
        error: 'REDDIT_SERVICE_API_KEY is not set',
        notice: 'AssetFeed: the service key is not set, so the AssetFeed block is not available'
      }
    };
  }
  if (!providedKey || !sameKey(providedKey, key)) {
    // A notice, so the caller can say why the block is missing instead of leaving it out silently.
    return {
      status: 401,
      body: {
        success: false,
        error: 'Invalid or missing internal service key',
        notice: 'AssetFeed: the service key did not match, so the AssetFeed block is not available'
      }
    };
  }
  const sym = String(symbol ?? '').toUpperCase();
  if (!TICKER.test(sym)) {
    return { status: 400, body: { success: false, error: 'Not a ticker symbol' } };
  }
  return { status: 200, symbol: sym };
}
