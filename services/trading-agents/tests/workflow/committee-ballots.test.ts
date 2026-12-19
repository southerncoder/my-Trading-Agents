import assert from 'node:assert/strict';
import { confirmEntry, disagreement, majority, toIntent, type Intent } from '../../src/committee/ballots';

const memo = (decision: string, action: string) => '```json\n' + JSON.stringify({ decision, confidence: 0.6, action_now: action }) + '\n```';

// The vote is on what the call means, so a pending buy is not lumped in with "no trade".
assert.equal(toIntent(memo('BUY', 'enter_now')), 'long_now');
assert.equal(toIntent(memo('BUY', 'wait_for_trigger')), 'long_wait');
assert.equal(toIntent(memo('HOLD', 'wait_for_trigger')), 'long_wait');
assert.equal(toIntent(memo('HOLD', 'hold_existing')), 'none');
assert.equal(toIntent(memo('HOLD', 'enter_now')), 'none');
assert.equal(toIntent(memo('SELL', 'enter_now')), 'short_now');
assert.equal(toIntent(memo('SELL', 'wait_for_trigger')), 'short_wait');
assert.equal(toIntent(memo('SELL', 'reduce')), 'reduce');
assert.equal(toIntent(memo('SELL', 'exit')), 'reduce');
assert.equal(toIntent('FINAL DECISION: BUY\nCONFIDENCE: 0.6'), 'long_now');
assert.equal(toIntent('I could not decide.'), null, 'an unreadable memo abstains; it is not a HOLD vote');

assert.equal(majority(['long_now', 'long_now', 'none']), 'long_now');
assert.equal(majority(['long_now', 'long_wait', 'none']), 'none', 'a three-way split makes no trade');
assert.equal(majority(['long_now', null, null]), 'none', 'a failed member does not lower the bar');
assert.equal(majority(['long_now', 'long_now', null]), 'long_now');
assert.equal(majority(['long_now', 'long_now', 'none', 'none']), 'none');
assert.equal(majority([null, null, null]), null, 'nobody answered: that is a failure, not a call');

assert.equal(confirmEntry('long_now', 'long_now'), 'long_now');
assert.equal(confirmEntry('long_now', 'long_wait'), 'none');
assert.equal(confirmEntry('short_now', null), 'none', 'no answer is not a confirmation');
assert.equal(confirmEntry('reduce', 'long_now'), 'reduce', 'an exit never needs permission');
assert.equal(confirmEntry('long_wait', 'none'), 'long_wait');
assert.equal(confirmEntry(null, 'long_now'), null);

const pairs: Array<[Intent | null, Intent | null]> = [['long_now', 'long_now'], ['long_now', 'none'], [null, 'none'], ['none', 'none']];
assert.deepEqual(disagreement(pairs), { n: 3, rate: 1 / 3 }, 'pairs with a failed side are left out');
assert.deepEqual(disagreement([]), { n: 0, rate: null });
