# API

The browser uses the same origin for the client and API. Successful account registration and login set a one-hour JWT in an HttpOnly, SameSite=Strict cookie scoped to `/api`. Production enables the Secure flag. Send the cookie back on authenticated requests. Send `Content-Type: application/json` with mutations, including an empty JSON object when there are no fields.

## Health

| Method and path | Response |
| --- | --- |
| `GET /api/health` | 200 with `{"status":"ok"}` while the Express process responds |
| `GET /api/ready` | 200 with `{"status":"ready","database":"connected"}`, or 503 when the connection is unavailable |

## Accounts

| Method and path | Request | Success |
| --- | --- | --- |
| `POST /api/auth/register` | `name`, `email`, `password` | 201 with `{ "user": { "id", "name", "email" } }` and a session cookie |
| `POST /api/auth/login` | `email`, `password` | 200 with the public user and a session cookie |
| `GET /api/auth/session` | Session cookie | 200 with the current public user |
| `POST /api/auth/logout` | Empty JSON object | 204 and clears the session cookie |

Email is trimmed and normalized before lookup. Registration requires 12 characters or more and accepts up to 72 UTF-8 bytes for bcrypt. Registration and login share a rate limit of 25 requests per IP per 15-minute window starting with the first request. An incorrect password and an unknown login email return the same 401 error.

## Projects

| Method and path | Request | Required role | Success |
| --- | --- | --- | --- |
| `GET /api/projects` | Session cookie | Authenticated | 200 with `{ "projects": [...] }` |
| `POST /api/projects` | `name`, optional `description` | Authenticated | 201 with `{ "project": ... }`. Creator becomes the owner. |
| `GET /api/projects/:projectId` | Session cookie | Owner, developer, reviewer | 200 with the project |
| `PATCH /api/projects/:projectId` | At least one of `name`, `description` | Owner, developer | 200 with the updated project |
| `DELETE /api/projects/:projectId` | Empty JSON object | Owner | 204 and removes the project from active reads |
| `PUT /api/projects/:projectId/members` | Registered `email`, `role` of `developer` or `reviewer` | Owner | 200 with the project and current members |
| `DELETE /api/projects/:projectId/members/:userId` | Empty JSON object | Owner | 200 with the project and current members |

Project summaries include ID, name, description, viewer role and timestamps. The project detail includes membership data only for the owner. Nonmembers and deleted projects receive 404. A member with insufficient permissions receives 403. Deletion is a soft delete. Ownership transfer and invitations to unregistered addresses are outside this phase.

## Errors

Errors use `{"error":{"code":"…","message":"…","details":[...]}}`. Validation details contain a field path and message. Other errors omit the details array.

| Status | Typical causes |
| --- | --- |
| 400 | Invalid or unknown fields, invalid ID, malformed JSON |
| 401 | Missing or invalid session, incorrect login credentials |
| 403 | Insufficient project role or prohibited browser origin |
| 404 | Unknown route, inaccessible project, unknown registered member email |
| 409 | Duplicate email |
| 413 | Body exceeds 64 KiB |
| 415 | Mutation is missing a JSON content type |
| 429 | Registration or login limit exceeded |
| 503 | MongoDB connection unavailable or signing secret unconfigured |

Project activity and advanced verification history enhancements are reserved for [Code0](CODE0-USAGE.md).

## Repository and context intelligence

The following paths are under `/api/projects/:projectId`. Owners and developers can write. All project members can read. Mutation requests use JSON.

| Method and path suffix | Input | Success |
| --- | --- | --- |
| `GET /repositories` | None | 200 with `{ repositories, samples }` |
| `POST /repositories` | `{ sourceType: "sample", source: "payments-api" }` or `{ sourceType: "github", source: "https://github.com/owner/repo", name? }` | 201 with `{ repository }` |
| `PATCH /repositories/:repositoryId` | `{ name }` | 200 with updated repository |
| `DELETE /repositories/:repositoryId` | `{}` | 204, removes the repository from the active inventory |
| `POST /repositories/:repositoryId/index` | `{}` | 200 with repository status, revision, counts and timestamp |
| `PUT /repositories/:repositoryId/dependencies` | `{ services: ["@nxtdemo/payments"] }` | 200, replaces the manual service list |
| `GET /dependencies` | None | 200 with `{ graph: { nodes, edges } }` |
| `POST /context-runs` | `{ prompt, repositoryIds, tokenBudget, resultLimit? }` | 201 with metrics, results and `exportText` in `{ run }` |
| `GET /context-runs` | None | 200 with `{ runs }`, latest 20 summaries |
| `GET /context-runs/:runId` | None | 200 with a saved run, including attributed chunks and export |

