import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { maxSpecBytes, parseSpecification } from '../../src/engines/verification/specification.js';
import { compareContracts } from '../../src/engines/verification/compatibility.js';
import { assessImpact } from '../../src/engines/verification/impact.js';
import { bindingStatus, evaluateReadiness } from '../../src/engines/verification/readiness.js';

const originalText = await readFile(new URL('../../../demo-data/verification/payment-original.json', import.meta.url), 'utf8');
const original = JSON.parse(originalText);
const changes = (mutate) => {
  const updated = structuredClone(original);
  mutate(updated);
  return compareContracts(original, updated);
};

describe('OpenAPI source boundary', () => {
  it('validates 3.0 JSON and YAML with content hashes independent of formatting', async () => {
    const spec = await parseSpecification(originalText, 'json');
    expect(spec).toMatchObject({ openapi: '3.0.3', version: '1.0.0', contentHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const minified = await parseSpecification(JSON.stringify(original), 'json');
    expect(minified.contentHash).toBe(spec.contentHash);
    const yaml = await parseSpecification('openapi: 3.0.3\ninfo: {title: Minimal, version: "1"}\npaths: {}\n', 'yaml');
    expect(yaml.document.info.title).toBe('Minimal');
  });

  it('rejects malformed, oversized, invalid and unsupported documents', async () => {
    await expect(parseSpecification('{"openapi":', 'json')).rejects.toMatchObject({ code: 'INVALID_SPECIFICATION' });
    await expect(parseSpecification('openapi: [', 'yaml')).rejects.toMatchObject({ code: 'INVALID_SPECIFICATION' });
    await expect(parseSpecification('x'.repeat(maxSpecBytes + 1), 'yaml')).rejects.toMatchObject({ code: 'SPEC_LIMIT' });
    await expect(parseSpecification(JSON.stringify({ ...original, openapi: '3.1.0' }), 'json')).rejects.toMatchObject({ code: 'UNSUPPORTED_OPENAPI' });
    await expect(parseSpecification('{"openapi":{"toString":{}}}', 'json')).rejects.toMatchObject({ code: 'UNSUPPORTED_OPENAPI' });
    await expect(parseSpecification('{"openapi":"3.0.0","paths":{}}', 'json')).rejects.toMatchObject({ code: 'INVALID_SPECIFICATION' });
    await expect(parseSpecification(JSON.stringify({ ...original, info: { title: ' ', version: '1' } }), 'json'))
      .rejects.toMatchObject({ code: 'INVALID_SPECIFICATION' });
    const alias = 'openapi: 3.0.3\ninfo: &base {title: X, version: "1"}\npaths: {}\nx-data: *base';
    await expect(parseSpecification(alias, 'yaml')).rejects.toMatchObject({ code: 'INVALID_SPECIFICATION' });
  });

  it('blocks external and missing references, while supporting bounded recursive schemas', async () => {
    const doc = structuredClone(original);
    const schema = doc.paths['/payments'].post.requestBody.content['application/json'].schema;
    for (const pointer of ['https://example.test/a.json', 'file:///tmp/schema.json', '../../schema.json', '//example.test/schema']) {
      schema.$ref = pointer;
      await expect(parseSpecification(JSON.stringify(doc), 'json')).rejects.toMatchObject({ code: 'EXTERNAL_REFERENCE' });
    }
    schema.$ref = '#/components/schemas/absent';
    await expect(parseSpecification(JSON.stringify(doc), 'json')).rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
    schema.$ref = '#/components/schemas/PaymentRequest';
    doc.components.schemas.PaymentRequest.properties.child = { $ref: '#/components/schemas/PaymentRequest' };
    const recursive = await parseSpecification(JSON.stringify(doc), 'json');
    const updated = structuredClone(recursive.document);
    updated.components.schemas.PaymentRequest.properties.amount.type = 'string';
    expect(compareContracts(recursive.document, updated).map(({ rule }) => rule)).toEqual(['REQUEST_TYPE_CHANGED']);
  });
});

describe('compatibility directions', () => {
  it('classifies removed paths, methods, statuses and required query parameters', () => {
    const findings = changes((doc) => {
      delete doc.paths['/health'];
      delete doc.paths['/payments'].get;
      delete doc.paths['/payments'].post.responses['202'];
      doc.paths['/payments'].post.parameters[0].required = true;
    });
    expect(findings.map(({ rule }) => rule)).toEqual(expect.arrayContaining([
      'PATH_REMOVED', 'METHOD_REMOVED', 'SUCCESS_STATUS_REMOVED', 'PARAMETER_REQUIRED',
    ]));
    expect(new Set(findings.map(({ id }) => id)).size).toBe(findings.length);
  });

  it('applies directional schema, enum and auth checks', () => {
    const findings = changes((doc) => {
      const { PaymentRequest: request, PaymentResponse: response } = doc.components.schemas;
      request.properties.amount.type = 'number';
      request.properties.region = { type: 'string' };
      request.required.push('region');
      delete request.properties.metadata;
      delete response.properties.transactionId;
      response.required = response.required.filter((key) => key !== 'transactionId');
      response.properties.status.enum.push('pending');
      response.properties.receiptId.type = 'number';
      doc.paths['/payments'].post.parameters[0].schema.enum = ['web'];
      doc.paths['/payments'].post.security = [{ apiKey: [] }];
    });
    expect(findings.map(({ rule }) => rule)).toEqual(expect.arrayContaining([
      'TYPE_COMPATIBLE', 'REQUEST_PROPERTY_REQUIRED', 'REQUEST_PROPERTY_REMOVED', 'RESPONSE_PROPERTY_LOST',
      'RESPONSE_ENUM_WIDENED', 'RESPONSE_TYPE_CHANGED', 'REQUEST_ENUM_NARROWED', 'AUTH_TIGHTENED',
    ]));
  });

  it('does not treat optional additions to an open response as breaking', () => {
    const findings = changes((doc) => {
      doc.components.schemas.PaymentResponse.properties.currency = { type: 'string' };
      doc.paths['/payments'].post.parameters.push({ in: 'query', name: 'verbose', schema: { type: 'boolean' } });
    });
    expect(findings.map(({ rule }) => rule)).toEqual(['PARAMETER_OPTIONAL_ADDED', 'RESPONSE_PROPERTY_ADDED']);
    expect(findings.every(({ classification }) => classification === 'compatible')).toBe(true);
  });

  it('distinguishes documentation from unclassified constraints and compositions', () => {
    expect(changes((doc) => { doc.paths['/health'].get.description = 'Heartbeat'; })[0].rule).toBe('DOCUMENTATION_CHANGED');
    expect(changes((doc) => {
      doc.components.schemas.PaymentResponse.properties.receiptId.format = 'uuid';
    })[0].classification).toBe('uncertain');
    expect(changes((doc) => {
      doc.components.schemas.PaymentResponse.properties.receiptId = { oneOf: [{ type: 'string' }, { type: 'integer' }] };
    })[0].classification).toBe('uncertain');
  });
});

describe('potential consumer analysis', () => {
  it('walks service relationships in reverse, preserves provenance and terminates on cycles', () => {
    const graph = {
      nodes: [
        { id: 'repository:a', kind: 'repository', label: 'API' },
        { id: 'repository:b', kind: 'repository', label: 'Web' },
        { id: 'repository:c', kind: 'repository', label: 'Analytics' },
        { id: 'file:b:client.ts', kind: 'file', label: 'client.ts', repositoryId: 'b' },
      ],
      edges: [
        { source: 'file:b:client.ts', target: 'repository:a', kind: 'service', origin: 'inferred' },
        { source: 'repository:c', target: 'repository:b', kind: 'service', origin: 'manual' },
        { source: 'repository:a', target: 'repository:c', kind: 'service', origin: 'manual' },
      ],
    };
    const result = assessImpact(graph, { repositoryId: 'a', name: 'API' });
    expect(result.consumers.map(({ label, classification }) => [label, classification])).toEqual([['Web', 'direct'], ['Analytics', 'indirect']]);
    expect(result.consumers[1].via.map(({ origin, file }) => [origin, file])).toEqual([['manual', null], ['inferred', 'client.ts']]);
  });
});

describe('release readiness', () => {
  const now = Date.parse('2026-12-11T08:00:00Z');
  const verification = {
    id: 'run', changeDigest: 'change', updated: { contentHash: 'contract', revision: 'revision' }, findings: [],
    requiredSuites: [{ suite: 'Smoke', cases: ['checkout'] }],
  };
  const report = {
    id: 'report', verificationId: 'run', changeDigest: 'change', contractHash: 'contract', sourceRevision: 'revision', suite: 'Smoke',
    executedAt: new Date(now), createdAt: new Date(now), cases: [{ id: 'checkout', outcome: 'passed' }],
  };

  it('requires current evidence for every required case', () => {
    expect(evaluateReadiness(verification, [report], now).status).toBe('ready');
    expect(evaluateReadiness(verification, [], now)).toMatchObject({ status: 'needs_review', checks: [{ status: 'missing' }] });
    expect(evaluateReadiness(verification, [{ ...report, sourceRevision: 'past' }], now)).toMatchObject({
      status: 'needs_review', checks: [{ status: 'stale' }],
    });
    expect(evaluateReadiness(verification, [{ ...report, verificationId: 'other-run' }], now).checks[0].status).toBe('stale');
    expect(evaluateReadiness(verification, [report], now + 8 * 86400000).checks[0].status).toBe('stale');
    expect(evaluateReadiness(verification, [{ ...report, cases: [{ id: 'checkout', outcome: 'skipped' }] }], now).status).toBe('needs_review');
  });

  it('withholds Ready when the comparison used outdated rules despite passing current evidence', () => {
    const outdated = { ...verification, original: { id: 'v1' }, ruleSet: 'earlier-ruleset' };
    const outcome = evaluateReadiness(outdated, [report], now);
    expect(outcome.status).toBe('needs_review');
    expect(outcome.reasons).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'COMPARISON_OUTDATED', level: 'review' }),
    ]));
    // A run with no linked original version is not downgraded by the
    // ruleset check alone (the guard requires a linked original):
    expect(evaluateReadiness({ ...verification, ruleSet: 'earlier-ruleset' }, [report], now).status).toBe('ready');
  });

  it('treats evidence exactly at the freshness window as current and one millisecond beyond as stale', () => {
    const windowMs = 7 * 86400000;
    const atBoundary = { ...report, executedAt: new Date(now - windowMs) };
    expect(bindingStatus(verification, atBoundary, now)).toBe('current');
    expect(evaluateReadiness(verification, [atBoundary], now).checks[0].status).toBe('passed');
    const beyond = { ...report, executedAt: new Date(now - windowMs - 1) };
    expect(bindingStatus(verification, beyond, now)).toBe('stale');
    expect(evaluateReadiness(verification, [beyond], now).checks[0].status).toBe('stale');
  });

  it('blocks on current required failures or breaking changes ahead of uncertainty and missing evidence', () => {
    const failed = { ...report, cases: [{ id: 'checkout', outcome: 'failed' }] };
    expect(evaluateReadiness(verification, [report, failed], now).status).toBe('blocked');
    expect(evaluateReadiness({ ...verification, findings: [{ classification: 'uncertain' }] }, [report], now).status).toBe('needs_review');
    const blocked = evaluateReadiness({ ...verification, findings: [{ classification: 'breaking' }, { classification: 'uncertain' }] }, [], now);
    expect(blocked).toMatchObject({ status: 'blocked', reasons: expect.arrayContaining([
      expect.objectContaining({ code: 'BREAKING_CHANGES' }), expect.objectContaining({ code: 'EVIDENCE_MISSING' }),
    ]) });
  });
});

