import { describe, expect, it } from 'vitest';
import {
  formatEstimate,
  normalizeEstimate,
  normalizeHours,
} from './estimate.model';

describe('normalizeHours (HU-021)', () => {
  it('accepts multiples of 0.5 inside the range', () => {
    expect(normalizeHours(0.5)).toBe(0.5);
    expect(normalizeHours(2.5)).toBe(2.5);
    expect(normalizeHours(500)).toBe(500);
  });

  it('rounds to the nearest 0.5 step', () => {
    expect(normalizeHours(1.2)).toBe(1);
    expect(normalizeHours(1.3)).toBe(1.5);
    expect(normalizeHours(3)).toBe(3);
  });

  it('clamps to [0.5, 500]', () => {
    expect(normalizeHours(0)).toBe(0.5);
    expect(normalizeHours(0.1)).toBe(0.5);
    expect(normalizeHours(600)).toBe(500);
    expect(normalizeHours(-4)).toBe(0.5);
  });

  it('falls back for invalid input', () => {
    expect(normalizeHours('many')).toBe(3);
    expect(normalizeHours(NaN)).toBe(3);
    expect(normalizeHours(undefined)).toBe(3);
    expect(normalizeHours(null, 2)).toBe(2);
  });

  it('parses numeric strings coming from JSON', () => {
    expect(normalizeHours('2.5')).toBe(2.5);
  });
});

describe('estimate helpers per unit (HU-021)', () => {
  it('normalises points with the existing rules and hours with 0.5 steps', () => {
    expect(normalizeEstimate(7, 'points')).toBe(7);
    expect(normalizeEstimate(2.5, 'points')).toBe(3); // points stay whole
    expect(normalizeEstimate(2.5, 'hours')).toBe(2.5);
    expect(normalizeEstimate(0, 'hours')).toBe(0.5);
  });

  it('formats the estimate with the unit label', () => {
    expect(formatEstimate(1, 'points')).toBe('1 pt');
    expect(formatEstimate(3, 'points')).toBe('3 pts');
    expect(formatEstimate(4, 'hours')).toBe('4 h');
    expect(formatEstimate(2.5, 'hours')).toBe('2.5 h');
  });
});
