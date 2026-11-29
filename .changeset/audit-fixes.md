---
"@btravstack/cache": patch
"@btravstack/core": patch
"@btravstack/orpc-server": patch
"@btravstack/http-server": patch
"@btravstack/contract": patch
"@btravstack/testing": patch
"@btravstack/entity": patch
"@btravstack/prisma": patch
"@btravstack/mailer": patch
"@btravstack/outbox": patch
"@btravstack/temporal-client": patch
"@btravstack/storage": patch
"@btravstack/config": patch
"@btravstack/observability": patch
---

Fixes from an audit of the whole repository.

- `@btravstack/cache`: the Redis adapter answers `CacheUnavailable` at once
  while it reconnects. node-redis queued those commands until the server
  returned, so an outage hung every request reading through the cache and
  `getOrSet` never reached its loader.
- `@btravstack/orpc-server`: a protected procedure authenticates before it
  validates its input. An anonymous caller sending a malformed body was
  answered `400` with the schema's issues instead of `401`.
- `@btravstack/core`: a runtime whose `drain` defects is still stopped, its
  open units are aborted, and the lifecycle no longer emits `startFailed` for
  an application that had been serving.
- `@btravstack/http-server`: `returnTo` reads its second character past the
  tab, line feed and carriage return a URL parser drops, so `/\t/evil.example`
  falls back to `/`.
- `@btravstack/contract`: `pageRequestOf` with a `maxLimit` under `20` and no
  `defaultLimit` serves the ceiling instead of refusing every request that
  names no limit.
- `@btravstack/testing`: `bootFixture` stops every application it booted
  before it rethrows the first shutdown defect.
- `@btravstack/core`: a stop or drain deadline fires even when nothing else
  holds the event loop. A finaliser awaiting a promise nobody resolves let the
  process end with Node's exit `13` and no exit report; it now reports
  `abandonedAt: "stop"` and exits `2`.
- `@btravstack/core`: `stop()` asked for while the graph is still building
  gives the build `stopTimeoutMs` to reach `serving`, then abandons it and
  reports `abandonedAt: "build"`. With `signals: false` nothing could end a
  build that never completed.
- `@btravstack/core`: a health check that throws is reported on `/healthz`
  with a fixed reason, never the thrown text.
- `@btravstack/prisma`, `mailer`, `outbox`, `temporal-client`, `storage`:
  health checks no longer put a driver's message, a tenant id or a service
  address on `/healthz`. Each reason is a fixed sentence, and the detail is
  reported to `Observers` as the component's `health` error.
- `@btravstack/config`, `observability`: a `ConfigInvalid` issue for an
  integer, a port, a flag or `LOG_LEVEL` names the variable and the rule and
  never quotes the value, so a secret pasted into the wrong variable is not
  printed at boot.
- `@btravstack/observability`: `otel()` keeps its instruments per meter, so
  an operation observed before the SDK started no longer silences that
  component's metrics for the life of the process.
- `@btravstack/entity`: a value reaching an entity through a `z.unknown()` or
  `z.any()` position is stored as a frozen copy. It was frozen in place, so the
  object the caller passed became read-only, its nested objects with it, and
  its `undefined` keys were deleted. The field is now a copy rather than the
  object passed in, and an `update` that leaves it alone keeps the same copy.
- `@btravstack/http-server`: a refresh the issuer never answered (an
  unreachable or timed-out token endpoint) no longer deletes the stored OIDC
  session; that call answers `Unauthenticated` and the next one retries. A
  refused or unusable refresh still invalidates it.
- `@btravstack/http-server`: a token-store outage in a token-aware
  `sessionAuthenticator` answers `503` (`AuthenticatorUnavailable`) instead of
  reading as an anonymous caller.
- `@btravstack/http-server`: `HttpAuthenticator()` accepts `cookie: true`, so
  a hand-written cookie-reading scheme turns the `csrf` default on the way
  `sessionAuthenticator` does.

Node 26 is the development default. Published `engines` floors are unchanged.
The deploy guide's image is `node:26-slim`, which installs Corepack itself:
Node 25 and later no longer bundle it, and Temporal's native bridge ships no
musl build.
