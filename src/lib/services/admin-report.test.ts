import { describe, expect, it } from 'vitest';
import { suppressReport } from './admin-report';

describe('admin report suppression', () => {
  it('withholds groups that are too small, empty, or complete', () => {
    expect(suppressReport(9, 5)).toBe(true);
    expect(suppressReport(20, 4)).toBe(true);
    expect(suppressReport(20, 16)).toBe(true);
    expect(suppressReport(20, 0)).toBe(true);
    expect(suppressReport(20, 20)).toBe(true);
    expect(suppressReport(20, 8)).toBe(false);
  });
});
