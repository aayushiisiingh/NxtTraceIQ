import { readFile } from 'node:fs/promises';
import { buildIndex } from '../server/src/engines/indexing/index.js';
import { readSample, samples } from '../server/src/engines/indexing/sources.js';

export const rankLimit = 5;
export const fileKey = ({ repositoryId, path }) => `${repositoryId}:${path}`;

export async function loadRetrievalFixtures() {
  const tasks = JSON.parse(await readFile(new URL('./tasks.json', import.meta.url), 'utf8'));
  const repositories = [];
  for (const sample of samples) {
    const source = await readSample(sample.key);
    repositories.push({ id: sample.key, name: sample.name, revision: source.revision, snapshot: buildIndex(source) });
  }
  const eligible = [...new Set(repositories.flatMap((repo) => repo.snapshot.chunks.map(({ path }) => `${repo.id}:${path}`)))];
  for (const task of tasks) {
    if (!task.relevant.every((path) => eligible.includes(path))) throw new Error(`Invalid label: ${task.id}`);
  }
  return { tasks, repositories, eligible };
}

export function fileCoverage(chunks, relevant) {
  const ranked = [...new Set(chunks.map(fileKey))].slice(0, rankLimit);
  const correct = ranked.filter((path) => relevant.includes(path)).length;
  return { precision: correct / rankLimit, recall: correct / relevant.length, matchedFiles: correct, labeledFiles: relevant.length };
}