Context retrieval accepts 1–6 distinct indexed repositories, a 3–1,200 character task, a 1–16,000 token budget and 1–20 results (default 8). A run with no matching or fitting results has empty `results` and `exportText` plus an actionable `message`. Scores expose lexical and dependency contributions. Recent history omits code. Dependency graphs show up to 30 active repositories and label inferred and manual edges.

Duplicate source registration or an in-progress index can return 409. Source constraints, empty indexes or unindexed selections can return 422. GitHub service or rate-limit failures can return 502. An expired processing deadline can return 504. The process-local limiter permits 10 index attempts and 15 context requests per account per minute. Inventory includes the last successful revision even after a failed refresh.

## API contracts and release verification

The paths below are under `/api/projects/:projectId`. Owners and developers can create or edit records and submit evidence. Reviewers can read contracts, versions, verification reports, impact and evidence.

| Method and path suffix | Input or result |
| --- | --- |
| `GET /contracts` | Most recent 100 contract registrations |
| `POST /contracts` | `{ name, description?, repositoryId?, service? }`. Supply a repository or service. Returns 201. |
| `GET /contracts/:contractId` | Contract metadata |
| `PATCH /contracts/:contractId` | Update `name` and/or `description` |
| `GET /contracts/:contractId/versions` | Most recent 100 immutable version summaries |
| `POST /contracts/:contractId/versions` | `{ format: "json" or "yaml", source, label?, revision? }`. Returns 201. |
| `GET /contracts/:contractId/versions/:versionId` | Metadata and normalized OpenAPI document |
| `GET /verifications` | Most recent 20 verification summaries |
| `POST /verifications` | `{ contractId, originalVersionId, updatedVersionId, contextRunId?, requiredSuites }`. Returns 201. |
| `GET /verifications/:verificationId` | Versions, findings, dependency impact, readiness and report details |
| `GET /verifications/:verificationId/impact` | Impact snapshot with direct and indirect consumer chains |
| `GET /verifications/:verificationId/readiness` | Status, reasons and required-case checks for the saved comparison |
| `GET /verifications/:verificationId/evidence` | Uploaded reports and current/stale binding status |
| `POST /verifications/:verificationId/evidence` | Structured report described below. Returns 201 with refreshed readiness. |

A version upload accepts an OpenAPI 3.0 document no larger than 48 KiB after JSON decoding, with a nonempty title up to 160 characters and version up to 80 characters. Only this path has a 320 KiB raw HTTP request limit to allow transport escaping. Other JSON requests retain the 64 KiB limit. A repeated contract hash and revision within one contract returns 409. Invalid specifications, external references, unsuitable context associations or unconfigured suite names produce structured errors. Contract uploads, comparisons and evidence submissions share a 20-requests-per-account minute window.

A verification requires 1–10 uniquely named suites. Each suite contains 1–20 distinct case IDs, for example `[{ "suite": "Payment contract", "cases": ["checkout-accepts-response"] }]`. The UI offers an evidence template with the verification IDs filled in and cases initially skipped.

```json
{
  "verificationId": "<24-character verification ID>",
  "changeDigest": "<64-character change digest>",
  "contractHash": "<64-character updated contract hash>",
  "sourceRevision": "<updated revision when present>",
  "suite": "Payment contract",
  "executedAt": "<ISO 8601 execution time with offset>",
  "counts": { "passed": 1, "failed": 0, "skipped": 0 },
  "cases": [
    { "id": "checkout-accepts-response", "outcome": "passed" }
  ]
}
```

Use `passed`, `failed`, or `skipped` for outcomes. A case may include a `message` of up to 500 characters. Reports accept up to 100 unique cases and require exact count agreement. The body verification ID must match the URL. A report for the correct verification with a mismatching hash, revision or digest is retained as stale evidence. A report older than seven days is stale. Evidence binds to the saved comparison's updated version. The report page shows that revision beside the currently indexed revision when available. User-uploaded evidence is labeled with its provenance. The service does not independently execute the tests.

