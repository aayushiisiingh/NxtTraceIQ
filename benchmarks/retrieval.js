import { retrieveContext } from '../server/src/engines/retrieval/index.js';
import { countTokens } from '../server/src/engines/retrieval/tokens.js';
import { fileCoverage, loadRetrievalFixtures, rankLimit } from './retrieval-fixtures.js';

const { tasks, repositories, eligible } = await loadRetrievalFixtures();
const iterations = 20;
const percent = (value) => (value * 100).toFixed(1);
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return ((sorted[9] + sorted[10]) / 2).toFixed(2);
};
const results = [];
for (const task of tasks) {
  const config = { prompt: task.prompt, tokenBudget: task.budget, resultLimit: rankLimit };
  retrieveContext(repositories, config);
  const runs = Array.from({ length: iterations }, () => retrieveContext(repositories, config));
  const [run] = runs;
  if (runs.some(({ exportText }) => exportText !== run.exportText || countTokens(exportText) > task.budget)) {
    throw new Error(`Unexpected export or budget breach: ${task.id}`);
  }
  const keyword = fileCoverage(run.keyword.chunks, task.relevant);
  const optimized = fileCoverage(run.results, task.relevant);
  results.push({
    task: task.id, budget: task.budget, fullTokens: run.baselineTokens, keywordTokens: run.keyword.tokens,
    optimizedTokens: run.optimizedTokens, savedPercent: run.reductionPercent.toFixed(1),
    keywordPrecision: percent(keyword.precision), keywordRecall: percent(keyword.recall),
    optimizedPrecision: percent(optimized.precision), optimizedRecall: percent(optimized.recall),
    duplicates: run.duplicates, duplicateTokens: run.duplicateTokens,
    baselineMs: median(runs.map(({ baselineLatencyMs }) => baselineLatencyMs)),
    keywordMs: median(runs.map((result) => result.keyword.latencyMs)),
    optimizedMs: median(runs.map(({ latencyMs }) => latencyMs)),
  });
}
if (process.argv.includes('--json')) console.info(JSON.stringify(results, null, 2));
else {
  console.info(`${repositories.length} fixtures, ${eligible.length} indexed files, ${iterations} measured runs per task, k=${rankLimit}`);
  console.table(results);
}
