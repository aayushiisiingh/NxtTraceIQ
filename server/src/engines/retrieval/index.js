import { performance } from 'node:perf_hooks';
import MiniSearch from 'minisearch';
import { buildGraph, fileNode } from '../indexing/graph.js';
import { countTokens, encodingName } from './tokens.js';

const stopWords = new Set('a an and are as at be before by can change for from how in into is it of on or that the this to update use was what when where will with without'.split(' '));

function terms(value) {
  return (value.replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !stopWords.has(word));
}

export function serializeContext(chunks) {
  return chunks.map((chunk) => {
    const source = JSON.stringify({
      repository: chunk.repository, revision: chunk.revision, path: chunk.path, startLine: chunk.startLine, endLine: chunk.endLine,
    });
    return `--- ${source}\n${chunk.content}\n`;
  }).join('\n');
}

function relatedFiles(lexical, chunks, repositories) {
  const graph = buildGraph(repositories);
  const seeds = lexical.slice(0, 6).map(({ id, score }) => ({
    file: fileNode(chunks[id].repositoryId, chunks[id].path),
    repo: `repository:${chunks[id].repositoryId}`, score,
  }));
  const bonuses = new Map();
  const boost = (node, score) => bonuses.set(node, Math.max(bonuses.get(node) ?? 0, score));
  for (const { source, target, kind, origin } of graph.edges) {
    if (kind === 'relative') {
      for (const seed of seeds) {
        if (seed.file === source) boost(target, seed.score * 0.24);
        if (seed.file === target) boost(source, seed.score * 0.12);
      }
    }
    if (kind === 'service' && target.startsWith('repository:')) {
      for (const seed of seeds) {
        if (seed.file === source || (origin === 'manual' && seed.repo === source)) boost(target, seed.score * 0.12);
        if (seed.repo === target) boost(source, seed.score * 0.12);
      }
    }
  }
  return bonuses;
}

export function retrieveContext(repositories, { prompt, tokenBudget, resultLimit }) {
  const start = performance.now();
  const chunks = [...repositories].sort((a, b) => a.id.localeCompare(b.id, 'en')).flatMap((repo) =>
    repo.snapshot.chunks.map((chunk) => ({
      ...chunk, repositoryId: repo.id, repository: repo.name, revision: repo.revision,
    })),
  );
  const baselineStart = performance.now();
  const baselineTokens = countTokens(serializeContext(chunks));
  const baselineLatencyMs = performance.now() - baselineStart;
  const lexicalStart = performance.now();
  const index = new MiniSearch({
    fields: ['content', 'path', 'symbols'],
    tokenize: terms,
  });
  index.addAll(chunks.map((chunk, id) => ({
    ...chunk, id, symbols: [...chunk.symbols, ...chunk.exports].join(' '),
  })));
  const lexical = index.search(prompt, { boost: { path: 2, symbols: 3, content: 1 } })
    .sort((a, b) => b.score - a.score || a.id - b.id);
  const lexicalLatencyMs = performance.now() - lexicalStart;
  const lexicalScores = new Map(lexical.map(({ id, score }) => [id, score]));
  const bonuses = relatedFiles(lexical, chunks, repositories);
  const ranked = chunks.map((chunk, id) => {
    const lexicalScore = lexicalScores.get(id) ?? 0;
    const dependencyBoost = Math.max(
      bonuses.get(fileNode(chunk.repositoryId, chunk.path)) ?? 0,
      bonuses.get(`repository:${chunk.repositoryId}`) ?? 0,
    );
    return { id, lexicalScore, dependencyBoost, score: lexicalScore + dependencyBoost };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.id - b.id);

  const results = [];
  const seen = new Set();
  let duplicateTokens = 0;
  let duplicates = 0;
  let exportText = '';
  let optimizedTokens = 0;
  for (const rank of ranked) {
    const chunk = chunks[rank.id];
    if (seen.has(chunk.hash)) {
      duplicateTokens += chunk.tokens;
      duplicates += 1;
      continue;
    }
    // A duplicate can still be considered if attribution makes the first occurrence too large.
    if (results.length >= resultLimit) {
      seen.add(chunk.hash);
      continue;
    }
    const part = serializeContext([chunk]);
    const candidate = exportText ? `${exportText}\n${part}` : part;
    const tokens = countTokens(candidate);
    if (tokens > tokenBudget) continue;
    exportText = candidate;
    optimizedTokens = tokens;
    seen.add(chunk.hash);
    results.push({
      repository: chunk.repository, repositoryId: chunk.repositoryId, revision: chunk.revision,
      path: chunk.path, type: chunk.type, startLine: chunk.startLine, endLine: chunk.endLine,
      content: chunk.content, score: rank.score, lexicalScore: rank.lexicalScore, dependencyBoost: rank.dependencyBoost,
    });
  }

  const latencyMs = performance.now() - start;
  const keywordStart = performance.now();
  const keywordChunks = lexical.slice(0, resultLimit).map(({ id }) => chunks[id]);
  const keywordTokens = countTokens(serializeContext(keywordChunks));

  return {
    results, exportText, baselineTokens, optimizedTokens, encoding: encodingName,
    reductionPercent: baselineTokens ? (1 - optimizedTokens / baselineTokens) * 100 : 0,
    duplicates, duplicateTokens,
    latencyMs, baselineLatencyMs,
    message: results.length ? null : ranked.length
      ? 'No relevant chunk fits this budget. Increase the token budget or select fewer repositories.'
      : 'No matching chunks. Use a filename, symbol, or a more specific task.',
    keyword: { tokens: keywordTokens, chunks: keywordChunks, latencyMs: lexicalLatencyMs + performance.now() - keywordStart },
  };
}
