import { lstat, open, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiError } from '../../middleware/errors.js';
import { allowedDirectory, eligiblePath, hash, limits, safeSource } from './filter.js';

const root = fileURLToPath(new URL('../../../../demo-data/', import.meta.url));
const sha = /^[0-9a-f]{40}$/;
const githubOrigin = 'https://api.github.com';

export const samples = Object.freeze([
  { key: 'payments-api', name: 'Payments API' },
  { key: 'storefront', name: 'Storefront' },
  { key: 'release-tools', name: 'Release Tools' },
]);

export function normalizeGitHub(value) {
  const match = /^https:\/\/github\.com\/([a-z0-9](?:[a-z0-9-]{0,38}))\/([a-z0-9_.-]{1,100})\/?$/i.exec(value);
  if (!match || /^\.{1,2}$/.test(match[2]) || /\.git$/i.test(match[2])) return null;
  return `https://github.com/${match[1].toLowerCase()}/${match[2].toLowerCase()}`;
}

const tooLarge = () => new ApiError(422, 'REPOSITORY_LIMIT', 'Repository exceeds the indexing size or file limit. Try a smaller source.');

async function readFile(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limits.fileBytes) return null;
    const buffer = Buffer.alloc(limits.fileBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return buffer.subarray(0, offset);
  } finally {
    await file.close();
  }
}

export async function readSample(key, signal = AbortSignal.timeout(limits.timeoutMs)) {
  if (!samples.some((sample) => sample.key === key)) {
    throw new ApiError(422, 'UNKNOWN_SAMPLE', 'This bundled repository is unavailable.');
  }
  const base = join(root, key);
  if (!(await lstat(base)).isDirectory()) {
    throw new ApiError(422, 'INVALID_SAMPLE', 'The bundled repository is not a regular directory.');
  }
  const files = [];
  let entries = 0;
  let bytes = 0;

  async function walk(directory = '') {
    signal.throwIfAborted();
    const items = await readdir(join(base, directory), { withFileTypes: true });
    entries += items.length;
    if (entries > limits.entries) throw tooLarge();
    for (const item of items) {
      signal.throwIfAborted();
      const path = directory ? `${directory}/${item.name}` : item.name;
      if (item.isDirectory() && allowedDirectory(path)) await walk(path);
      if (!item.isFile() || !eligiblePath(path)) continue;
      const buffer = await readFile(join(base, path));
      if (!buffer) continue;
      bytes += buffer.length;
      if (bytes > limits.repositoryBytes || files.length >= limits.files) throw tooLarge();
      const content = safeSource(buffer);
      if (content) files.push({ path, content });
    }
  }

  await walk();
  files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  return { files, revision: hash(JSON.stringify(files)) };
}

async function boundedJson(response, maxBytes) {
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const reader = response.body.getReader();
  const parts = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxBytes) throw tooLarge();
      parts.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

export async function readGitHub(source, { signal = AbortSignal.timeout(limits.timeoutMs), fetcher = fetch } = {}) {
  const canonical = normalizeGitHub(source);
  if (!canonical) throw new ApiError(422, 'INVALID_SOURCE', 'Use an HTTPS github.com link to a public repository.');
  const coordinates = new URL(canonical).pathname;
  async function get(suffix, maxBytes) {
    try {
      const response = await fetcher(`${githubOrigin}/repos${coordinates}${suffix}`, {
        redirect: 'error', signal,
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'NxtTraceIQ' },
      });
      if (!response.ok) {
        await response.body?.cancel();
        if ([403, 429].includes(response.status)) {
          throw new ApiError(502, 'GITHUB_LIMIT', 'GitHub denied the request or reached its rate limit. Try again later.');
        }
        throw new ApiError(422, 'GITHUB_SOURCE', 'GitHub could not read this public repository. Check its URL and that it has commits.');
      }
      return await boundedJson(response, maxBytes);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal.aborted) throw new ApiError(504, 'INDEX_TIMEOUT', 'Indexing timed out. Try a smaller repository.');
      throw new ApiError(502, 'GITHUB_UNAVAILABLE', 'GitHub could not be reached or redirected the request. Check the canonical repository URL.');
    }
  }

  const commits = await get('/commits?per_page=1', 128 * 1024);
  const head = commits?.[0];
  const revision = head?.sha;
  const treeSha = head?.commit?.tree?.sha;
  if (!sha.test(revision) || !sha.test(treeSha)) {
    throw new ApiError(422, 'GITHUB_REVISION', 'No supported default-branch revision was available.');
  }
  const tree = await get(`/git/trees/${treeSha}?recursive=1`, 2 * 1024 * 1024);
  if (tree.truncated || !Array.isArray(tree.tree) || tree.tree.length > limits.entries) throw tooLarge();
  const candidates = tree.tree.filter((entry) =>
    entry.type === 'blob' && ['100644', '100755'].includes(entry.mode) &&
    eligiblePath(entry.path) && sha.test(entry.sha) && Number.isInteger(entry.size) &&
    entry.size > 0 && entry.size <= limits.fileBytes,
  ).sort((a, b) => a.path.localeCompare(b.path, 'en'));
  if (candidates.length > limits.remoteFiles || candidates.reduce((total, entry) => total + entry.size, 0) > limits.repositoryBytes) throw tooLarge();

  const files = [];
  const blobs = new Map();
  for (const entry of candidates) {
    signal.throwIfAborted();
    if (!blobs.has(entry.sha)) {
      const blob = await get(`/git/blobs/${entry.sha}`, 64 * 1024);
      const buffer = typeof blob.content === 'string' ? Buffer.from(blob.content, 'base64') : null;
      if (blob.encoding !== 'base64' || !buffer || buffer.length !== entry.size) {
        throw new ApiError(502, 'GITHUB_BLOB', 'GitHub returned an unreadable file. Try indexing again.');
      }
      blobs.set(entry.sha, safeSource(buffer));
    }
    const content = blobs.get(entry.sha);
    if (content) files.push({ path: entry.path, content });
  }
  return { files, revision };
}
