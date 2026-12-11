# Architecture

NxtTraceIQ uses a modular monolith in an npm workspace. The React Router client uses route loaders and actions to call the Express API. Vite proxies the relative API paths in development. Mongoose connects to one MongoDB database per server process.

## Runtime boundaries

- Routes compose Zod validation, authentication and project authorization. Controllers translate HTTP inputs and outputs. Services handle account and project operations. Centralized middleware returns structured errors.
- Accounts use bcrypt at cost 12 and rely on a unique normalized email for concurrent registration. Authentication verifies an expiring HS256 JWT with an explicit issuer and audience, then looks up the current user. The browser keeps the session in an HttpOnly, SameSite=Strict cookie. JSON-only mutations and browser fetch metadata checks complement the cookie policy.
- Projects embed member roles keyed by user ID. Ownership is separate from membership. Owners manage access and deletion. Developers edit project details. Reviewers read the project. Access is checked on each request and mutations repeat the corresponding role or owner condition in their database query.
- Deletion sets a project tombstone atomically. All current project reads and writes exclude tombstoned records. Future project-scoped data routes must also authorize against the active parent project before accessing records.
- The process entry point owns listening, database initialization and shutdown. Liveness stays independent of MongoDB. Readiness reports Mongoose connection state. The integration suite separately executes a MongoDB ping.
- The client renders session checks, permission-specific controls, loading, empty and error states. Guided onboarding leads from project creation to optional member setup.

## Data model

| Model | Responsibility |
| --- | --- |
| User | Account identity and bcrypt password hash |
| Project | Details, owner, developer/reviewer membership and deletion tombstone |
| Repository | Project-scoped source, revision and indexing timestamp |
| DevelopmentTask | Project-scoped prompt and author |
| ContextRun | Task, repository, revision, budget and measured token/latency fields |
| VerificationResult | Author, parent project, change digest and readiness |
| Dependency | Repository revision, source path and target |
| ActivityLog | Project, actor, action, timestamp and resource reference |

Phase 3 introduced accounts, projects, repository snapshots, and context runs. Phase 4 added verification and regression evidence. Phase 5 added review decisions and activity writes. Chunk records are embedded in repository snapshots. The unique email index supports registration correctness, and Code0 Activity 3 added history query indexes.

## Engine boundaries

The ingestion, retrieval, and verification engines operate separately from the HTTP routes and persistence layer. A repository revision is published after its bounded index is ready. Ingestion validates GitHub coordinates, rejects redirects, and filters sensitive source before storage and export. OpenAPI resolution is restricted to in-document references. Evidence binds to the change digest, and the SSE stream checks project membership before delivery.

The JWT is stateless. Logout clears the browser cookie. Early revocation, password reset, and owner transfer are outside this phase. The authentication rate limiter is process-local.

## Repository and context intelligence

The project router applies existing membership rules to every inventory, dependency and context operation. Owners and developers can manage repositories and create runs. Reviewers can see metadata, dependencies and saved results. Repository and run lookups include the authorized project ID. The context endpoint takes explicit repository IDs and rejects missing or unindexed selections.

### Ingestion and persistence

- The three bundled repositories are read from fixed application paths. Public GitHub ingestion accepts only canonical HTTPS owner/repository URLs and uses unauthenticated REST calls to `api.github.com`. It resolves the default branch to a commit and tree, downloads bounded regular blobs by SHA and rejects redirects. It does not clone, extract archives, create temporary ingestion files or execute downloaded content.
- Eligible formats are JavaScript, TypeScript, JSX, TSX, JSON, YAML and Markdown, including the JS/TS module suffixes. The scanner excludes generated and sensitive paths, symlinks, invalid UTF-8, binary controls, known credential patterns and assignments, files over 32 KiB and lines over 4,096 characters. Repository bounds are 384 KiB, 120 buffered files for bundled input, 35 candidate blobs for GitHub and a 5,000-entry tree. Indexing has a 35-second processing deadline plus chunk and dependency ceilings. Private URLs, forks at arbitrary refs, Git LFS content, configured Git ignores and custom credentials are outside this phase.
- Bundled revisions hash the sorted filtered paths and normalized source. GitHub revisions use commit SHA. TypeScript's parser extracts declared names, exports and literal import patterns. Chunking prefers top-level statement boundaries in blocks of up to 28 lines and falls back to line windows for long declarations and non-code documents. Chunks record type, source path, one-based lines, content, SHA-256 and source token count.
- A repository document holds one bounded index snapshot and summary stats. The service claims an indexing attempt, replaces the snapshot with a single atomic write, and retains the previous successful revision if reindexing fails. An expired claim can be retried. A failed status can therefore coexist with a usable last successful revision. This design works with a standalone MongoDB instance. Registration uses a unique project/source constraint.
- Repository removal drops the active snapshot from selection. Saved context remains an attributed historical record for project members. Context history lists the latest 20 runs. Activity and verification history use separate routes.

### Graph and retrieval

