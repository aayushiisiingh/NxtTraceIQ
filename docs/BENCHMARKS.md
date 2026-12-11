# Retrieval benchmarks

Run `npm run benchmark` or `npm run benchmark -- --json`. It builds indexes in-process from the same three bundled repositories used by the app. The 15 indexed files and seven tasks are defined in [demo-data](../demo-data/) and [tasks.json](../benchmarks/tasks.json). Ground truth was labeled by inspecting the fixtures for the contract, caller, formatting logic or declaration a developer would need. The duplicate task deliberately labels both identical declarations. The tight-budget and unseen-vocabulary cases exercise failure modes.

The full baseline serializes every eligible chunk and contains all labeled files. Its file coverage is 100% by construction, with no retrieval order. Keyword retrieval uses the same BM25+ fields and returns the first five hits without dependency bonuses, deduplication or a budget. Optimized retrieval adds graph evidence, duplicate removal and strict export packing. To measure file-level precision@5, distinct file hits are divided by five, including missing ranks. Recall measures the fraction of all labeled files present among the returned results. Counts use `cl100k_base` with the same source labels and delimiters in every export.

## Observed results

Publication check on 11 December 2026 using Node.js 24.15.0 on arm64 macOS. Each row used one warm-up and 20 measured runs. Latency is a local median and excludes database and HTTP traffic. The full baseline median was 1.16–1.43 ms. Optimized latency includes computing the full baseline token count, retrieval, and packing.

| Task | Budget | Full / keyword / optimized tokens | Keyword / optimized P@5 | Keyword / optimized recall | Keyword / optimized ms |
| --- | ---: | --- | --- | --- | --- |
| Payment response | 350 | 1,301 / 420 / 330 | 60% / 60% | 100% / 100% | 0.75 / 5.39 |
| Receipt display | 350 | 1,301 / 498 / 281 | 40% / 40% | 100% / 100% | 0.77 / 4.56 |
| Release label | 350 | 1,301 / 333 / 333 | 40% / 40% | 100% / 100% | 0.43 / 2.25 |
| Catalog | 350 | 1,301 / 315 / 315 | 20% / 20% | 100% / 100% | 0.41 / 2.59 |
| Shared duplicate | 350 | 1,301 / 422 / 285 | 40% / 20% | 100% / 50% | 0.53 / 3.46 |
| Tight budget | 50 | 1,301 / 420 / 0 | 60% / 0% | 100% / 0% | 0.55 / 2.01 |
| Unseen vocabulary | 350 | 1,301 / 0 / 0 | 0% / 0% | 0% / 0% | 0.10 / 1.27 |

All 140 measured optimized runs had deterministic output and complied with their exact budgets. The four regular tasks retained full labeled-file coverage with 74.4–78.4% fewer tokens than full context. The duplicate case skipped one 8-source-token chunk and retained one of the two identical labeled locations. No chunks fit the 50-token case, and lexical retrieval found no starting match for the unseen vocabulary case. Both returned actionable empty results. The comparison measures the combined optimized pipeline on synthetic fixtures. It does not isolate the contribution of dependency boosts or evaluate generated answers.

## API compatibility and release readiness

Run `npm run benchmark:verification` or `npm run benchmark:verification -- --json`. The [labeled dataset](../benchmarks/compatibility-cases.json) defines 23 synthetic changes and expected rule identifiers, classifications and decisions. Cases were constructed from the [Payment API fixtures](../demo-data/verification/) and labeled from OpenAPI contract direction and readiness policy. Each contract is validated before the timed work. After a warm-up, each pair is compared 20 times. Timings exclude parsing, database reads, HTTP and impact traversal.

| Measurement | Observed |
| --- | ---: |
| Correct primary classification | 23 of 23 |
| Exact rule sets | 23 of 23 |
| False positives / negatives for breaking status | 0 / 0 |
| Correct uncertain classifications | 2 of 2 |
| Correct readiness decisions | 23 of 23 |
| Timed comparisons | 460 |
| Median / p95 comparison after header remediation | 0.059 ms / 0.194 ms |

The post-remediation run used Node.js 24.15.0 on arm64 macOS and reproduced all original fixture outcomes. The synthetic dataset targets the supported feature subset. It does not estimate accuracy on arbitrary OpenAPI contracts or production releases. The mixed response-header regression is covered by a separate test. [Remediation verification](TESTING.md#response-header-and-readiness-remediation)