describe('false-readiness regressions', () => {
  it('rejects a contract that still requires a removed security scheme and flags legacy versions', async () => {
    const before = structuredClone(original);
    before.security = [{ apiKey: [] }];
    const after = structuredClone(before);
    delete after.components.securitySchemes;
    after.components.schemas.PaymentResponse.properties.currency = { type: 'string' };

    await expect(parseSpecification(JSON.stringify(after), 'json'))
      .rejects.toMatchObject({ code: 'INVALID_SECURITY_REQUIREMENT' });
    expect(compareContracts(before, after)).toEqual(expect.arrayContaining([
      expect.objectContaining({ classification: 'uncertain', location: '/securitySchemes/apiKey' }),
      expect.objectContaining({ classification: 'compatible', rule: 'RESPONSE_PROPERTY_ADDED' }),
    ]));
  });

  it('recognizes a formerly implicit required response field becoming explicitly optional', async () => {
    const before = structuredClone(original);
    delete before.components.schemas.PaymentResponse.properties.transactionId;
    const after = structuredClone(before);
    after.components.schemas.PaymentResponse.properties.transactionId = { type: 'string' };
    after.components.schemas.PaymentResponse.required = ['receiptId', 'status'];
    after.components.schemas.PaymentResponse.properties.currency = { type: 'string' };

    for (const document of [before, after]) await parseSpecification(JSON.stringify(document), 'json');
    expect(compareContracts(before, after)).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: 'RESPONSE_PROPERTY_LOST', classification: 'breaking' }),
    ]));
  });

  it('does not hide removal of a typed optional property from an open response behind another finding', async () => {
    const before = structuredClone(original);
    before.components.schemas.PaymentResponse.properties.memo = { type: 'string' };
    const after = structuredClone(before);
    delete after.components.schemas.PaymentResponse.properties.memo;
    after.components.schemas.PaymentResponse.properties.currency = { type: 'string' };

    for (const document of [before, after]) await parseSpecification(JSON.stringify(document), 'json');
    const findings = compareContracts(before, after);
    expect(findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ classification: 'uncertain', location: expect.stringMatching(/\/memo$/) }),
      expect.objectContaining({ classification: 'compatible', rule: 'RESPONSE_PROPERTY_ADDED' }),
    ]));
  });
});

it('withholds the Ready status from reports persisted with earlier comparison rules', () => {
  const old = { original: { id: 'old-version' }, summary: { breaking: 0, uncertain: 0 }, requiredSuites: [], updated: {} };
  expect(evaluateReadiness(old, []).status).toBe('needs_review');
  expect(evaluateReadiness({ ...old, summary: { breaking: 1, uncertain: 0 } }, []).status).toBe('blocked');
});
