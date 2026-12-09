# @btravstack/di

## 0.64.1

No changes in this release.

## 0.64.0

No changes in this release.

## 0.63.0

### Minor Changes

- 5e4ac4f: Time is the native `Temporal` API, and the clock and the id generator are
  ports `start` seeds. Breaking.

  - **Node `>=26.1` for every package.** btravstack reads the native `Temporal`
    global and mints ids with `crypto.randomUUIDv7`, which Node 26.0.0 lacks;
    Node 22 and 24 are no longer supported. `@btravstack/http-server` no longer
    refuses a keep-alive timeout buffer on an older Node.
  - **Consumers compile with TypeScript `>=6.0` and a `lib` including `esnext`
    (or `esnext.temporal`).** TypeScript 6.0 is the first line declaring
    `Temporal`'s types, and only with that `lib`; on an older one, under
    `skipLibCheck`, `ClockService.now` degrades silently instead of failing.
  - **`@btravstack/core`: `Clock` and `IdGenerator` are ports `start` seeds.**
    `Clock` is a port over `ClockService`, whose `now()` returns a
    `Temporal.Instant`; `IdGenerator` is a port over `() => string`. `start`
    seeds both from its `clock` option (default `systemClock`) and its new `ids`
    option (default `systemIds`, a UUIDv7 per call), so the drain, every
    provider and every unit fork read the same instances, and `StartGate` counts
    both as supplied. A module that provides either itself — directly or through
    an import — is refused before any provider is built, with a defect naming
    the option to use.
  - **The port ids `Clock` and `IdGenerator` are now core's.** An application
    port declared as `Port("Clock")` or `Port("IdGenerator")` is refused by
    `start` like any other provider of those ports: replace it with core's port,
    or rename it.
  - **`Clock` is now the port, not the service type.** Annotate your own clocks
    as `ClockService` (`const clock: ClockService = …`).
  - **`@btravstack/testing`: `createFakeClock(start?)` takes a
    `Temporal.Instant`** and moves in nanoseconds; passed to `start` or `boot`,
    it ages everything that injects `Clock`.
  - **The `clock` option is gone** from `memoryCache`, `memoryCacheProvider`,
    `kmsKeys`, `oauthClient`, `oidcTokens`, `outbox` and `outboxRuntime`: each
    injects `Clock` instead, and `memoryCache()` and `memoryCacheProvider()` now
    take no argument at all. Pass the clock to `start` or `boot`, or provide
    `Clock` in a bare `Module.scoped` graph. The framework-free entry points
    keep an explicit clock: `memoryCacheBackend`, `memoryOutboxStore` and
    `createOidcTokens`.
  - **A root with an explicit `needs` list adds `Clock`** when it composes
    `memoryCache`, `oauthClient`, `kmsKeys`, `outbox`, `outboxRuntime`,
    `oidcTokens` or `sessionCodec`; a root with no `needs` line infers it.
  - **`@btravstack/http-server`: `sessionCodec()` injects `Clock`**, so a
    session cookie's `iat` and `exp` follow a fake clock passed to `start`.
  - **`@btravstack/outbox` no longer peers on `temporal-polyfill`**; its
    instants are the native `Temporal.Instant`. No package imports the
    polyfill; it remains only as `@prisma/orm-postgres`'s own required peer.

## 0.62.1

No changes in this release.

## 0.62.0

No changes in this release.

## 0.61.0

No changes in this release.

## 0.60.0

No changes in this release.

## 0.59.0

No changes in this release.

## 0.58.0

No changes in this release.

## 0.57.0

No changes in this release.

## 0.56.1

No changes in this release.

## 0.56.0

No changes in this release.

## 0.55.1

No changes in this release.

## 0.55.0

No changes in this release.

## 0.54.0

No changes in this release.

## 0.53.0

No changes in this release.

## 0.52.0

No changes in this release.

## 0.51.0

No changes in this release.

## 0.50.0

No changes in this release.

## 0.49.0

No changes in this release.

## 0.48.1

No changes in this release.

## 0.48.0

No changes in this release.

## 0.47.0

No changes in this release.

## 0.46.0

No changes in this release.

## 0.45.1

No changes in this release.

## 0.45.0

No changes in this release.

## 0.44.1

No changes in this release.

## 0.44.0

No changes in this release.

## 0.43.0

No changes in this release.

## 0.42.0

No changes in this release.

## 0.41.0

No changes in this release.

## 0.40.0

No changes in this release.

## 0.39.1

No changes in this release.

## 0.39.0

No changes in this release.

## 0.38.0

No changes in this release.

## 0.37.0

No changes in this release.

## 0.36.0

No changes in this release.

## 0.35.1

No changes in this release.

## 0.35.0

No changes in this release.

## 0.34.0

No changes in this release.

## 0.33.0

### Minor Changes

- f5ae34d: Application infrastructure now reaches request and job units with no forwarding. A module's `needs` list is optional: without it, what a module owes is inferred from its providers' `inject` records and its imports, and a root that leaves a port unsupplied is refused at `start`, naming the port. A `needs` list still states and checks an explicit boundary. A unit module reads whatever the application root provides, so the root no longer exports `Logger`, a database client or a configuration port for a unit's sake.

  Two placement rules are now enforced. A unit module that reads `Env` is refused at `start` (`UNIT READS CONFIGURATION — Env is application-scoped`), so configuration is parsed once, at boot. A unit module that provides a port the application scope already provides is refused (at boot for the modules a runtime lists, at the fork otherwise), since each unit would rebuild it; adding a member to one of the application's set ports stays allowed. The migration guide is the new how-to, _Share application infrastructure with units_.

  The bare starters are no longer public. `http` (`@btravstack/orpc-server`), `httpServer` (`@btravstack/http-server`), `amqp` and `temporal` left the packages' entry points, so a deployment root is always `HttpModule`, `GraphqlModule`, `AmqpModule` or `TemporalModule`. Each of those exports its runtime port for `start` to read, so no application writes that export by hand. A root that imported a bare starter becomes the matching module sugar, with the router, handlers or activities passed as its option.

## 0.32.0

No changes in this release.

## 0.31.0

No changes in this release.

## 0.30.1

No changes in this release.

## 0.30.0

No changes in this release.

## 0.29.0

No changes in this release.

## 0.28.0

No changes in this release.

## 0.27.0

No changes in this release.

## 0.26.0

No changes in this release.

## 0.25.0

No changes in this release.

## 0.24.0

### Minor Changes

