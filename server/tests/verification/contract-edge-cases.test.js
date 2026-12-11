import { expect, it } from 'vitest';
import { compareContracts } from '../../src/engines/verification/compatibility.js';
import { evaluateReadiness } from '../../src/engines/verification/readiness.js';
import { compatibilityRuleset } from '../../src/engines/verification/rules.js';
import { parseSpecification } from '../../src/engines/verification/specification.js';

const now = Date.parse('2026-12-11T08:00:00Z');
const currentRun = {
  id: 'comparison', original: { id: 'original' }, ruleSet: compatibilityRuleset,
  changeDigest: 'current-change', updated: { contentHash: 'current-contract', revision: 'current-revision' },
  requiredSuites: [{ suite: 'Smoke', cases: ['read', 'write'] }], findings: [],
};
const passing = {
  id: 'passing', verificationId: currentRun.id, changeDigest: currentRun.changeDigest,
  contractHash: currentRun.updated.contentHash, sourceRevision: currentRun.updated.revision, suite: 'Smoke',
  executedAt: new Date(now - 1_000), createdAt: new Date(now - 1_000),
  cases: [{ id: 'read', outcome: 'passed' }, { id: 'write', outcome: 'passed' }],
};

function headerContract() {
  const response = {
    description: 'Item returned',
    headers: { 'X-Revision': { schema: { $ref: '#/components/schemas/HeaderRevision' } } },
    content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' } } } } },
  };
  return {
    openapi: '3.0.3', info: { title: 'Item API', version: '1.0.0' },
    paths: { '/item': { get: { responses: { '200': response } } } },
    components: { schemas: { HeaderRevision: { type: 'string' } } },
  };
}

const itemResponse = (document) => document.paths['/item'].get.responses['200'];
const parse = (document) => parseSpecification(JSON.stringify(document), 'json');

function addOptionalResponseProperty(document) {
  itemResponse(document).content['application/json'].schema.properties.label = { type: 'string' };
}

function readinessWithPassingEvidence(findings, contentHash = currentRun.updated.contentHash) {
  const run = { ...currentRun, findings, updated: { ...currentRun.updated, contentHash } };
  return evaluateReadiness(run, [{ ...passing, contractHash: contentHash }], now);
}

it('blocks a referenced response header type change mixed with a compatible body addition despite passing evidence', async () => {
  const before = headerContract();
  const after = structuredClone(before);
  after.components.schemas.HeaderRevision.type = 'integer';
  addOptionalResponseProperty(after);

  const [original, updated] = await Promise.all([parse(before), parse(after)]);
  const findings = compareContracts(original.document, updated.document);
  expect(readinessWithPassingEvidence(findings, updated.contentHash)).toMatchObject({ status: 'blocked', checks: [{ status: 'passed' }] });
  expect(findings).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: 'RESPONSE_TYPE_CHANGED', classification: 'breaking', location: '/responses/200/headers/X-Revision/schema/type' }),
    expect.objectContaining({ rule: 'RESPONSE_PROPERTY_ADDED', classification: 'compatible' }),
  ]));
});

it('follows a reusable response Header Object and its media schema', async () => {
  const before = headerContract();
  const { schema } = itemResponse(before).headers['X-Revision'];
  before.components.headers = { Revision: { content: { 'application/json': { schema } } } };
  itemResponse(before).headers['X-Revision'] = { $ref: '#/components/headers/Revision' };
  const after = structuredClone(before);
  after.components.schemas.HeaderRevision.type = 'integer';
  addOptionalResponseProperty(after);

  const [original, updated] = await Promise.all([parse(before), parse(after)]);
  expect(compareContracts(original.document, updated.document)).toEqual(expect.arrayContaining([
    expect.objectContaining({
      rule: 'RESPONSE_TYPE_CHANGED', location: '/responses/200/headers/X-Revision/content/application~1json/schema/type',
    }),
    expect.objectContaining({ rule: 'RESPONSE_PROPERTY_ADDED' }),
  ]));
});

it('allows a compatible body addition when the referenced response header is unchanged', async () => {
  const before = headerContract();
  before.components.schemas.Unused = { type: 'string' };
  const after = structuredClone(before);
  after.components.schemas.Unused.type = 'integer';
  addOptionalResponseProperty(after);

  const [original, updated] = await Promise.all([parse(before), parse(after)]);
  const findings = compareContracts(original.document, updated.document);
  expect(findings.map(({ rule }) => rule)).toEqual(['RESPONSE_PROPERTY_ADDED']);
  expect(readinessWithPassingEvidence(findings, updated.contentHash).status).toBe('ready');
});

