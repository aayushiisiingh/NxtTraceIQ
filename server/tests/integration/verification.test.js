import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeDatabase, openDatabase } from '../../src/config/database.js';

const mongoUri = process.env.TEST_MONGODB_URI;
const databaseName = `nxttraceiq_test_${randomUUID().replaceAll('-', '')}`;
const app = createApp({ jwtSecret: randomBytes(32).toString('hex') });

async function account(name) {
  const client = request.agent(app);
  await client.post('/api/auth/register').send({ name, email: `${name}@example.test`, password: 'long fixture password' }).expect(201);
  return client;
}

async function newProject(owner, name) {
  const { body } = await owner.post('/api/projects').send({ name }).expect(201);
  return `/api/projects/${body.project.id}`;
}

async function indexed(owner, base, source) {
  const { body: { repository } } = await owner.post(`${base}/repositories`).send({ sourceType: 'sample', source }).expect(201);
  return (await owner.post(`${base}/repositories/${repository.id}/index`).send({}).expect(200)).body.repository;
}

const fixture = (name) => readFile(new URL(`../../../demo-data/verification/payment-${name}.json`, import.meta.url), 'utf8');

async function upload(owner, base, contract, name, revision) {
  return (await owner.post(`${base}/contracts/${contract.id}/versions`).send({
    format: 'json', source: await fixture(name), revision,
  }).expect(201)).body.version;
}

function configured(contract, original, updated, contextRunId) {
  return {
    contractId: contract.id, originalVersionId: original.id, updatedVersionId: updated.id, contextRunId,
    requiredSuites: [{ suite: 'Payment contract', cases: ['checkout-accepts-response'] }],
  };
}

function evidence(run, outcome, fields = {}) {
  const counts = { passed: 0, failed: 0, skipped: 0 };
  counts[outcome] = 1;
  return {
    verificationId: run.id, changeDigest: run.changeDigest, contractHash: run.updated.contentHash,
    sourceRevision: run.updated.revision, suite: 'Payment contract', executedAt: new Date().toISOString(),
    counts, cases: [{ id: 'checkout-accepts-response', outcome }], ...fields,
  };
}

