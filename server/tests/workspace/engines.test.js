import { expect, it } from 'vitest';
import { estimateInputCost, rankActions, repositoryAction, tokenReduction, verificationActions } from '../../src/engines/workspace/analytics.js';
import { uniqueActivity } from '../../../client/src/activity.js';

it('computes weighted savings and zero-denominator behavior from summed tokens', () => {
  expect(tokenReduction(100 + 900, 1 + 599)).toBe(40);
  expect(tokenReduction(0, 0)).toBeNull();
  expect(tokenReduction(10, 11)).toBe(-10);
});

it('computes input-cost estimates from the configured unit rate', () => {
  expect(estimateInputCost(1000, 600, null)).toBeNull();
  expect(estimateInputCost(1000, 600, 10)).toEqual({
    currency: 'USD', pricePerMillion: 10, baseline: 0.01, optimized: 0.006, difference: 0.004,
  });
});

it('prioritizes breaking changes over failed indexing and missing evidence, with resource links', () => {
  const run = { id: 'report', contractName: 'Payments', createdAt: new Date(0) };
  const actions = verificationActions(run, { reasons: [
    { code: 'EVIDENCE_MISSING', message: 'Required suite has no evidence.' },
    { code: 'BREAKING_CHANGES', message: 'One endpoint is gone.' },
  ] });
  const index = repositoryAction({ id: 'repo', name: 'Payment code', updatedAt: new Date(1), indexError: 'Fetch denied' });
  expect(rankActions([index, ...actions]).map(({ kind }) => kind)).toEqual(['breaking', 'index', 'missing']);
  expect(rankActions(actions)[0]).toMatchObject({ resourceType: 'verification', resourceId: 'report', reasons: ['One endpoint is gone.'] });
});

it('deduplicates reconnect snapshots by stable event ID', () => {
  const old = { id: 'old', summary: 'Project created' };
  const recent = { id: 'new', summary: 'Review recorded' };
  expect(uniqueActivity([recent, old, recent])).toEqual([recent, old]);
});
