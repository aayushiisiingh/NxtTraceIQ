# NxtTraceIQ

**Understand. Optimize. Verify.**

[Open the live NxtTraceIQ demo](https://nxttraceiq.onrender.com/)

NxtTraceIQ is a MERN project for selecting relevant code context and checking API changes against test evidence. The application includes a landing page with live system status, account registration and sign-in, guided project setup, project management with developer and reviewer access, repository indexing, a Context Lab with source-attributed token-budgeted exports, API change verification with dependency impact and regression evidence, plus a unified engineering overview, activity timeline and human reviews.

## Features

- **Repository intelligence** — register bundled samples or small public GitHub repositories; bounded, secret-filtered indexing with attributed chunks, a dependency graph, and token-budgeted context exports (MiniSearch BM25+, dependency-aware ranking, `cl100k_base` accounting).
- **Change verification** — OpenAPI 3.0 contract registration and immutable versions, deterministic compatibility findings (breaking / compatible / uncertain), dependency impact, revision-bound regression evidence, technical readiness, and separate human reviews.
- **Unified workspace** — date-scoped engineering overview, Action Center, a live timeline of the latest 50 project events, and a sample evaluator workspace. The activity history API supports event-type and date filters and bounded pagination.
- **Security model** — bcrypt accounts, HttpOnly SameSite cookies, explicit JWT verification, per-request project authorization (owner/developer/reviewer), Zod validation, and same-origin write guards.

## Technology stack

React 19 + React Router 7 (Vite, Tailwind CSS 4) · Node.js 22/24 + Express 5 · MongoDB via Mongoose 9 · Zod · Vitest/Supertest · ESLint 10. Modular monolith in an npm workspace (`client/`, `server/`); see [Architecture](docs/ARCHITECTURE.md).

## Testing and benchmarks

```sh
npm test                                                              # unit + engine tests
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/nxttraceiq_test npm test   # full suite incl. live MongoDB
npm run benchmark            # retrieval comparison (full context vs optimized vs keyword)
npm run benchmark:verification  # compatibility classification results
node scripts/bench-activity3.mjs  # MongoDB explain() before/after (disposable DB, self-cleaning)
```

Post-remediation verification passed **90/90 tests** across 12 files, including 23 live MongoDB integration tests. ESLint and the production build passed. The compatibility benchmark still matches all 23 original classifications, rule sets, and readiness decisions. The publication check reproduced all 140 deterministic, budget-compliant retrieval runs. The earlier query-plan benchmark on identical synthetic data found that verification history went from 500 to 20 documents examined and eliminated the SORT stage. Filtered activity history went from 247 to 50 documents examined, and the corresponding count went from 500 to 100 keys examined. Recent activity stayed at 50 documents. Returned IDs, ordering and counts matched before and after. [Benchmark methodology and results](docs/BENCHMARKS.md)

## Limitations

Retrieval recall is measured on labeled fixtures. The compatibility engine covers a documented rule subset. Readiness applies to the saved contract comparison and its bound evidence. Repository and project inventories are unpaginated. The activity API caps offsets at 10,000 rows. Activity recording retries once after a failed write. A successful action may have no timeline entry if activity storage remains unavailable. Auth rate limits are per-process. Production HTTPS was verified locally. Hosted ingress, DNS, and certificates remain unverified.

## Code0 usage

The candidate reports five activities implemented with the Code0 VS Code extension and OpenRouter. They cover historical repository navigation, activity filters and pagination, MongoDB history indexes, the optional second price in Context Lab, and further retrieval, readiness and history regressions. The original single-rate comparison and baseline tests came from standalone Codex development. The test, build and browser results were verified independently, and the contribution log records human review with ChatGPT assistance. [Code0 usage and evidence](docs/CODE0-USAGE.md)

Independent Chromium verification confirmed that an active historical link scrolls to its repository and that a removed or unknown ID opens a neutral unavailable notice while the other repository stays visible. All seven activity records survived removal and reload. The fresh-profile run reported zero console errors or uncaught exceptions, and the favicon returned HTTP 200. [Browser verification and screenshots](docs/CODE0-USAGE.md#final-chromium-verification)

## Local setup

Use Node.js 24.x and npm for the audited setup. The workspace also declares Node.js 22.13+ support on the 22.x line. Start a MongoDB 8 instance before running the app with accounts and projects. Set a JWT signing secret as shown below. The liveness endpoint is available before database readiness.

### MongoDB

Use a running MongoDB 8 instance. For a local instance on the default port, set `MONGODB_URI=mongodb://127.0.0.1:27017/nxttraceiq`. MongoDB creates the database on the first write. If port 27017 is free and you have Docker, you can start a loopback-only instance with a persistent volume.

```sh
docker run -d --name nxttraceiq-mongo \
  -p 127.0.0.1:27017:27017 -v nxttraceiq-mongo-data:/data/db mongo:8.0
docker exec nxttraceiq-mongo mongosh --quiet --eval 'db.adminCommand({ ping: 1 })'
```

Wait for the ping to return `ok: 1`. The container above is for local development. Use an authenticated MongoDB instance and an appropriate connection URI for hosted deployment.

### Install and run

```sh
npm ci
test -f .env || cp .env.example .env
```

Set `MONGODB_URI` and `JWT_SECRET` in the ignored root `.env`. Generate a new signing secret with this command and copy its output into the file.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Run each process in its own terminal.

```sh
npm run dev:server
npm run dev:client
```

Open [the local client](http://127.0.0.1:5173). Vite proxies `/api` requests to the Express server. The API binds to loopback by default. Update the root `.env` to use an existing MongoDB instance. Keep database credentials in local environment variables.

```sh
curl -i http://127.0.0.1:3001/api/health
curl -i http://127.0.0.1:3001/api/ready
npm run lint
npm test
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:integration
npm run build
```

## Evaluator walkthrough

1. Sign in and select **Try sample workspace** from Projects. The sample setup is separate from regular projects, and reopening it keeps the same workspace.
2. Follow **Evaluator guide** to index Payments API and Storefront, generate context, inspect a source preview, and download the export.
3. From the saved result, select **Verify a change with this context**. Compare the Original and Breaking versions. Inspect the removed field and Storefront's dependency on the API.
4. Run Original against Compatible. Configure `Payment contract: checkout-accepts-response` and attach **synthetic passing evidence** when prompted. Observe the move from Needs Review to Ready.
5. Record a human review as the owner or add a reviewer from Project settings. Human approval leaves a technically Blocked report blocked.
6. Open **Overview**, **Action Center**, and **Activity**. The metrics summarize the actual workspace runs. Only the labeled fixture benchmark reports relevant-file coverage, and cost estimates use the project's configured input price.

## Try the repository workflow

1. Sign in or register and create a project.
2. Open **Repositories**. Load and index **Payments API** and **Storefront**.
3. Open **Context Lab** with both repositories selected. Try “Update the payment API response without breaking frontend checkout” with a 350-token budget.
4. Inspect a source preview, compare measured tokens, and copy or download the export. The run remains available under **Recent runs**.
5. Enter a USD input price per million tokens, then use **Compare a second price** to compare estimates for the same saved run. Both rates apply only to the current view. [Browser verification](docs/TESTING.md#optional-second-price-rate-b)

The indexer supports bundled samples and small public GitHub repositories at their default-branch commit. See the [ingestion limits](docs/ARCHITECTURE.md#ingestion-and-persistence) and run `npm run benchmark` to reproduce the fixture comparison. Known credential formats and sensitive paths are excluded by heuristics. Review an export before sending it to another tool.

## Try change verification

From a saved Context Lab run, choose **Verify a change with this context**. Register an API linked to Payments API, then upload the original and one updated file from [the synthetic fixture scenarios](demo-data/verification/README.md). Select both versions, enter the required suite and cases, and run the comparison. Use **Download template** to prepare a revision-bound regression report for the evidence upload. The report explains readiness and shows direct and indirect potential consumers.

Run `npm run benchmark:verification` to reproduce the compatibility results. The readiness decision covers supported contract checks and the supplied evidence.

## Screenshots

![Engineering overview from the clean Phase 6 walkthrough](docs/screenshots/phase-6-clean-overview.png)

[Phase 5 overview](docs/screenshots/phase-5-dashboard.png) · [Mobile overview](docs/screenshots/phase-5-dashboard-mobile.png) · [Persistent activity timeline](docs/screenshots/phase-5-timeline.png) · [Human review on a blocked report](docs/screenshots/phase-5-review.png) · [Evaluator guide](docs/screenshots/phase-5-onboarding.png)

[Active repository scrolled into view](docs/screenshots/code0-activity1-active-scroll.png) · [Removed repository notice](docs/screenshots/code0-activity1-removed-fallback.png) · [Unknown ID notice](docs/screenshots/code0-activity1-unknown-fallback.png) · [Preserved historical activity](docs/screenshots/code0-activity1-history-preserved.png)

### Phase 4 verification

![Change verification with a breaking response property and dependency impact](docs/screenshots/phase-4-blocked-impact.png)

[Contract comparison setup](docs/screenshots/phase-4-setup.png) · [Ready after matching evidence](docs/screenshots/phase-4-ready.png)

[Saved and indexed revisions on a Blocked report](docs/screenshots/readiness-snapshot-scope.png)

### Phase 3 Context Lab

![Context Lab with measured token counts and attributed source previews](docs/screenshots/phase-3-context-lab.png)

[Repository inventory](docs/screenshots/phase-3-repositories.png) · [Dependency relationships](docs/screenshots/phase-3-dependencies.png)

[Desktop token and cost comparison](docs/screenshots/context-comparison-desktop.png) · [Mobile zero-rate comparison](docs/screenshots/context-comparison-mobile-zero.png) · [Empty retrieval comparison](docs/screenshots/context-comparison-empty.png)

[Optional rate off](docs/screenshots/rate-b-before.png) · [Both rates](docs/screenshots/rate-b-after.png) · [Both rates on mobile](docs/screenshots/rate-b-mobile.png)

### Phase 2 workspace

![Owner project workspace and member management](docs/screenshots/phase-2-project.png)

[Sign in](docs/screenshots/phase-2-sign-in.png) · [Project onboarding](docs/screenshots/phase-2-onboarding.png) · [Mobile reviewer view](docs/screenshots/phase-2-reviewer-mobile.png)

### Phase 1 landing page

![NxtTraceIQ landing page with the API online and MongoDB unavailable](docs/screenshots/foundation.png)

## Assessment and deployment

The [final audit](docs/FINAL-AUDIT.md) and [assessment checklist](docs/ASSESSMENT-CHECKLIST.md) record verified behavior and outstanding submission items. See the [interview guide](docs/INTERVIEW-GUIDE.md), [deployment configuration](docs/DEPLOYMENT.md), and [Code0 contribution log](docs/CODE0-USAGE.md).

## Architecture and roadmap

The client and server share one npm workspace and lockfile. The API separates routes, controllers, services, models and authorization middleware. Repository indexing, retrieval and verification run in independent engine modules in the same backend.

- [Requirements and MVP](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [HTTP API](docs/API.md)
- [Testing](docs/TESTING.md)
- [Benchmark plan](docs/BENCHMARKS.md)
- [References and licenses](docs/REFERENCES.md)
- [Progress and roadmap](docs/PROGRESS.md)
- [Code0 integration points and evidence template](docs/CODE0-USAGE.md)
- [Code0 feedback template](docs/CODE0-FEEDBACK.md)