- a247848: `Provider.class(id, { inject })` mints the base of a use case written as a class: the subclass is its own port, provider and service type, with its services typed on a protected `this.deps`. It replaces `Provider("Id")`, which is removed, along with `Provider`'s fourth type parameter. Every port slot now accepts a constructor of any arity.

## 0.23.0

### Minor Changes

- 4f6c649: `Provider("Id")({ inject, ...options })` mints the port it provides from what the arm builds and hands it back as `.port`, so a use case with one implementation no longer restates its shape in a separately declared port. `Provider` gains an optional fourth type parameter, the type of its `port` field.

## 0.22.0

No changes in this release.

## 0.21.0

No changes in this release.

## 0.20.0

No changes in this release.

## 0.19.0

### Patch Changes

- a525ecb: `Context.get` now reads back a service registered as `undefined` instead of reporting the port as missing. An ordinary `Provider(...)` on a set port no longer compiles; it used to type-check against the whole array and land it as one nested member. Contribute through `Provider.member`, as the refusal's marker says. `Config.provider(SetPort)(schema)` is refused the same way, through the newly exported `SetPortGate`.
- fb06cd9: Point the published DI README to its independent guide and getting-started tutorial.
- 4244b60: Align the affected starters' Node floors with their required dependencies and publish Temporal as ESM only. Bound cleanup after failed construction, preserve canonical entity projections and source compatibility with TypeScript 5.9, and document Prisma's first-use pool requirement.

## 0.18.0

No changes in this release.

## 0.17.0

No changes in this release.

## 0.16.0

### Minor Changes

