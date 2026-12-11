import { buildGraph } from '../engines/indexing/graph.js';
import { samples } from '../engines/indexing/sources.js';
import { ApiError } from '../middleware/errors.js';
import { recordActivity } from '../services/activity.js';
import * as context from '../services/context.js';
import * as repositories from '../services/repositories.js';

export async function repositoryList(_req, res) {
  const list = await repositories.repositoriesFor(res.locals.project.id);
  res.json({ repositories: list.map(repositories.viewRepository), samples });
}

export async function register(_req, res) {
  const { project, user, body } = res.locals;
  const repository = await repositories.registerRepository(project.id, body);
  await recordActivity(project.id, user.id, 'repository.registered', repository.id);
  res.status(201).json({ repository: repositories.viewRepository(repository) });
}

export async function edit(_req, res) {
  const { project, params, body } = res.locals;
  const repository = await repositories.editRepository(project.id, params.repositoryId, body);
  res.json({ repository: repositories.viewRepository(repository) });
}

export async function remove(_req, res) {
  const { project, params } = res.locals;
  await repositories.deleteRepository(project.id, params.repositoryId);
  res.status(204).end();
}

export async function index(_req, res) {
  const { project, params, user } = res.locals;
  const repository = await repositories.indexRepository(project.id, params.repositoryId, user.id);
  res.json({ repository: repositories.viewRepository(repository) });
}

export async function dependencies(_req, res) {
  const result = await repositories.graphRepositories(res.locals.project.id).limit(31);
  if (result.length > 30) {
    throw new ApiError(422, 'GRAPH_LIMIT', 'The graph supports up to 30 repositories per project. Remove unused registrations first.');
  }
  res.json({ graph: buildGraph(result) });
}

export async function manualDependencies(_req, res) {
  const { project, params, body } = res.locals;
  const repository = await repositories.editRepository(project.id, params.repositoryId, { manualServices: [...new Set(body.services)] });
  res.json({ repository: repositories.viewRepository(repository) });
}

export async function createRun(_req, res) {
  const { project, user, body } = res.locals;
  const run = await context.runContext(project.id, user.id, body);
  await recordActivity(project.id, user.id, 'context.completed', run.id, { baselineTokens: run.baselineTokens, optimizedTokens: run.optimizedTokens });
  res.status(201).json({ run: context.viewRun(run) });
}

export async function runHistory(_req, res) {
  const list = await context.listRuns(res.locals.project.id);
  res.json({ runs: list.map(context.viewRun) });
}

export async function runDetails(_req, res) {
  const { project, params } = res.locals;
  const run = await context.findRun(project.id, params.runId);
  res.json({ run: context.viewRun(run) });
}
