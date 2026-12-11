# Technical interview guide

## Present the project

NxtTraceIQ helps developers select source context before a change and review compatibility and evidence afterward. Demonstrate the linked workflow with the sample workspace. Export a payment task, link the context run to a comparison, explain the consumer path, then attach evidence and contrast the technical result with the human decision.

| Area | What to explain |
| --- | --- |
| MERN | React routes load Express project-scoped JSON APIs. Zod validates input. Services own state changes and Mongoose persists into MongoDB. Pure engines also run in the benchmark scripts. |
| Ingestion | Canonical GitHub coordinates become fixed-origin api.github.com requests. The reader rejects redirects, resolves HEAD to a commit then a tree, and retrieves bounded eligible blobs. Samples use a deterministic content digest. TypeScript parses symbols and literal imports without executing them. |
| Indexing | A repository stores one latest complete snapshot with its revision. An attempt lease prevents stale final writes. Reindex failure preserves a usable earlier snapshot. Chunks retain source paths, lines and hashes. |
| Retrieval | MiniSearch scores identifiers, paths, and symbols. Lexical matches get a bounded one-hop dependency boost. The score ranks chunks. It is not a probability. |
| Token optimizer | Deduplicate exact chunks, append a proposed chunk to the complete export, and count cl100k_base tokens including source headers and separators. Skip anything over budget. The full-context baseline uses the same serializer. |
| Compatibility | A request must continue accepting previously valid inputs. A response must still fit the previous supported guarantees. Unsupported schema semantics produce uncertainty, and saved reports record the rule version. |
| Release readiness | Match a report to the verification, digest, contract hash and applicable revision. Breaking changes or current mandatory failures block. Evidence gaps and uncertainty require review. Human review is a separate decision. |
| Dependency impact | Traverse provider links backward to find potential consumers. Breadth-first search and a visited set handle indirect and cyclic links. Each result carries provenance. |
| Security | Expiring JWT cookies are HttpOnly and SameSite and use Secure in production. Routes and SSE check project access. OpenAPI external references and GitHub redirects are blocked. Inputs, fetch sizes and workflows have bounds. |
| Test method | Use unit and browser checks plus MongoDB integration with disposable databases. Benchmark labels and negative cases are separate from measured output. Synthetic benchmarks do not predict production performance. |

## Likely questions

**Why a modular monolith?** The modules use one membership model and MongoDB connection. Pure engines keep algorithms independent of web requests. Move CPU-heavy work to workers when workload measurement justifies it.

**Why not estimate each chunk’s budget separately?** Tokenization across separators and provenance can change the final count. Counting the serialized candidate supplies the strict output guarantee.

**What happens when a reviewer approves a blocked report?** It records an approval with reviewer identity and basis. The compatibility and evidence checks still determine technical readiness. New evidence or revision changes make an older review stale.

**What if the API is compatible but evidence is missing?** The report remains Needs Review. The application does not execute the tests whose evidence is uploaded.

**Why SSE?** The timeline only needs server-to-client messages. Native reconnect and bounded persisted snapshots serve the current workload without a broker.

**Are live events atomic with business writes?** They are persisted before delivery. The standalone MongoDB design writes the event separately, retries with the same ID and logs unrecoverable failure. An outbox or transaction would be a later design choice.

**What do the benchmark results mean?** They compare known fixture outcomes, count an identical serialization baseline, and preserve failure examples. No generated-answer evaluation or production traffic was measured.

**What could you improve?** Measure pagination query plans, add CPU isolation, integrate trusted CI evidence, and extend compatibility with more schemas and response negotiation semantics.

**What did Code0 do?** Refer only to genuine Code0 activity and captured evidence. Prepared prompts do not count as completed tasks.