- b468999: Closed the three open bugs from the 2026-09-16 audit. Each was silent: a
  wiring mistake that compiled, a metric that reported success, and a deploy
  that reported it had updated a schedule it had not.

  **Two distinct port classes sharing one id is a `WiringDefect` at plan, not a
  development-only warning.** Runtime identity is the id string, so a provider
  registered against one class silently answered a dependant holding the other —
  two packages each declaring `Port("Logger")`, or two copies of one package in
  one graph. `port.ts`'s `console.warn` is per module instance and skipped under
  `NODE_ENV=production`, which is exactly the case it could not see. The check
  walks every `deps` entry as well as every `provides`, because the dependency
  side is where the silent read happens, and it runs **after** the
  duplicate-provider check: a piece-mint helper (`api.HtmxGet(path)`,
  `api.OrpcController(contract, key)`) returns a fresh class per call and relies
  on the shared id to make two pieces at one path a duplicate provider, which is
  the diagnostic a slice author can act on. The old
  `"registered as both a set port and an ordinary port"` message is gone —
  `many` is read off the class, so that conflict is always two classes and this
  check names the cause instead.

  **A client-aborted HTTP request no longer records `ok 200`.**
  `ServerResponse.statusCode` defaults to `200` and nothing rewrites it when a
  socket dies, so a caller who walked away mid-body, and a `text/event-stream`
  the drain reset, both landed in the successes. The outcome now reads
  `response.writableFinished`, and `aborted` joins `method`/`answerer`/`status`
  as a fourth dimension — a boolean, so the cardinality argument for the other
  three is untouched — which is what separates a deploy's own stream resets from
  a genuine `500`.

  **An inbound `x-request-id` is adopted only if it matches `/^[\w.-]{1,128}$/`.**
  It was taken trimmed and otherwise unchecked, and it lands on every log line
  and every span, so a caller could send a megabyte of it or a newline. The
  `traceparent` path already validated; this is the same rule for the other
  header, and it subsumes the non-blank check.

  **An absolute-form request target routes to its mount.** `GET
  http://host/rpc/x`, which some forward proxies send, was split on `?` and
  prefix-matched, so it matched no answerer and took the runtime's own `404`.
  Routing now reads `URL.parse(request.url, "http://x").pathname` — `URL.parse`
  rather than `new URL`, so a target no parser accepts cannot throw out of the
  request callback into the kernel's uncaught handler.

  **`ensureSchedule` reconciles the action's `workflowType` and `args`, and
  `policies`, not `spec` alone.** The rationale for preserving them said the
  handle's `update` validates nothing; measured against
  `@temporal-contract/client@8.0.0-beta.9`, it validates `action.args[0]` against
  the named workflow's input schema and answers `WorkflowValidationError` — which
  was already in this function's error union. So the caution bought exactly the
  failure it meant to prevent: a deploy that changed the workflow's arguments
  answered `"updated"` while the server kept firing the old action. `state` is
  still preserved (an operator's pause survives a deploy), and so are `memo`,
  `searchAttributes` and the action's optional overrides — rebuilding the action
  wholesale means reproducing `create`'s own assembly here, which is a copy that
  drifts.

## 0.15.0

### Minor Changes

- 5accb9b: `NeedsGate`'s marker names both fixes, because two readers meet it in different
  places:

  ```text
  UNDECLARED NEEDS — name it in `needs` (a slice), or import/provide it (a root)
  ```

  A slice names the port in `needs` and lets whoever composes it supply one. A
  composition root has nobody above it, so naming it there moves the complaint one
  line down to `start`'s own `UNSATISFIED DEPENDENCIES` and changes nothing else.

  Measured on a beginner's first `HttpModule`: this gate fires **first**, at the
  module call, and the one that names the real fix for a root fires below it — so
  the old sentence sent a root author the wrong way, twice.

## 0.14.0

No changes in this release.

## 0.13.0

### Minor Changes

- 4808582: **Breaking.** `StartOptions.unit` is removed. A runtime forks the unit scope
  itself: a unit's work receives a `UnitHost` — `{ ctx, fork }` — and
  `fork(module, seed)` builds `module` the runtime chose over the application
  context plus a seed, torn down by the kernel when the unit settles, inside
  the unit as before.

  Each starter binds its own module instead, on its own options —
  `http({ unit: { anonymous } })`, `amqp({ unit: { message } })`,
  `temporal({ unit: { activity } })` — and forks it where it handles the
  request, the delivery or the activity. There is no separate gate for a bound
  module's own unmet needs: they join the starter's ordinary `Needs` channel,
  exactly like an import's, and surface through `start`'s existing
  `UNSATISFIED DEPENDENCIES` diagnostic.

  `HttpAnswerer.handle` gains a fourth parameter, `host: UnitHost<never>` —
  appended rather than inserted, so an answerer that does not fork is unchanged.
  `testRuntime` is generic over the module bound on `unit`, and what that module
  needs joins `TestRuntime.module`'s own `Needs`, so a test composition that
  cannot satisfy it is refused at `start` rather than on the first `submit()`.

  `Module.forkScope` accepts a typed `seed` — entries seeded from outside the
  module tree are subtracted from the gate the same way the parent's own
  exports are — though no starter seeds anything yet; each forks with `[]`.
  `testRuntime(name, { unit })` forks per submitted unit; `bootFixture` no
  longer takes `unit`.

  `UnitSpanModule` moves with them: it is no longer composed as `start`'s
  `unit`, but bound on a starter's own option — `unit: { anonymous:
  UnitSpanModule }` — and forked by the runtime around every unit it opens.

  Behaviour change: both HTTP answerers now fork **exactly once dispatch has
  cleared every guard**, so a request that never reaches a handler never opens
  a unit scope — the runtime's own `404`, a request oRPC's schema refuses before
  dispatch, one `principalMiddleware` refuses, and an htmx request refused by
  auth or by body validation. For a consumer whose unit module provides a
  request-scoped logger, those four now log nothing where they used to log a
  request's worth of lines.

## 0.12.0

## 0.11.0

## 0.10.0

## 0.9.0

### Minor Changes

- 22a90fc: feat(di)!: a provider declares its dependencies as a required `inject` key

  `Provider(Port)(deps, arm)` is now `Provider(Port)({ inject: deps, ...arm })`,
  one signature instead of two overloads discriminated by argument count. Every
  mint built on it moves with it — `Provider.member`, `Config.provider`,
  `api.OrpcController`, `api.OrpcRouter`, `api.HtmxGet`/`HtmxPost`,
  `HttpAuthenticator`, `AmqpHandler`/`AmqpHandlers`,
  `TemporalWorkflowActivities`/`TemporalActivities`. The array-of-pieces arm on
  the three composing forms is unchanged.

  `inject` is **required**. Optional, a mistyped key (`injec:`) is not caught by
  excess-property checking inside the arm union, so it would silently become a
  no-deps provider and fail later as di's unmet-dependency defect instead of at
  the call; required, the diagnostic names the property. A provider with no
  dependencies writes `inject: {}`, and its factory is handed one empty services
  record rather than no arguments.

  Migration is mechanical:

  ```diff
  -Provider(OrderRepository)(
  -  { db: OrderDatabase },
  -  { sync: ({ db }) => prismaOrderRepository(db) },
  -);
  +Provider(OrderRepository)({
  +  inject: { db: OrderDatabase },
  +  sync: ({ db }) => prismaOrderRepository(db),
  +});

  -Provider(AppConfig)({ value: { dbUrl } });
  +Provider(AppConfig)({ inject: {}, value: { dbUrl } });
  ```

## 0.8.0

### Minor Changes

- 525ab53: htmx fragments: a second `HttpHandler` answerer, serving `Html` escaped by default.

  `html`/`raw` (`Html`, an object rather than a bare string) escape every
  interpolation by default; `raw(markup)` is the one way past the escaping, a
  visible act at the call site. The escaping is context-blind: it protects
  element text and a quoted attribute value, and nothing else — an unquoted
  attribute, an attribute name, a URL scheme and `<script>`/`<style>` contents
  are the caller's own responsibility.

  `api.HtmxGet(path, options?)` and `api.HtmxPost(path, options?)` mint a route
  straight from its path — no contract in between. `options.requires`, typed
  exactly as an oRPC procedure's `authenticated()` mark, gives a route the same
  principal and the same 401/403 path as a procedure. It is **not** an oRPC
  contract: a browser navigation is not an RPC call, so a route answers `Html`
  rather than a typed envelope, and its errors are the slice's own to recover
  into a rendered fragment rather than a declared union a client branches on.
  `HtmxPost` additionally takes `options.input`, the Standard Schema that
  validates the decoded form body. `ParamsOf<Path>` extracts a path template's
  `:name` segments at the type level.

  `api.HtmxFragments([piece, …])` composes an array of `HtmxGet`/`HtmxPost`
  pieces into one port, keyed by index. `htmx({ prefix? })` is the answerer, a
  second `HttpHandler` member alongside `orpc()`.

  `HttpModule({ router?, fragments?, fragmentsPrefix?, … })` composes a router,
  fragments, or both — supplying neither is refused at the call against a
  "SERVES NOTHING" gate. A scheme shared between the two is deduplicated by
  reference before it reaches `provides`; `HttpModuleOptions`'s leading generic
  parameters go from three (`RouterError, RouterNeeds, Auth`, when `router` was
  required) to two (`Router, Fragments`, both optional) for this.

  Limitations ship stated rather than discovered: the POST body decodes through
  `Object.fromEntries`, assumed `application/x-www-form-urlencoded` with no
  `content-type` check, so a `<select multiple>` or a checkbox group keeps only
  the last value and a JSON body reads as one garbage key; route order is the
  composition root's — an unmarked route declared before a marked route whose
  path can also match the same request answers it, with no authentication run;
  a route always answers `200` on success, so `HX-Redirect`, `HX-Trigger`,
  `HX-Retarget` and `HX-Reswap` are unreachable and a route cannot answer its
  own `404` or `422`; and every `200` carries `Cache-Control: no-store`,
  unconditional, since the package has no way to know a route's output is safe
  for a shared cache to keep.

- a38697e: The authentication walk and the socket half are reusable by a second answerer.

  `resolvePrincipal(requirements, authenticators, headers)` is the walk oRPC's
  `principalMiddleware` used to hold — requirements in declared order, the scope
  comparison, the grant brand test — answering an `AsyncResult` instead of
  calling oRPC's `next()`. `principalMiddleware` is now the oRPC adapter over it.
  A second protocol therefore shares one scope check rather than copying it.

  `httpServer(options)` is the socket, runtime and configuration with **no**
  answerer; `http(options)` is `httpServer(options)` plus `orpc(options)` and is
  unchanged in both behaviour and signature. This is what makes a graph serving
  only fragments expressible: it would otherwise have had to compose `http()`
  and declare an oRPC router it does not have.

  `UnderScoped` is exported: the `403` case, distinct from `Unauthenticated`'s
  `401`. It was already tracked inside the walk and collapsed at the end.

- 06ba8c7: `HttpHandler` is a set port, so HTTP can carry more than one protocol.

  It was a single function, and its own TSDoc said why: "there is one way to
  answer HTTP here, oRPC, so nothing outside this package provides or names it."
  That was true of the package and is no longer the intent — GraphQL and htmx
  fragments are coming, and neither is an oRPC procedure.

  ```ts
  type HttpAnswerer = {
    readonly prefix: `/${string}`;
    readonly handle: (request, response, signal) => PromiseLike<unknown>;
  };
  ```

  Every protocol served in the process contributes one member, and the runtime
  routes each request to the one whose prefix matches **longest**. `/rpc` owns
  `/rpc` and everything under it; a `/` fragment answerer takes the rest.

  ## Why routing rather than a chain

  A graph holds exactly one runtime (thesis #1), so several protocols cannot be
  several runtimes — they are several answerers under one. The open question was
  how a request finds its answerer. A chain of "answer or decline" would have
  made ordering a property of provider registration across modules, visible in no
  single line, and would have needed the matched signal the port deliberately
  discards. Longest-prefix routing needs neither: nesting is the expected shape,
  so there is nothing to order.

  - A mount point is a **path segment**, not a string prefix — `/rpc` does not
    own `/rpcx`.
  - A trailing slash is the same mount, so `/rpc` and `/rpc/` collide, and two
    answerers on one mount is a `RuntimeStartFailed` at `listen` rather than a
    coin toss.
  - A path no mount covers is the runtime's own `404`, written before any
    answerer is consulted. A path a mount does cover, whose answerer declines, is
    the same `404` it always was — oRPC's behaviour is unchanged.

  ## What a composition root has to change

  **`HttpRuntime` now resolves `HttpHandler`**, because a member contributed by a
  sibling module is not visible from inside the starter's own — `resolves` is the
  kernel's existing mechanism for what a runtime reads out of the application
  context. So the root must export it:

  ```ts
  Module("OrderApi")({ imports: [http()], exports: [HttpRuntime, HttpHandler] });
  ```

  `HttpModule` adds it for you, and `start`'s `UNSATISFIED RUNTIME PORTS` names
  the port when a hand-written root forgets — that arm had no shipped starter
  declaring anything until now.

  `HttpHandler` is exported from the package for the first time, since a second
  protocol's package has to name it.

  ## An answerer outside a contract is public

  `@btravstack/contract`'s marker is what says which scheme protects an oRPC
  procedure. A GraphQL operation or an HTML fragment has no such statement, so
  its routes are public unless the answerer brings authentication of its own —
  exactly as an unmarked procedure is public, and with the same absence of a gate
  for "you forgot". What the common way across protocols should be is #179's
  question, and is deliberately not answered here.

- e749953: `HttpController` and `HttpRouter` are renamed `OrpcController` and `OrpcRouter`.

  A name is qualified by the half it implements — the rule that made the package
  `http-server` rather than `http`, applied one level down. `HttpHandler` became a
  set port carrying several protocols, and the oRPC pieces were the only ones
  still claiming the umbrella: the answerer factories were already `orpc()` and
  `htmx()`, and the htmx pieces were already `HtmxGet`/`HtmxPost`/`HtmxFragments`,
  while the oRPC pieces read as the transport's own. `HttpRouterPort` held an
  oRPC `Router` — the HTTP router is `HttpHandler`, which routes each request to
  the answerer whose prefix matches longest.

  The line the rename draws: `Http*` is the **transport** — `HttpRuntime`,
  `HttpModule`, `HttpConfig`, `HttpHandler`, `defineHttp`, `http()`, all
  unchanged — and a protocol prefix is **one answerer's pieces**,
  `OrpcController`/`OrpcRouter` beside `HtmxGet`/`HtmxPost`/`HtmxFragments`, and
  whatever GraphQL brings next.

  Migration is two identifiers, including the di port id `"HttpRouter"` and the
  controller port-id prefix `"HttpController:"`, which become `"OrpcRouter"` and
  `"OrpcController:"`:

  ```text
  api.HttpController(contract, path)  →  api.OrpcController(contract, path)
  api.HttpRouter(contract)([…])       →  api.OrpcRouter(contract)([…])
  HttpRouterPort                      →  OrpcRouterPort
  ControllerKeyOf / ControllerPortOf  →  unchanged
  ```

  The `"UNCOVERED CONTROLLERS — …"` and `"OVERLAPPING CONTROLLERS — …"` gate
  markers are unchanged: only the `Http` prefix was the lie, "controller" was
  never one.

- e34d7a8: htmx fragments: the contract kind is deleted, routes declare themselves.

  `defineFragments`, `FragmentRoute`, `FragmentsContract` and
  `api.HtmxController(fragments, key)` are gone. A contract earns a package
  when a client consumes it — an oRPC procedure gets one because `@orpc/client`
  reads it to build a typed call. A fragment has no client: a browser navigates
  and htmx swaps the response in, so there was never a consumer for the shape
  to serve.

  `api.HtmxGet(path, options?)` and `api.HtmxPost(path, options?)` mint a route
  straight from its path, `options.requires` typed exactly as an oRPC
  procedure's mark; `HtmxPost` also takes `options.input`, the Standard Schema
  that validates the decoded form body (`GET` has no `input` field at all).
  `api.HtmxFragments([piece, …])` composes an array of them, keyed by index
  rather than a contract's key space.

  Two gaps the contract shape carried are closed by this shape rather than
  patched: an ungrantable scope on `requires` now fails the same
  `"UNGRANTABLE SCOPE"` compile-time check an oRPC contract gets, checked at
  each route's own mint instead of only at runtime (#184) — narrowly: the gate
  fires on the literal `requires` given at the mint, and a value first widened
  to `Requirements`, or a route record hand-built without the factories,
  bypasses it and falls back to the runtime walk, a `403` rather than an
  admission; and a piece minted over a marked route composed under an
  unrelated unmarked slot has no second contract instantiation left to
  construct it from, so that hole closes by construction rather than by a new
  gate (#185).

## 0.7.0

### Minor Changes

- 419a9d5: CORS, body limits and response compression are options on `http()` and
  `HttpModule` rather than `plugins` lines — and every framework scalar a
  deployment could reasonably vary is now a configuration field, pinned by its
  option.

  ```ts
  export const OrderApi = HttpModule("OrderApi")({
    router: orderRouter,
    cors: { origin: "https://orders.example", credentials: true },
    bodyLimit: 5_000_000,
    compression: true,
  });
  ```

  `true` takes the underlying oRPC plugin's own defaults; a record is that
  plugin's own options type verbatim — `CORSHandlerPluginOptions`,
  `ResponseCompressionHandlerPluginOptions` — never a `Record<string, unknown>`
  bag. `plugins` stays for every oRPC plugin these three do not name.

  ## Eight new variables, each pinned by its option

  The option is what a test or a settled decision fixes; the variable is what a
  deployment sets. `Config.pinned` decides between them per field — explicit
  beats environment beats default — exactly as `PORT` and `HOST` already worked.

  | Variable                                               | Default           | Bound by                                  |
  | ------------------------------------------------------ | ----------------- | ----------------------------------------- |
  | `PRE_DRAIN_DELAY_MS` / `DRAIN_TIMEOUT_MS`              | `5000` / `20000`  | the kernel                                |
  | `HTTP_BODY_LIMIT`                                      | `1048576`         | `http()` — `0` is unbounded               |
  | `HTTP_CORS_ORIGIN`                                     | unset (off)       | `http()` — a comma-separated list, or `*` |
  | `HTTP_COMPRESSION`                                     | `false`           | `http()`                                  |
  | `TEMPORAL_GRACE_PERIOD_MS` / `TEMPORAL_FORCE_AFTER_MS` | `10000` / `15000` | `temporal()`                              |
  | `AMQP_CONNECT_TIMEOUT_MS`                              | `5000`            | `amqp()`                                  |

  The drain timings are the reason this shape matters: they have to agree with
  the pod's `terminationGracePeriodSeconds`, which lives in the manifest — so
  they belong beside it rather than compiled into the image. The same is true of
  a CORS origin, a body limit and Temporal's shutdown budget.

  **Every variable carries its starter's prefix** — `HTTP_`, `TEMPORAL_`, `AMQP_`,
  `STORAGE_S3_` — because several starters share one process, and a bare
  `BODY_LIMIT` is a name the next starter would also want. The exceptions are
  names the ecosystem already owns and a platform injects (`PORT`, `HOST`,
  `DATABASE_URL`, `REDIS_URL`, `SMTP_URL`, `LOG_LEVEL`), plus the kernel's own
  three, since a process has exactly one kernel.

  `@btravstack/config` gains **`Config.boolean`** for the flags: `true`/`false`,
  `1`/`0`, `yes`/`no`, `on`/`off`, case-insensitive. Anything else is an error
  rather than a falsy reading — a deployment that wrote `HTTP_COMPRESSION=enabled`
  meant to turn it on.

  Three things stay composition-time on purpose: a **shape** (`plugins`, a CORS
  record's allowed headers), because an environment carries strings; a **graph
  decision** (`instrumented`), because it changes what is built; and
  `securityHeaders`, because a deployment that can silently turn
  `x-frame-options` off is a footgun the other policies are not.

  ## Consequences
  - `HttpConfig` is `{ port, hostname, bodyLimit, corsOrigin, compression }`,
    `TemporalConfig` gains `{ gracePeriodMs, forceAfterMs }`, and `AmqpConfig`
    gains `{ connectTimeoutMs }`. Anything in the graph may read them.
  - **`AMQP_CONNECT_TIMEOUT_MS` defaults to 5 s where the library defaults to
    30**: thirty seconds is longer than most orchestrators wait before
    restarting the pod, so an unreachable broker is now reported rather than sat
    on.
  - A malformed `PROBE_PORT`, `PRE_DRAIN_DELAY_MS` or `DRAIN_TIMEOUT_MS` is one
    `RuntimeStartFailed` with `runtime: "kernel"` (it was `"probes"`) whose
    `ConfigInvalid` names **every** variable that was wrong — one round trip for
    the operator. A probe _bind_ failure is still `runtime: "probes"`.
  - `HttpOptions`, `TemporalTuning` and `AmqpTuning` are each spelled once and
    intersected into the module sugar's options, which now forwards the whole
    record instead of field by field. An option the sugar forgets to forward can
    no longer exist — which is what this issue was about.

  ## `bodyLimit` defaults on, and the other two default off

  An unbounded body is a trust boundary, where CORS and compression are policy a
  framework guessing is worse than one staying quiet. Over the limit is oRPC's
  `PAYLOAD_TOO_LARGE`, decided on `content-length` when one is sent and while
  streaming otherwise. `bodyLimit: false` — or `BODY_LIMIT=0` — is the previous
  unbounded behaviour.

  `compression` is the **response** half. Request decompression stays a
  `plugins` line: inflating a body before the limit measures it is a decision an
  application should make in the open.

  **CSRF stays a `plugins` line, and the claim was narrowed to say so.**
  `packages/http-server/CLAUDE.md` stated CORS, body limits, compression, CSRF,
  security headers and authentication were all "handler configuration, not a
  middleware slot" while the code shipped that for two of the six. oRPC's CSRF
  protection only bites on a request carrying a `SameSite` cookie, and this
  package configures no cookies, so it becomes an option when they arrive.

## 0.6.0

### Minor Changes

- d6c035a: Health checks: a module declares one, the kernel serves them at `/healthz`.

  ```json
  {
    "status": "unhealthy",
    "components": [
      { "name": "cache", "status": "healthy" },
      {
        "name": "database",
        "status": "unhealthy",
        "reason": "connection refused"
      }
    ]
  }
  ```

  `@btravstack/cache`, `@btravstack/storage` and `@btravstack/prisma` each
  contribute a check. An application composing them wires nothing: one unhealthy
  component makes the whole application unhealthy, and the report names every
  component rather than stopping at the first failure.

  **`Port.many`/`Provider.member` are back in `@btravstack/di`.** They were
  removed because an audit found no consumer — true then, and false as soon as a
  second feature wanted the shape. A set port is what lets a starter DECLARE a
  check rather than register one: a registry the kernel handed out would
  type-check whether or not the call was ever made, so a starter that forgot
  would compile and report healthy forever.

  A set port nobody contributed to now resolves to `[]` rather than throwing —
  the behaviour both di reference pages already documented, and which an
  application composing no starter hits immediately.

  **`/healthz` does not gate `/readyz`.** Readiness removes a pod from its
  Service's endpoints, so failing it on a dependency several replicas share takes
  every replica out at once and turns a degraded system into an outage. The
  kernel reports; an operator decides what a `503` there means.

  `@btravstack/mailer` contributes no check: its port offers only `send`, and a
  probe that delivers mail is not a probe. A cheap `verify()` belongs to the SMTP
  adapter, and can be added there without changing this shape.

  `PrismaLike` now requires `$queryRaw` — every generated Prisma client has it,
  and the check needs the server to answer something rather than trusting a
  pooled client's idea of "connected".

- b905a31: A starter offers its OpenTelemetry instrumentation; composing `otel()` registers it.

  `@btravstack/core` declares an `Instrumentations` set port. A package
  contributes a loader, `() => Promise<unknown>`; `@btravstack/observability/otel` loads every
  contribution and hands it to the `NodeSDK`. Composing a starter **declares**
  what can be instrumented, and composing `otel()` is what turns it on — the
  Spring Boot starter shape, in one port.

  `@btravstack/prisma` is the first contributor. Engine tracing used to be
  enabled while the client was built, whether or not an SDK existed; it is now
  offered, so a graph with no `otel()` never loads `@prisma/instrumentation` at
  all.

  **This does not weaken the preload rule.** `@opentelemetry/auto-instrumentations-node/register`
  still has to be preloaded before the libraries it patches are imported, and no
  provider can promise that. The rule was always about instrumentations that
  patch module loading — one whose `enable()` sets a helper the library reads per
  call has no such ordering requirement, and those are what `otel()` registers.

  `load` is async and answers `undefined` rather than failing, because the
  package supplying the instrumentation is an optional peer the consumer may not
  have installed. The contributor logs the skip, since it is the one that knows
  why.

  `otel()` contributes a member of its own that loads nothing — a collector
  depending on a set port nothing provides is an unmet dependency both at plan
  time and in `Needs`, and Guice's `newSetBinder` declares the empty set for the
  same reason.

  `Tracer` leaves `@btravstack/prisma`'s instrumented `needs`. It was there for
  ordering, to get the SDK up before the instrumentation was enabled; the SDK now
  does the registering, so the ordering is inherent. `Meter` still orders the
  client after `otel()`.

### Patch Changes

- 1427b48: Internal spelling only, no behaviour change: `Ok(v).toAsync()` and
  `Err(e).toAsync()` are now the pre-lifted `OkAsync(v)` / `ErrAsync(e)` the
  repository's own convention asks for, and a nullable lookup is `fromNullable`
  rather than a hand-written ternary.

## 0.5.0

### Minor Changes

- c118a74: Raise the published Node floor to `>=22`, and use `Promise.withResolvers`.

  Node 20 reached end of life on **2026-04-30**. Every line that still receives
  security fixes — 22, 24, 26 — satisfies `>=22`, so this drops a promise rather
  than a supported runtime.

  **The old floor was never provable.** CI runs the dev toolchain, and pnpm 11
  needs `node:sqlite`, which Node 20 does not have — so no job here could ever
  execute the line `>=20` named, and `ci.yml` said so in a comment. The new floor
  sits on the same major as the matrix's `22.22` row, so the promise is exercised.

  The knock-on is `@btravstack/core`'s: `createDeferred` was an eight-line shim
  for a primitive the platform ships as `Promise.withResolvers`, held back only
  by the floor. It is gone, along with `src/deferred.ts`. `Deferred` was never
  exported, so no public surface moves — the only visible change is the
  `engines` field.

  `packages/core` raises its `lib` to `ES2024` for this, alone in the repository
  and commented where it happens; the shared `@btravstack/tsconfig` base stays on
  `ES2023` until a second package needs otherwise.

### Patch Changes

- b921945: Four consistency fixes across the family, found by auditing the thirteen
  packages against each other rather than each on its own.

  **`@btravstack/mailer`'s telemetry namespace was split down the middle.** The
  counter was `btravstack.mailer.sends` while its span attributes were
  `btravstack.mail.recipients` / `.subject` — two prefixes for one package.
  `cache` and `storage` each use one throughout. It is `mail` now, everywhere:

  |            | before                    | after                        |
  | ---------- | ------------------------- | ---------------------------- |
  | counter    | `btravstack.mailer.sends` | `btravstack.mail.operations` |
  | attributes | `{ outcome }`             | `{ operation, outcome }`     |
  | span       | `mailer.send`             | `mail.send`                  |

  The counter is renamed rather than aliased, and the shape now matches
  `cache.operations`, `storage.operations` and `database.operations` — three said
  `operations` with an `operation` attribute, one said `sends` with neither, so a
  dashboard could not group them. **A dashboard reading the old name needs
  updating**; that is the cost of doing it before more people have one.

  **`@btravstack/di` had no coverage gate.** Every other published package
  enforces 100% lines and functions; the container — the package everything peers
  on — was measured at 99.38% lines and 97.18% functions with nothing failing.
  It has its own `vitest.config.ts` now, which is what `vitest.shared.ts`'s own
  comment says a workspace needing more should do. Three tests close the gap: the
  production early-return in the duplicate-port-id warning, `createScope`'s
  default teardown reporter, and the nullish guards that read a forged `Context`
  as empty. `Context`'s phantom variance marker is `/* v8 ignore */`d, since it is
  uncallable by design and the alternative was a weaker gate on the container.

  **`@btravstack/prisma` had a type-test gate that checked nothing** — a
  `test:types` script and a `tsconfig.test-d.json` with no `*.test-d.ts` file to
  run against, so it passed vacuously. It pins six things now, each with mutual
  assignability so a needs list that GAINS a port fails too: the port carries the
  application's own client type, the port id carries its name, the instrumented
  arm needs exactly `Env | Logger | Meter | Tracer`, `instrumented: false` needs
  exactly `Env`, the error channel is the config's unwrapped, and a client with no
  `$disconnect` is refused.

  It also moves to the `exclude` + chained-`tsc` arrangement `core`, `di`,
  `http-server`, `amqp-worker` and `temporal-worker` already use, rather than the
  one `cache`, `mailer` and `storage` use. Both check the files; only the first
  permits `type _X = Expect<…>` aliases, which `noUnusedLocals` rejects under the
  second.

## 0.4.0

## 0.3.0

### Minor Changes

- 6f964fa: A module declares what its own providers expect from outside

  `Module(name)({ … })` takes a fourth list, `needs`. A port **this module's own
  providers** read, and that nothing here satisfies, must be named there; anything
  they owe and it does not name is refused at that call, with the port in the
  message:

  ```
  Property '"UNDECLARED NEEDS — name it in `needs`"' is missing in type
    '{ provides: [...]; exports: [...]; }' but required in type
    '{ readonly "UNDECLARED NEEDS — name it in `needs`": Logger; }'.
  ```

  Before this, a need nothing local satisfied simply travelled to whoever
  composed the module, and a composition root could satisfy an imported module's
  dependency without that module ever mentioning it — measured: a slice's
  provider received the root's service while importing nothing at all. A slice
  directory could not be read on its own.

  `needs` is the explicit stand-in for NestJS's `@Global`, which this container
  does not have and now does not need: the port is named, the supplier is not, so
  the slice still composes into any root that answers it.

  **An import's own needs are not the importer's to re-declare.** They are already
  published in the import's type, and the entry point still refuses a root that
  has not discharged them — so the declaration lands on the feature that reads the
  port, once, rather than on every module between it and the root. That is
  `ConfigModule.forFeature`'s shape reached without a global: `DatabaseModule`
  says `needs: [Env]` because it reads `DATABASE_URL`, and the persistence modules
  and slices that import it say nothing.

  `Scope` is exempt — nothing can provide it, and the entry point discharges it.

  The three starter sugars — `HttpModule`, `AmqpModule`, `TemporalModule` — take
  `needs` too and re-declare the gate over their augmented tuples, so a
  composition root written with a sugar is checked exactly like a bare
  `Module(name)`.

  `@btravstack/di` additionally exports `NeedsGate` and `Unmet`, which a package
  offering its own shaped module needs in order to re-declare the gate.

- 76f58c4: The last mute diagnostics speak. `Module.build`, `Module.scoped` and
  `Module.forkScope` gate unmet dependencies with `DependencyGate`, a marker
  intersected onto the `module` parameter, and `tapped` gates an unexported
  port with `TapGate` on its `ports` array — replacing the conditional rest
  tuples whose failure was a bare arity line (`Expected 3 arguments, but got
  1.`) that named neither the label nor the port. The message now ends on what
  is missing: `required in type '{ readonly "UNSATISFIED DEPENDENCIES — nothing
  provides": Cfg; }'`. Every gate a composing application meets is now the same
  marker mechanism, and every one prints a name. The phantom rest arguments are
  gone from the signatures; nothing could ever pass values for them.
