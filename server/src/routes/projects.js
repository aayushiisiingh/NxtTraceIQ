import { Router } from 'express';
import { demoInitialization, workspaceRoutes } from './workspace.js';
import { verificationRoutes } from './verification.js';
import { intelligenceRoutes } from './intelligence.js';
import * as controller from '../controllers/projects.js';
import { validate } from '../middleware/inputs.js';
import { authorizeProject } from '../middleware/project.js';
import { memberInput, memberParams, projectInput, projectParams, projectUpdate } from '../validation/schemas.js';

export function projectRoutes(requireUser, jwtSecret, activityOptions) {
  const router = Router();
  const params = validate(projectParams, 'params');
  const owner = authorizeProject('owner');

  router.use(requireUser);
  router.post('/demo', ...demoInitialization());
  router.use('/:projectId', intelligenceRoutes(), verificationRoutes(), workspaceRoutes(jwtSecret, activityOptions));
  router.get('/', controller.list);
  router.post('/', validate(projectInput), controller.create);
  router.get('/:projectId', params, authorizeProject(), controller.read);
  router.patch('/:projectId', params, authorizeProject('owner', 'developer'), validate(projectUpdate), controller.update);
  router.delete('/:projectId', params, owner, controller.remove);
  router.put('/:projectId/members', params, owner, validate(memberInput), controller.saveMember);
  router.delete('/:projectId/members/:userId', validate(memberParams, 'params'), owner, controller.deleteMember);
  return router;
}
