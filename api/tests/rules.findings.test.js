import { describe, expect, it } from 'vitest';
import { canCancel, pageWindow } from '../src/rules.js';

describe('canCancel', () => {
  it.fails('F-c5985158 [B2.2] is false for picked_up', () => {
    expect(canCancel('picked_up')).toBe(false);
  });
});

describe('pageWindow', () => {
  it.fails('F-d7d36452 [B2.3] page 1 limit 20 has offset 0', () => {
    expect(pageWindow(1, 20)).toEqual({ limit: 20, offset: 0 });
  });

  it.fails('F-d7d36452 [B2.3] page 2 limit 20 has offset 20', () => {
    expect(pageWindow(2, 20)).toEqual({ limit: 20, offset: 20 });
  });

  it.fails('F-d7d36452 [B2.3] defaults to page 1 and limit 20', () => {
    expect(pageWindow()).toEqual({ limit: 20, offset: 0 });
  });
});
