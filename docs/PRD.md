# Product requirements

NxtTraceIQ helps developers assemble source-attributed repository context for an AI coding task and gives reviewers an explainable readiness result for an API change.

## MVP acceptance

1. A developer can register, sign in, create a project and index a bundled JavaScript or TypeScript repository. Each project can hold multiple repositories. Support public GitHub ingestion once input boundaries and resource limits are tested.
2. The Context Lab accepts a task and returns a deduplicated, budgeted export with repository, revision, paths and line ranges. Record baseline and optimized counts with the same tokenizer and report latency and coverage using labeled fixtures.
3. A developer can submit two OpenAPI 3.0 inputs and structured regression evidence. Report compatibility findings and affected registered consumers. Evidence must match the verification revision or change digest.
4. A reviewer can see a report and record a decision. Persist the underlying evidence and timestamped activity. History endpoints and the interactive comparison component depend on the reserved Code0 work.

**Blocked** takes precedence for recognized breaking changes or failed mandatory tests. **Needs Review** applies if mandatory evidence is missing, stale or inconclusive. **Ready** requires every configured mandatory check to pass.

Prioritize the bundled-sample vertical slice in the 72-hour window. Add richer dashboard views, dependency visualization, live activity and settings after that flow works. Kubernetes, extension development, a CLI, webhooks and semantic retrieval are outside the first milestone.

## Risks and scope decisions

- OpenAPI compatibility depends on direction and operation semantics. Define the supported subset of parameters, response codes, media types and schemas before expanding coverage.
- MongoDB schema improvements and database verification, history reads, comparison UI, debugging and selected edge-case suites have Code0 handoffs. Build upstream contracts first.
- Pin indexing to an immutable commit. Limit inputs and source retention even for public repositories. Imports can be ambiguous across packages, aliases and dynamic loading.
- Protocol compatibility, benchmark retrieval quality and release readiness measure separate outcomes. Claims about hallucinations or production safety require independent evidence.
- Keep the repository local until the user authorizes publication.
