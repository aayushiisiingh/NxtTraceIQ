import { ContextRun } from '../models/project-resources.js';
import { ApiError } from '../middleware/errors.js';
import { retrieveContext } from '../engines/retrieval/index.js';
import { snapshotsFor } from './repositories.js';

export function viewRun(run) {
  return {
    id: run.id, prompt: run.prompt, selections: run.selections, tokenBudget: run.tokenBudget,
    resultLimit: run.resultLimit, baselineTokens: run.baselineTokens, optimizedTokens: run.optimizedTokens,
    latencyMs: run.latencyMs, createdAt: run.createdAt, ...run.result,
  };
}

export async function runContext(project, author, input) {
  const repos = await snapshotsFor(project, input.repositoryIds);
  const result = retrieveContext(repos, input);
  delete result.keyword;
  return ContextRun.create({
    project, author, prompt: input.prompt, tokenBudget: input.tokenBudget, resultLimit: input.resultLimit,
    selections: repos.map((repo) => ({ repository: repo.id, name: repo.name, revision: repo.revision })),
    baselineTokens: result.baselineTokens, optimizedTokens: result.optimizedTokens, latencyMs: result.latencyMs,
    result,
  });
}

export function listRuns(project) {
  return ContextRun.find({ project, prompt: { $exists: true } }).sort({ createdAt: -1, _id: -1 }).limit(20);
}

export async function findRun(project, id) {
  const run = await ContextRun.findOne({ project, _id: id, prompt: { $exists: true } }).select('+result');
  if (!run) throw new ApiError(404, 'RUN_NOT_FOUND', 'Context run not found in this project.');
  return run;
}
