import { describe, expect, it } from 'vitest';
import { eligiblePath, limits, safeSource } from '../../src/engines/indexing/filter.js';
import { buildIndex } from '../../src/engines/indexing/index.js';
import { buildGraph } from '../../src/engines/indexing/graph.js';
import { normalizeGitHub, readGitHub, readSample, samples } from '../../src/engines/indexing/sources.js';
import { retrieveContext, serializeContext } from '../../src/engines/retrieval/index.js';
import { countTokens } from '../../src/engines/retrieval/tokens.js';

describe('indexing and retrieval foundation', () => {
  it('filters traversal, generated files, binary content, oversized files and secrets', () => {
    for (const path of [
      '/src/code.js', 'src/../code.js', 'src\\code.ts', 'node_modules/a.js', 'build/output.js',
      '.github/workflows/ci.yml', 'src/private-key.json', 'src/file.min.js', 'package-lock.json',
    ]) expect(eligiblePath(path)).toBe(false);
    expect(eligiblePath('src/components/Button.tsx')).toBe(true);
    expect(eligiblePath('docs/help.md')).toBe(true);
    for (const input of [
      '', ' ', '\0binary', 'password: "local-mock-secret"', 'apiKey="a-mock-value"',
      'https://example:password@example.test', '-----BEGIN PRIVATE KEY-----',
    ]) expect(safeSource(Buffer.from(input))).toBeNull();
    expect(safeSource(Buffer.from([0xc3, 0x28]))).toBeNull();
    expect(safeSource(Buffer.alloc(limits.fileBytes + 1, 'a'))).toBeNull();
    expect(safeSource(Buffer.alloc(limits.lineCharacters + 1, 'a'))).toBeNull();
    expect(safeSource(Buffer.from('export const name = "test";\r\n'))).toBe('export const name = "test";\n');
  });

  it('keeps attributed symbol chunks and resolves common source imports without evaluating code', () => {
    const lines = [
      "import { read } from './data.js';",
      "export { read } from './data.js';",
      "const fetcher = require('node:fs');",
      "const selected = () => import('release-tools');",
      'export const first = 42;',
      ...Array.from({ length: 35 }, () => '// padding'),
      'export const last = 3;',
    ];
    const result = buildIndex({ revision: 'fixture', files: [
      { path: 'src/main.ts', content: lines.join('\n') },
      { path: 'src/data.ts', content: 'export const read = true;' },
    ] });
    const first = result.chunks.find(({ symbols }) => symbols.includes('first'));
    const last = result.chunks.find(({ symbols }) => symbols.includes('last'));
    expect(first.path).toBe('src/main.ts');
    expect(first.startLine).toBeLessThanOrEqual(5);
    expect(first.endLine).toBeGreaterThanOrEqual(5);
    expect(result.chunks.flatMap((chunk) => chunk.exports)).toContain('read');
    expect(last.endLine).toBe(lines.length);
    expect(first.content).toBe(lines.slice(first.startLine - 1, first.endLine).join('\n'));
    expect(first.tokens).toBe(countTokens(first.content));
    expect(result.fileImports[0].imports).toContain('./data.js');
    expect(result.edges).toEqual(expect.arrayContaining([
      { file: 'src/main.ts', kind: 'relative', target: 'src/data.ts' },
      { file: 'src/main.ts', kind: 'package', target: 'node:fs' },
      { file: 'src/main.ts', kind: 'package', target: 'release-tools' },
    ]));
    expect(() => buildIndex({ revision: 'empty', files: [] })).toThrow('No eligible');
    expect(() => buildIndex({ revision: 'fixture', files: [{ path: 'src/a.ts', content: 'let x = true' }] },
      new AbortController().signal, -1)).toThrow('Indexing timed out');
  });

  it('builds stable sample snapshots and distinguishes manual and inferred service edges', async () => {
    const repositories = [];
    for (const sample of samples) {
      const data = await readSample(sample.key);
      expect(data.revision).toBe((await readSample(sample.key)).revision);
      repositories.push({
        id: sample.key, name: sample.name, revision: data.revision, snapshot: buildIndex(data),
        manualServices: sample.key === 'storefront' ? ['@nxtdemo/payments', 'audit'] : [],
      });
    }
    const graph = buildGraph(repositories);
    expect(graph.edges).toEqual(expect.arrayContaining([
      { source: 'file:storefront:src/checkout.tsx', target: 'repository:payments-api', kind: 'service', origin: 'inferred' },
      { source: 'repository:storefront', target: 'repository:payments-api', kind: 'service', origin: 'manual' },
      { source: 'repository:storefront', target: 'service:audit', kind: 'service', origin: 'manual' },
    ]));
    const input = { prompt: 'payment response for frontend checkout', tokenBudget: 240, resultLimit: 4 };
    const result = retrieveContext(repositories, input);
    expect(result.results.some(({ path }) => path === 'src/checkout.tsx')).toBe(true);
    expect(result.results.some(({ dependencyBoost }) => dependencyBoost > 0)).toBe(true);
    expect(result.exportText).toBe(serializeContext(result.results));
    expect(result.optimizedTokens).toBe(countTokens(result.exportText));
    expect(result.optimizedTokens).toBeLessThanOrEqual(input.tokenBudget);
    expect(retrieveContext([...repositories].reverse(), input).exportText).toBe(result.exportText);
    const tight = retrieveContext(repositories, { ...input, tokenBudget: 1 });
    expect(tight).toMatchObject({ results: [], exportText: '', optimizedTokens: 0 });
    expect(tight.message).toContain('Increase the token budget');
  });

  it('never exceeds the token budget and keeps the measured baseline at a zero budget', async () => {
    const repositories = [];
    for (const sample of samples) {
      const data = await readSample(sample.key);
      repositories.push({ id: sample.key, name: sample.name, revision: data.revision, snapshot: buildIndex(data), manualServices: [] });
    }
    const prompt = 'payment response for frontend checkout';
    // Zero budget: nothing can be exported, but the full-context baseline
    // is still measured (the budget constrains selection, not measurement):
    const zero = retrieveContext(repositories, { prompt, tokenBudget: 0, resultLimit: 8 });
    expect(zero.results).toEqual([]);
    expect(zero.exportText).toBe('');
    expect(zero.optimizedTokens).toBe(0);
    expect(zero.baselineTokens).toBeGreaterThan(0);
    // Tight non-zero budget: the serialized export never exceeds it, the
    // reported optimized count matches a fresh encoding of the export,
    // and every selected chunk keeps full provenance:
    for (const tokenBudget of [50, 120, 240]) {
      const result = retrieveContext(repositories, { prompt, tokenBudget, resultLimit: 8 });
      expect(result.optimizedTokens).toBe(countTokens(result.exportText));
      expect(result.optimizedTokens).toBeLessThanOrEqual(tokenBudget);
      for (const item of result.results) {
        expect(item.repositoryId).toBeTruthy();
        expect(item.revision).toBeTruthy();
        expect(item.path).toBeTruthy();
        expect(item.content.length).toBeGreaterThan(0);
      }
    }
  });

  it('removes exact duplicates across repositories while keeping deterministic attribution', () => {
    const content = 'export const sharedSignature = "receipt";';
    const repos = ['a', 'b'].map((id) => ({
      id, name: id, revision: id, snapshot: buildIndex({ revision: id, files: [{ path: 'src/shared.ts', content }] }),
    }));
    const result = retrieveContext(repos, { prompt: 'shared signature', tokenBudget: 400, resultLimit: 5 });
    expect(result.results).toHaveLength(1);
    expect(result.results[0].repository).toBe('a');
    expect(result.duplicates).toBe(1);
    expect(result.duplicateTokens).toBe(countTokens(content));
  });
});

