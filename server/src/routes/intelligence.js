import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as controller from '../controllers/intelligence.js';
import { ApiError } from '../middleware/errors.js';
import { validate } from '../middleware/inputs.js';
import { authorizeProject } from '../middleware/project.js';
import { projectParams } from '../validation/schemas.js';
import { contextInput, dependenciesInput, emptyInput, repositoryInput, repositoryParams, repositoryUpdate, runParams } from '../validation/intelligence.js';

function accountLimit(limit, windowMs) {
  return rateLimit({
    limit, windowMs, keyGenerator: (_req, res) => res.locals.user.id,
    standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMIT', 'Too many requests. Wait and try again.')),
  });
}

export function intelligenceRoutes() {
  const router = Router({ mergeParams: true });
  const params = validate(projectParams, 'params');
  const repoParams = validate(repositoryParams, 'params');
  const member = authorizeProject();
  const write = authorizeProject('owner', 'developer');
  const indexingLimit = accountLimit(10, 60 * 1000);
  const contextLimit = accountLimit(15, 60 * 1000);

  router.get('/repositories', params, member, controller.repositoryList);
  router.post('/repositories', params, write, validate(repositoryInput), controller.register);
  router.patch('/repositories/:repositoryId', repoParams, write, validate(repositoryUpdate), controller.edit);
  router.delete('/repositories/:repositoryId', repoParams, write, validate(emptyInput), controller.remove);
  router.post('/repositories/:repositoryId/index', repoParams, write, indexingLimit, validate(emptyInput), controller.index);
  router.put('/repositories/:repositoryId/dependencies', repoParams, write, validate(dependenciesInput), controller.manualDependencies);
  router.get('/dependencies', params, member, controller.dependencies);
  router.get('/context-runs', params, member, controller.runHistory);
  router.get('/context-runs/:runId', validate(runParams, 'params'), member, controller.runDetails);
  router.post('/context-runs', params, write, contextLimit, validate(contextInput), controller.createRun);
  return router;
}
