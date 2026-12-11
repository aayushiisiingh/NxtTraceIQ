import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as controller from '../controllers/verification.js';
import { ApiError } from '../middleware/errors.js';
import { validate } from '../middleware/inputs.js';
import { authorizeProject } from '../middleware/project.js';
import { projectParams } from '../validation/schemas.js';
import {
  contractInput, contractParams, editContractInput, evidenceInput, verificationInput,
  verificationParams, versionInput, versionParams,
} from '../validation/verification.js';

export function verificationRoutes() {
  const router = Router({ mergeParams: true });
  const params = validate(projectParams, 'params');
  const contract = validate(contractParams, 'params');
  const version = validate(versionParams, 'params');
  const run = validate(verificationParams, 'params');
  const member = authorizeProject();
  const write = authorizeProject('owner', 'developer');
  const limit = rateLimit({
    limit: 20, windowMs: 60000, keyGenerator: (_req, res) => res.locals.user.id,
    standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMIT', 'Too many verification requests. Wait a minute and retry.')),
  });

  router.get('/contracts', params, member, controller.contracts);
  router.post('/contracts', params, write, validate(contractInput), controller.registerContract);
  router.get('/contracts/:contractId', contract, member, controller.contract);
  router.patch('/contracts/:contractId', contract, write, validate(editContractInput), controller.editContract);
  router.get('/contracts/:contractId/versions', contract, member, controller.versions);
  router.post('/contracts/:contractId/versions', contract, write, limit, validate(versionInput), controller.registerVersion);
  router.get('/contracts/:contractId/versions/:versionId', version, member, controller.version);
  router.get('/verifications', params, member, controller.history);
  router.post('/verifications', params, write, limit, validate(verificationInput), controller.create);
  router.get('/verifications/:verificationId', run, member, controller.detail);
  router.get('/verifications/:verificationId/impact', run, member, controller.impact);
  router.get('/verifications/:verificationId/readiness', run, member, controller.readiness);
  router.get('/verifications/:verificationId/evidence', run, member, controller.evidence);
  router.post('/verifications/:verificationId/evidence', run, write, limit, validate(evidenceInput), controller.submitEvidence);
  return router;
}
