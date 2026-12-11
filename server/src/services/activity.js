import mongoose from 'mongoose';
import { ActivityLog } from '../models/project-resources.js';
import { User } from '../models/user.js';

export const activityLimit = 50;
export const activityTypes = [
  'project.created', 'demo.initialized', 'member.updated', 'member.removed',
  'repository.registered', 'index.started', 'index.completed', 'index.failed',
  'context.completed', 'contract.uploaded', 'verification.completed',
  'evidence.submitted', 'readiness.changed', 'review.recorded',
];
const events = {
  'project.created': ['project', 'Project created'],
  'demo.initialized': ['project', 'Sample workspace initialized'],
  'member.updated': ['project', 'Project member access updated'],
  'member.removed': ['project', 'Project member access removed'],
  'repository.registered': ['repository', 'Repository registered'],
  'index.started': ['repository', 'Repository indexing started'],
  'index.completed': ['repository', 'Repository indexing completed'],
  'index.failed': ['repository', 'Repository indexing failed'],
  'context.completed': ['context', 'Optimized context generated'],
  'contract.uploaded': ['contract', 'API contract version uploaded'],
  'verification.completed': ['verification', 'API compatibility verification completed'],
  'evidence.submitted': ['verification', 'Regression evidence submitted'],
  'readiness.changed': ['verification', 'Technical readiness changed'],
  'review.recorded': ['verification', 'Human review decision recorded'],
};
const states = new Set(['ready', 'blocked', 'needs_review', 'approved', 'changes_requested', 'acknowledged', 'uploaded-report', 'demo-fixture']);
const counters = ['files', 'chunks', 'optimizedTokens', 'baselineTokens', 'breaking', 'compatible', 'uncertain'];

function eventMetadata(source) {
  const value = {};
  for (const key of counters) {
    if (Number.isSafeInteger(source[key]) && source[key] >= 0) value[key] = source[key];
  }
  for (const key of ['status', 'previousStatus', 'decision', 'provenance']) {
    if (states.has(source[key])) value[key] = source[key];
  }
  return value;
}

export async function recordActivity(project, actor, action, resourceId, metadata = {}) {
  const [resourceType, summary] = events[action];
  const _id = new mongoose.Types.ObjectId();
  const entry = { _id, project, actor, action, resourceId: resourceId ?? project, resourceType, summary, metadata: eventMetadata(metadata) };
  // Standalone MongoDB cannot atomically commit a separate event alongside every resource.
  // Keep the completed resource write successful and retry the event with the same ID.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await ActivityLog.create(entry);
      return;
    } catch (error) {
      if (error.code === 11000) return;
    }
  }
  console.error(`Failed to persist activity event ${action}.`);
}

async function hydrateActivity(records) {
  const actors = await User.find({ _id: { $in: records.flatMap((record) => record.actor ? [record.actor] : []) } })
    .select('name').lean();
  const names = new Map(actors.map((actor) => [actor._id.toString(), actor.name]));
  return records.map((record) => ({
    id: record._id.toString(), projectId: record.project.toString(), actorId: record.actor?.toString(),
    actor: names.get(record.actor?.toString()), type: record.action, resourceType: record.resourceType,
    resourceId: record.resourceId?.toString(), summary: record.summary, timestamp: record.createdAt, metadata: record.metadata,
  }));
}

export async function recentActivity(project, since) {
  const query = { project, summary: { $exists: true }, ...(since && { createdAt: { $gte: since } }) };
  const records = await ActivityLog.find(query).sort({ createdAt: -1, _id: -1 }).limit(activityLimit).lean();
  return hydrateActivity(records);
}

export const activityMaxPageSize = 100;
// Code0 Activity 3: hard cap on pagination depth. Offset pagination scans
// skipped index entries, so unbounded offsets are a cheap way to force
// large scans. 10,000 rows deep (100 pages of 100) is far beyond the
// 50-event UI window; deeper history should use narrower filters.
export const activityMaxOffset = 10000;

/**
 * Filtered, paginated project activity history (Code0 Activity 2).
 * Deterministic newest-first order: createdAt descending, then _id
 * descending — the same order used by recentActivity, so first-page
 * results with default parameters remain byte-compatible. The
 * `summary: { $exists: true }` guard is retained so partial/legacy
 * records without a summary are never surfaced.
 */
export async function activityHistory(project, { type, from, to, limit = activityLimit, offset = 0 } = {}) {
  const query = { project, summary: { $exists: true } };
  if (type) query.action = type;
  const createdAt = {};
  if (from) createdAt.$gte = from;
  if (to) createdAt.$lte = to;
  if (Object.keys(createdAt).length) query.createdAt = createdAt;
  const pageSize = Math.min(Math.max(1, Math.trunc(limit) || activityLimit), activityMaxPageSize);
  const skip = Math.min(Math.max(0, Math.trunc(offset) || 0), activityMaxOffset);
  const [total, records] = await Promise.all([
    ActivityLog.countDocuments(query),
    ActivityLog.find(query).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(pageSize).lean(),
  ]);
  return { events: await hydrateActivity(records), total, limit: pageSize, offset: skip };
}
