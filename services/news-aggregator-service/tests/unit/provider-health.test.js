import { jest } from '@jest/globals';
import { createHealthTracker } from '../../src/utils/provider-health.js';

// Health is judged from the outcomes of real requests. It must never spend a metered search on a "test" query:
// that is what used to burn the monthly quota and put two Brave requests back to back.
const provider = (over = {}) => ({ isConfigured: () => true, healthCheck: jest.fn(async () => ({ healthy: true })), ...over });

describe('createHealthTracker', () => {
  test('never calls a provider search or healthCheck to find out if it is healthy', () => {
    const brave = provider();
    const health = createHealthTracker({ providers: { brave } });
    expect(health.isHealthy('brave')).toBe(true);
    expect(brave.healthCheck).not.toHaveBeenCalled();
  });

  test('a provider without a key, or an unknown one, is unhealthy', () => {
    const health = createHealthTracker({ providers: { brave: provider({ isConfigured: () => false }) } });
    expect(health.isHealthy('brave')).toBe(false);
    expect(health.isHealthy('nope')).toBe(false);
  });

  test('cools a provider down after repeated real failures, then lets it try again', () => {
    let t = 1_000_000;
    const health = createHealthTracker({ providers: { brave: provider() }, failuresBeforeCooldown: 3, cooldownMs: 60_000, now: () => t });
    health.recordFailure('brave', new Error('boom'));
    health.recordFailure('brave', new Error('boom'));
    expect(health.isHealthy('brave')).toBe(true);
    health.recordFailure('brave', new Error('boom'));
    expect(health.isHealthy('brave')).toBe(false);
    t += 61_000;
    expect(health.isHealthy('brave')).toBe(true);
  });

  test('one success clears the failure count', () => {
    const health = createHealthTracker({ providers: { brave: provider() }, failuresBeforeCooldown: 3 });
    health.recordFailure('brave', new Error('x'));
    health.recordFailure('brave', new Error('x'));
    health.recordSuccess('brave');
    health.recordFailure('brave', new Error('x'));
    health.recordFailure('brave', new Error('x'));
    expect(health.isHealthy('brave')).toBe(true);
  });

  test('a hard failure (bad key, quota used up) cools the provider down at once', () => {
    const health = createHealthTracker({ providers: { brave: provider() }, hardCooldownMs: 3_600_000 });
    health.recordFailure('brave', Object.assign(new Error('quota exhausted'), { hard: true }));
    expect(health.isHealthy('brave')).toBe(false);
  });

  test('a rate-limit error is not a failure of the provider', () => {
    const health = createHealthTracker({ providers: { brave: provider() }, failuresBeforeCooldown: 1 });
    health.recordFailure('brave', Object.assign(new Error('rate limit exceeded'), { rateLimited: true }));
    expect(health.isHealthy('brave')).toBe(true);
  });

  test('snapshot reports state for the /health endpoint', () => {
    const health = createHealthTracker({ providers: { brave: provider() } });
    health.recordFailure('brave', new Error('x'));
    expect(health.snapshot().brave).toMatchObject({ healthy: true, consecutiveFailures: 1 });
  });
});