describe('public GitHub source boundary', () => {
  it('canonicalizes legitimate URLs and rejects network and path alternatives before fetch', async () => {
    expect(normalizeGitHub('https://github.com/Octocat/Hello-World/')).toBe('https://github.com/octocat/hello-world');
    for (const value of [
      'http://github.com/u/r', 'https://github.com.evil.test/u/r', 'https://127.0.0.1/u/r',
      'https://github.com@evil.test/u/r', 'https://github.com:443/u/r', 'https://github.com/u/%2e%2e',
      'https://github.com/u/r?probe=1', 'https://github.com/u/r.git', 'git://github.com/u/r',
    ]) {
      expect(normalizeGitHub(value)).toBeNull();
      await expect(readGitHub(value, { fetcher: () => { throw new Error('Unexpected fetch'); } }))
        .rejects.toMatchObject({ code: 'INVALID_SOURCE' });
    }
  });

  it('uses GitHub-owned endpoints and drops unsafe paths, symlinks and secret-bearing files', async () => {
    const commit = '1'.repeat(40);
    const tree = '2'.repeat(40);
    const clean = '3'.repeat(40);
    const blocked = '4'.repeat(40);
    const contents = { [clean]: 'const read = true;', [blocked]: 'const apiKey = "fake-sensitive-value";' };
    const urls = [];
    const entry = (path, sha, mode = '100644') => ({ path, sha, mode, type: 'blob', size: contents[sha].length });
    const fetcher = async (url, options) => {
      urls.push(url);
      expect(url.startsWith('https://api.github.com/repos/demo/source/')).toBe(true);
      expect(options.redirect).toBe('error');
      if (url.includes('/commits?')) return Response.json([{ sha: commit, commit: { tree: { sha: tree } } }]);
      if (url.includes('/git/trees/')) return Response.json({ tree: [
        entry('src/ok.js', clean), entry('../outside.js', clean), entry('src/link.js', clean, '120000'),
        entry('docs/notes.md', blocked), entry('dist/bundle.js', clean),
      ] });
      return Response.json({ encoding: 'base64', content: Buffer.from(contents[url.split('/').at(-1)]).toString('base64') });
    };
    const result = await readGitHub('https://github.com/demo/source', { fetcher });
    expect(urls).toHaveLength(4);
    expect(result).toEqual({ revision: commit, files: [{ path: 'src/ok.js', content: contents[clean] }] });
  });

  it('rejects entries above the remote file limit before downloading blobs', async () => {
    const sha = '1'.repeat(40);
    const fetcher = async (url) => {
      if (url.includes('/commits?')) return Response.json([{ sha, commit: { tree: { sha } } }]);
      if (url.includes('/git/trees/')) return Response.json({
        tree: Array.from({ length: limits.remoteFiles + 1 }, (_, n) => ({ path: `src/file${n}.ts`, sha, mode: '100644', type: 'blob', size: 10 })),
      });
      throw new Error('Unexpected blob download');
    };
    await expect(readGitHub('https://github.com/demo/source', { fetcher })).rejects.toMatchObject({ code: 'REPOSITORY_LIMIT' });
  });
});
