import { getEncoding } from 'js-tiktoken';
import { expect, it } from 'vitest';
import { buildIndex } from '../../src/engines/indexing/index.js';
import { retrieveContext } from '../../src/engines/retrieval/index.js';

const encoder = getEncoding('cl100k_base');
const count = (text) => encoder.encode(text, [], []).length;
const prompt = 'checkout';
const measure = (repositories, tokenBudget, query = prompt) => retrieveContext(repositories, {
  prompt: query, tokenBudget, resultLimit: 5,
});

function fixture(id, name, content, path = 'src/checkout.ts') {
  const revision = `revision-${id}`;
  return { id, name, revision, snapshot: buildIndex({ revision, files: [{ content, path }] }) };
}

function oneLineExport({ name, revision }, path, content) {
  return `--- ${JSON.stringify({ repository: name, revision, path, startLine: 1, endLine: 1 })}\n${content}\n`;
}

it('keeps the measured full baseline even when no indexed chunk matches the query', () => {
  const content = 'export const checkout = true;';
  const repo = fixture('a', 'Storefront', content);
  const result = measure([repo], 1_000, 'unrelated nebula chronometer');
  expect(result).toMatchObject({
    baselineTokens: count(oneLineExport(repo, 'src/checkout.ts', content)),
    results: [], exportText: '', optimizedTokens: 0, message: expect.stringContaining('No matching chunks'),
  });
});

it('accepts a Unicode export with attribution at the exact token budget and rejects one token less', () => {
  const path = 'src/café.ts';
  const content = 'export const cafe\u0301 = "checkout";';
  const repo = fixture('a', 'Café 🧪', content, path);
  const expected = oneLineExport(repo, path, content);
  const budget = count(expected);
  const exact = measure([repo], budget);
  expect(exact).toMatchObject({ baselineTokens: budget, optimizedTokens: budget, exportText: expected });
  expect(exact.results).toMatchObject([{ path, startLine: 1, endLine: 1, content }]);
  expect(measure([repo], budget - 1)).toMatchObject({
    baselineTokens: budget, optimizedTokens: 0, exportText: '', results: [], message: expect.stringContaining('fits this budget'),
  });
});

it('skips an oversized first-ranked candidate and still exports a later candidate that fits', () => {
  const large = fixture('a', 'API', `export const checkout = "${'checkout payload '.repeat(64)}";`);
  const smallContent = 'export const inspect = "checkout";';
  const small = fixture('b', 'UI', smallContent, 'src/read.ts');
  const expected = oneLineExport(small, 'src/read.ts', smallContent);
  const ranked = measure([large, small], 1_000);
  expect(ranked.results.map(({ repositoryId }) => repositoryId)).toEqual(['a', 'b']);
  const budget = count(expected);
  expect(count(oneLineExport(large, 'src/checkout.ts', large.snapshot.chunks[0].content))).toBeGreaterThan(budget);
  const bounded = measure([large, small], budget);
  expect(bounded.results.map(({ repositoryId }) => repositoryId)).toEqual(['b']);
  expect(bounded).toMatchObject({ exportText: expected, optimizedTokens: budget });
});

it('uses the shorter attribution when the first duplicate cannot fit and keeps exports deterministic', () => {
  const content = 'export const checkout = true;';
  const path = 'src/checkout.ts';
  const long = fixture('a', 'Storefront with very long historical release notes', content);
  const short = fixture('b', 'UI', content);
  const expected = oneLineExport(short, path, content);
  const budget = count(expected);
  expect(count(oneLineExport(long, path, content))).toBeGreaterThan(budget);
  for (const repositories of [[long, short], [long, short], [short, long]]) {
    const result = measure(repositories, budget);
    expect(result.results.map(({ repositoryId }) => repositoryId)).toEqual(['b']);
    expect(result).toMatchObject({ exportText: expected, optimizedTokens: budget });
  }
});
