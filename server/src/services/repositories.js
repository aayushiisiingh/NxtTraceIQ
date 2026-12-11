import { randomUUID } from 'node:crypto';
import { recordActivity } from './activity.js';
import { ApiError } from '../middleware/errors.js';
import { Repository } from '../models/project-resources.js';
import { buildIndex } from '../engines/indexing/index.js';
import { limits } from '../engines/indexing/filter.js';
import { readGitHub, readSample, samples } from '../engines/indexing/sources.js';

function scope(project) {
  return { project, deletedAt: null };
}

function missing() {
  return new ApiError(404, 'REPOSITORY_NOT_FOUND', 'Repository not found in this project.');
}

function indexingConflict() {
  return new ApiError(409, 'INDEX_IN_PROGRESS', 'This repository is indexing. Wait for it to finish and try again.');
}

export function viewRepository(repo) {
  const status = repo.status === 'indexing' && repo.startedAt < new Date(Date.now() - limits.timeoutMs - 15000)
    ? 'failed' : repo.status;
  return {
    id: repo.id, name: repo.name, source: repo.source, sourceType: repo.sourceType,
    revision: repo.revision, indexedAt: repo.indexedAt, status,
    fileCount: repo.fileCount, chunkCount: repo.chunkCount, manualServices: repo.manualServices,
    indexError: status !== repo.status ? 'The previous indexing attempt expired. Retry indexing.' : repo.indexError,
  };
}

export function repositoriesFor(project) {
  return Repository.find(scope(project)).sort({ name: 1, _id: 1 });
}

export async function snapshotsFor(project, ids) {
  const repos = await Repository.find({ ...scope(project), _id: { $in: ids } }).select('+snapshot');
  if (repos.length !== ids.length) throw missing();
  if (repos.some((repo) => !repo.revision || !repo.snapshot)) {
    throw new ApiError(422, 'INDEX_REQUIRED', 'Index every selected repository before retrieving context.');
  }
  return repos;
}

export function graphRepositories(project) {
  return Repository.find(scope(project)).sort({ name: 1, _id: 1 }).select('+snapshot')
    .select('-snapshot.chunks.content -snapshot.chunks.symbols -snapshot.chunks.exports -snapshot.fileImports');
}

export async function registerRepository(project, input) {
  const { source, sourceType } = input;
  const name = sourceType === 'sample' ? samples.find(({ key }) => key === source).name : (input.name ?? source.split('/').at(-1));
  await Repository.init();
  try {
    return await Repository.findOneAndUpdate(
      { project, source, deletedAt: { $ne: null } },
      {
        $setOnInsert: { project, source },
        $set: { name, sourceType, deletedAt: null, status: 'registered', fileCount: 0, chunkCount: 0, manualServices: [] },
        $unset: { snapshot: '', revision: '', indexedAt: '', indexError: '', startedAt: '', attempt: '' },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: false },
    );
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, 'REPOSITORY_EXISTS', 'This source is already registered in the project.');
    throw error;
  }
}

export async function editRepository(project, id, updates) {
  const repo = await Repository.findOneAndUpdate(
    { ...scope(project), _id: id },
    { $set: updates },
    { returnDocument: 'after' },
  );
  if (!repo) throw missing();
  return repo;
}

export async function deleteRepository(project, id) {
  const repo = await Repository.findOneAndUpdate(
    { ...scope(project), _id: id },
    { $set: { deletedAt: new Date() }, $unset: { snapshot: '', attempt: '' } },
  );
  if (!repo) throw missing();
}

let activeIndexing = 0;

export async function indexRepository(project, id, actor) {
  if (activeIndexing >= 2) {
    throw new ApiError(429, 'INDEX_BUSY', 'The indexing service is busy. Try again shortly.');
  }
  activeIndexing += 1;
  try {
    return await performIndex(project, id, actor);
  } finally {
    activeIndexing -= 1;
  }
}

async function performIndex(project, id, actor) {
  const key = { ...scope(project), _id: id };
  const attempt = randomUUID();
  const startedAt = new Date();
  const repo = await Repository.findOneAndUpdate(
    { ...key, $or: [{ status: { $ne: 'indexing' } }, { startedAt: { $lt: new Date(+startedAt - limits.timeoutMs - 15000) } }] },
    { $set: { status: 'indexing', attempt, startedAt }, $unset: { indexError: '' } },
    { returnDocument: 'after' },
  );
  if (!repo) {
    if (!await Repository.exists(key)) throw missing();
    throw indexingConflict();
  }

  await recordActivity(project, actor, 'index.started', id);
  const signal = AbortSignal.timeout(limits.timeoutMs);
  try {
    const source = repo.sourceType === 'sample' ? await readSample(repo.source, signal) : await readGitHub(repo.source, { signal });
    const remaining = limits.timeoutMs - (Date.now() - +startedAt);
    const snapshot = buildIndex(source, signal, remaining);
    const updated = await Repository.findOneAndUpdate(
      { ...key, attempt },
      {
        $set: { snapshot, revision: snapshot.revision, status: 'indexed', indexedAt: new Date(), fileCount: snapshot.files, chunkCount: snapshot.chunks.length },
        $unset: { attempt: '', startedAt: '' },
      },
      { returnDocument: 'after' },
    );
    if (!updated) throw missing();
    await recordActivity(project, actor, 'index.completed', id, { files: snapshot.files, chunks: snapshot.chunks.length });
    return updated;
  } catch (error) {
    const problem = signal.aborted || error.name === 'TimeoutError'
      ? new ApiError(504, 'INDEX_TIMEOUT', 'Indexing timed out. Try a smaller repository.')
      : error instanceof ApiError ? error : new ApiError(500, 'INDEX_FAILED', 'Indexing failed. Try again or choose another source.');
    const failure = await Repository.updateOne(
      { ...key, attempt },
      { $set: { status: 'failed', indexError: problem.message }, $unset: { attempt: '', startedAt: '' } },
    );
    if (failure.modifiedCount) await recordActivity(project, actor, 'index.failed', id);
    throw problem;
  }
}
