export function tokenReduction(baseline, optimized) {
  return baseline > 0 ? ((baseline - optimized) / baseline) * 100 : null;
}

export function estimateInputCost(baseline, optimized, price) {
  if (price == null) return null;
  return {
    currency: 'USD', pricePerMillion: price,
    baseline: baseline * price / 1_000_000,
    optimized: optimized * price / 1_000_000,
    difference: (baseline - optimized) * price / 1_000_000,
  };
}

const actionsByReason = {
  BREAKING_CHANGES: [1, 'breaking', 'Resolve breaking API changes'],
  REQUIRED_TEST_FAILED: [2, 'failed', 'Investigate failed required tests'],
  EVIDENCE_STALE: [3, 'stale', 'Replace stale regression evidence'],
  EVIDENCE_MISSING: [4, 'missing', 'Upload required regression evidence'],
  REQUIRED_TEST_INCOMPLETE: [5, 'incomplete', 'Complete the required test cases'],
  COMPARISON_OUTDATED: [6, 'outdated', 'Rerun the compatibility comparison'],
  COMPATIBILITY_UNCERTAIN: [6, 'uncertain', 'Review uncertain compatibility changes'],
  IMPACT_INCOMPLETE: [7, 'impact', 'Review incomplete dependency impact'],
};

export function verificationActions(run, readiness) {
  const result = new Map();
  for (const reason of readiness.reasons) {
    const rule = actionsByReason[reason.code];
    if (!rule) continue;
    const [priority, kind, title] = rule;
    const id = `${run.id}:${kind}`;
    if (!result.has(id)) result.set(id, {
      id, priority, kind, title, resourceType: 'verification', resourceId: run.id, date: run.createdAt,
      resourceLabel: run.contractName, reasons: [],
    });
    result.get(id).reasons.push(reason.message);
  }
  return [...result.values()];
}

export function repositoryAction(repo) {
  return {
    id: `${repo.id}:index`, priority: 3, kind: 'index', title: 'Investigate failed indexing',
    resourceType: 'repository', resourceId: repo.id, date: repo.updatedAt,
    resourceLabel: repo.name, reasons: [repo.indexError || 'The indexing attempt expired. Retry indexing.'],
  };
}

export function rankActions(actions, limit = 20) {
  return actions.sort((a, b) => a.priority - b.priority || new Date(b.date) - new Date(a.date) ||
    a.id.localeCompare(b.id, 'en')).slice(0, limit);
}
