import { describe, expect, it } from 'vitest';
import { nextStatus, canCancel, pageWindow, validateShipment, RuleError } from '../src/rules.js';

const thrown = (fn) => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
};
const expectRule = (fn, status, code) => {
  const e = thrown(fn);
  expect(e).toBeInstanceOf(RuleError);
  expect(e.status).toBe(status);
  expect(e.code).toBe(code);
};
const valid = { reference: 'R1', recipient: 'Bob', zone: 'A', weightKg: 5 };

describe('status flow', () => {
  it('moves a created shipment to picked up', () => {
    expect(nextStatus('created')).toBe('picked_up');
  });

  it('[B2.1] walks picked_up to in_transit and in_transit to delivered', () => {
    expect(nextStatus('picked_up')).toBe('in_transit');
    expect(nextStatus('in_transit')).toBe('delivered');
  });

  it('[B2.1] delivered and cancelled cannot advance', () => {
    expectRule(() => nextStatus('delivered'), 409, 'cannot_advance');
    expectRule(() => nextStatus('cancelled'), 409, 'cannot_advance');
  });
});

describe('canCancel', () => {
  it('[B2.2] is true for created', () => {
    expect(canCancel('created')).toBe(true);
  });

  it.each(['in_transit', 'delivered', 'cancelled'])(
    '[B2.2] is false for %s',
    (s) => {
      expect(canCancel(s)).toBe(false);
    },
  );
});

describe('pageWindow', () => {
  it.each([0, 1.5, 'abc'])('[B2.4] rejects page %s', (p) => {
    expectRule(() => pageWindow(p, 20), 400, 'invalid_page');
  });

  it.each([1, 50])('[B2.5] accepts limit %s', (l) => {
    expect(pageWindow(1, l).limit).toBe(l);
  });

  it.each([0, 51])('[B2.5] rejects limit %s', (l) => {
    expectRule(() => pageWindow(1, l), 400, 'invalid_limit');
  });
});

describe('validateShipment', () => {
  it('[characterisation] [B2.6] trims strings, uppercases zone and coerces weight', () => {
    expect(
      validateShipment({ reference: ' R1 ', recipient: ' Bob ', zone: 'b', weightKg: '5' }),
    ).toEqual({ reference: 'R1', recipient: 'Bob', zone: 'B', weightKg: 5, express: false });
  });

  it('[B2.7] rejects an empty reference', () => {
    expectRule(() => validateShipment({ ...valid, reference: '' }), 400, 'invalid_reference');
    expectRule(() => validateShipment({ ...valid, reference: '   ' }), 400, 'invalid_reference');
  });

  it('[B2.7] accepts a 40-char reference and rejects 41', () => {
    expect(validateShipment({ ...valid, reference: 'x'.repeat(40) }).reference).toHaveLength(40);
    expectRule(
      () => validateShipment({ ...valid, reference: 'x'.repeat(41) }),
      400,
      'invalid_reference',
    );
  });

  it('[B2.7] rejects a blank recipient', () => {
    expectRule(() => validateShipment({ ...valid, recipient: '  ' }), 400, 'invalid_recipient');
  });

  it('[B2.7] rejects zone D', () => {
    expectRule(() => validateShipment({ ...valid, zone: 'D' }), 400, 'invalid_zone');
  });

  it.each([0, 70.01])('[B2.7] rejects weight %s', (w) => {
    expectRule(() => validateShipment({ ...valid, weightKg: w }), 400, 'invalid_weight');
  });

  it('[B2.7] accepts weight 70', () => {
    expect(validateShipment({ ...valid, weightKg: 70 }).weightKg).toBe(70);
  });

  it('[characterisation] [B2.8] express is true only for boolean true', () => {
    expect(validateShipment({ ...valid, express: true }).express).toBe(true);
    expect(validateShipment({ ...valid, express: 'true' }).express).toBe(false);
  });
});
