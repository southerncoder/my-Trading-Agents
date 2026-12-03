// The regulatory-flags block given to the fundamentals analyst: alerts with their reasons, silent when quiet, never throws.
import { deliveredFlagCount, regulatoryFlagsBlock } from '../../src/agents/base/regulatory-flags';

const assert = (ok: boolean, msg: string) => {
  if (!ok) throw new Error(msg);
};

assert(deliveredFlagCount([{ level: 'info' }, { level: 'watch' }, { level: 'alert' }]) === 2, 'counts only alert and watch flags, the ones the analyst is shown');
assert(deliveredFlagCount([{ level: 'info' }]) === 0, 'an information-only report delivered nothing to the analyst');

(async () => {
  try {
    console.log('Regulatory flags block');
    let seen = '';
    const text = 'REGULATORY FLAGS (last 90 days). Say in your report which of these matter for the thesis and why:\n- ALERT: x\n  Why it matters: y';
    const alert = await regulatoryFlagsBlock('NVDA', '2026-11-20', async (t, asOf) => {
      seen = `${t}@${asOf}`;
      return { level: 'alert', flags: [{}, {}], text, notes: [] };
    });
    assert(alert === text, 'the block is passed through, reasons included');
    assert(seen === 'NVDA@2026-11-20', 'asks for flags as of the trade date');

    const quiet = await regulatoryFlagsBlock('KO', '2026-11-20', async () => ({ level: 'none', flags: [], notes: [] }));
    assert(quiet === '', 'a quiet company adds nothing to the prompt');

    await regulatoryFlagsBlock('NVDA', 'not-a-date', async (_t, asOf) => {
      seen = asOf;
      return { level: 'none', flags: [], notes: [] };
    });
    assert(/^\d{4}-\d{2}-\d{2}$/.test(seen), 'a bad trade date falls back to today');

    const partial = await regulatoryFlagsBlock('JPM', '2026-11-20', async () => ({ level: 'none', flags: [], notes: ['cfpb unavailable'] }));
    assert(partial.includes('cfpb unavailable'), 'a source that could not be reached is stated, not hidden');

    const etf = await regulatoryFlagsBlock('SPY', '2026-11-20', async () => {
      throw Object.assign(new Error('Request failed with status code 404'), { response: { status: 404 } });
    });
    assert(etf === '', 'a fund with no SEC filer has nothing to flag');

    const down = await regulatoryFlagsBlock('NVDA', '2026-11-20', async () => {
      throw new Error('connect ECONNREFUSED');
    });
    assert(down.includes('REGULATORY FLAGS') && down.includes('could not be checked') && down.includes('ECONNREFUSED'), 'an outage is stated, not hidden');
    console.log('Regulatory flags block test complete');
  } catch (e) {
    console.error('Test failed:', e);
    process.exit(1);
  }
})();
