import { randomUUID } from 'node:crypto';
import { ApiError } from '../middleware/errors.js';
import { Repository, VerificationResult } from '../models/project-resources.js';
import { User } from '../models/user.js';
import { hash } from '../engines/indexing/filter.js';
import { compatibilityRuleset } from '../engines/verification/rules.js';
import { bindingStatus } from '../engines/verification/readiness.js';
import { recordActivity } from './activity.js';

export function reviewBasis(run, indexedRevision, now = Date.now()) {
  return hash(JSON.stringify([
    compatibilityRuleset, run.id, run.changeDigest, run.updated.revision ?? null, indexedRevision ?? null,
    (run.evidence ?? []).map((report) => [report.id, bindingStatus(run, report, now)]),
  ]));
}

async function reviewData(project, id) {
  const run = await VerificationResult.findOne({ project, _id: id, contract: { $type: 'objectId' } })
    .select('repository updated changeDigest +evidence +reviews');
  if (!run) throw new ApiError(404, 'VERIFICATION_RESOURCE_NOT_FOUND', 'Verification was not found in this project.');
  const repository = run.repository
    ? await Repository.findOne({ project, _id: run.repository, deletedAt: null }).select('revision')
    : null;
  return { run, basis: reviewBasis(run, repository?.revision), indexedRevision: repository?.revision };
}

export async function reviewDetails(project, id) {
  const { run, basis, indexedRevision } = await reviewData(project, id);
  const entries = [...(run.reviews ?? [])].reverse();
  const users = await User.find({ _id: { $in: entries.map(({ reviewerId }) => reviewerId) } }).select('name').lean();
  const names = new Map(users.map((user) => [user._id.toString(), user.name]));
  const history = entries.map((review) => ({ ...review, reviewer: names.get(review.reviewerId), stale: review.basis !== basis }));
  const current = history.find(({ stale }) => !stale);
  return { basis, indexedRevision, status: current?.decision ?? 'pending', history };
}

export async function recordReview(project, id, reviewerId, input) {
  const { run, basis, indexedRevision } = await reviewData(project, id);
  if (basis !== input.basis) {
    throw new ApiError(409, 'REVIEW_STALE', 'The evidence or indexed revision changed. Refresh the report before recording a review.');
  }
  const review = {
    id: randomUUID(), reviewerId, decision: input.decision, comment: input.comment,
    basis, revision: run.updated.revision, indexedRevision, changeDigest: run.changeDigest, timestamp: new Date(),
  };
  const updated = await VerificationResult.updateOne({
    project, _id: id,
    $expr: { $and: [
      { $eq: [{ $size: { $ifNull: ['$evidence', []] } }, run.evidence?.length ?? 0] },
      { $lt: [{ $size: { $ifNull: ['$reviews', []] } }, 40] },
    ] },
  }, { $push: { reviews: review } });
  if (!updated.modifiedCount) throw new ApiError(409, 'REVIEW_CONFLICT', 'The report changed or reached its review limit. Refresh the report.');
  await recordActivity(project, reviewerId, 'review.recorded', id, { decision: input.decision });
  return reviewDetails(project, id);
}