- 41aa1fb: `Module(name)({ exports })` now accepts a provider as well as a port class,
  normalising it to `provider.port` when the module is built:

  ```ts
  export const OrdersSlice = Module("OrdersSlice")({
    provides: [ordersController],
    exports: [ordersController], // was: [ordersController.port]
  });
  ```

  Both forms mean the same thing and may be mixed in one array — the `Exports`
  channel comes out identical, so `start`'s gate, the unmet-dependency gate and
  `Context<X>` are unaffected. Purely additive: exporting a port class is
  unchanged.

  It matters most where there is no class to name: `HttpController(contract,
  path)`, `Config.provider(name)(schema)`, `HttpRouter(contract)(…)`,
  `TemporalActivities` and `AmqpHandlers` all mint their own port and hand back a
  provider carrying it.

- f615282: The testing half of "swapping an adapter is composing a different module".
  `@btravstack/testing`'s `overridden(module, overrides)` substitutes named
  providers into the real composition root — the seam composition cannot
  reach, since nothing can be layered over a graph that already provides a
  port. Its primitive is `@btravstack/di`'s one deliberately test-facing
  export, `overrideProvider`: at plan time the override replaces the base
  provider (which is never constructed), an override with nothing to override
  is a loud `WiringDefect` — the drift gate a hand-maintained parallel root
  never had — and two overrides for one port stay the duplicate defect.
  Production composition stays override-free by convention.
