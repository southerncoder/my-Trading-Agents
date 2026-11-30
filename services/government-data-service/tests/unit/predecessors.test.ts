import { describe, expect, it } from 'vitest';
import { predecessorOf } from '../../src/predecessors';

describe('predecessorOf', () => {
  it('finds the filer a holding company took over from, however the CIK is padded', () => {
    expect(predecessorOf('2115436')).toEqual({ cik: '34088', name: 'Exxon Mobil Corporation' });
    expect(predecessorOf('0002115436')).toEqual({ cik: '34088', name: 'Exxon Mobil Corporation' });
    expect(predecessorOf(2115436)).toEqual({ cik: '34088', name: 'Exxon Mobil Corporation' });
  });

  it('has none for an ordinary filer', () => {
    expect(predecessorOf('1045810')).toBeUndefined();
  });
});
