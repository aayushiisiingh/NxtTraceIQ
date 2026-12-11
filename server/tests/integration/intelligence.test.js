import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeDatabase, openDatabase } from '../../src/config/database.js';
import { Repository } from '../../src/models/project-resources.js';
import { countTokens } from '../../src/engines/retrieval/tokens.js';

const mongoUri = process.env.TEST_MONGODB_URI;
const databaseName = `nxttraceiq_test_${randomUUID().replaceAll('-', '')}`;
const app = createApp({ jwtSecret: randomBytes(32).toString('hex') });

async function account(name) {
  const client = request.agent(app);
  await client.post('/api/auth/register').send({ name, email: `${name}@example.test`, password: 'long fixture password' }).expect(201);
  return client;
}

async function createProject(client) {
  const { body } = await client.post('/api/projects').send({ name: 'Repository project' }).expect(201);
  return `/api/projects/${body.project.id}`;
}

async function sample(client, base, source) {
  const { body } = await client.post(`${base}/repositories`).send({ sourceType: 'sample', source }).expect(201);
  return body.repository;
}

describe.skipIf(!mongoUri)('live repository and context API', () => {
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

  it('registers, indexes, retrieves and reloads persisted, token-budgeted context across samples', async () => {
    const owner = await account('workflow');
    const base = await createProject(owner);
    const payments = await sample(owner, base, 'payments-api');
    const storefront = await sample(owner, base, 'storefront');
    expect(payments.status).toBe('registered');
    await owner.post(`${base}/repositories`).send({ sourceType: 'sample', source: 'payments-api' }).expect(409);
    for (const repo of [payments, storefront]) {
      const url = `${base}/repositories/${repo.id}/index`;
      const { body } = await owner.post(url).send({}).expect(200);
      expect(body.repository).toMatchObject({ status: 'indexed', indexedAt: expect.any(String), revision: expect.any(String) });
      expect(body.repository.chunkCount).toBeGreaterThan(0);
      const stored = await Repository.findById(repo.id).select('+snapshot');
      expect(stored.snapshot.chunks).toHaveLength(body.repository.chunkCount);
    }
    await owner.put(`${base}/repositories/${storefront.id}/dependencies`).send({ services: ['@nxtdemo/payments'] }).expect(200);
    await owner.get(`${base}/dependencies`).expect(200).expect(({ body }) => {
      expect(body.graph.edges.some((edge) => edge.origin === 'manual')).toBe(true);
      expect(body.graph.edges.some((edge) => edge.origin === 'inferred' && edge.kind === 'service')).toBe(true);
      expect(JSON.stringify(body.graph)).not.toContain('export function');
    });
    const input = {
      prompt: 'Update the payment API response for frontend checkout',
      repositoryIds: [payments.id, storefront.id], tokenBudget: 260, resultLimit: 4,
    };
    const { body: { run } } = await owner.post(`${base}/context-runs`).send(input).expect(201);
    expect(run.results.length).toBeGreaterThan(0);
    expect(run.optimizedTokens).toBe(countTokens(run.exportText));
    expect(run.optimizedTokens).toBeLessThanOrEqual(input.tokenBudget);
    expect(run.baselineTokens).toBeGreaterThan(run.optimizedTokens);
    await owner.get(`${base}/context-runs`).expect(200).expect(({ body }) => {
      expect(body.runs[0]).toMatchObject({ id: run.id, baselineTokens: run.baselineTokens });
      expect(body.runs[0]).not.toHaveProperty('exportText');
    });
    await owner.get(`${base}/context-runs/${run.id}`).expect(200, { run });
    await owner.delete(`${base}/repositories/${payments.id}`).send({}).expect(204);
    await owner.post(`${base}/context-runs`).send(input).expect(404);
    await owner.get(`${base}/context-runs/${run.id}`).expect(200, { run });
    const addedBack = await sample(owner, base, 'payments-api');
    expect(addedBack.status).toBe('registered');
  }, 15000);

  it('enforces project scope, role checks, and input limits', async () => {
    const owner = await account('owner');
    const other = await account('reviewer');
    const base = await createProject(owner);
    const foreign = await createProject(other);
    const repo = await sample(owner, base, 'payments-api');
    await other.get(`${base}/repositories`).expect(404);
    const input = { prompt: 'payment', repositoryIds: [repo.id], tokenBudget: 400 };
    await other.post(`${foreign}/context-runs`).send(input).expect(404);
    await other.post(`${foreign}/repositories/${repo.id}/index`).send({}).expect(404);
    await owner.post(`${base}/repositories`).send({ sourceType: 'github', source: 'https://127.0.0.1/demo/unsafe' }).expect(400);
    await owner.post(`${base}/context-runs`).send({ ...input, tokenBudget: 0 }).expect(400);
    await owner.post(`${base}/context-runs`).send(input).expect(422);
    await owner.put(`${base}/members`).send({ email: 'reviewer@example.test', role: 'reviewer' }).expect(200);
    await other.get(`${base}/repositories`).expect(200);
    await other.get(`${base}/context-runs`).expect(200);
    await other.post(`${base}/repositories/${repo.id}/index`).send({}).expect(403);
    await other.post(`${base}/context-runs`).send(input).expect(403);
  }, 15000);

  it('records failed attempts without replacing the last successful snapshot', async () => {
    const owner = await account('retry');
    const base = await createProject(owner);
    const repo = await sample(owner, base, 'release-tools');
    const url = `${base}/repositories/${repo.id}/index`;
    const { body } = await owner.post(url).send({}).expect(200);
    // Simulate a source that became unavailable after it had been indexed.
    await Repository.updateOne({ _id: repo.id }, { source: 'missing-sample' });
    await owner.post(url).send({}).expect(422);
    await owner.get(`${base}/repositories`).expect(200).expect(({ body: inventory }) => {
      expect(inventory.repositories[0]).toMatchObject({
        status: 'failed', revision: body.repository.revision, indexError: expect.any(String),
      });
    });
    await owner.post(`${base}/context-runs`).send({
      prompt: 'publish release', repositoryIds: [repo.id], tokenBudget: 250,
    }).expect(201).expect(({ body: response }) => expect(response.run.results.length).toBeGreaterThan(0));
  }, 15000);

  it('rejects empty and whitespace-only task descriptions before persisting any context run', async () => {
    const owner = await account('blank-prompt');
    const base = await createProject(owner);
    const repo = await sample(owner, base, 'payments-api');
    await owner.post(`${base}/repositories/${repo.id}/index`).send({}).expect(200);
    for (const prompt of ['', ' \t\n\u00a0 ']) {
      await owner.post(`${base}/context-runs`).send({ prompt, repositoryIds: [repo.id], tokenBudget: 240 }).expect(400)
        .expect(({ body }) => expect(body.error).toMatchObject({ code: 'INVALID_INPUT', details: [expect.objectContaining({ field: 'prompt' })] }));
    }
    await owner.get(`${base}/context-runs`).expect(200, { runs: [] });
  }, 15000);

  it('scopes saved context to its project even when the caller owns both projects', async () => {
    const owner = await account('saved-run-scope');
    const base = await createProject(owner);
    const other = await createProject(owner);
    const repo = await sample(owner, base, 'payments-api');
    await owner.post(`${base}/repositories/${repo.id}/index`).send({}).expect(200);
    const { body: { run } } = await owner.post(`${base}/context-runs`).send({
      prompt: 'payment', repositoryIds: [repo.id], tokenBudget: 400,
    }).expect(201);
    expect(run.exportText).not.toBe('');
    await owner.get(`${base}/context-runs/${run.id}`).expect(200, { run });
    const foreign = await owner.get(`${other}/context-runs/${run.id}`).expect(404);
    const absent = await owner.get(`${other}/context-runs/${new mongoose.Types.ObjectId()}`).expect(404);
    expect(foreign.body).toEqual(absent.body);
    expect(foreign.body.error.code).toBe('RUN_NOT_FOUND');
    await owner.get(`${base}/context-runs/not-an-object-id`).expect(400)
      .expect(({ body }) => expect(body.error.code).toBe('INVALID_INPUT'));
  }, 15000);
});
