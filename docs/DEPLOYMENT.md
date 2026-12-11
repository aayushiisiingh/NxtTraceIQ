# Single-origin deployment configuration

The production Node process serves the built React app and the API on one origin. An HTTPS reverse proxy forwards the application and SSE streams. Use MongoDB 8 with a project-specific database and service account.

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `127.0.0.1` when the reverse proxy runs on the same host |
| `PORT` | `3001` with the included proxy example |
| `PUBLIC_ORIGIN` | Exact HTTPS origin with no path or trailing slash |
| `TRUST_LOOPBACK_PROXY` | `true` only for a trusted local reverse proxy. Defaults to false. |
| `JWT_SECRET` | Random secret of at least 32 characters supplied through the runtime secret store |
| `MONGODB_URI` | Authenticated database URI from the runtime secret store |
| `NXTTRACEIQ_DOMAIN` | Hostname passed to Caddy, without a scheme |

Supply secret values outside the repository. For development, start with [.env.example](../.env.example). On the documented topology, only the proxy is externally accessible. Preserve its default forwarded-header handling or explicitly overwrite client-supplied forwarded headers.

```sh
npm ci
npm run build
NODE_ENV=production npm run start -w server
```

The runtime needs the built client, server workspace, benchmark files and bundled samples. The included [Caddyfile](../deploy/Caddyfile) is a same-host example with prompt stream flushing. Validate it with your hostname. Public TLS requires a configured domain and reachable ingress. Hosted MongoDB and TLS certificates remain deployment inputs.

Verify `/api/health`, `/api/ready`, protected deep links and hard reloads, Secure cookies, a 403 for a foreign Origin, and a live Activity stream through HTTPS. Keep MongoDB off public network interfaces. A local production-mode check does not establish hosted deployment readiness.
