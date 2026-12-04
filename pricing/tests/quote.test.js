import { describe, expect, it } from 'vitest';
import { quote, QuoteError } from '../src/quote.js';

describe('quote', () => {
  it('prices a light zone A parcel', () => {
    expect(quote({ zone: 'A', weightKg: 2, express: false }, 0).total).toBe(7.4);
  });

  it('[B1.2] does not treat 19.99 kg as heavy', () => {
    expect(quote({ zone: 'A', weightKg: 19.99, express: false }, 0).heavyFee).toBe(0);
  });

  it('[B1.3] prices zones B and C base', () => {
    const b = quote({ zone: 'B', weightKg: 1, express: false }, 0);
    expect(b.base).toBe(8);
    expect(b.total).toBe(9.2);
    const c = quote({ zone: 'C', weightKg: 1, express: false }, 0);
    expect(c.base).toBe(12);
    expect(c.total).toBe(13.2);
  });

  it('[B1.4] rejects unknown zones', () => {
    expect(() => quote({ zone: 'D', weightKg: 1, express: false }, 0)).toThrow(QuoteError);
    expect(() => quote({ zone: 'a', weightKg: 1, express: false }, 0)).toThrow(QuoteError);
  });

  it('[B1.5] enforces weight boundaries', () => {
    for (const weightKg of [0, -1, NaN, 70.01]) {
      expect(() => quote({ zone: 'A', weightKg, express: false }, 0)).toThrow(QuoteError);
    }
    const r = quote({ zone: 'A', weightKg: 70, express: false }, 0);
    expect(r.weightCost).toBe(84);
    expect(r.total).toBe(104);
  });

  it('[B1.6] express adds 50% of base, weight and heavy fee', () => {
    const r = quote({ zone: 'A', weightKg: 10, express: true }, 0);
    expect(r.expressFee).toBe(8.5);
    expect(r.total).toBe(25.5);
  });

  it('[B1.7] fuel surcharge applies last, including express', () => {
    const r = quote({ zone: 'A', weightKg: 10, express: true }, 10);
    expect(r.fuelSurcharge).toBe(2.55);
    expect(r.total).toBe(28.05);
  });

  it('[B1.8] rounds amounts to cents', () => {
    expect(quote({ zone: 'A', weightKg: 0.333, express: false }, 0).weightCost).toBe(0.4);
  });
});
