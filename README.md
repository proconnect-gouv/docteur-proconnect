# 🩺 Docteur ProConnect

Docteur ProConnect is a tool to inspect ProConnect authentication flows and the data shared with partner services.

## 🐇 Run it with Bun

Install the dependencies:

```
bun install
```

Run the server:

```
bun start
```

## 📜 Logs

The server writes one JSON object per line on stdout. `LOG_LEVEL` (`DEBUG`, `INFO`, `WARN`, `ERROR` or `FATAL`, default `INFO`) sets the lowest severity written:

- `FATAL`: an `exception` event before the process exits, when it fails outside a request (invalid config, port in use, unhandled rejection).
- `ERROR`: `http.server.request.exception`, with its `cause` chain and diagnosis, when a request fails with an unhandled error and the error page is a `5xx`.
- `WARN`: the same event when the error page is a `4xx` (a refusal sent back by ProConnect), and the handled refusals `login.session.missing`, `login_callback.session.missing`, `login.csrf.rejected` and `logout.csrf.rejected`.
- `INFO`: `server.started`, one `http.server.request.completed` event per request (static files under `/common.css`, `/welcome.svg` and `/dsfr/` are served by Bun and not logged), and `login_callback.replayed`, `prescription.incomplete`, `prescription.unreadable` and `prescription.expired`.
- `DEBUG`: the masked config at startup and each step of the flow (`session.created`, `oidc.discovery.completed`, `login.redirected`, `token.exchanged`, `userinfo.fetched`, `session.deleted`, `prescription.issued`, `prescription.viewed`).

Every event of a request shares its `request.id`, taken from the `X-Request-ID` header when it is up to 128 letters, digits, `_`, `.` or `-`, generated otherwise, and shown on every error page. Once the request's browser session is known, its events also carry `session_id_hash`, which links the requests of one login. Tokens, authorization codes, session ids and userinfo values are never logged: userinfo appears only as its `claim_names`, and a prescription link that misses its route is logged as `/ordonnance/:token`.

## 🧪 Tests

```
bun test
```

## ✨ Format

```
bun run format
```