- The graph links repositories to files, resolves simple relative imports, and records external packages. A literal package import can identify a service when exactly one selected repository declares that name in its root manifest. It also distinguishes registered service links from inferred ones. The parser recognizes static imports, re-exports, TypeScript import assignments, and literal `require()` or `import()` calls. It does not resolve aliases, nonliteral imports, nested package manifests or general runtime service calls.
- MiniSearch uses BM25+ over identifier-aware tokens in source, paths and symbols. Field weights are 1, 2 and 3. It applies the largest bounded dependency bonus from one-hop neighbors of the top six lexical matches. The bonus is 24% for outgoing relative edges and 12% for incoming relative or supported service edges. Ties use stable corpus order. Scores describe rank and have no probability interpretation.
- Packing removes exact duplicate chunks by hash and greedily accepts whole chunks. It tries lower-ranked chunks if an earlier result does not fit. Each acceptance counts the complete candidate export with `cl100k_base`, including provenance, delimiters and separators. The same serializer counts the full eligible corpus baseline. Duplicate-token savings report source tokens for suppressed ranked duplicates. A run stores the chosen revisions, metrics, export and attributed source previews.

## API verification and release readiness

### Contract and evidence storage

- Contract registrations bind a project to a repository, a service name, or both. The repository and service mapping are immutable for that registration. The name and description can change. A version stores a validated OpenAPI 3.0 document as canonical JSON, its OpenAPI and API versions, a label, an optional source revision, its SHA-256 content hash and its upload timestamp. A repository-bound upload defaults to the indexed revision. A developer can supply a Git commit or a deterministic content hash when the updated source has a different revision.
- Swagger Parser validates the document schema. YAML uses a strict parser with aliases disabled. A structural pass caps size at 48 KiB, depth at 36, nodes at 4,000, local references at 100 and expanded traversal at 18,000 visits. The service checks only local JSON Pointer references and disables Swagger Parser's external, HTTP and file resolvers. Recursive schema references are allowed if they reach a real definition. Reference-only cycles and unresolved references are rejected. Uploads are treated as data.
- A verification stores the two immutable version IDs and metadata, a deterministic change digest, an optional Context Lab run ID, findings, a dependency snapshot, and required suites and case IDs. The linked context run must belong to the project and include the associated repository if there is one. Its indexed revisions remain available in the saved Context Lab run.
- Regression evidence is an append-only list on the verification record. Each verified submission records the verification ID, change digest, updated contract hash, source revision when available, execution time, case outcomes, counts, upload time and submitting account. The API stores the provenance as `uploaded-report` and does not run uploaded code. A verification accepts up to 40 reports.

### Compatibility rules

| Supported check | Handling |
| --- | --- |
| Routes and methods | Removed paths and methods are breaking. Added operations are compatible. |
| Request inputs | Added required parameters, body requirements and fields are breaking. Removal from a closed request object and closing a previously open input object are breaking under the supported object model. Optional parameters and relaxation of parameter requirements are compatible. |
| Response outputs | Removing a guaranteed field or making it optional is breaking. Adding a field to a previously open response object is compatible. Adding a field forbidden by a previously closed response is breaking. Removed explicit 2xx statuses are breaking when no wildcard or default replaces them. |
| Types and enums | Request inputs must remain acceptable. Response outputs must remain within the previous output contract. The engine applies those directions to numeric integer/number, nullability, primitive types, nested properties, arrays and enum changes. |
| Response headers | The comparator resolves local header and schema references in matched responses and applies supported response schema checks independently of body changes. Unsupported header changes and unresolved references in stored comparisons require review. |
| Authentication | Global and operation-level alternatives and scoped requirements are compared as sets. Tightening required combinations is breaking. Changed security scheme definitions require review. |
| Unknown changes | Changes to compositions, formats, media types, serialization, callbacks, server options, or other constraints without a supported rule are uncertain. Documentation-only changes are informational. A traversal or findings limit records uncertainty. |

The parser checks structural validity and the comparator analyzes contract declarations. Runtime behavior, custom constraints, business semantics, content negotiation and full OpenAPI schema subsumption are beyond the engine. The comparator emits stable rule IDs, severity, location, previous and updated values, explanations and remediation.

### Impact and readiness

The verifier reuses Phase 3's graph and contracts’ API-to-repository or service mappings. It collapses file-level edges to their owning repository and walks service links backward from the changed provider. Breadth-first traversal and a visited set give a shortest known evidence chain and terminate on cycles. Each chain cites its registration or inferred import. The React Flow view and text list show potential consumers. They cannot establish runtime failure. Repository revisions used for the impact snapshot are stored with the report. An unavailable associated repository or a graph beyond the 30-repository cap requires review.

