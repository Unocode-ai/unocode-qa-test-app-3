import { describe, expect, it } from 'vitest';
import { nextStatus } from '../src/rules.js';

describe('status flow', () => {
  it('moves a created shipment to picked up', () => {
    expect(nextStatus('created')).toBe('picked_up');
  });
});
