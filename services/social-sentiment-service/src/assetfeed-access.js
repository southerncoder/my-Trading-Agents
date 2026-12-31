// Who may spend the AssetFeed key's credits, and for what.
// The route is reachable from the whole docker network, so a caller has to present the key itself: without it nothing is
// asked of the vendor and no credit is spent. Only a plain ticker is looked up, so the route cannot be used to ask the
// vendor for anything else.

/** A ticker: letters, digits, a dot or a dash, up to 12 characters. */
const TICKER = /^[A-Z0-9.\-]{1,12}$/;

/**
 * What the AssetFeed route does with a request.
 * Returns the symbol to look up, or the status and body to answer with.
 */
export function checkAssetFeedAccess({ key, providedKey, symbol } = {}) {
  if (!key) {
    // No key on this side means no AssetFeed source at all.
    return {
      status: 503,
      body: {
        success: false,
        error: 'ASSETFEED_API_KEY is not set',
        notice: 'AssetFeed: this service has no AssetFeed key, so the AssetFeed block is not available'
      }
    };
  }
  if (providedKey !== key) {
    return { status: 401, body: { success: false, error: 'Invalid or missing AssetFeed key' } };
  }
  const sym = String(symbol ?? '').toUpperCase();
  if (!TICKER.test(sym)) {
    return { status: 400, body: { success: false, error: 'Not a ticker symbol' } };
  }
  return { status: 200, symbol: sym };
}
