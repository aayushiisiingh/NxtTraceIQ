# Code0 usage

The log below records the available prompts and candidate summaries. The [Code0 task brief](CODE0-TASKS.md) contains prepared prompts and acceptance criteria. The Rate B and regression prompts in that brief are suggestions. The exact text sent to Code0 for those two activities is unavailable.

## Activity 1 — Debugging: historical repository navigation fix ✅

**Date:** 11 December 2026

**Code0 prompt (from CODE0-TASKS.md, Task 4):**
> In a disposable project, register and index a bundled repository, remove it through Repository settings, then follow its earlier activity link. Preserve the audit event and project authorization. When the card is missing, show an accessible unavailable-resource message and a way back to Activity. Keep active deep links working and do not expose deleted repository content. Add a focused regression test and report observed behavior before and after.

**Genuine issue (FINAL-AUDIT.md, L1):** Activity events linked to repositories via the URL fragment `#repository-<id>`. Removing a repository soft-deletes it (`deletedAt`), so the inventory no longer renders that card; following an earlier activity link navigated to a fragment with no corresponding element and no explanatory message.

**Review note:** The first proposed implementation conditionally hid the remaining repositories when the requested repository was missing. It was reviewed and rejected before approval. The corrected implementation was driven by that review.

**Files changed:**
- `client/src/activity.js` — `resourceLink` now emits `/repositories?repo=<id>` instead of `/repositories#repository-<id>`, so the landing page can validate the id against the loaded inventory.
- `client/src/pages/Intelligence.jsx` — `Repositories` reads `?repo=`; when the id is absent from the active inventory it renders an accessible notice ("Repository not available — this repository was removed…") with a link back to the repository list, **independently** of the list (remaining repositories stay visible; the empty-project message appears only when there are none). `RepositoryCard` scrolls a valid requested repository into view.
- `client/src/activity.test.js` (new) — 5 unit tests covering URL generation for existing, removed and unknown repository ids, plus a regression assertion that the old fragment form is not produced.

**Validation performed:**
- Independent terminal verification (55/55 tests passed, including all 17 live MongoDB integration tests; lint and production build passed). See below for the separation of roles.

