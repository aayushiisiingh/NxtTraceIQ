import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeDatabase, openDatabase } from '../../src/config/database.js';
import { ActivityLog, ContextRun, Repository, VerificationResult } from '../../src/models/project-resources.js';
import { recordActivity } from '../../src/services/activity.js';

const uri = process.env.TEST_MONGODB_URI;
const databaseName = `nxttraceiq_test_${randomUUID().replaceAll('-', '')}`;
const app = createApp({ jwtSecret: randomBytes(32).toString('hex'), activityOptions: { intervalMs: 30 } });
let listener;
let origin;

async function account(name) {
  const client = request.agent(app);
  const result = await client.post('/api/auth/register').send({ name, email: `${name}@example.test`, password: 'local test account passphrase' }).expect(201);
  return { client, id: result.body.user.id, cookie: result.headers['set-cookie'][0].split(';')[0] };
}

async function project(account, name) {
  return (await account.client.post('/api/projects').send({ name }).expect(201)).body.project;
}

async function setRole(owner, base, name, role) {
  await owner.client.put(`${base}/members`).send({ email: `${name}@example.test`, role }).expect(200);
}

async function stream(base, cookie) {
  const controller = new AbortController();
  const response = await fetch(origin + base + '/activity/stream', {
    headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' }, signal: controller.signal,
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toMatch(/^text\/event-stream/);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  return {
    close: () => controller.abort(),
    async until(type, predicate = () => true) {
      while (!controller.signal.aborted) {
        const split = pending.indexOf('\n\n');
        if (split >= 0) {
          const frame = pending.slice(0, split).split('\n');
          pending = pending.slice(split + 2);
          if (!frame.includes('event: ' + type)) continue;
          const data = JSON.parse(frame.find((line) => line.startsWith('data: ')).slice(6));
          if (predicate(data)) return data;
        } else {
          const chunk = await reader.read();
          if (chunk.done) break;
          pending += decoder.decode(chunk.value, { stream: true });
        }
      }
      throw new Error('Requested activity event was not received.');
    },
  };
}

describe.skipIf(!uri)('live project dashboard, reviews and activity', () => {
  beforeAll(async () => {
    await openDatabase(uri, { dbName: databaseName });
    expect(mongoose.connection.name).toBe(databaseName);
    listener = await new Promise((done, reject) => {
      const http = app.listen(0, '127.0.0.1', () => done(http));
      http.once('error', reject);
    });
    origin = 'http://127.0.0.1:' + listener.address().port;
  }, 10000);

  afterAll(async () => {
    listener?.closeAllConnections();
    if (listener) await new Promise((done) => listener.close(done));
    try {
      if (mongoose.connection.name === databaseName && mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    } finally {
      await closeDatabase();
    }
  });

  it('calculates date-scoped dashboard aggregates, cost, repository attribution and empty metrics', async () => {
    const owner = await account('analytics-owner');
    const item = await project(owner, 'Analytics');
    const base = `/api/projects/${item.id}`;
    const empty = (await owner.client.get(base + '/dashboard').expect(200)).body.dashboard;
    expect(empty).toMatchObject({
      repositories: { registered: 0, indexed: 0, files: 0, chunks: 0 },
      context: { runs: 0, baseline: 0, optimized: 0, reductionPercent: null, averageLatency: null, medianLatency: null },
      cost: null, actions: [],
    });
    const repo = (await owner.client.post(base + '/repositories').send({ sourceType: 'sample', source: 'payments-api' }).expect(201)).body.repository;
    await owner.client.post(`${base}/repositories/${repo.id}/index`).send({}).expect(200);
    const now = new Date();
    const previous = new Date(now - 12 * 86400000);
    await ContextRun.create([
      { project: item.id, prompt: 'a run', tokenBudget: 700, baselineTokens: 100, optimizedTokens: 1, latencyMs: 10,
        selections: [{ repository: repo.id, name: 'Payments API' }], createdAt: now },
      { project: item.id, prompt: 'another run', tokenBudget: 700, baselineTokens: 900, optimizedTokens: 599, latencyMs: 50, createdAt: now },
      { project: item.id, prompt: 'old run', tokenBudget: 700, baselineTokens: 300, optimizedTokens: 100, latencyMs: 70, createdAt: previous },
    ]);
    await owner.client.patch(base + '/dashboard/settings').send({ inputPriceUsdPerMillion: 10 }).expect(200);
    const dashboard = (await owner.client.get(base + '/dashboard?days=7').expect(200)).body.dashboard;
    expect(dashboard).toMatchObject({
      repositories: { registered: 1, indexed: 1, chunks: expect.any(Number) },
      context: { runs: 2, baseline: 1000, optimized: 600, reductionPercent: 40, averageLatency: 30, medianLatency: 30,
        repositories: [{ id: repo.id, baseline: 100 }], unattributed: { baseline: 900 } },
      cost: { baseline: 0.01, optimized: 0.006, difference: 0.004 },
    });
    const wider = (await owner.client.get(base + '/dashboard?days=30').expect(200)).body.dashboard;
    expect(wider.context).toMatchObject({ runs: 3, medianLatency: 50 });
    await owner.client.get(base + '/dashboard?days=365').expect(400);
    await owner.client.patch(base + '/dashboard/settings').set('Sec-Fetch-Site', 'cross-site').send({ inputPriceUsdPerMillion: 1 }).expect(403);
    await Repository.updateOne({ _id: repo.id }, { status: 'failed', indexError: 'Fixture indexing failure' });
    const actions = (await owner.client.get(base + '/actions').expect(200)).body.actions;
    expect(actions[0]).toMatchObject({ kind: 'index', resourceId: repo.id });
  }, 15000);

  it('persists safe activity, isolates projects, and resynchronizes after reconnect and membership revocation', async () => {
    const owner = await account('timeline-owner');
    const reviewer = await account('timeline-reviewer');
    const other = await account('timeline-other');
    const shared = await project(owner, 'Shared timeline');
    const foreign = await project(other, 'Private timeline');
    const base = `/api/projects/${shared.id}`;
    await setRole(owner, base, 'timeline-reviewer', 'reviewer');
    await request(app).get(base + '/activity/stream').expect(401);
    await other.client.get(base + '/activity/stream').expect(404);
    await reviewer.client.get(base + '/activity/stream').set('Sec-Fetch-Site', 'cross-site').expect(403);
    const first = await stream(base, reviewer.cookie);
    let second;
    try {
      const snapshot = await first.until('snapshot');
      expect(snapshot.events.map(({ type }) => type)).toEqual(['member.updated', 'project.created']);
      first.close();
      await owner.client.post(base + '/repositories').send({ sourceType: 'sample', source: 'payments-api' }).expect(201);
      await other.client.post(`/api/projects/${foreign.id}/repositories`).send({ sourceType: 'sample', source: 'storefront' }).expect(201);
      await recordActivity(shared.id, owner.id, 'context.completed', shared.id, { optimizedTokens: 5, source: 'never-broadcast-this', token: 'secret' });
      expect(await ActivityLog.countDocuments({ project: shared.id })).toBe(4);
      second = await stream(base, reviewer.cookie);
      const sync = await second.until('snapshot');
      expect(sync.events.map(({ type }) => type)).toEqual(['context.completed', 'repository.registered', 'member.updated', 'project.created']);
      expect(new Set(sync.events.map(({ id }) => id)).size).toBe(4);
      expect(sync.events.every(({ projectId }) => projectId === shared.id)).toBe(true);
      expect(sync.events[0].metadata).toEqual({ optimizedTokens: 5 });
      await owner.client.delete(base + '/members/' + reviewer.id).send({}).expect(200);
      await second.until('access-revoked');
      await reviewer.client.get(base + '/activity').expect(404);
    } finally {
      first.close();
      second?.close();
    }
  }, 15000);

  it('sets up one isolated sample project, records human review separately, and invalidates stale reviews', async () => {
    const owner = await account('demo-owner');
    const reviewer = await account('demo-reviewer');
    const developer = await account('demo-developer');
    const real = await project(owner, 'Real project');
    const demo = (await owner.client.post('/api/projects/demo').send({}).expect(200)).body;
    const retry = (await owner.client.post('/api/projects/demo').send({}).expect(200)).body;
    expect(demo.project).toMatchObject({ demo: true, name: 'NxtTraceIQ Sample Workspace' });
    expect(retry.project.id).toBe(demo.project.id);
    expect(retry.contractId).toBe(demo.contractId);
    await owner.client.get(`/api/projects/${real.id}/repositories`).expect(200, {
      repositories: [], samples: [
        { key: 'payments-api', name: 'Payments API' }, { key: 'storefront', name: 'Storefront' }, { key: 'release-tools', name: 'Release Tools' },
      ],
    });
    const base = `/api/projects/${demo.project.id}`;
    const repos = (await owner.client.get(base + '/repositories').expect(200)).body.repositories;
    expect(repos).toHaveLength(3);
    const payments = repos.find(({ source }) => source === 'payments-api');
    for (const repo of repos.filter(({ source }) => ['payments-api', 'storefront'].includes(source))) {
      await owner.client.post(`${base}/repositories/${repo.id}/index`).send({}).expect(200);
    }
    const versions = (await owner.client.get(`${base}/contracts/${demo.contractId}/versions`).expect(200)).body.versions;
    expect(versions).toHaveLength(4);
    const run = (await owner.client.post(base + '/verifications').send({
      contractId: demo.contractId, originalVersionId: versions.find(({ version }) => version === '1.0.0').id,
      updatedVersionId: versions.find(({ version }) => version === '2.0.0').id,
      requiredSuites: [{ suite: 'Payment contract', cases: ['checkout'] }],
    }).expect(201)).body.verification;
    await setRole(owner, base, 'demo-reviewer', 'reviewer');
    await setRole(owner, base, 'demo-developer', 'developer');
    const report = `${base}/verifications/${run.id}`;
    const review = (await reviewer.client.get(report + '/reviews').expect(200)).body.review;
    const approval = { basis: review.basis, decision: 'approved', comment: 'Reviewed the fixture results.' };
    await developer.client.post(report + '/reviews').send(approval).expect(403);
    await reviewer.client.post(report + '/reviews').send(approval).expect(201).expect(({ body }) => {
      expect(body.review).toMatchObject({ status: 'approved', history: [{ reviewer: 'demo-reviewer', stale: false, changeDigest: run.changeDigest }] });
    });
    await owner.client.post(report + '/demo-evidence').send({ suite: 'Payment contract' }).expect(201).expect(({ body }) => {
      expect(body.verification).toMatchObject({ readiness: { status: 'blocked' }, evidence: [{ provenance: 'demo-fixture' }] });
    });
    await reviewer.client.get(report + '/reviews').expect(200).expect(({ body }) => {
      expect(body.review).toMatchObject({ status: 'pending', history: [{ stale: true }] });
    });
    await reviewer.client.post(report + '/reviews').send(approval).expect(409);
    const updated = (await reviewer.client.get(report + '/reviews').expect(200)).body.review;
    await reviewer.client.post(report + '/reviews').send({ ...approval, basis: updated.basis }).expect(201);
    await Repository.updateOne({ _id: payments.id }, { revision: '9'.repeat(40) });
    await reviewer.client.get(report + '/reviews').expect(200).expect(({ body }) => {
      expect(body.review).toMatchObject({ status: 'pending', history: [{ stale: true }, { stale: true }] });
    });
    const dash = (await owner.client.get(base + '/dashboard').expect(200)).body.dashboard;
    expect(dash.benchmarkCoverage).toHaveLength(7);
    expect(dash.benchmarkCoverage.find(({ task }) => task === 'tight-budget').matchedFiles).toBe(0);
    expect(dash.verifications).toMatchObject({ total: 1, blocked: 1, ready: 0, breaking: 1, staleEvidence: 0, missingEvidence: 0 });
    expect(dash.actions[0]).toMatchObject({ kind: 'breaking', resourceId: run.id });
    const events = (await owner.client.get(base + '/activity').expect(200)).body.events;
    expect(events.map(({ type }) => type)).toEqual(expect.arrayContaining(['demo.initialized', 'verification.completed', 'evidence.submitted', 'review.recorded']));
  }, 20000);

  it('filters and paginates activity history without breaking the legacy response or project isolation', async () => {
    const owner = await account('history-owner');
    const reviewer = await account('history-reviewer');
    const outsider = await account('history-outsider');
    const item = await project(owner, 'History project');
    const base = `/api/projects/${item.id}`;
    await setRole(owner, base, 'history-reviewer', 'reviewer');
    await owner.client.post(base + '/repositories').send({ sourceType: 'sample', source: 'payments-api' }).expect(201);
    await owner.client.post(base + '/repositories').send({ sourceType: 'sample', source: 'storefront' }).expect(201);
    // Deterministic timestamps: project.created (real now), then two records
    // with explicit, ordered createdAt values so ordering and range filters
    // are stable regardless of execution speed.
    const t0 = new Date(Date.now() - 60000);
    const t1 = new Date(Date.now() - 30000);
    await ActivityLog.create([
      { project: item.id, actor: owner.id, action: 'index.completed', summary: 'Repository indexing completed', createdAt: t0 },
      { project: item.id, actor: owner.id, action: 'index.completed', summary: 'Repository indexing completed', createdAt: t1 },
      { project: item.id, actor: owner.id, action: 'context.completed', summary: 'Optimized context generated', createdAt: t1 },
    ]);

    // Legacy shape preserved when no parameters are supplied.
    const legacy = (await owner.client.get(base + '/activity').expect(200)).body;
    expect(Object.keys(legacy)).toEqual(['events']);
    expect(legacy.events.length).toBeGreaterThanOrEqual(5);
    expect(legacy.events.map(({ type }) => type)).toEqual(expect.arrayContaining(['project.created', 'repository.registered', 'index.completed', 'context.completed']));

    // Type filter: only the requested action, newest-first.
    const typed = (await owner.client.get(base + '/activity?type=index.completed').expect(200)).body;
    expect(typed.total).toBe(2);
    expect(typed.events.every(({ type }) => type === 'index.completed')).toBe(true);
    expect(typed.events[0].timestamp >= typed.events[1].timestamp).toBe(true);

    // Date-range filter (inclusive bounds).
    const ranged = (await owner.client.get(base + `/activity?from=${encodeURIComponent(t1.toISOString())}`).expect(200)).body;
    expect(ranged.events.every(({ timestamp }) => new Date(timestamp) >= t1)).toBe(true);
    const rangedOut = (await owner.client.get(base + `/activity?from=${encodeURIComponent(t0.toISOString())}&to=${encodeURIComponent(new Date(+t0 + 1000).toISOString())}`).expect(200)).body;
    expect(rangedOut.total).toBe(1);
    expect(rangedOut.events[0].type).toBe('index.completed');

    // Degenerate window: from == to is valid and matches only that instant
    // (both seeded t1 events, none from t0 or from real-time records):
    const instant = (await owner.client.get(base + `/activity?from=${encodeURIComponent(t1.toISOString())}&to=${encodeURIComponent(t1.toISOString())}`).expect(200)).body;
    expect(instant.total).toBe(2);
    expect(instant.events.every(({ timestamp }) => new Date(timestamp).getTime() === +t1)).toBe(true);

    // Maximum page size combined with maximum offset is accepted:
    const maxPage = (await owner.client.get(base + '/activity?limit=100&offset=10000').expect(200)).body;
    expect(maxPage.limit).toBe(100);
    expect(maxPage.offset).toBe(10000);
    expect(maxPage.events).toEqual([]);

    // Pagination: sequential pages are disjoint, ordered, and cover the full set.
    const page1 = (await owner.client.get(base + '/activity?limit=2&offset=0').expect(200)).body;
    const page2 = (await owner.client.get(base + '/activity?limit=2&offset=2').expect(200)).body;
    expect(page1.limit).toBe(2);
    expect(page1.offset).toBe(0);
    expect(page1.total).toBe(page2.total);
    expect(page1.total).toBeGreaterThanOrEqual(5);
    const seen = new Set(page1.events.map(({ id }) => id));
    expect(page2.events.every(({ id }) => !seen.has(id))).toBe(true);
    const combined = [...page1.events, ...page2.events];
    for (let i = 1; i < combined.length; i += 1) {
      const prev = combined[i - 1];
      const curr = combined[i];
      const ordered = prev.timestamp > curr.timestamp
        || (prev.timestamp === curr.timestamp && prev.id > curr.id);
      expect(ordered).toBe(true);
    }
    // Offset beyond the end yields an empty page, not an error.
    const beyond = (await owner.client.get(base + `/activity?limit=2&offset=${page1.total + 10}`).expect(200)).body;
    expect(beyond.events).toEqual([]);

    // Invalid parameters are rejected with 400.
    await owner.client.get(base + '/activity?type=not.a.real.event').expect(400);
    await owner.client.get(base + '/activity?limit=0').expect(400);
    await owner.client.get(base + '/activity?limit=101').expect(400);
    await owner.client.get(base + '/activity?offset=-1').expect(400);
    await owner.client.get(base + '/activity?offset=10001').expect(400);
    // The maximum allowed offset itself is valid (empty page, not an error):
    const atMax = (await owner.client.get(base + '/activity?limit=1&offset=10000').expect(200)).body;
    expect(atMax.offset).toBe(10000);
    expect(atMax.events).toEqual([]);
    await owner.client.get(base + '/activity?from=not-a-date').expect(400);
    await owner.client.get(base + '/activity?bogus=1').expect(400); // strict query schema rejects unknown params
    await owner.client.get(base + `/activity?from=${encodeURIComponent(t1.toISOString())}&to=${encodeURIComponent(t0.toISOString())}`).expect(400);

    // Project isolation: outsiders get 404; reviewers (members) may read.
    await outsider.client.get(base + '/activity?limit=2').expect(404);
    const reviewerView = (await reviewer.client.get(base + '/activity?limit=1').expect(200)).body;
    expect(reviewerView.events).toHaveLength(1);
    expect(reviewerView.events[0].projectId).toBe(item.id);
  }, 20000);

  it('declares the Activity 3 history indexes supporting deterministic project-scoped ordering', async () => {
    await ActivityLog.init();
    await VerificationResult.init();
    const activityIndexes = await ActivityLog.listIndexes();
    const actionIndex = activityIndexes.find(({ name }) => name === 'project_action_createdAt_id_history');
    expect(actionIndex).toBeDefined();
    expect(actionIndex.key).toEqual({ project: 1, action: 1, createdAt: -1, _id: -1 });
    const verificationIndexes = await VerificationResult.listIndexes();
    const partialIndex = verificationIndexes.find(({ name }) => name === 'project_contract_createdAt_id_history');
    expect(partialIndex).toBeDefined();
    expect(partialIndex.key).toEqual({ project: 1, createdAt: -1, _id: -1 });
    expect(partialIndex.partialFilterExpression).toEqual({ contract: { $exists: true } });
  }, 15000);

  it('paginates timestamp ties inside exact inclusive bounds without including foreign events', async () => {
    const owner = await account('history-ties');
    const target = await project(owner, 'Timestamp ties');
    const other = await project(owner, 'Other activity');
    const base = `/api/projects/${target.id}/activity`;
    const at = new Date('2026-01-23T10:00:00Z');
    const ids = Array.from({ length: 6 }, (_, index) => new mongoose.Types.ObjectId(String(index + 1).padStart(24, '0')));
    await ActivityLog.insertMany([
      [ids[0], target.id, at], [ids[2], target.id, at], [ids[1], target.id, at],
      [ids[3], target.id, new Date(+at - 1)], [ids[4], target.id, new Date(+at + 1)], [ids[5], other.id, at],
    ].map(([_id, project, createdAt]) => ({
      _id, project, actor: owner.id, createdAt, action: 'repository.registered', summary: 'Repository registered',
    })));

    const bound = at.toISOString();
    const query = { type: 'repository.registered', from: bound, to: bound, limit: 1 };
    for (const [offset, id] of ids.slice(0, 3).reverse().entries()) {
      const { body } = await owner.client.get(base).query({ ...query, offset }).expect(200);
      expect(body).toMatchObject({ total: 3, offset, limit: 1 });
      expect(body.events).toMatchObject([{ id: id.toString(), projectId: target.id, timestamp: bound }]);
    }
    await owner.client.get(base).query({ ...query, offset: 3 }).expect(200, { events: [], total: 3, limit: 1, offset: 3 });
    await owner.client.get(base).query({ ...query, type: 'review.recorded' }).expect(200, { events: [], total: 0, limit: 1, offset: 0 });
  }, 15000);
});
