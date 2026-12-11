import mongoose from 'mongoose';
import { ContextRun, Repository, VerificationResult } from '../models/project-resources.js';
import { evaluateReadiness } from '../engines/verification/readiness.js';
import { estimateInputCost, rankActions, repositoryAction, tokenReduction, verificationActions } from '../engines/workspace/analytics.js';
import { limits } from '../engines/indexing/filter.js';
import { benchmarkCoverage } from './benchmark-coverage.js';
import { recentActivity } from './activity.js';

const withTotals = {
  runs: { $sum: 1 },
  baseline: { $sum: '$baselineTokens' },
  optimized: { $sum: '$optimizedTokens' },
};
const savings = (row) => ({ ...row, reductionPercent: tokenReduction(row.baseline, row.optimized) });

function dateRange(days, end = new Date()) {
  const start = new Date(end);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { days, start, end };
}

async function contextMetrics(scope) {
  const [result] = await ContextRun.aggregate([
    { $match: { ...scope, prompt: { $exists: true } } },
    { $project: { createdAt: 1, baselineTokens: 1, optimizedTokens: 1, latencyMs: 1, selections: 1 } },
    { $facet: {
      totals: [{ $group: { _id: null, ...withTotals, averageLatency: { $avg: '$latencyMs' } } }],
      trend: [
        { $group: { _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: 'UTC' } }, ...withTotals,
          averageLatency: { $avg: '$latencyMs' } } },
        { $sort: { _id: 1 } },
      ],
      median: [
        { $match: { latencyMs: { $type: 'number', $gte: 0 } } },
        { $setWindowFields: {
          sortBy: { latencyMs: 1 },
          output: { position: { $documentNumber: {} }, count: { $count: {}, window: { documents: ['unbounded', 'unbounded'] } } },
        } },
        { $match: { $expr: { $in: ['$position', [
          { $floor: { $divide: [{ $add: ['$count', 1] }, 2] } },
          { $ceil: { $divide: [{ $add: ['$count', 1] }, 2] } },
        ]] } } },
        { $group: { _id: null, value: { $avg: '$latencyMs' } } },
      ],
      repositories: [
        { $match: { $expr: { $eq: [{ $size: { $ifNull: ['$selections', []] } }, 1] } } },
        { $group: { _id: { $arrayElemAt: ['$selections.repository', 0] }, name: { $first: { $arrayElemAt: ['$selections.name', 0] } }, ...withTotals } },
        { $sort: { baseline: -1, _id: 1 } },
        { $limit: 20 },
      ],
      multi: [
        { $match: { $expr: { $ne: [{ $size: { $ifNull: ['$selections', []] } }, 1] } } },
        { $group: { _id: null, ...withTotals } },
      ],
    } },
  ]).option({ maxTimeMS: 8000 });
  const totals = result?.totals[0];
  return {
    ...savings({
      runs: totals?.runs ?? 0, baseline: totals?.baseline ?? 0, optimized: totals?.optimized ?? 0,
      averageLatency: totals?.averageLatency ?? null, medianLatency: result?.median[0]?.value ?? null,
    }),
    trend: (result?.trend ?? []).map(({ _id: day, ...row }) => savings({ day, ...row })),
    repositories: (result?.repositories ?? []).map(({ _id: id, ...row }) => savings({ id, ...row })),
    unattributed: result?.multi[0] ? savings({
      runs: result.multi[0].runs, baseline: result.multi[0].baseline, optimized: result.multi[0].optimized,
    }) : null,
  };
}

async function inventory(project) {
  const scope = { project, deletedAt: null };
  const [counts, failures] = await Promise.all([
    Repository.aggregate([
      { $match: scope },
      { $group: {
        _id: null, registered: { $sum: 1 },
        indexed: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$revision', null] }, null] }, 1, 0] } },
        files: { $sum: '$fileCount' }, chunks: { $sum: '$chunkCount' },
      } },
    ]),
    Repository.find({ ...scope, $or: [{ status: 'failed' }, {
      status: 'indexing', startedAt: { $lt: new Date(Date.now() - limits.timeoutMs - 15000) },
    }] }).select('name indexError updatedAt').sort({ updatedAt: -1, _id: -1 }).limit(20),
  ]);
  const value = counts[0] ?? {};
  return {
    metrics: { registered: value.registered ?? 0, indexed: value.indexed ?? 0, files: value.files ?? 0, chunks: value.chunks ?? 0 },
    failures: failures.map(repositoryAction),
  };
}

async function verificationMetrics(scope, now) {
  const metrics = {
    total: 0, ready: 0, blocked: 0, needs_review: 0, breaking: 0, compatible: 0, uncertain: 0, informational: 0,
    missingEvidence: 0, staleEvidence: 0,
  };
  let actions = [];
  const cursor = VerificationResult.aggregate([
    { $match: { ...scope, contract: { $type: 'objectId' } } },
    { $project: {
      contractName: 1, createdAt: 1, summary: 1, requiredSuites: 1, changeDigest: 1, ruleSet: 1, 'original.id': 1,
      'updated.contentHash': 1, 'updated.revision': 1, 'impact.incomplete': 1,
      'evidence.id': 1, 'evidence.verificationId': 1, 'evidence.suite': 1, 'evidence.changeDigest': 1, 'evidence.contractHash': 1,
      'evidence.sourceRevision': 1, 'evidence.executedAt': 1, 'evidence.createdAt': 1, 'evidence.cases.id': 1, 'evidence.cases.outcome': 1,
    } },
  ]).option({ maxTimeMS: 8000 }).cursor({ batchSize: 25 });

  for await (const entry of cursor) {
    const run = { ...entry, id: entry._id.toString(), summary: entry.summary ?? {} };
    const readiness = evaluateReadiness(run, run.evidence ?? [], now);
    metrics.total += 1;
    metrics[readiness.status] += 1;
    for (const kind of ['breaking', 'compatible', 'uncertain', 'informational']) metrics[kind] += run.summary[kind] ?? 0;
    if (readiness.checks.some(({ status }) => status === 'missing')) metrics.missingEvidence += 1;
    if (readiness.checks.some(({ status }) => status === 'stale')) metrics.staleEvidence += 1;
    actions = rankActions([...actions, ...verificationActions(run, readiness)]);
  }
  return { metrics, actions };
}

export async function dashboard(project, days) {
  const range = dateRange(days);
  const id = new mongoose.Types.ObjectId(project.id);
  const scope = { project: id, createdAt: { $gte: range.start, $lte: range.end } };
  const [repositories, context, verifications, activity, coverage] = await Promise.all([
    inventory(id), contextMetrics(scope), verificationMetrics(scope, +range.end), recentActivity(id, range.start),
    project.demo ? benchmarkCoverage() : null,
  ]);
  return {
    range, repositories: repositories.metrics, context, verifications: verifications.metrics, benchmarkCoverage: coverage,
    cost: estimateInputCost(context.baseline, context.optimized, project.inputPriceUsdPerMillion),
    actions: rankActions([...repositories.failures, ...verifications.actions]), activity: activity.slice(0, 8),
  };
}

export async function actionCenter(project, days) {
  const range = dateRange(days);
  const id = new mongoose.Types.ObjectId(project.id);
  const [repositories, verifications] = await Promise.all([
    inventory(id), verificationMetrics({ project: id, createdAt: { $gte: range.start, $lte: range.end } }, +range.end),
  ]);
  return { range, actions: rankActions([...repositories.failures, ...verifications.actions]) };
}
