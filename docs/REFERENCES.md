# References

Upstream repository overviews and license information were reviewed for the following design references. Phase one uses no copied components or source from these projects.

| Reference | Upstream license | Reviewed approach |
| --- | --- | --- |
| [Repomix](https://github.com/yamadashy/repomix) | MIT | Repository filtering and packaging |
| [Aider](https://github.com/Aider-AI/aider/blob/main/LICENSE.txt) | Apache-2.0 | Repository mapping and bounded context |
| [MiniSearch](https://github.com/lucaong/minisearch) | MIT | [BM25+ scoring options](https://lucaong.github.io/minisearch/types/MiniSearch.BM25Params.html) |
| [oasdiff](https://github.com/oasdiff/oasdiff/blob/main/LICENSE) | Apache-2.0 | API compatibility rule taxonomy |
| [Swagger Parser](https://github.com/APIDevTools/swagger-parser) | MIT | OpenAPI 3.0 parsing and validation |
| [Backstage](https://github.com/backstage/backstage) | Apache-2.0 | Developer portal and onboarding structure |
| [test-reporter](https://github.com/dorny/test-reporter) | MIT | Structured test outcomes |
| [xyflow](https://github.com/xyflow/xyflow/blob/main/LICENSE) | MIT | Interactive node and edge views |
| [shadcn/ui](https://github.com/shadcn-ui/ui) | MIT | Accessible component patterns |

Use the root lockfile for installed packages. See the [Vite runtime requirements](https://vite.dev/blog/announcing-vite7) and [React Hooks ESLint compatibility](https://github.com/react/react/blob/main/packages/eslint-plugin-react-hooks/CHANGELOG.md). Verify licenses again at the selected revision when incorporating code or adding dependencies.

## Phase 3 implementation

- Repomix demonstrates path exclusions, sensitive-file scanning and token-aware exports. NxtTraceIQ uses its own source allowlist, heuristics and bounded REST ingestion. [Repomix docs and MIT license](https://github.com/yamadashy/repomix)
- Aider's repository map ranks definitions and references in a graph and fits the rendered map to a token budget. NxtTraceIQ uses literal import edges and measures the complete export after each accepted chunk. [Aider repo map source](https://github.com/Aider-AI/aider/blob/main/aider/repomap.py)
- MiniSearch 7.2.0 supplies the BM25+ implementation. NxtTraceIQ defines its own field weights, graph bonuses and packing. [MiniSearch source and MIT license](https://github.com/lucaong/minisearch)
- repoctx documents symbol boundaries, identifier-aware lexical matching, graph expansion, and fixed-budget packing. The public GitHub metadata declares no license. Its reported results are from its own evaluation. No repoctx code or benchmark labels were reused. [repoctx repository](https://github.com/harsha-moparthy/repoctx)
- TypeScript 5.9.3 (Apache-2.0) supplies the JavaScript and TypeScript AST parser. This application does not type-check, compile or execute ingested files. [TypeScript license](https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt)
- js-tiktoken 1.0.21 (MIT) provides local `cl100k_base` token counts. [js-tiktoken source](https://github.com/dqbd/tiktoken)
- GitHub REST documents the recursive tree response and public API limits. The ingestion client rejects truncated trees. [Tree API](https://docs.github.com/en/rest/git/trees) · [Rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)
- The Mongoose 9.13.4 upgrade brings MongoDB driver 7.9.1, above the patched floor for both production advisories. [Mongoose migration guide](https://mongoosejs.com/docs/migrating_to_9.html) · [SRV advisory](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) · [Timeout advisory](https://github.com/advisories/GHSA-77w5-j825-v4qm)

## Phase 4 verification

All five requested upstream repositories were publicly available and marked active in GitHub metadata.

| Reference | Upstream license | Approach reviewed or reused |
| --- | --- | --- |
| [oasdiff](https://github.com/oasdiff/oasdiff) | Apache-2.0 | Reviewed operation and schema breaking-change checks and explicit rule identifiers. NxtTraceIQ's comparator and severity mapping are independent. |
| [Swagger Parser](https://github.com/APIDevTools/swagger-parser) | MIT | Uses `@apidevtools/swagger-parser` 12.1.0 for structural OpenAPI 3.0 validation. External, file and HTTP resolver options are disabled. |
| [apidiff](https://github.com/Dukotah/apidiff) | MIT | Reviewed browser-side version comparisons and classification presentation. No implementation copied. |
| [test-reporter](https://github.com/dorny/test-reporter) | MIT | Reviewed suite and per-test result reporting. NxtTraceIQ defines its own verification-bound JSON format and does not reuse its parsers. |
| [React Flow](https://github.com/xyflow/xyflow/blob/main/LICENSE) | MIT | Uses `@xyflow/react` 12.12.1 for dependency graph controls, keyboard accessibility and node/edge rendering. |

Phase 4 also uses [yaml](https://github.com/eemeli/yaml) 2.9.1 (ISC) for strict YAML parsing with aliases disabled. No reference application was copied.

## Phase 5 workspace

- Recharts 3.11.3 (MIT) renders token and latency trends. The dashboard also offers a plain table with the underlying daily values. [Recharts source and license](https://github.com/recharts/recharts)
- Native EventSource handles same-origin streamed activity and reconnects. MongoDB is the durable source for full recent snapshots. [MDN Server-Sent Events documentation](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- Workspace layout patterns were informed by Backstage’s catalog and tooling navigation, Linear’s hierarchy, GitHub’s review and activity surfaces, and VS Code’s sidebar and breadcrumbs. The implementation uses the established NxtTraceIQ interface. [Backstage catalog navigation](https://backstage.io/docs/next/getting-started/viewing-catalog/) · [Linear workspace switcher](https://linear.app/docs/workspaces) · [GitHub activity](https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/using-the-activity-view-to-see-changes-to-a-repository) · [VS Code sidebar and breadcrumbs](https://code.visualstudio.com/docs/editing/getting-started/userinterface)

## Phase 6 attribution review

Application-specific ranking, packing, compatibility rules, readiness, review, and activity logic remain in this repository. The package lock records the actual library versions used. Design and reference projects supplied documented approaches. Source from projects with absent reuse permission, including repoctx, was not imported. npm packages retain their upstream license terms. The repository owner still needs to decide this application's license before open-source redistribution.

The installed manifests for React, React DOM, React Router, React Flow, Recharts, Swagger Parser, bcrypt, Express, express-rate-limit, js-tiktoken, jsonwebtoken, MiniSearch, Mongoose, and Zod declare MIT. TypeScript declares Apache-2.0 and YAML declares ISC. Preserve the applicable copyright and license notices when redistributing bundled third-party code. These checks cover the named direct dependencies.

The local production topology follows the same-host Express proxy trust and Caddy streaming documentation. Caddy provides the optional deployment proxy configuration and is not a bundled application dependency. [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/) · [Caddy reverse proxy options](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)