Readiness is evaluated when the report is read or evidence is submitted. Evidence is current for seven days and must match the verification, change digest, contract hash and applicable source revision. The newest matching current report per suite supplies case results. If execution times tie, a failure takes precedence over incomplete or passing evidence. A later stale report does not displace matching evidence. A supported breaking change or current required failure produces Blocked. Uncertainty, incomplete impact, missing evidence, stale evidence, or missing and skipped required cases produce Needs Review unless a blocking condition applies. Ready describes the saved comparison and its bound evidence. The report displays the saved revision beside the currently indexed revision and flags a difference when both are known.

## Unified workspace

Phase 5 adds a project overview, token analytics, Action Center, activity timeline and evaluator guide alongside the existing repository, Context Lab and verification workflows. A shared sidebar and project switcher use the user's authorized project list. Project settings retain their existing route and permissions.

### Metrics and action rules

| Metric | Definition |
| --- | --- |
| Registered and indexed repositories | Current active registrations and repositories with a successful revision available. A failed reindex can retain its earlier index. |
| Indexed files and chunks | Sums over the latest available snapshots for active repositories. |
| Context runs, token totals and reduction | Runs created in the selected UTC date range. Weighted reduction is `(sum(baseline) - sum(optimized)) / sum(baseline)`. Zero baseline displays no percentage. |
| Retrieval latency | Arithmetic mean and exact median of recorded engine times. The chart shows mean latency per active UTC day. |
| Token attribution | The full export is attributed to a repository when it is the only selected repository. Multi-repository and legacy unattributed runs remain in a separate group. The overview shows the 20 largest attributed groups by baseline tokens. |
| Verification counts and findings | Runs created in the range, classified by current technical readiness. Findings count rule results. Missing and stale evidence count affected verifications and may overlap. |
| Estimated input cost | Sum of tokens × owner-configured USD per million input tokens ÷ one million. It excludes output, discounts, caching and actual invoices. |
| Relevant-file coverage | Available in the sample overview only. It is recomputed from the bundled labeled tasks with the shared retrieval benchmark and shown separately from live runs. |

Ranges are 7, 30, or 90 UTC calendar days including today. Current inventory and failed-index actions do not depend on this range. MongoDB groups context totals and uses a window stage for exact median. Verification reads stream narrow projections in bounded batches over the date window and call the same readiness rules used in the reports; the service returns at most 20 prioritized actions. Actions cite the triggering rule and link to the affected resource. Other than live activity updates, analytics reflect the query snapshot and refresh during navigation or when the page reloads.

### Persistent and live activity

The API writes a project-scoped event after a successful primary mutation or actual indexing transition. Records use fixed event descriptions, actor and resource IDs, and allowlisted status and numeric metadata. The listener sends the newest 50 records in reverse chronological order after reading committed events. It uses same-origin Server-Sent Events over the existing HTTP proxy. It verifies the session, account, and current project membership before delivery. Each stream is limited to 25 seconds and refreshes from MongoDB every two seconds. User and process connection caps limit fan-out.

Each connection sends a full activity snapshot. Browser reconnects replace the previous snapshot and deduplicate by stable event ID, recovering missed events within the 50-event window. Activity counts represent instrumented Phase 5 actions. Existing historical runs are included in metrics but are not converted into synthetic audit entries. Observed readiness transitions caused by evidence submissions are recorded. Evidence expiry still affects the readiness query and does not schedule background audit events.

Standalone MongoDB does not provide a transaction across the operation and its separate activity record here. The event write retries once with the same ID. On persistent event-write failure, the primary resource remains committed and the server logs the event failure. Streams only send persisted entries. The implementation uses no external broker.

### Human review and sample setup

Owners and reviewers can record a decision with a comment; developers can read decisions. A review stores reviewer ID, timestamp, decision, verification digest and applicable revision. Its basis also includes the indexed repository revision and the current evidence bindings at the time of review. It is stale after evidence changes, evidence expires, or the indexed revision moves. The report shows the latest review with a matching basis or Pending review. Technical readiness is computed independently and has no review override.

Sample initialization is explicit and targets a separate marked project with deterministic identity per account. It reuses existing repository registration, contract validation, indexing and verification services. It preloads registrations and contract versions. The evaluator chooses when to index, retrieve, verify and attach synthetic evidence. Only two bundled fixture versions in the marked project can accept the synthetic report action.

## Submission topology

```mermaid
flowchart LR
    Browser["React browser"] -->|HTTPS same origin| Proxy["TLS reverse proxy"]
    Proxy -->|HTTP loopback and SSE| Express["Express API and built client"]
    Express -->|Fixed origin for bounded blobs| GitHub["GitHub REST"]
    Express -->|Project-scoped reads and writes| Mongo["MongoDB 8"]
    Express --> Engines["Indexing, retrieval and compatibility engines"]
```

Production requires an explicit HTTPS origin and serves the built client. See [deployment](DEPLOYMENT.md). The current compatibility ruleset is `openapi-3.0-response-headers`. Earlier saved comparisons display Needs Review unless an independent blocker applies. Start a new comparison to evaluate the current rules. The existing evidence stays with its bound verification, and earlier review decisions can become stale because their basis includes the ruleset.
