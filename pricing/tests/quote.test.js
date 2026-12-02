import { describe, expect, it } from 'vitest';
import { quote } from '../src/quote.js';

describe('quote', () => {
  it('prices a light zone A parcel', () => {
    expect(quote({ zone: 'A', weightKg: 2, express: false }, 0).total).toBe(7.4);
  });
});