- b8fdee9: The `Unmet` type is gone from `@btravstack/di`

  Its documented purpose — a shaped module re-declaring the gates with it — was
  impossible to serve: declaration emit keeps the alias unreduced, and the
  unreduced form names imported modules' internal ports (TS2883 on the first
  consumer that exports a composition root), which is why every in-repo sugar
  already inlined the computation instead. Inline it; `NeedsGate` is unchanged
  and still exported.

  Internal trims alongside, none of them surface: `@btravstack/http-server` no longer
  memoises scheme ports (di resolves by id, so a fresh class per call is the same
  lookup — measured), and `HasMark`, `authenticatorPort` and `Http.authenticators`
  now carry TSDoc naming the external consumer each exists for, so their lack of
  an in-repo caller stops reading as dead surface.

- d5be140: `Runtime.needs` is `Runtime.resolves`

  Two different `needs` in one framework was one too many. di's `Module` has a
  `needs` — what a composition root supplies it — and the kernel's `Runtime` had
  one too, meaning something else entirely: the ports the runtime reads back out
  of the built application context. They never appear in the same object, which
  is exactly why the collision was easy to miss and easy to misread.

  ```ts
  const runtime: Runtime<typeof Clock> = {
    name: "ticker",
    resolves: [Clock],
    start: (host) => OkAsync(serving),
  };
  ```

  The type parameter is `Resolves` rather than `Needs` throughout —
  `Runtime<Resolves, Info>`, `RuntimeHost<Resolves>`, `RunUnit<Resolves>` — and
  `start`'s gate sentence follows:
  `"UNSATISFIED RUNTIME PORTS — the runtime resolves a port the module does not export"`.

  Every shipped runtime declares `resolves: []`, so an application that composes
  `http()` / `temporal()` / `amqp()` and never writes a runtime by hand is
  unaffected. A **hand-rolled** runtime renames one field.

  The array is still never read at run time — it exists so `Resolves` is
  inferable from the value, and `start`'s gate checks it against the module's
  exports.

