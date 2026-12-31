import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAssetFeedAccess } from '../src/assetfeed-access.js';

// A placeholder, not a real key.
const KEY = 'placeholder-key-for-tests';

test('without a key on this side nothing is looked up', () => {
  const r = checkAssetFeedAccess({ key: '', providedKey: KEY, symbol: 'NVDA' });
  assert.equal(r.status, 503);
  assert.match(r.body.error, /REDDIT_SERVICE_API_KEY is not set/);
  assert.ok(r.body.notice, 'the caller learns why the block is missing');
});

test('the key has to be presented', () => {
  assert.equal(checkAssetFeedAccess({ key: KEY, providedKey: undefined, symbol: 'NVDA' }).status, 401);
  assert.equal(checkAssetFeedAccess({ key: KEY, providedKey: 'wrong-key', symbol: 'NVDA' }).status, 401);
  assert.equal(checkAssetFeedAccess({ key: KEY, providedKey: KEY, symbol: 'NVDA' }).status, 200);
});

test('a key that does not match says why, so the block is not left out silently', () => {
  const r = checkAssetFeedAccess({ key: KEY, providedKey: 'wrong-key', symbol: 'NVDA' });
  assert.equal(r.status, 401);
  assert.ok(r.body.notice, 'the caller learns why the block is missing');
  assert.doesNotMatch(r.body.notice, /wrong-key/, 'the key that was sent is not repeated');
});

test('a key of another length does not match either', () => {
  assert.equal(checkAssetFeedAccess({ key: KEY, providedKey: `${KEY}x`, symbol: 'NVDA' }).status, 401);
  assert.equal(checkAssetFeedAccess({ key: KEY, providedKey: KEY.slice(0, -1), symbol: 'NVDA' }).status, 401);
});

test('only a plain ticker is looked up', () => {
  for (const symbol of ['NVDA', 'BRK.B', 'RDS-A', '600519.SS', 'A1']) {
    assert.equal(checkAssetFeedAccess({ key: KEY, providedKey: KEY, symbol }).status, 200, symbol);
  }
  for (const symbol of ['', 'a b', 'NVDA; rm -rf', '../../etc/passwd', 'NVDA/../X', 'A'.repeat(13), "NVDA'", 'NVDA,MSFT']) {
    const r = checkAssetFeedAccess({ key: KEY, providedKey: KEY, symbol });
    assert.equal(r.status, 400, JSON.stringify(symbol));
  }
});

test('the symbol is answered in upper case', () => {
  assert.equal(checkAssetFeedAccess({ key: KEY, providedKey: KEY, symbol: 'nvda' }).symbol, 'NVDA');
});