## Dashboard, activity, reviews, and sample onboarding

Except for sample initialization, these paths start with `/api/projects/:projectId`.

| Method and suffix | Request / response |
| --- | --- |
| `GET /dashboard?days=30` | `{ dashboard }` with inventory, context totals and trend, cost, readiness and findings, actions and recent activity. The sample project includes labeled benchmark coverage. |
| `GET /actions?days=30` | `{ range, actions }` with up to 20 state-derived actions and resource IDs. |
| `PATCH /dashboard/settings` | Owner only. `{ inputPriceUsdPerMillion: number or null }`, with `null` removing the estimate. Accepts 0–100,000 USD. |
| `GET /activity` | Without parameters: `{ events }` containing the latest 50 project events, newest first (legacy response). With any of the filter/pagination parameters below: `{ events, total, limit, offset }`, where `total` is the matching count before pagination. |
| `GET /activity/stream` | Same-origin `text/event-stream` connection. Sends `snapshot` events with `{ events }` and sends `access-revoked` before closing a revoked connection. |

`GET /activity` query parameters (all optional, members only; invalid values return 400):

| Parameter | Format | Notes |
| --- | --- | --- |
| `type` | One known event action, e.g. `index.completed`, `repository.registered`, `project.created` | Unknown values are rejected. Filters to a single event type. |
| `from` | ISO 8601 datetime | Inclusive lower bound on the event timestamp. |
| `to` | ISO 8601 datetime | Inclusive upper bound. `from` after `to` is rejected. |
| `limit` | Integer 1–100 (default 50) | Page size. Values above 100 are rejected. |
| `offset` | Integer 0–10,000 (default 0) | Rows to skip. Values above 10,000 are rejected; beyond the end returns an empty page. The cap bounds pagination scan cost — use narrower `type`/date filters for deeper history. |

The activity history API exposes the filters and pagination above. The timeline UI displays the latest 50 events and offers a refresh control. Activity is ordered by descending `createdAt` and descending `_id` for timestamp ties. The API uses offset pagination. Requests without parameters return the legacy `{ events }` shape, and the SSE stream sends the latest 50 events.

History queries are backed by compound indexes aligned with the filter + sort (see [Code0 usage](CODE0-USAGE.md) for the measured before/after `executionStats`): `activitylogs` `{ project, action, createdAt:-1, _id:-1 }` for type-filtered history, and a partial `verificationresults` `{ project, createdAt:-1, _id:-1 }` index (`contract` exists) for verification history.
| `GET /verifications/:verificationId/reviews` | `{ review: { basis, status, history, indexedRevision? } }`. History includes whether each decision is stale. |
| `POST /verifications/:verificationId/reviews` | Owners and reviewers only. `{ basis, decision, comment }`. Decisions are `acknowledged`, `changes_requested`, and `approved`. Returns 409 if the supplied basis is stale. |
| `POST /verifications/:verificationId/demo-evidence` | Owners and developers in the sample workspace only. `{ suite }` appends a synthetic passing report to a bundled fixture comparison. |
| `POST /api/projects/demo` | Authenticated with an empty JSON payload. Initializes or reopens the caller's separate sample project and returns `{ project, contractId }`. |

Dashboard and actions accept `days=7`, `30`, or `90`. Price settings, reviews, and demo writes use the existing JSON and same-origin request guards. Review comments are required and limited to 1,500 characters. The stream never accepts a project identifier inside an event message. The authorized URL determines the scope, and reconnects receive a new bounded snapshot. Stream capacity is three connections per account and 60 per process.

## Audit compatibility and production Origin

Verification summaries include the ruleset of the saved comparison. The current ruleset, `openapi-3.0-response-headers`, evaluates response headers independently of body changes. Saved comparisons with an earlier or missing ruleset require a fresh comparison before they can be Ready. Known breaking findings and current required test failures still take precedence. Evidence stays bound to its original verification ID, digest, contract hash, and applicable revision. Earlier human review decisions can become stale because the review basis includes the current ruleset. Contract uploads reject required security scheme names without a declaration. The production configuration rejects a supplied browser Origin that differs from `PUBLIC_ORIGIN`.