- 3bf4036: A contract may name a scope only if its scheme can grant it

  `HttpRouter(contract)` now refuses a contract declaring a scope outside the
  vocabulary its scheme's authenticator was minted with, and the diagnostic ends
  on the offending scope:

  ```
  Property '"UNGRANTABLE SCOPE — its scheme's authenticator cannot grant it"' is
    missing in type 'Authenticated<…, [{ user: ["order:export"] }]>' but required
    in type '{ readonly "UNGRANTABLE SCOPE — …": "order:export"; }'
  ```

  Before this, nothing tied a contract's scope **strings** to what a scheme could
  actually grant. A typo — or a scope asked of a scheme declared with no
  vocabulary at all — compiled, passed every check, and then refused every caller
  on that route with a permanent `403` and no diagnostic anywhere.

  A requirement naming no scopes costs nothing, which is the common case. The
  check is the sibling of the scheme-**name** check di already performs by leaving
  an unknown scheme's port unmet.

### Patch Changes

- 4499df1: A comment earns its line, or it goes

  A quarter of the TypeScript in this repository was comment, and one line in ten
  an inline essay — so a reader looking for the code had to skim past the reasons
  for it. `CLAUDE.md`'s "comment density: sparse" bullet now carries a test: a
  comment earns its line only if it guards a specific line against a plausible
  "simplification", states a symbol's contract as TSDoc, is a directive with a
  reason, or is a `GIVEN`/`WHEN`/`THEN` marker.

  No API changes. What consumers see is the TSDoc these packages ship in their
  declarations: shorter, and stating each symbol's contract rather than the
  history behind it, which lives in the repository and on the documentation site.

