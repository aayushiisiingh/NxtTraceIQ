# Final engineering audit

Audit date: 11 December 2026. Findings come from the candidate source, a clean temporary checkout-equivalent, independent fixtures, isolated MongoDB data, and browser checks. The [assessment matrix](ASSESSMENT-CHECKLIST.md) distinguishes implementation from externally required evidence.

## Findings and disposition

| ID | Severity | Status | Reproduction and disposition |
| --- | --- | --- | --- |
| H1 | High | Resolved | In a valid response schema list a field in `required` without declaring it in `properties`. In the new version declare it optional and add another optional field. The old comparator emitted only compatible findings. It now reports the lost guarantee as breaking. [Comparator](../server/src/engines/verification/compatibility.js) |
| H2 | High | Resolved | Keep a security requirement and remove its scheme definition while adding a compatible response field. Structural parsing used to accept this shape and the comparator ignored the missing scheme. Version upload now rejects undefined scheme references and comparison of a legacy stored version emits uncertainty. [Specification parser](../server/src/engines/verification/specification.js) |
| H3 | High | Resolved | Remove an optional typed property from an open response object while adding another optional field. The server could now return the removed name with an unrelated value. The old comparator reported only the addition. It now emits an uncertain result for the removal. All earlier reports additionally require a fresh comparison before Ready, while known blockers retain precedence. [Rules and freshness gate](../server/src/engines/verification/) |
| H4 | High | Resolved and verified | Changing the type behind a response-header reference while adding an optional body property formerly allowed Ready with passing evidence. The comparator now resolves response header definitions independently and records an uncertain finding for unresolved definitions. The same fixture remains Blocked after passing evidence. [Regression and browser evidence](TESTING.md#response-header-and-readiness-remediation) |
| M1 | Medium | Resolved | Starting the former production process after building the client did not provide a supported way to serve frontend routes and HTTPS cookies at the same origin. A production-mode serving path now requires explicit origin and secrets. A loopback HTTPS proxy configuration is supplied. [Application entry point](../server/src/index.js) and [deployment](DEPLOYMENT.md) |
| M2 | Medium | Resolved (Code0 Activity 3) | The existing verification-history query filters by project and sorts by time and ID. In the audit fixture its indexed query fetched 250 records to return 20 and used a SORT stage. A partial compound index `{project, createdAt:-1, _id:-1}` (contract exists) now serves filter+sort+limit directly — independently benchmarked at 500→20 documents examined on identical synthetic data, IDs/order identical. Offset pagination for activity is capped at 10,000. [Model and queries](../server/src/models/project-resources.js), [benchmark evidence](CODE0-USAGE.md#activity-3--mongodb-query-optimization-) |
| M3 | Medium | Open | Project and repository inventory reads are unpaginated. Dashboard work is date-bounded and projects can still accumulate many records within one range. Large authenticated workloads can contend with synchronous tokenization and TypeScript parsing. Set measurable volume targets before adding pagination, quotas and worker isolation. [Project service](../server/src/services/projects.js), [repository service](../server/src/services/repositories.js), and [retrieval](../server/src/engines/retrieval/index.js) |
| M4 | Medium | Documented constraint | Activity is written separately from its primary mutation. A persistent audit-write outage can leave a successful action without an event. After a deployment grows beyond the demonstration topology, adopt a transactional outbox and shared limits. [Activity service](../server/src/services/activity.js) |
| M5 | Medium | Resolved | Axe flagged an accessible name on a generic dashboard chart container. Added semantic groups for charts and the impact diagram, a named review status, and screen-reader text for dependency direction. The final browser check loaded the chart and graph before scanning. [Charts](../client/src/components/DashboardCharts.jsx), [impact diagram](../client/src/components/ImpactGraph.jsx), and [dependency view](../client/src/pages/Intelligence.jsx) |
| L1 | Low | Resolved and verified in Chromium (Code0 Activity 1) | The original reproduction led to a fragment with no card after repository removal. Chromium verified that the current historical link scrolls to an active card and displays the unavailable notice after removal. The other repository stayed visible and all seven activity records matched after reload. [Browser evidence](CODE0-USAGE.md#final-chromium-verification) |
| L2 | Low | Resolved | Landing page described working features as planned, and an unused loading helper survived the Phase 5 navigation. Updated the copy and removed the unused helper. [Landing](../client/src/pages/Landing.jsx) and [shared UI](../client/src/components/ui.jsx) |
| L3 | Low | Resolved and verified in Chromium | Owner settings assigned the same project key to three sibling sections, triggering React diagnostics. The settings grid now owns the project key so forms reset when the project changes. Added a linked favicon that returned HTTP 200. The rerun recorded zero console errors and zero uncaught exceptions. [Project settings](../client/src/pages/Projects.jsx) · [Browser evidence](CODE0-USAGE.md#final-chromium-verification) |
| L4 | Low | Resolved and verified in Chromium | A well-formed unknown repository ID previously showed copy that claimed the repository had been removed. The shared notice now explains that the link does not match an active repository in the project. The remaining repository stays visible. [Unknown-ID screenshot](screenshots/code0-activity1-unknown-fallback.png) |

No Critical defect was identified in the exercised release paths. This review is scoped and does not establish a production security certification.

## Security and data review

- **Authentication and state changes.** Inspected bcrypt length handling, cookie flags, explicit JWT signing/verification and expiry, and duplicate account handling. Live tests cover unauthenticated and cross-project paths. Verified HttpOnly and SameSite=Strict in development and Secure in HTTPS production mode. Configured cross-origin writes returned 403. Production explicitly checks the browser Origin where supplied and adds nosniff, anti-framing and referrer headers. Login limits are per process, and logout does not revoke a separately copied token.
- **Input handling and XSS.** Reviewed Zod shapes, validated ObjectIds, fixed Mongo query keys and allowed updates, JSON payload caps, and React-rendered source, spec details and evidence as text. No raw HTML rendering path was identified. Project access is checked before resource lookup. There is no shared session or rate-limit store for multiple processes.
- **Sources and specs.** Exercised rejected GitHub hosts, redirects, paths and symlink-style inputs with safe fixtures, and verified one bounded public read. OpenAPI references resolve only inside the supplied document, with external resolvers disabled, bounded recursion, alias restrictions, and validated security identifiers. GitHub never receives app credentials. The repository secret filter is heuristic and should not substitute for a dedicated secret scanner.
- **Streaming and logs.** Exercised unauthorized and foreign-origin streams, project isolation, reconnect snapshots and membership revocation. Persisted activity uses allowlisted metadata. Production HTTP responses do not expose raw driver or parser errors. No production telemetry or load test was performed.
- **Dependency audit.** Full and production-only npm audits reported zero known vulnerabilities at audit time.
- **Git and secrets.** At the original audit, the development repository had an unborn `main`, no branch or tag refs, no staged or tracked files, and no remote. The scan included local Git metadata and the object store, including Codex’s internal snapshot refs, 214 blobs and 108 trees. No matches for the checked high-confidence credential patterns or the configured development secret were found in candidate text or scanned objects. The local environment file, editor settings and TLS keys are excluded from the candidate. A broader scanner can cover additional credential formats and binary artifacts.

## Context intelligence and compatibility

The latency figures in this section record the Phase 6 audit run. The publication check reproduced the same token counts, budget compliance, and compatibility results. [Latest benchmark timings](BENCHMARKS.md)

The baseline uses the same serialized source blocks and encoding as the optimized export. It compares optimized selections with all eligible *indexed* chunks, which is useful for comparing against full-context export. Keyword-only retrieval is the stronger competing baseline. It found all labeled paths in six of seven tasks and ignored token budgets. The time comparison includes baseline token counting and packing in the optimized path and excludes HTTP and database work.

| Task | Full / optimized tokens | Optimized precision@5 | Optimized recall | Optimized median |
| --- | ---: | ---: | ---: | ---: |
| Payment response | 1,301 / 330 | 60% | 100% | 4.84 ms |
| Receipt display | 1,301 / 281 | 40% | 100% | 3.96 ms |
| Release label | 1,301 / 333 | 40% | 100% | 2.08 ms |
| Catalog | 1,301 / 315 | 20% | 100% | 2.23 ms |
| Shared duplicate | 1,301 / 285 | 20% | 50% | 3.24 ms |
| Tight budget | 1,301 / 0 | 0% | 0% | 1.94 ms |
| Unseen vocabulary | 1,301 / 0 | 0% | 0% | 1.22 ms |

Repeated outputs were deterministic and all 140 optimized retrievals stayed within budget. The first four tasks saved 74.4–78.4% against full context. The duplicate retained one location, reducing location recall. No chunk fit the tight-budget case, and the unseen-vocabulary case had no match. Empty exports are not successful retrieval. The audit did not measure generated-answer quality. [Benchmark methodology and keyword results](BENCHMARKS.md)

The comparison benchmark classified 23 of 23 cases, with two expected uncertain classifications, zero breaking false positives or false negatives on this dataset, and 23 of 23 correct readiness decisions. Across 460 comparisons, median time was 0.050 ms and p95 was 0.132 ms. Expected labels were inspected against direction of compatibility and readiness precedence, and the three additional false-Ready reproductions are separately covered by regression tests. Full schema subsumption, complex compositions, many format and validation constraints, unknown media negotiation, partial runtime behavior and out-of-scope OpenAPI versions are not established by this comparator.

## Database and performance observations

Measured on a disposable MongoDB 8.0.40 database. Seeded 500 records of each type across two projects. For a scoped project, verification history returned 20 after examining 250 with SORT/FETCH/IXSCAN. Activity returned 50 after examining 50 with LIMIT/FETCH/IXSCAN. The dashboard returned 250 runs and 250 verification summaries in one observed 17.6 ms computation. Sample ingestion found 15 files in 154.2 ms with process RSS sampled at 143.2 MiB before and 225.3 MiB after parser and tokenizer work. These are local observations, not general throughput, peak memory, or service-level expectations. Confirmed a real bounded GitHub read of six eligible files at commit `a7f7dabaf336bda98d2166848af15d9168b10bcf`.

## Clean environment

| Check | Observed result |
| --- | --- |
| Candidate workspace | Assembled in a separate temporary directory from intended submission files, excluding local settings, dependencies, previous build output, secrets and Git storage. |
| Installation and environment | Lockfile `npm ci` succeeded under Node.js 24.15.0. Used a fresh environment file based on the example and generated an ephemeral JWT secret outside the repository. |
| Lint and build | Both passed. |
| Automated tests | 50 of 50 passed across eight files, including 17 live MongoDB tests. The first integration attempt found Docker stopped. The rerun used the restored existing service and isolated databases. |
| Browser dev startup | Verified Vite and Express startup and HTTP 200 from proxied readiness. Chromium completed the evaluator flow. |
| Browser HTTPS startup | Served the production build from Express through an isolated loopback TLS test proxy. Chromium repeated the evaluator flow and verified the Secure cookie. Also verified API 404, cross-origin POST 403, and denial of the environment-file URL. |
| Proxy configuration | The bundled Caddyfile passed offline `caddy validate`. The browser HTTPS run used a local Node TLS proxy. |
| Cleanup | Verification used generated databases and isolated loopback ports. Removed the databases created by the runs and stopped their temporary processes. Existing development data was retained. |

The browser exercise reached landing and registration, signed in and out, used the Projects and settings screens, initialized the sample, indexed repositories, viewed dependencies, copied and downloaded context, registered an API, uploaded and viewed OpenAPI source, ran and reviewed reports, downloaded the evidence template, and uploaded fixture evidence. Invalid contract and evidence files showed errors in the UI. It exercised dashboard ranges, chart table, pricing, activity refresh and cross-tab live events, as well as desktop, tablet, and phone layouts, a keyboard-dismissed dialog, project switching and project deletion. Axe reported zero automated violations in the checked states of landing, guide, verification with its impact graph loaded, dashboard, mobile workspace navigation, and dependency view in both modes. Screen-reader testing, exhaustive visible-control coverage, and a formal accessibility assessment remain unverified. [Clean overview screenshot](screenshots/phase-6-clean-overview.png) · [Browser screenshots](screenshots/)

## Final verification against the running app

A separate temporary Chromium profile exercised Code0 Activity 1 through the live local frontend with MongoDB ready. Payments API and Storefront were registered and indexed in a new QA project. The active Storefront event scrolled its card into view. Removal and an unknown ID both displayed the neutral unavailable notice while retaining Payments API. All seven activity records matched across removal and reload, including all three Storefront records. The rerun after fixes L3 and L4 recorded a favicon HTTP 200 and zero console errors or uncaught page exceptions. The earlier full-suite and benchmark results remain separate evidence. [Verification and screenshots](CODE0-USAGE.md#final-chromium-verification)

A separate Chromium check verified the Context Lab comparison on the production build using a disposable local database. The real bundled run measured 968 baseline tokens and 330 exported tokens under a 350-token budget. Cost arithmetic, zero and invalid input, local-only price edits, keyboard operation at phone width, and empty retrieval passed with zero browser console errors or uncaught exceptions. Zero baseline, missing baseline, and negative savings were verified with synthetic API responses. [Context Lab browser evidence](TESTING.md#context-lab-comparison-browser-check)

## Pre-remediation assessment verification

Before the response-header remediation, the full suite passed 81 of 81 tests across 12 files on 11 December 2026. All 23 live MongoDB integration tests ran. The production build passed with 681 modules, and ESLint passed after fixing the standalone browser script. The Rate B Chromium run passed against the production build on loopback HTTPS. It used a fresh profile and a database reserved for the run, then removed both. The earlier harness failures came from locale, input, and toggle assertions. [Rate B results and screenshots](TESTING.md#optional-second-price-rate-b)

| Publication check | Result |
| --- | --- |
| Candidate content | Reviewed 158 non-ignored candidate files, including 130 text files. The targeted credential and personal-data pattern scan found no confirmed credentials or personal data. One email-like match was an intentional rejected URL using a synthetic domain. The scan covered common token, key, and connection-string patterns. |
| Ignore rules | Confirmed that Git excludes local environment files, editor settings, generated dependencies, build and coverage output, log files, and PEM and key files. The example environment file remains a setup input. |
| Screenshots and artifacts | Visually reviewed all 27 PNGs and inspected the account sample and new Rate B captures at full size. The screenshots show fixture data. PNG metadata checks found no unexpected fields. Every screenshot has a documentation link. |
| Setup | The offline npm lockfile dry-run passed in a scratch directory and created no dependency directory. Read-only requests to the existing README client, liveness and readiness URLs returned HTTP 200. The earlier clean install remains the clean-install evidence. |
| Documentation links | Relative paths and heading anchors passed. Public references were checked over HTTPS. The package link that declined automated access was replaced with its verified upstream repository. Loopback instructions were checked separately from public references. |

## Submission and deployment gates

The initial-commit check reused the running local services. The full test suite passed again with 90 tests across 12 files, including 23 live MongoDB tests. ESLint and the production build passed. Chromium opened the local frontend and repeated the desktop and phone walkthrough against the rebuilt app with disposable data. The mixed response-header change remained Blocked after passing evidence, and both temporary rates matched independent calculations. No browser warnings, console errors, or uncaught exceptions were recorded in that walkthrough. A targeted scan found no confirmed credential or personal-data matches in publication files. OCR found no non-fixture matches in the 28 screenshots.

Frigga Cloud’s assessment email requires documentation of 3–5 development activities completed with assistance from the Code0 VS Code extension. The candidate reports five such activities. All five contributions and their independent verification are documented. Raw Code0 transcripts or exports are absent from the workspace and may be requested by the assessor. The public GitHub repository and submission link remain pending. The final initial-commit candidate covers 159 reviewed files, including 28 screenshots. License selection and the candidate-led demonstration remain pending. [Code0 evidence](CODE0-USAGE.md) · [Assessment checklist](ASSESSMENT-CHECKLIST.md)

Production behavior was proven locally with HTTPS. Hosted ingress, DNS, certificates, credentials and availability remain unverified. No public site or database was deployed. [Deployment configuration](DEPLOYMENT.md)

## Standalone correctness remediation

The evaluator re-audit reproduced a false Ready result because the response comparator compared header reference text without resolving the Header Object and its schema. A compatible body finding prevented the fallback for unclassified changes from running. The regression failed before editing production code and passed after headers received a dedicated comparison path. Known header type changes are breaking. Unresolved header and schema references require review, and unchanged references can still accompany a compatible result. The ruleset advanced so old saved findings require a new comparison before they can be Ready. Existing evidence-binding rules were preserved.

The full suite increased from 81 to 90 passing tests across 12 files, including 23 live MongoDB cases. ESLint and the production build passed. The original 23 compatibility benchmark cases matched their expected classifications, rule sets, and readiness. Chromium verified that passing evidence could not clear the mixed-change Blocked status and that a different indexed revision was visible beside the readiness badge. [Detailed results](TESTING.md#response-header-and-readiness-remediation) · [Readiness snapshot screenshot](screenshots/readiness-snapshot-scope.png)

These changes were implemented separately in Codex. The five reported Code0 contributions and their historical evidence remain recorded in the existing contribution log. Inventory pagination and activity-write reliability remain documented limitations. [Code0 contribution log](CODE0-USAGE.md)
