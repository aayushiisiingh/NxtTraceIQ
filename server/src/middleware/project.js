import { findProject, projectRole } from '../services/projects.js';
import { ApiError } from './errors.js';

export function authorizeProject(...roles) {
  return async (_req, res, next) => {
    const { params, user } = res.locals;
    const project = await findProject(params.projectId, user.id);
    if (roles.length && !roles.includes(projectRole(project, user.id))) {
      throw new ApiError(403, 'FORBIDDEN', 'Your project role does not permit this action.');
    }
    res.locals.project = project;
    next();
  };
}