- 31f70f7: The repository is `btravstack/btravstack`, so every package's `homepage`,
  `bugs.url` and `repository.url` points there. GitHub redirects the old slug, so
  nothing was broken — but published metadata that names a repository should name
  the one it lives in.

## 0.2.0

### Minor Changes

- b56501f: Remove `Port.many` and `Provider.member` from `@btravstack/di`, and `withApp`
  from `@btravstack/testing`.

  Set ports had no consumer: not one of the eight packages or ten example
  workspaces declared one. The exemption they needed had rippled into the
  container's levelling pass, which kept two count maps and a provider-identity
  `Set` so a set port's later members were not dropped once the first landed;
  readiness is now one membership test. Gone with them: the `MANY` brand,
  `ManyPortClass`, `MemberOf`, and the "registered as both a set port and an
  ordinary port" wiring defect.

  `withApp` was the callback harness that predated `bootFixture`, which does the
  same job — start, stop on every exit path, rethrow a shutdown `Defect` — inside
  the `test.extend` protocol the Test conventions mandate. Every example and
  every starter already used `bootFixture`; only the kernel's own four invariant
  specs still called `withApp`, and they now take the `boot` fixture.

### Patch Changes

- 9ca73c5: `AnyModule`, `AnyProvider` and `Exportable` — the constraints
  `Module(name)({ imports, provides, exports })` puts on its three tuples — are
  exported as types, so a package offering a shaped module (a starter's
  `HttpModule(name)({ router, imports, provides, exports })` sugar, which appends
  its own import and export to what the application wrote) can constrain its
  tuples the same way and hand them to `Module(name)({...})` itself, whose
  return type is then the sugar's, spelled once. `PortClassOf<Id, Service>`
  (`{ portId: Id; new (): PortInstance<Id, Service> }`) is exported as the one
  nameable type of a port class declared inside a helper — what
  `Config.provider(name)(schema)`, `HttpRouter`, `TemporalActivities` and
  `AmqpHandlers` return as `provider.port`, and what a starter spells its own
  fixed port through.

  `Provider(port)(deps, arm)` now returns `Provider<P, E, N> & { readonly port:
  typeof port }` — the provider carries the port class it was declared for,
  typed, so a helper that returns a provider on a port it owns (a starter's
  `HttpRouter(contract)(deps, arm)`, `Config.provider(name)(schema)`) hands back
  one value and `provider.port` is what a dependent lists in its deps. Purely
  additive. `PortInstance` is exported as a type for the same reason: a provider
  over a port declared inside a helper needs a nameable declared type when a
  consumer exports it (naming the instance type forges nothing — the brand keys
  stay private).

