# Prepared Code0 activities

This historical task pack retains the original task numbering and planned scopes. The candidate's completed activities and independent verification are documented in [Code0 usage](CODE0-USAGE.md).

## 1. Filter and paginate project history

**Current implementation and opportunity.** [Workspace routes](../server/src/routes/workspace.js), [activity service](../server/src/services/activity.js), and [verification service](../server/src/services/verification.js) return the newest 50 activity events and 20 verification summaries. Older records and filtering are unavailable in those views.

**Exact prompt**

> Implement project-scoped cursor pagination and optional filters for the activity and verification history APIs. Reuse the existing Zod validation and membership middleware. Use stable createdAt and _id ordering with an opaque cursor scoped to the filter. Preserve existing response fields and the bounded SSE snapshot. Add integration tests for invalid cursors, same-timestamp records, last page, filtering, and cross-project isolation. Update docs/API.md and report actual tests run.

**Acceptance.** The existing first-page UI works, sequential pages are duplicate-free, invalid cursors produce 400, cursors cannot cross membership boundaries, and SSE retains its latest snapshot.

**Verification.** Run `npm run lint` and `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:integration`.

## 2. Verify query plans and validate persisted records

**Current implementation and opportunity.** [Database models](../server/src/models/project-resources.js) index project/date for verification history, while history also sorts by ID. HTTP Zod schemas validate evidence and reviews, and some persisted values use Mixed fields. Coordinate the query shape with Activity 1.

**Exact prompt**

> In a disposable MongoDB database, seed representative multi-project verification and activity history. Capture executionStats for the existing recent-history queries using production predicates and sort keys. Propose the smallest proven compound index changes and add Mongoose validation for newly written review and evidence shape without breaking legacy reads. Verify the applicable query plans and document before and after sort stages, keys and documents examined. Do not migrate real data or claim production latency gains from synthetic data.

**Acceptance.** Before and after plans, equivalent project-scoped results, validation of new writes, legacy reads intact, and evidence supporting every index added.

**Verification.** Repeat the isolated `explain('executionStats')` comparisons and run `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:integration`.

## 3. Add interactive pricing comparison

**Current implementation and opportunity.** The [dashboard](../client/src/pages/Dashboard.jsx) uses stored run counts and one project input-price assumption. It cannot compare prices without changing the project default.

**Exact prompt**

> Implement a reusable React token comparison component on the NxtTraceIQ engineering dashboard. Use `dashboard.context.baseline`, `dashboard.context.optimized`, and `dashboard.context.runs` from the selected project and date range. Show baseline and optimized input tokens, token difference, and percentage reduction when the baseline is positive. Let users compare two named, temporary rates in USD per million input tokens. For each rate show estimated baseline cost, optimized cost, and their signed difference using `tokens × rate / 1,000,000`. Preserve the existing owner-only saved price form. Comparison inputs must stay local to the view and must never submit to `/dashboard/settings`. Treat a blank rate as missing and zero as valid. Reject non-finite or out-of-range prices using the existing 0–100,000 range. Use labeled keyboard-accessible inputs, readable results at phone width, and the dashboard’s loading, empty, and error patterns. Keep scope to this component and focused verification. Report files changed and the checks you actually ran.

**Verification**

1. Run `npm run lint` and `npm run build` from the repository root.
2. In a disposable sample project with a completed Context Lab run, read the displayed baseline and optimized totals. Enter rates `2` and `5`. Independently calculate both costs and the difference for each rate. Change the dashboard date range and confirm the comparison uses that range’s totals.
3. Enter `0`, then clear the same rate. Confirm zero displays zero cost and blank shows a missing-rate state. Try `-1` and `100001`. Confirm validation is visible and queries or saved settings remain unaffected.
4. Inspect the browser network log while changing rates and confirm no `PATCH …/dashboard/settings` occurs. Reload and confirm the saved project rate is unchanged. Check keyboard operation and readability at 390 px. Open an empty QA project for the empty state and intercept a failed dashboard GET in the temporary browser for the existing error state.

## 4. Fix historical repository links after removal

**Current implementation and opportunity.** [Activity links](../client/src/activity.js) point repository events to a fragment on the [active repository inventory](../client/src/pages/Intelligence.jsx). Removing a repository hides the corresponding card and leaves the old event visible.

**Exact prompt**

> In a disposable project, register and index a bundled repository, remove it through Repository settings, then follow its earlier activity link. Preserve the audit event and project authorization. When the card is missing, show an accessible unavailable-resource message and a way back to Activity. Keep active deep links working and do not expose deleted repository content. Add a focused regression test and report observed behavior before and after.

**Acceptance.** Active and removed repository links both have meaningful outcomes. No deleted source or resource from a different project is revealed.

**Verification.** Run `npm run lint` and `npm run build`, then repeat the browser reproduction for both an active and removed repository.

## 5. Extend edge-case coverage

**Current implementation and opportunity.** [Retrieval tests](../server/tests/intelligence/engines.test.js) and [verification tests](../server/tests/verification/engines.test.js) cover normal ranking, low budgets, evidence precedence, and the audit regressions. Additional exact-boundary Unicode and compound schema cases remain useful.

**Exact prompt**

> Add dedicated Vitest files `server/tests/intelligence/retrieval-edge-cases.test.js` and `server/tests/verification/contract-edge-cases.test.js`. For retrieval, build a local one-chunk fixture containing a Unicode identifier and a combining mark. Construct the expected full export with source attribution and count it independently with `js-tiktoken` and `cl100k_base`. Assert the full export fits at exactly N tokens and that N−1 yields an empty export with zero optimized tokens. Add two identical chunks whose different attribution lengths let only the shorter occurrence fit. Assert correct attribution and stable results when repository input order is reversed. For API verification, parse deterministic OpenAPI 3.0.3 fixtures with local references. Test nullable enum narrowing in both request and response directions while keeping the affected response field required. Separately change an opaque composition inside a bounded recursive schema and verify stable rule, classification, location, and finding ID across repeated comparisons. With evidence that is otherwise current and passing, uncertainty must yield `needs_review`. Add a known loss of a required response guarantee alongside the uncertain finding and assert `blocked`. Use fixed times and local fixtures. Keep benchmarks and production behavior unchanged. If a test exposes a defect, report its minimal reproduction separately. Report the exact commands and observed results.

**Verification**

1. Run `npm test -- server/tests/intelligence server/tests/verification` twice. Confirm both new files run and the same cases pass. Check that token assertions count the serialized export independently, with N derived from the fixture instead of the engine’s reported count.
2. Run `npm run benchmark` and `npm run benchmark:verification`. Check budget compliance and expected classification and readiness, including expected uncertainty. Record the observed results and retain any failed cases.
