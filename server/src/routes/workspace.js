import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { activity, activityStream } from '../controllers/activity.js';
import { activityTypes } from '../services/activity.js';
import { ApiError } from '../middleware/errors.js';
import { validate } from '../middleware/inputs.js';
import { authorizeProject } from '../middleware/project.js';
import { Project } from '../models/project.js';
import { actionCenter, dashboard } from '../services/dashboard.js';
import { initializeDemo, submitDemoEvidence } from '../services/demo.js';
import { recordReview, reviewDetails } from '../services/review.js';
import { verificationView } from '../services/verification.js';
import { projectParams } from '../validation/schemas.js';
import { verificationParams } from '../validation/verification.js';

const range = z.strictObject({ days: z.enum(['7', '30', '90']).default('30').transform(Number) });
const price = z.strictObject({ inputPriceUsdPerMillion: z.number().min(0).max(100000).nullable() });
const review = z.strictObject({
  basis: z.string().regex(/^[a-f0-9]{64}$/),
  decision: z.enum(['changes_requested', 'acknowledged', 'approved']),
  comment: z.string().trim().min(1).max(1500),
});
const sampleEvidence = z.strictObject({ suite: z.string().trim().min(1).max(80) });
// Code0 Activity 2: optional filters + bounded pagination for GET /activity.
// `type` is restricted to the known event actions; unknown values are a 400.
// `from`/`to` are ISO timestamps (inclusive bounds); `limit` is capped at 100
// and `offset` is a non-negative skip — both validated here and re-clamped in
// the service as defense in depth.
const activityQuery = z.strictObject({
  type: z.enum(activityTypes).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).max(10000).optional(),
}).refine((value) => !value.from || !value.to || new Date(value.from) <= new Date(value.to), {
  message: 'from must be on or before to.',
});

export function demoInitialization() {
  const limit = rateLimit({
    limit: 5, windowMs: 60000, keyGenerator: (_req, res) => res.locals.user.id, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMIT', 'Too many setup attempts. Wait and try again.')),
  });
  const initialize = async (_req, res) => res.json(await initializeDemo(res.locals.user.id));
  return [limit, validate(z.strictObject({})), initialize];
}

export function workspaceRoutes(secret, streamOptions) {
  const router = Router({ mergeParams: true });
  const params = validate(projectParams, 'params');
  const run = validate(verificationParams, 'params');
  const member = authorizeProject();
  const reviewer = authorizeProject('owner', 'reviewer');
  const developer = authorizeProject('owner', 'developer');
  const owner = authorizeProject('owner');

  router.get('/dashboard', params, member, validate(range, 'query'), async (_req, res) => {
    res.json({ dashboard: await dashboard(res.locals.project, res.locals.query.days) });
  });
  router.get('/actions', params, member, validate(range, 'query'), async (_req, res) => {
    res.json(await actionCenter(res.locals.project, res.locals.query.days));
  });
  router.patch('/dashboard/settings', params, owner, validate(price), async (_req, res) => {
    const { project, user, body } = res.locals;
    const configured = body.inputPriceUsdPerMillion;
    const update = configured === null ? { $unset: { inputPriceUsdPerMillion: '' } } : { $set: { inputPriceUsdPerMillion: configured } };
    const result = await Project.updateOne({ _id: project.id, owner: user.id, deletedAt: null }, update);
    if (!result.matchedCount) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
    res.json({ inputPriceUsdPerMillion: configured });
  });
  router.get('/activity', params, member, validate(activityQuery, 'query'), activity);
  router.get('/activity/stream', params, member, activityStream(secret, streamOptions));
  router.get('/verifications/:verificationId/reviews', run, member, async (_req, res) => {
    const { project, params } = res.locals;
    res.json({ review: await reviewDetails(project.id, params.verificationId) });
  });
  router.post('/verifications/:verificationId/reviews', run, reviewer, validate(review), async (_req, res) => {
    const { project, params, user, body } = res.locals;
    res.status(201).json({ review: await recordReview(project.id, params.verificationId, user.id, body) });
  });
  router.post('/verifications/:verificationId/demo-evidence', run, developer, validate(sampleEvidence), async (_req, res) => {
    const { project, params, user, body } = res.locals;
    const verification = await submitDemoEvidence(project, params.verificationId, user.id, body.suite);
    res.status(201).json({ verification: verificationView(verification) });
  });
  return router;
}