## 0.1.0

Initial release.

A module-based dependency-injection container for TypeScript. **Ports** are the
vocabulary an application defines for what it needs, **providers** bind a port to
one concrete construction at a single edge, and **modules** group providers while
declaring what they import and what they let anyone else see. Every fallible
construction returns an `unthrown` `Result` rather than throwing.

Wiring mistakes are compile errors — a missing dependency, an internal port
leaking out of a module, a re-export of something never imported. The two that
types cannot catch, a cycle and two providers registered for the same port, are
raised as defects before any factory runs.

### The surface

- **`Port(id)<Service>`** declares a port as a nominal token:
  `class OrderRepository extends Port("OrderRepository")<Shape> {}`. Identity is
  the token, not the shape, so two ports with identical services stay distinct.
  `Port.many(id)<Member>` declares a set port that several providers contribute
  to — a plugin registry, a list of health checks — and reading it returns every
  contribution, accumulated across module boundaries.
- **`Provider(port)(deps?, options)`** binds one port. The options literal picks
  exactly one of five mutually exclusive arms — `value`, `sync`, `make`, `class`,
  or `acquire` + `release` — and supplying more than one is a compile error.
  Every arm also takes optional `onStart` / `onStop` hooks, fired once the whole
  graph has constructed and during teardown. `Provider.member(port)` contributes
  to a set port.
- **`Module(name)({ imports, provides, exports })`** groups providers. Anything
  not exported is private to the module even though the built container is a
  single flat map at runtime, and the privacy is enforced at compile time.
  `Module.build` builds a graph that needs nothing resourceful, `Module.scoped`
  opens a scope for one that does, and `Module.forkScope` layers a short-lived
  scope over an already-built parent — per-request services that must not
  outlive the request but may read what the parent constructed.
- **`Context`** is the built graph: `ctx.get(port)` returns the service, typed
  from the port alone.
- Types: `AnyPort`, `ServiceOf`, `ScopedOptions`, and `Scope`. `PortClass` and
  `ManyPortClass` are exported for declaration emit — a consumer compiling with
  `declaration: true` and exporting a port needs them nameable — not because
  either is meant to be written by hand.

### What it guarantees

- **An unmet dependency does not compile.** Every requirement a graph has not
  discharged shows up in its `Needs`, and the build call's arity gate rejects it
  with an `UNSATISFIED DEPENDENCIES` parameter naming what is missing.
- **A resourceful graph cannot be built without a scope.** `Scope` stays in
  `Needs` for any provider with `acquire`/`release` or an `onStop`, and
  `Module.scoped` is the only entry point that discharges it. Passing such a
  graph to `Module.build` is a compile error, not a runtime leak.
- **Teardown is ordered and survives partial failure.** Finalisers run in
  reverse acquisition order, and a graph that fails half-constructed unwinds
  exactly what it managed to acquire — on success, on failure, and on the
  mid-graph case — before the call resolves.
- **Errors are values.** A failing construction is an `unthrown` `Result` in the
  module's own error channel. A wiring mistake is a defect on the separate
  channel, because it is a bug rather than an outcome.
- **Port identity is unforgeable.** The brand symbols behind a port are never
  exported, so no hand-written object can pass itself off as a port instance.

### Peer dependency

`unthrown` (`^5.0.0`) — install it alongside.