it.each([
  ['missing Header Object', (document) => {
    itemResponse(document).headers['X-Revision'] = { $ref: '#/components/headers/Missing' };
  }],
  ['cyclic Header Object chain', (document) => {
    document.components.headers = { Loop: { $ref: '#/components/headers/Loop' } };
    itemResponse(document).headers['X-Revision'] = { $ref: '#/components/headers/Loop' };
  }],
  ['missing header schema', (document) => {
    delete document.components.schemas.HeaderRevision;
  }],
  ['cyclic header schema chain', (document) => {
    document.components.schemas.HeaderRevision = { $ref: '#/components/schemas/HeaderRevision' };
  }],
])('requires review for a stored contract with a %s despite unrelated compatible findings', async (_case, makeInvalid) => {
  const before = headerContract();
  makeInvalid(before);
  const after = structuredClone(before);
  addOptionalResponseProperty(after);

  await expect(parse(after)).rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
  const findings = compareContracts(before, after);
  expect(findings).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: 'NEEDS_ANALYSIS', location: expect.stringMatching(/^\/responses\/200\/headers\/X-Revision/) }),
    expect.objectContaining({ rule: 'RESPONSE_PROPERTY_ADDED' }),
  ]));
  expect(readinessWithPassingEvidence(findings)).toMatchObject({ status: 'needs_review', checks: [{ status: 'passed' }] });
});

it('terminates when comparing recursive header schemas and still detects a changed member', async () => {
  const before = headerContract();
  before.components.schemas.HeaderRevision = {
    type: 'object', properties: {
      next: { $ref: '#/components/schemas/HeaderRevision' }, sequence: { type: 'string' },
    },
  };
  const after = structuredClone(before);
  addOptionalResponseProperty(after);
  const changed = structuredClone(after);
  changed.components.schemas.HeaderRevision.properties.sequence.type = 'integer';

  const [original, unchangedHeader, changedHeader] = await Promise.all([parse(before), parse(after), parse(changed)]);
  expect(compareContracts(original.document, unchangedHeader.document).map(({ rule }) => rule)).toEqual(['RESPONSE_PROPERTY_ADDED']);
  expect(compareContracts(original.document, changedHeader.document)).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: 'RESPONSE_TYPE_CHANGED', location: '/responses/200/headers/X-Revision/schema/properties/sequence/type' }),
    expect.objectContaining({ rule: 'RESPONSE_PROPERTY_ADDED' }),
  ]));
});

it('requires a fresh comparison before an earlier ruleset report can be Ready', () => {
  expect(evaluateReadiness({ ...currentRun, ruleSet: 'phase-6-contract-audit' }, [passing], now)).toMatchObject({
    status: 'needs_review', checks: [{ status: 'passed' }],
    reasons: [expect.objectContaining({ code: 'COMPARISON_OUTDATED' })],
  });
});

it('requires review for a change inside an opaque recursive response even with passing evidence', async () => {
  const schema = { $ref: '#/components/schemas/Node' };
  const before = {
    openapi: '3.0.3', info: { title: 'Tree', version: '1' },
    paths: { '/tree': { get: { responses: { '200': { description: 'A tree', content: { 'application/json': { schema } } } } } } },
    components: { schemas: { Node: {
      type: 'object', required: ['id'], properties: {
        id: { type: 'string' }, next: schema, detail: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
      },
    } } },
  };
  const after = structuredClone(before);
  after.components.schemas.Node.properties.detail.oneOf[0].minLength = 2;
  const [original, updated] = await Promise.all([parse(before), parse(after)]);
  const findings = compareContracts(original.document, updated.document);
  expect(findings).toEqual([expect.objectContaining({
    classification: 'uncertain', rule: 'NEEDS_ANALYSIS', location: expect.stringMatching(/\/properties\/detail\/composition$/),
  })]);
  expect(compareContracts(original.document, updated.document)).toEqual(findings);
  const run = { ...currentRun, findings, updated: { ...currentRun.updated, contentHash: updated.contentHash } };
  const report = { ...passing, contractHash: updated.contentHash };
  expect(evaluateReadiness(run, [report], now)).toMatchObject({
    status: 'needs_review', checks: [{ status: 'passed' }],
    reasons: [expect.objectContaining({ code: 'COMPATIBILITY_UNCERTAIN' })],
  });
});

it('treats an omitted required case as incomplete even when an unrelated case was reported', () => {
  const partial = { ...passing, cases: [passing.cases[0], { id: 'optional-probe', outcome: 'failed' }] };
  expect(evaluateReadiness(currentRun, [partial], now)).toMatchObject({
    status: 'needs_review', reasons: [expect.objectContaining({ code: 'REQUIRED_TEST_INCOMPLETE' })],
    checks: [{ status: 'incomplete', cases: [{ id: 'read', outcome: 'passed' }, { id: 'write', outcome: 'missing' }] }],
  });
});

it('does not let a newer failed report for an older contract supersede current passing evidence', () => {
  const stale = {
    ...passing, id: 'older-contract', contractHash: 'older-contract-hash',
    executedAt: new Date(now), createdAt: new Date(now), cases: [{ id: 'read', outcome: 'failed' }, passing.cases[1]],
  };
  expect(evaluateReadiness(currentRun, [stale], now)).toMatchObject({
    status: 'needs_review', checks: [{ status: 'stale' }],
  });
  expect(evaluateReadiness(currentRun, [passing, stale], now)).toMatchObject({
    status: 'ready', checks: [{ status: 'passed', reportId: passing.id }],
  });
});
