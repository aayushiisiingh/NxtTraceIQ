import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { parseSpecification } from '../server/src/engines/verification/specification.js';
import { compareContracts } from '../server/src/engines/verification/compatibility.js';
import { evaluateReadiness } from '../server/src/engines/verification/readiness.js';

const readJson = async (url) => JSON.parse(await readFile(new URL(url, import.meta.url), 'utf8'));
const fixture = (name) => readJson(`../demo-data/verification/payment-${name}.json`);
const cases = await readJson('./compatibility-cases.json');
const original = await fixture('original');
const parsedOriginal = await parseSpecification(JSON.stringify(original), 'json');
const results = [];
const operationTimes = [];

function apply(document, changes) {
  for (const change of changes ?? []) {
    const [op, ...args] = change;
    const value = op === 'set' ? args.shift() : undefined;
    const target = args.pop();
    const owner = args.reduce((item, field) => item[field], document);
    if (op === 'delete') delete owner[target];
    else owner[target] = value;
  }
  return document;
}

function classify(findings) {
  for (const role of ['breaking', 'uncertain', 'compatible', 'informational']) {
    if (findings.some(({ classification }) => classification === role)) return role;
  }
  return 'unchanged';
}

function reports(input, source) {
  if (input.evidence === 'missing') return [];
  return [{
    suite: 'Checkout', changeDigest: 'benchmark-change', contractHash: source.contentHash,
    sourceRevision: input.evidence === 'stale' ? 'older-source' : 'benchmark-source',
    executedAt: new Date(0), createdAt: new Date(0),
    cases: [{ id: 'response', outcome: input.evidence === 'stale' ? 'passed' : input.evidence }],
  }];
}

for (const item of cases) {
  const updated = item.updatedFixture ? await fixture(item.updatedFixture) : apply(structuredClone(original), item.edits);
  const parsedUpdated = await parseSpecification(JSON.stringify(updated), 'json');
  compareContracts(parsedOriginal.document, parsedUpdated.document);
  let findings;
  for (let index = 0; index < 20; index += 1) {
    const start = performance.now();
    findings = compareContracts(parsedOriginal.document, parsedUpdated.document);
    operationTimes.push(performance.now() - start);
  }
  const readiness = evaluateReadiness({
    changeDigest: 'benchmark-change', updated: { revision: 'benchmark-source', contentHash: parsedUpdated.contentHash },
    findings, requiredSuites: [{ suite: 'Checkout', cases: ['response'] }],
  }, reports(item, parsedUpdated), 0);
  const rules = findings.map(({ rule }) => rule).sort();
  results.push({
    id: item.id, expected: item.classification, classified: classify(findings),
    rules: rules.join(', '), rulesCorrect: JSON.stringify(rules) === JSON.stringify([...item.rules].sort()),
    expectedReadiness: item.readiness, readiness: readiness.status,
  });
}

operationTimes.sort((a, b) => a - b);
const percentile = (fraction) => Number(operationTimes[Math.ceil(fraction * operationTimes.length) - 1].toFixed(3));
const summary = {
  cases: cases.length,
  comparisonRuns: operationTimes.length,
  correctClassifications: results.filter((item) => item.expected === item.classified).length,
  exactRuleMatches: results.filter(({ rulesCorrect }) => rulesCorrect).length,
  falsePositives: results.filter(({ expected, classified }) => expected !== 'breaking' && classified === 'breaking').length,
  falseNegatives: results.filter(({ expected, classified }) => expected === 'breaking' && classified !== 'breaking').length,
  uncertain: results.filter(({ classified }) => classified === 'uncertain').length,
  correctReadiness: results.filter((item) => item.expectedReadiness === item.readiness).length,
  medianMs: percentile(0.5),
  p95Ms: percentile(0.95),
};
if (process.argv.includes('--json')) console.info(JSON.stringify({ summary, results }, null, 2));
else {
  console.table(results);
  console.info(JSON.stringify(summary));
}
if (summary.correctClassifications !== cases.length || summary.exactRuleMatches !== cases.length ||
    summary.correctReadiness !== cases.length) process.exitCode = 1;