describe.skipIf(!mongoUri)('live contract verification API', () => {
  beforeAll(async () => {
    await openDatabase(mongoUri, { dbName: databaseName });
    expect(mongoose.connection.name).toBe(databaseName);
  }, 10000);

  afterAll(async () => {
    try {
      if (mongoose.connection.name === databaseName && mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    } finally {
      await closeDatabase();
    }
  });

  it('persists linked revisions, comparison results, graph provenance and readiness across the five demo states', async () => {
    const owner = await account('verification');
    const base = await newProject(owner, 'Verification project');
    const payments = await indexed(owner, base, 'payments-api');
    const storefront = await indexed(owner, base, 'storefront');
    const release = await indexed(owner, base, 'release-tools');
    await owner.put(`${base}/repositories/${release.id}/dependencies`).send({ services: ['@nxtdemo/storefront'] }).expect(200);
    const contextRun = (await owner.post(`${base}/context-runs`).send({
      prompt: 'Update Payment API without breaking checkout', repositoryIds: [payments.id, storefront.id], tokenBudget: 350,
    }).expect(201)).body.run;
    expect(contextRun.results.length).toBeGreaterThan(0);
    const { body: { contract } } = await owner.post(`${base}/contracts`).send({
      name: 'Payment API demo', repositoryId: payments.id, service: '@nxtdemo/payments',
    }).expect(201);
    const original = await upload(owner, base, contract, 'original');
    const breaking = await upload(owner, base, contract, 'breaking', 'a'.repeat(40));
    const compatible = await upload(owner, base, contract, 'compatible', 'b'.repeat(40));
    const uncertain = await upload(owner, base, contract, 'uncertain', 'c'.repeat(40));
    expect(original.revision).toBe(payments.revision);
    const versionsUrl = `${base}/contracts/${contract.id}/versions`;
    await owner.get(versionsUrl).expect(200).expect(({ body }) => expect(body.versions).toHaveLength(4));
    await owner.get(`${versionsUrl}/${compatible.id}`).expect(200).expect(({ body }) => {
      expect(body.version.document.components.schemas.PaymentResponse.properties.currency).toEqual({ type: 'string' });
    });
    await owner.post(versionsUrl).send({ format: 'json', source: await fixture('original') }).expect(409);

    async function run(version) {
      const response = await owner.post(`${base}/verifications`).send(configured(contract, original, version, contextRun.id)).expect(201);
      return response.body.verification;
    }
    const broken = await run(breaking);
    expect(broken).toMatchObject({ contextRunId: contextRun.id, readiness: { status: 'blocked' }, summary: { breaking: 1 } });
    expect(broken.impact.consumers).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Storefront', classification: 'direct' }),
      expect.objectContaining({ label: 'Release Tools', classification: 'indirect' }),
    ]));

    const ready = await run(compatible);
    expect(ready.readiness.status).toBe('needs_review');
    const readyUrl = `${base}/verifications/${ready.id}`;
    await owner.post(`${readyUrl}/evidence`).send(evidence(ready, 'passed', { sourceRevision: 'd'.repeat(40) })).expect(201)
      .expect(({ body }) => expect(body.verification.readiness.checks[0].status).toBe('stale'));
    await owner.post(`${readyUrl}/evidence`).send(evidence(ready, 'passed', { counts: { passed: 0, failed: 0, skipped: 0 } })).expect(400);
    await owner.post(`${readyUrl}/evidence`).send(evidence(ready, 'passed')).expect(201)
      .expect(({ body }) => expect(body.verification.readiness.status).toBe('ready'));
    await owner.get(`${readyUrl}/evidence`).expect(200).expect(({ body }) => {
      expect(body.evidence).toHaveLength(2);
      expect(body.evidence[1]).toMatchObject({ provenance: 'uploaded-report', binding: 'current' });
    });
    await owner.get(`${readyUrl}/readiness`).expect(200).expect(({ body }) => expect(body.readiness.status).toBe('ready'));
    await owner.get(`${base}/verifications`).expect(200).expect(({ body }) => expect(body.verifications[0].id).toBe(ready.id));

    const fails = await run(compatible);
    await owner.post(`${base}/verifications/${fails.id}/evidence`).send(evidence(fails, 'failed')).expect(201)
      .expect(({ body }) => expect(body.verification.readiness.status).toBe('blocked'));
    const review = await run(uncertain);
    await owner.post(`${base}/verifications/${review.id}/evidence`).send(evidence(review, 'passed')).expect(201)
      .expect(({ body }) => expect(body.verification.readiness.status).toBe('needs_review'));
  }, 20000);

  it('restricts contract versions, runs and evidence to project roles and rejects foreign inputs', async () => {
    const owner = await account('contract-owner');
    const visitor = await account('contract-reviewer');
    const base = await newProject(owner, 'Owner project');
    const foreign = await newProject(visitor, 'Other project');
    const { body: { contract } } = await owner.post(`${base}/contracts`).send({ name: 'Isolated API', service: 'payments' }).expect(201);
    const original = await upload(owner, base, contract, 'original');
    const updated = await upload(owner, base, contract, 'compatible');
    await owner.post(`${base}/contracts/${contract.id}/versions`).send({
      format: 'yaml', source: 'openapi: 3.0.3\ninfo: {title: X, version: "1"}\npaths: {}\ncomponents:\n  schemas:\n    Remote: {$ref: "https://example.test/schema.json"}',
    }).expect(422).expect(({ body }) => expect(body.error.code).toBe('EXTERNAL_REFERENCE'));
    const input = configured(contract, original, updated);
    const { body: { verification } } = await owner.post(`${base}/verifications`).send(input).expect(201);
    const suffix = `/verifications/${verification.id}`;
    await visitor.get(`${base}${suffix}`).expect(404);
    await visitor.get(`${foreign}${suffix}/impact`).expect(404);
    await visitor.post(`${foreign}/verifications`).send(input).expect(404);
    await visitor.get(`${foreign}/contracts/${contract.id}/versions/${updated.id}`).expect(404);
    await visitor.post(`${foreign}/verifications`).send({ ...input, requiredSuites: [] }).expect(400);
    await owner.put(`${base}/members`).send({ email: 'contract-reviewer@example.test', role: 'reviewer' }).expect(200);
    await visitor.get(`${base}${suffix}`).expect(200);
    await visitor.get(`${base}${suffix}/evidence`).expect(200);
    await visitor.post(`${base}${suffix}/evidence`).send(evidence(verification, 'passed')).expect(403);
    await visitor.post(`${base}/verifications`).send(input).expect(403);
    await owner.post(`${base}${suffix}/evidence`).send(evidence(verification, 'passed', { verificationId: contract.id })).expect(400);
  }, 15000);

  it('rejects ambiguous YAML and unsupported OpenAPI versions without changing contract history', async () => {
    const owner = await account('invalid-contract-source');
    const base = await newProject(owner, 'Contract upload validation');
    const { body: { contract } } = await owner.post(`${base}/contracts`).send({ name: 'Payment API', service: 'payments' }).expect(201);
    const versions = `${base}/contracts/${contract.id}/versions`;
    const original = await upload(owner, base, contract, 'original');
    const prior = (await owner.get(versions).expect(200)).body.versions;
    expect(prior.map(({ id }) => id)).toEqual([original.id]);
    await owner.post(versions).send({ format: 'yaml', source: 'openapi: 3.0.3\ninfo: {title: Payment, version: "2"}\npaths: {}\npaths: {}\n' })
      .expect(422).expect(({ body }) => expect(body.error.code).toBe('INVALID_SPECIFICATION'));
    const unsupported = { ...JSON.parse(await fixture('compatible')), openapi: '3.1.0' };
    await owner.post(versions).send({ format: 'json', source: JSON.stringify(unsupported) })
      .expect(422).expect(({ body }) => expect(body.error.code).toBe('UNSUPPORTED_OPENAPI'));
    await owner.get(versions).expect(200, { versions: prior });
  }, 15000);
});
