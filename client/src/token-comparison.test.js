import { expect, it } from 'vitest';
import { compareContextTokens } from './token-comparison.js';

it('compares measured tokens and estimates the costs at a valid input price', () => {
  expect(compareContextTokens(1_000, 600, '2.50')).toEqual({
    baseline: 1_000, optimized: 600, tokensSaved: 400, reductionPercent: 40,
    baselineCost: 0.0025, optimizedCost: 0.0015, estimatedSavings: 0.001, invalidPrice: false,
  });
});

it('reports a zero baseline without dividing by zero', () => {
  expect(compareContextTokens(0, 4, '10')).toMatchObject({
    tokensSaved: -4, reductionPercent: null, baselineCost: 0, optimizedCost: 0.00004,
  });
});

it('keeps missing measurements unavailable while estimating the known side', () => {
  expect(compareContextTokens(null, 100, '10')).toMatchObject({
    baseline: null, optimized: 100, tokensSaved: null, reductionPercent: null,
    baselineCost: null, optimizedCost: 0.001, estimatedSavings: null,
  });
  expect(compareContextTokens(100, undefined, '10')).toMatchObject({ optimized: null, optimizedCost: null });
});

it('distinguishes a zero price and an empty export from an unset price', () => {
  expect(compareContextTokens(100, 0, '0')).toMatchObject({
    tokensSaved: 100, reductionPercent: 100, baselineCost: 0, optimizedCost: 0, estimatedSavings: 0,
  });
  expect(compareContextTokens(80, 100, '0').estimatedSavings).toBe(0);
  expect(compareContextTokens(100, 0, ' ')).toMatchObject({ baselineCost: null, optimizedCost: null, invalidPrice: false });
});

it('withholds costs for invalid or out-of-range prices', () => {
  for (const value of ['-1', '100001', 'Infinity', 'NaN', '0x10', '1,000']) {
    expect(compareContextTokens(100, 50, value)).toMatchObject({ invalidPrice: true, baselineCost: null, estimatedSavings: null });
  }
});

it('prices two independent rates against the same measured tokens ($2.50 vs $5.00)', () => {
  const rateA = compareContextTokens(968, 330, '2.50');
  const rateB = compareContextTokens(968, 330, '5.00');
  expect(rateA).toMatchObject({ baseline: 968, optimized: 330, tokensSaved: 638 });
  // Rate B doubles every Rate A estimate on the identical token counts:
  expect(rateB.baselineCost).toBeCloseTo(2 * rateA.baselineCost, 12);
  expect(rateB.optimizedCost).toBeCloseTo(2 * rateA.optimizedCost, 12);
  expect(rateB.estimatedSavings).toBeCloseTo(2 * rateA.estimatedSavings, 12);
  // Exact arithmetic against the displayed counts:
  expect(rateA.baselineCost).toBeCloseTo(968 * 2.5 / 1_000_000, 12);
  expect(rateB.baselineCost).toBeCloseTo(968 * 5 / 1_000_000, 12);
});

it('keeps a valid Rate A visible when Rate B is invalid or blank', () => {
  const rateA = compareContextTokens(968, 330, '2.50');
  expect(rateA.invalidPrice).toBe(false);
  expect(rateA.baselineCost).not.toBeNull();
  for (const blankOrInvalid of ['', ' ', '-1', '100001', 'abc', '1,000']) {
    const rateB = compareContextTokens(968, 330, blankOrInvalid);
    // Rate B alone is withheld; Rate A above is unaffected (independent calls):
    expect(rateB.baselineCost).toBeNull();
    expect(rateB.optimizedCost).toBeNull();
    expect(rateB.estimatedSavings).toBeNull();
    expect(rateB.invalidPrice).toBe(blankOrInvalid.trim() !== '');
  }
});

it('treats a zero Rate B as valid while Rate A stays priced', () => {
  const rateB = compareContextTokens(968, 330, '0');
  const rateA = compareContextTokens(968, 330, '2.50');
  expect(rateB).toMatchObject({ baselineCost: 0, optimizedCost: 0, estimatedSavings: 0, invalidPrice: false });
  expect(rateA.baselineCost).toBeGreaterThan(0);
});

it('accepts the maximum price and plain decimal forms, rejecting exponent notation', () => {
  // Upper boundary is inclusive; one cent above it is invalid.
  // 100 tokens at $100,000 per million = 100 * 100000 / 1_000_000 = 10.
  expect(compareContextTokens(100, 50, '100000')).toMatchObject({ invalidPrice: false, baselineCost: 10 });
  expect(compareContextTokens(100, 50, '100000.01')).toMatchObject({ invalidPrice: true, baselineCost: null });
  // Leading-dot and trailing-dot decimal forms are accepted:
  expect(compareContextTokens(1_000_000, 500_000, '.5')).toMatchObject({ invalidPrice: false, baselineCost: 0.5, estimatedSavings: 0.25 });
  expect(compareContextTokens(1_000_000, 0, '5.')).toMatchObject({ invalidPrice: false, baselineCost: 5 });
  // Scientific notation is not a plain decimal input and is rejected:
  expect(compareContextTokens(100, 50, '1e3')).toMatchObject({ invalidPrice: true, baselineCost: null });
  expect(compareContextTokens(100, 50, '2.5e1')).toMatchObject({ invalidPrice: true, baselineCost: null });
});

it('retains negative savings when the optimized export is larger', () => {
  const comparison = compareContextTokens(80, 100, '10');
  expect(comparison).toMatchObject({ tokensSaved: -20, reductionPercent: -25 });
  expect(comparison.estimatedSavings).toBeCloseTo(-0.0002, 12);
});
