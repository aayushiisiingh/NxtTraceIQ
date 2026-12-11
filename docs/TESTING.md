# Testing

`npm test` runs Vitest and Supertest foundation checks. The test app injects the database status to test readiness deterministically. This does not exercise real database operations.

Run `npm run lint` and `npm run build` before integration. The GitHub workflow runs clean install, lint, tests and client build.

Foundation and integration checks now cover authorization, persistence, bounded ingestion and repeatable retrieval. Evidence binding will be exercised with the verification workflow. The dedicated retrieval and API verification edge-case suites are reserved for Code0. See [progress](PROGRESS.md) for observed results.

## Account and project integration

```sh
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:integration
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
```

The first command runs only the live MongoDB checks. The second runs them alongside the foundation suite. Without an explicit test URI the default suite skips the live tests. CI supplies a MongoDB 8 service and the test URI.

The tests override the URI's database name with a randomly generated `nxttraceiq_test_*` name and drop only that database during teardown. Use a test server or an account allowed to create and drop disposable databases. Coverage includes liveness and readiness, normalized registration, actual bcrypt hashing, invalid credentials, concurrent duplicate registration, session expiry and logout, payload validation, project CRUD, cross-project access and both member roles.

## Repository and context intelligence

`npm test` runs fixture-based engine tests and, with `TEST_MONGODB_URI` set, the live account/project and repository/context suites. The GitHub regression tests use controlled responses so CI is independent of remote rate limits. They cover URL validation, fixed API paths, redirect policy, symlink and path exclusion, filtering, and size limits. Live integration tests cover multiple repo registration, persistence and source attribution, scope checks, failed reindex recovery, strict budgets and saved history.

Use `npm run benchmark` for the labeled fixture comparison. Live browser checks were run against the production build and a disposable MongoDB database, including inspecting sources, copying and downloading context and reopening a saved run. The browser screenshot fixture accounts and repositories were removed with their test database.

## API verification

The verification engine suite covers OpenAPI 3.0 JSON and YAML, upload limits, unsupported versions, rejected references and bounded recursive schemas. It exercises directed request/response comparisons, indirect consumer traversal and cycles, and release-readiness precedence.

Live MongoDB tests register and version an API, link a real Context Lab run, verify direct and indirect dependency impact, and exercise all five synthetic demo scenarios. They also verify project isolation and reviewer access, invalid counts, report binding, persistence, and stale evidence. The isolated browser walkthrough signs in, indexes samples, exports context, uploads contract files, explores the dependency diagram, attaches evidence and reloads the persisted outcome. No uploaded tests execute in the application.

Use `npm run benchmark:verification` for the labeled benchmark and `npm audit` plus `npm audit --omit=dev` for the full and production dependency audits.

## Workspace dashboard, activity, and review

The workspace unit tests cover weighted reduction, zero baseline, configured cost arithmetic, prioritized actions and client snapshot deduplication. Live MongoDB tests verify date-scoped metrics, exact median and attribution, isolated sample initialization, persisted events, origin checks, unauthorized streams, cross-project isolation, reconnect recovery, subscription revocation and reviewer permission boundaries. They also confirm that an approval leaves technical Blocked status intact and that evidence or a new indexed revision makes previous reviews stale.

The Chromium workflow uses separate owner and reviewer sessions. It initializes a sample project, indexes repositories, exports context, links a verification, attaches synthetic evidence, records a review, and observes the event from another tab. It exercises date filters, cost configuration, the chart data table, the keyboard-dismissable setup dialog, and navigation at phone width. Test write traffic uses disposable MongoDB databases.

## Final clean audit

See [the final audit](FINAL-AUDIT.md) for the clean lockfile installation, 50-test run, benchmarks, browser walkthroughs, production HTTPS smoke check, query plans and dependency scan. Use Node.js 24 for parity with CI. Integration commands require a running MongoDB 8 service and always use disposable test databases.

## Context Lab comparison browser check

On 11 December 2026, a fresh Chromium profile opened the existing production build through a temporary loopback app instance. A disposable MongoDB database held a new QA account and project with the bundled Payments API and Storefront samples. The run used real retrieval and a freshly measured export. The database and temporary browser profile were removed after verification.