The five unit tests verify URL generation. The rendered navigation and scroll assertions are covered by the separate [Chromium verification](#final-chromium-verification).

**Authorization preserved:** No server changes. Repository lists remain project-scoped behind the existing membership middleware; the unavailable notice reveals no repository content, and historical `ActivityLog` events are retained unchanged.

---

## Independent verification (non-Code0)

Verification of the Code0 implementation above was performed outside Code0 (standalone terminal runs):

- `TEST_MONGODB_URI=mongodb://127.0.0.1:27017/nxttraceiq_test npm test` — 55/55 tests passed across 9 files, including all 17 live MongoDB integration tests.
- `npm run lint` — passed.
- `npm run build` — passed (production client build).
- Browser rendering was checked separately against the running application. See [final Chromium verification](#final-chromium-verification).

The implementation is Code0's work. The test/build/lint evidence above was produced independently and is recorded here separately from it.

---

## Activity 2 — Activity History API filtering & pagination ✅

**Date:** 11 December 2026

**Code0 prompt:** server-side filtering and pagination for the existing project activity history API — optional event-type and date-range filters, bounded pagination (max page size 100), Zod validation following existing conventions, deterministic newest-first order, preserved API compatibility/authorization/SSE, focused integration tests, API documentation. Index optimization explicitly reserved for Activity 3; no frontend redesign; no new dependencies.

**Code0 contribution (files):**
- `server/src/services/activity.js` — shared `hydrateActivity` extraction; new `activityHistory(project, {type, from, to, limit, offset})` returning `{events, total, limit, offset}` with the same `(createdAt, _id)` descending order and `summary`-exists guard; exported `activityTypes`.
- `server/src/routes/workspace.js` — `activityQuery` Zod schema (`type` enum, ISO `from`/`to` with `from ≤ to` refinement, `limit` 1–100, `offset` ≥ 0) wired into `GET /activity` behind the existing member authorization.
- `server/src/controllers/activity.js` — no parameters → legacy `{events}` response unchanged; any parameter → paginated envelope. SSE stream untouched.
- `server/tests/integration/workspace.test.js` — new integration test: legacy shape, type filter, inclusive date range, disjoint/ordered pages, beyond-end empty page, 400s (unknown type, limit 0/101, negative offset, bad date, inverted range), outsider 404, reviewer read access.
- `docs/API.md` — parameters, envelope, ordering, and limitations documented.

**Human review corrections:** The legacy no-parameter response shape was required to remain byte-compatible, and index work was explicitly held for Activity 3 — both constraints were enforced during review of the implementation.

**Independent verification:** covered by the earlier 57-test run and the 81-test run following the five scoped Code0 activities.

**Limitations:** offset pagination (not cursor) — pages can shift if events arrive mid-browse; exact `total` requires a count query per request.

---

## Activity 3 — MongoDB query optimization ✅

**Date:** 11 December 2026

**Code0 prompt:** optimize the activity-history and verification-history queries — inspect indexes, measure baseline with `explain("executionStats")`, add compound indexes supporting filter + deterministic timestamp/ID sorting, cap activity pagination offset at 10,000, preserve isolation/compatibility, re-measure on identical synthetic data, compare documents/keys examined, stages and returned IDs, add regression tests, document before/after. Disposable uniquely-named benchmark database only; no existing data/indexes modified or dropped without justification.

**Code0 contribution (files):**
- `server/src/models/project-resources.js` — partial compound index on verification results `{project:1, createdAt:-1, _id:-1}` with `partialFilterExpression: {contract: {$exists:true}}`; compound index on activity log `{project:1, action:1, createdAt:-1, _id:-1}`. Existing indexes retained.
- `server/src/services/activity.js` + `server/src/routes/workspace.js` — `activityMaxOffset = 10000`, enforced by Zod (`max(10000)`) and clamped again in the service.
- `server/tests/integration/workspace.test.js` — index-declaration test (exact keys + partial filter) and offset-boundary assertions (10001 → 400; 10000 → 200 empty page).
- `docs/API.md` — offset cap and history indexes documented.
- `scripts/bench-activity3.mjs` — reproducible benchmark harness (evidence; preserved in the repository).

**Measured results (independent benchmark, identical data, IDs/order/counts asserted identical):**

| Query | Before | After | Reduction |
| --- | --- | --- | --- |
| Verification history (limit 20) | 500 docs examined, `SORT` stage | 20 docs examined | 96% |
| Filtered activity history (limit 50) | 247 docs examined | 50 docs examined | 79.76% |
| Filtered activity count | 500 keys examined | 100 keys examined | 80% |
| Recent activity (unfiltered) | 50 docs examined | 50 (unchanged — already optimal) | — |

**Human review corrections:** Multiple benchmark-safety corrections were required and applied before execution — unique disposable database asserted by name, native-cursor `.toArray()`, aggregation-pipeline explain for the `countDocuments` query (handling both top-level and `stages[].$cursor.executionStats`), and hard failure on any ID/order/count mismatch. The benchmark database was dropped after the run; development data was never touched.

**Limitations:** synthetic local data — gains are structural (plan shape + examined counts), not production latency claims. Offset scans remain inherently costlier with depth; the 10,000 cap bounds that cost.

---

## Activity 4 — Optional Rate B comparison

**Task scope (summary).** Extend the verified single-rate Context Lab comparison with an optional second input price for the same saved run. Keep both rates temporary and independent. Verify arithmetic, validation, and the browser behavior without changing the saved project price.

The candidate reports implementing this extension through the Code0 VS Code extension with OpenRouter. The starting point was the standalone Codex implementation of a single-price comparison. Code0 added an opt-in second price using the same saved run and calculation function. The two rates validate independently and stay in the current view. The token bars and counts render once. [Component](../client/src/components/TokenComparison.jsx) · [Styles](../client/src/styles.css) · [Calculation tests](../client/src/token-comparison.test.js)

Three focused client tests cover two-rate arithmetic, invalid or blank Rate B, and zero Rate B. The separate client pricing-boundary test belongs to the regression activity described below.

**Independent verification.** The existing verification script was run over loopback HTTPS with a fresh Chromium profile and disposable MongoDB database. The audit corrected the script's lint error, locale assumptions, input handling, and toggle assertions. Those harness corrections are separate from the Code0 feature. The final run verified both rates, independent invalid, blank and zero input, toggle and reload behavior, 390 px layout, zero pricing writes, and a clean browser console. [Measurements and screenshots](TESTING.md#optional-second-price-rate-b)

## Activity 5 — Retrieval, readiness and activity regressions

**Task scope (summary).** Extend the existing tests with focused boundary checks across pricing, retrieval budgets, readiness evidence, and activity filtering. Reuse the isolated integration suite and preserve existing application behavior.

The candidate reports extending the existing standalone Codex test baseline through the Code0 VS Code extension with OpenRouter. The reviewed changes cover five areas:

| Area | Verified assertions |
| --- | --- |
| Client pricing boundaries | One test checks the inclusive maximum price and plain decimal forms and rejects exponent notation. [Client calculation suite](../client/src/token-comparison.test.js) |
| Retrieval token budgets | One test verifies that a zero budget preserves the full baseline while exporting zero tokens. At budgets of 50, 120 and 240 tokens it also checks the fresh export count, budget compliance, and source provenance. [Retrieval suite](../server/tests/intelligence/engines.test.js) |
| Outdated comparison rules | A linked comparison still requires review despite current passing evidence when its ruleset is outdated. The related unlinked legacy case remains eligible for Ready. [Verification suite](../server/tests/verification/engines.test.js) |
| Evidence freshness boundary | Evidence is current at exactly seven days and stale one millisecond beyond the window. [Verification suite](../server/tests/verification/engines.test.js) |
| Activity query boundaries | Integration assertions cover an exact inclusive timestamp, the combined maximum page size and offset, and rejection of unknown query parameters. [Workspace integration suite](../server/tests/integration/workspace.test.js) |

The audited files support the candidate's split of four new Activity 5 test cases, including one client pricing test and three server tests. Activity 5 also added assertions to an existing integration test. The 74-test baseline grew by three Rate B tests and four Activity 5 tests to the independently verified total of 81. Source review confirms the test declarations and coverage. No raw Code0 session export is present in the workspace to independently establish when each case was authored.

## Independent verification before header remediation

On 11 December 2026, `TEST_MONGODB_URI=mongodb://127.0.0.1:27017/nxttraceiq_test npm test` passed **81/81 tests across 12 files**, with **23 live MongoDB integration tests** and no skips. The production build passed with 681 modules. ESLint initially flagged an empty catch in the Rate B verification script and passed after the script correction. The earlier 57-test result and database benchmark above are historical evidence. [Testing and browser results](TESTING.md#optional-second-price-rate-b)

The subsequent standalone Codex response-header remediation brought the suite to 90 passing tests. The five reported Code0 contributions retain their original scope and attribution. [Remediation evidence](TESTING.md#response-header-and-readiness-remediation)

## Final Chromium verification

On 11 December 2026, Chromium used a fresh temporary profile against the running local application. The backend readiness endpoint returned HTTP 200 with MongoDB connected. All writes were scoped to a new QA account and project. The screenshots show the rerun after the follow-up fixes.

| Check | Observed result |
| --- | --- |
| Bundled samples | Registered and indexed Payments API and Storefront in the QA project. |
| Existing historical link | Clicking Storefront’s **Repository indexing completed** event scrolled the complete Storefront card into view. The observed scroll offset was 396 px. [Screenshot](screenshots/code0-activity1-active-scroll.png) |
| Removed repository | After removing Storefront, the same event opened a polite **Repository not available** status. Payments API remained visible and indexed. [Screenshot](screenshots/code0-activity1-removed-fallback.png) |
| Unknown repository ID | A fresh, valid-format ID showed **Repository not available** with the explanation “This link does not match an active repository in this project.” Payments API stayed visible, and **Back to repositories** cleared the query and notice. [Screenshot](screenshots/code0-activity1-unknown-fallback.png) |
| Preserved activity | All seven project activity records matched before and after removal and reload. Storefront’s registration, indexing start, and indexing completion entries remained visible. [Screenshot](screenshots/code0-activity1-history-preserved.png) |
| Console and favicon | Chromium recorded zero console errors and zero uncaught exceptions. The linked `/favicon.ico` returned HTTP 200 with a valid icon. |
| Owner project settings | The edit, membership, and deletion sections rendered during onboarding and on return to project settings without duplicate-key diagnostics. |

The first browser run identified a missing favicon, duplicate sibling keys in project settings, and unsupported wording for an unknown repository ID. Those follow-up fixes and the Chromium rerun were independent of the three Code0 activities. The previously completed automated tests, lint, build, and database benchmarks are separate evidence.

## Attribution & honesty notes

- **Standalone Codex work:** Phases 1–6, including the audit that found L1 and M2, followed by the original single-rate Context Lab comparison and baseline edge-case suites. [Single-rate browser evidence](TESTING.md#context-lab-comparison-browser-check)
- **Reported Code0 implementation:** all five scoped follow-ups through the VS Code extension with OpenRouter, as recorded by the candidate above. The totals and behavior were checked independently. Raw Code0 session exports are absent from the workspace.
- **Human review with ChatGPT assistance:** the documented conditional-rendering correction, API compatibility constraints, and benchmark-safety corrections for Activities 1–3.
- **Independent verification:** terminal tests, browser results, screenshots, and verification script corrections. The browser captures show application behavior rather than the extension session.

## Evidence template

Copy this record for each completed activity and keep evidence in [evidence/code0](evidence/code0/).

- Activity:
- Date:
- Code0 prompt:
- Files or commit:
- Output or screenshot:
- Validation:
- Human follow-up:
