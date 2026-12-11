import { fileCoverage, loadRetrievalFixtures, rankLimit } from '../../../benchmarks/retrieval-fixtures.js';
import { retrieveContext } from '../engines/retrieval/index.js';

let computed;
export function benchmarkCoverage() {
  computed ??= loadRetrievalFixtures().then(({ tasks, repositories }) => tasks.map((task) => {
    const run = retrieveContext(repositories, { prompt: task.prompt, tokenBudget: task.budget, resultLimit: rankLimit });
    return { task: task.id, budget: task.budget, ...fileCoverage(run.results, task.relevant) };
  })).catch(() => {
    computed = undefined;
    console.error('Could not load the bundled retrieval benchmark.');
    return null;
  });
  return computed;
}