| Check | Observed result |
| --- | --- |
| Measured comparison | 968 full-context tokens, 330 exported tokens, and a separate 350-token budget. Independent `cl100k_base` encoding of the downloaded export confirmed 330 tokens. The comparison showed 638 tokens saved and 65.91% reduction. [Desktop capture](screenshots/context-comparison-desktop.png) |
| Price and keyboard | At $2.50 per million input tokens, the estimates were $0.00242 full context, $0.000825 optimized, and $0.001595 saved. Zero produced zero costs. Blank and invalid prices showed unavailable costs. Editing the price sent no write request and reload cleared it. Keyboard entry and focus traversal worked at 390 px with no horizontal overflow. [Mobile capture](screenshots/context-comparison-mobile-zero.png) |
| Empty retrieval | A real no-match run retained its 968-token baseline and produced zero export tokens. The no-match message was visible and export controls were absent. [Empty result capture](screenshots/context-comparison-empty.png) |
| Defensive display | Three separate synthetic saved-run API responses exercised a zero baseline, a missing baseline, and an optimized count greater than the baseline. Chromium showed unavailable metrics where appropriate and signed savings when the optimized count was larger. The screenshots use real saved runs. |
| Console | Zero browser console errors and zero uncaught page exceptions. |

The earlier full suite passed 74 of 74 tests across 12 files, including 23 live MongoDB tests. ESLint and the production build passed in that earlier run. This browser check reused the build. Screen-reader behavior was outside the scope of this check.

## Optional second price (Rate B)

The Context Lab token comparison gained an optional **Rate B** scenario (Code0, local to the view): enabling "Compare a second price" adds a second input-price field whose full-context cost, optimized cost and savings are shown alongside Rate A, reusing the same saved run's measured token counts and the same `compareContextTokens` calculation. Token bars and token totals render once. Each rate validates independently — a blank or invalid Rate B hides only Rate B estimates while Rate A stays visible; zero is a valid rate. Both prices are view-local state; neither writes the saved project price, and a reload clears them.

Unit tests in `client/src/token-comparison.test.js` cover two-rate arithmetic, invalid and blank input, zero pricing, and rate bounds. The full run before the response-header remediation passed **81/81 tests across 12 files** on 11 December 2026, including **23 live MongoDB integration tests** and no skips. The production build passed with 681 modules. ESLint passed after correcting an empty catch in the verification script.

The reviewed [verification script](../scripts/verify-rate-b.mjs) passed against the production build on loopback HTTPS. It used a fresh Chromium profile and a disposable MongoDB database and removed both. The tool entered the comparison prices with browser key events after setting focus and used input events for the value boundary checks. The before screenshot shows the current build with the toggle off.

| Observed run | Full-context cost | Optimized cost | Savings |
| --- | ---: | ---: | ---: |
| Rate A at $2.50 per million | $0.00242 | $0.0014575 | $0.0009625 |
| Rate B at $5.00 per million | $0.00484 | $0.002915 | $0.001925 |

Both rates used the same saved run with 968 baseline tokens and 583 exported tokens at a 600-token budget. Token bars appeared once. Blank, invalid and zero values affected only their own rate. Toggling off hid Rate B and toggling back on restored it in the same view. Reload cleared both inputs. Chromium showed no horizontal overflow at 390 px, and recorded no pricing API writes, console errors, warnings or uncaught exceptions. Full keyboard-only navigation and screen-reader behavior were outside the scope of this Rate B check.

[Default view](screenshots/rate-b-before.png) · [Both rates](screenshots/rate-b-after.png) · [Mobile](screenshots/rate-b-mobile.png)

## Response header and readiness remediation

On 11 December 2026, the new mixed-change regression failed before the fix. The comparator reported the optional response-body property but missed a referenced response-header type change. With passing evidence the report returned Ready instead of Blocked.

After the fix the two targeted verification suites passed 28 tests. They cover the mixed change, reusable Header Objects, unchanged references, missing and circular reference chains, valid recursive header schemas, and saved findings produced by an earlier ruleset. The complete suite passed 90 of 90 tests across 12 files, including 23 live MongoDB tests. ESLint and the production build passed. All 23 original benchmark cases retained their classifications, exact rule sets, and readiness decisions. [Regression tests](../server/tests/verification/contract-edge-cases.test.js) · [Benchmark results](BENCHMARKS.md)

Chromium reused the evaluator walkthrough against the rebuilt app and a new synthetic QA database. A real API submission of matching passing evidence left the mixed report Blocked. The report displayed the saved revision, the differently indexed revision, and the mismatch notice beside the badge. The existing desktop and phone workflows passed. Existing development data was untouched. [Readiness snapshot screenshot](screenshots/readiness-snapshot-scope.png)
