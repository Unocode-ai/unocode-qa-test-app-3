import { describe, expect, it } from 'vitest';
import { quote, QuoteError } from '../src/quote.js';

describe('quote', () => {
  it.fails('F-fe3d2df0 quote [B1.1] treats 20 kg as heavy and adds the heavy fee', () => {
    const r = quote({ zone: 'A', weightKg: 20, express: false }, 0);
    expect(r.heavyFee).toBe(15);
    expect(r.total).toBe(44);
  });
});
