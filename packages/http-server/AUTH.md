# `@btravstack/http-server` — the authentication surface

The authentication half of this package's public surface. It governs
`auth.ts`, `principal.ts`, `define-http.ts` and the `@btravstack/contract`
marker; **read it before changing any of those.** The rest of the surface —
the router, the controller, `HttpModule` and the runtime — is in
`docs/reference/http-server.md`, its decisions and gotchas in
`packages/http-server/AGENTS.md`, and the repository-wide theses are in
the root `AGENTS.md`.

The two rules this half exists to state, before the detail:

- **The contract says WHICH SCHEMES protect a route, and which scopes each
  must grant; the application's `defineHttp({ authenticators })` says WHAT
  each scheme resolves to.**
- **A procedure with no mark on it or above it is public, and nothing fails if the marker is
  forgotten.** The contract is the only statement of intent there is. Do not
  describe an unmarked procedure as checked.

## Surface

- **`@btravstack/contract`'s marker, in the types and at runtime.**
  `authenticated(...requirements)(node)` brands a contract node
  `Authenticated<T, R>` — an
  intersection with a `unique symbol` key holding the exact `Requirements`, no
  runtime property
  and **no principal type** — and `Implementation<C, Schemes>` branches on
  `IsMarked<C>`. A marked **leaf** gets
  `{ readonly principal: Principal<SchemesOf<R>, Schemes> }` in
  `ProcedureImplementer`'s **second** type parameter (`TInjectedContext`), so
  the principal arrives on `opts.context.principal`: **oRPC's own context
  channel**, not a second handler parameter this package invents and not a
  wrapper around `.result()`. A marked **record** pushes its requirements onto
  each child that carries none (`Inherit<T, R>`), so a marked fragment protects
  every procedure beneath it while a procedure's own mark **replaces** that
  default for itself — **nearest mark wins**, which is OpenAPI's own rule and
  what `Effective<C, R>` spells. The record arm walks
  `Exclude<keyof C, PrincipalKey>` so the
  phantom key never becomes a procedure key. An unmarked leaf keeps today's
  spelling, `object`, exactly — which is what makes the negative gate
  meaningful, since `DefaultInitialContext` is an empty interface rather than
  an index signature. What makes the type true at runtime is
  `principalMiddleware`, below.
- **`Principal<S, Schemes>` and `SchemesOf<R>`** (`principal.ts`) — what a
  leaf's handler actually reads, from the scheme NAMES its effective
  requirements union to. **One scheme is the identity bare**, byte-for-byte
  what applications wrote before this feature, so the common case pays nothing
  for it; **several schemes are a discriminated union**,
  `{ scheme, identity }` per arm, narrowed with an exhaustive `switch` whose
  missing arm is a compile error; **no scheme is `never`**, so a public leaf's
  `principal` cannot be read at all. `SchemesOf<R>` maps over the tuple and
  then indexes — `{ [I in keyof R]: keyof R[I] & string }[number]` — and is
  **not** `keyof R[number]`, which is the INTERSECTION of each requirement's
  keys and collapses to `never` the moment two requirements name different
  schemes: exactly the multi-scheme case, and it failed silently (measured).
  `IsUnion<T>` is the standard distribute-then-compare-back test; do not
  "simplify" it to `T extends U`. All seven arms are pinned by
  `principal.test-d.ts` — the last of them asserting `SchemesOf` in **both**
  directions, since a one-way assignment out of a collapsed `never` passes and
  is how the first cut of that test missed a broken `SchemesOf` entirely.
- **`HttpAuthenticator<P, Scope>()({ inject: { name: Dep }, sync })` — or
  `({ inject: {}, sync })`, the common shape, since an authenticator reading
  only headers declares no dependencies, or `({ inject, make })` where building
  the scheme can FAIL — plus `authenticatorPort(scheme)`,
  `Unauthenticated`, `granted(identity, scopes)`, `Grant<P, Scope>`,
  `Granted<P, Scope>`, `AuthenticatorService<P, Scope>`**
  (`auth.ts`) — how one **security scheme** is implemented.
  `sync` and `make` are the pair di's `Provider` has, and naming both is
  refused: `make` answers `AsyncResult<AuthenticatorService<P, Scope>, E>` and
  its `E` becomes the description's, so a scheme whose CONSTRUCTION can fail —
  one reading its issuer from the environment — fails the boot with a typed
  error rather than constructing happily and refusing every caller.
  `AuthenticatorService<P, Scope>` is
  `(headers: IncomingHttpHeaders, query: URLSearchParams) => AsyncResult<Granted<P, Scope>, Unauthenticated | CredentialRefused | AuthenticatorUnavailable>` —
  **headers and the query, not the request**: an authenticator has no business
  reading a body, and the narrower arguments are what keep it testable without
  a socket. The query is there for a **capability URL** (#620) — a signed
  download link a browser follows as a plain link, so its credential cannot
  travel in a header. `resolveRequestScheme` parses it once from `request.url`
  for every answerer, so a query scheme is a scheme like the others: named by
  the contract, its principal seeding its kind's unit, and the unit forked and
  closed by the runtime once the answer is flushed — a streamed download keeps
  reading from its unit after the handler has answered. Nothing here writes a
  request's URL to `Observers`, an error body or a unit record, which is what
  keeps a grant there as private as an `authorization` header; a new surface
  that would must strip the query first. The OpenAPI document describes such a
  scheme as `{ type: "apiKey", in: "query", name }` through `openApiDocument`'s
  `securitySchemes`, the same split as every other scheme.

  **`CredentialRefused` is a refusal a login cannot help, and answers `403`.**
  `Unauthenticated` is "no credential this scheme accepts" — a missing grant
  is one, and answers `401` like a missing token. A grant that is present but
  does not verify, or has expired, is `CredentialRefused`; the walk folds it
  into `UnderScoped` (no scope hint, so no `insufficient_scope` challenge)
  unless a later requirement accepts the caller. Folding it rather than adding
  an arm to `resolveScheme`'s error union keeps every answerer's exhaustive
  triage, and `htmx({ login })` already sends only `Unauthenticated` to log in —
  which also keeps a refused grant out of the `return` it would mint from
  `request.url`. A scheme reading the query answers `CredentialRefused` for
  every present value it refuses, for that reason.
  `Granted<P, Scope>` is `P` when `Scope` is `never` — a scheme with no scope
  vocabulary returns the identity bare, byte-for-byte what applications wrote
  before — and `Grant<P, Scope>` when it has one, so
  the granted list is checked against the declared vocabulary at the
  authenticator rather than compared as loose strings at the endpoint.
  **`Grant` is BRANDED with a module-private `unique symbol` and `granted()`
  is the only thing that mints one**, which makes the helper mandatory rather
  than advisory: a hand-built `{ identity, scopes }` does not type-check as the
  scoped answer. The type parameter is erased at runtime, so a structural test
  is the alternative and is unsound — `"scopes" in answer` reads a
  claims-shaped BARE identity (`{ userId, tenantId, scopes }`, the ordinary JWT
  case) as the scoped one, injects its absent `identity`, and hands every
  handler on that route `undefined`. `Symbol.for` rather than `Symbol()`: two
  copies of this package would otherwise read each other's grants as bare.
  `Scope` is not inferred from the vocabulary on `granted` itself — an empty
  grant would collapse it to `never` and take the return type back to the bare
  arm — so the array states it and the assignment checks it.
  `authenticatorPort(scheme)` mints
  ``Port(`HttpAuthenticator:${scheme}`)<AuthenticatorService<unknown>>`` — the
  move `AmqpHandler(contract, key)` makes, with the scheme name on the port
  **id**, so `HttpAuthenticator:user` and `HttpAuthenticator:service` are
  different types and a scheme with nobody behind it is di's own unmet need
  naming the port. It is **memoised** in a module-level `Map`: `defineHttp`
  asks for a port when it binds an authenticator and `routerFor` asks again for
  every scheme its contract names, and two `Port(id)` calls under one id are
  di's duplicate-id warning. The service type is **erased to `unknown`**
  (`Granted<unknown, never>` is `unknown`, so it admits the bare and the scoped
  answer alike) because di identifies a port by id; the principal and scope
  types ride the description `HttpAuthenticator` hands back —
  `{ deps, options, principal: P, scope: Scope, needs: N }` — which is what
  `defineHttp` binds and reads the registry off.
  Both type arguments are explicit rather than inferred from `sync`: inference
  through a returned function's `AsyncResult` is exactly where a principal
  silently widens to `unknown`.

  **A principal is now a PORT too.** `principalPort(scheme)` mints
  ``Port(`HttpPrincipal:${scheme}`)<P>`` on the **same memoising map**, for the
  same reason: `defineHttp` mints one per declared scheme and a unit module
  depends on it, which is the designed two-call pattern rather than the
  duplicate declaration di's warning exists to catch. It is what lets a
  per-request module name the caller it was opened for in its own `needs` —
  the scheme name is on the port **id**, so `HttpPrincipal:user` and
  `HttpPrincipal:service` are different types and a module needing one is met
  only by a unit opened under that scheme. Exported for the same consumer
  `authenticatorPort` is: a test seeding one scheme's principal by hand.

  **The empty parens are TypeScript's, not a style choice, and the alternative
  was measured.** Type arguments are all-or-nothing per call: naming `P` and
  `Scope` on a single-call form means `D` — the `inject` record — stops being
  inferred and falls back to its constraint, so `sync`'s services parameter
  degrades from `{ verify: JwtVerifier's service }` to an index signature and
  every key's type is lost (verified with a probe against this package's own
  `tsconfig.test-d.json`). Currying is what lets `P` and `Scope` be stated
  while `D` is still inferred. The one shape that removes the parens is a
  value-level type witness — `principal: type<Identity>()`, the way oRPC
  carries a schema-less type — which compiles, and trades a syntactic oddity
  for a phantom argument in every authenticator plus an `@orpc/contract`
  import in packages that have no other reason to hold one. Not taken, and
  not to be re-attempted without a third option. The **scheme name is not stated here** — it is
  the key this authenticator sits under in `defineHttp({ authenticators })`, so
  it is written once. `Unauthenticated` is a `TaggedError` with an
  **empty payload**: the starter surfaces no reason — a refused caller gets an
  `UNAUTHORIZED` and oRPC's default message — so a field here would be
  write-only. An authenticator that wants to record why logs it before
  returning. Forwarding a reason would put "no such user" versus "bad
  signature" in a 401 body by default.

- **`apiKeyAuthenticator<P>()({ header?, keys })` → `Authenticator<P, ScopesOf<Keys>, never>`**
  (`api-key.ts`, on the main entry point — it has no peer to be optional
  about). Each key carries the principal presenting it makes, and optionally
  what it grants. Three things it does that a hand-written one usually does
  not, each with a test:
  - **It compares SHA-256 digests, not strings.** `===` on a secret leaks its
    prefix through timing, and `timingSafeEqual` refuses two buffers of
    different lengths — which would leak the key's length instead. Hashing
    first makes every comparison 32 bytes wide whatever was presented.
  - **It checks every configured key with no early return.** A loop that
    `break`s on the first match takes longer for a key configured late, which
    is a slower oracle but an oracle.
  - **A missing header takes the same path as a wrong key**, so "no credential"
    and "bad credential" are not distinguishable by timing either.

  **The vocabulary is INFERRED from the keys, never declared twice.** It is the
  union of what the keys grant, so a scheme cannot advertise a scope no key can
  issue — which would pass the contract's own `ScopeGate` and then refuse every
  caller with a permanent 403, the failure that gate exists to catch one layer
  up. The scheme is scoped when any key grants something, decided once at
  composition so the answer's SHAPE cannot vary per key: a scoped scheme whose
  matched key declared nothing answers an empty grant, never a bare identity.
  `jwtAuthenticator` follows the same rule over its single `scopes` array.

  The curried `<P>()(…)` shape is `HttpAuthenticator`'s own, and for the same
  reason: the principal is stated and the rest is inferred.

  The keys come from the caller — an `Env`-bound config field, a secret store —
  because a key list in the image is a key list in the repository.
  `examples/order-api`'s `serviceAuth` is this, not a stand-in.

- **`jwtAuthenticator<P>()({ jwks?, issuer?, audience?, variablePrefix?, algorithms?, clockToleranceSec?, allowInsecureJwks?, header?, principal, scopes? })`
  → `Authenticator<P, Scopes[number], Env, ConfigInvalid>`, and `DEFAULT_ALGORITHMS`** — from
  **`@btravstack/http-server/jwt`**, with `jose` an OPTIONAL peer: a graph that
  never imports the subpath installs nothing. What it owns is the part where
  writing it per application is how CVEs happen:
  - **JWKS fetch, cache and rotation** — `jose`'s `createRemoteJWKSet` fetches
    on demand and refetches when a token names an unseen `kid`, but only once
    the cached set is older than its 30-second cooldown, so unknown `kid`s
    cannot be turned into a request amplifier against the issuer. Within the
    cooldown, a token signed with a just-published key is refused without a
    fetch, until a later attempt.
  - **An algorithm allowlist that excludes HMAC.** `DEFAULT_ALGORITHMS` is
    `RS*`/`ES*` only. A JWKS publishes PUBLIC keys, so accepting `HS256` beside
    them is the **algorithm-confusion** attack — an attacker signs with the
    published public key as the shared secret. There is a test that mints
    exactly that token and is refused.
  - **`iss`, `aud` and `exp` are REQUIRED to be present**, through jose's
    `requiredClaims` — because jose validates `exp` only when it IS present, so
    without that a signed token omitting it authenticates and never expires.
    `nbf` is honoured when present and deliberately not required: real issuers
    often omit it, and requiring it would refuse legitimate tokens.
    `clockToleranceSec` defaults to `0`, so leeway is opt-in. `aud` is the one
    whose absence lets a token minted for a sibling service be replayed here.
  - **One refusal for every failure ON THE WIRE.** A bad signature, an expired
    token and an audience mismatch are indistinguishable from outside —
    `Unauthenticated` carries no reason, so the endpoint is not an oracle for
    which of them the attacker got wrong.
  - **An ISSUER outage is reported, even though it answers the same `401`.**
    A JWKS that times out, a key set that is not one, and anything with no
    `jose` `code` at all — a fetch `TypeError`, a DNS failure, a 5xx — settle
    an `Observers` operation (`component: "jwt"`,
    `name: "verify"`, `outcome: "error"`) carrying a bounded `reason` dimension
    and the library's own cause, so a key-set incident is not mistaken for
    every client in the world suddenly sending bad credentials. A `kid` and
    `alg` that select no published key are not on that list: they are a
    header the sender chose, refused in silence like any other bad token
    rather than paging an operator as an outage. The exception is a key set
    publishing the key the token selects (by `kid`, `kty` and `alg`) with metadata no verification can use
    (`key_ops`, `use`, `ext`), which is the issuer's fault and reported as
    `key_unusable`. The status does not change: there is genuinely nothing here that
    can authenticate anyone, and widening `Unauthenticated` into a union so a
    `503` could reach the wire would put a transport's status in a seam that
    deliberately names no protocol. What changes is that it is a metric and a
    line. Reported through the same set port every starter here uses, so a root
    that composed no observability pays one inert call and the scheme's
    `Observers` need costs it nothing — `httpServer` contributes the no-op
    member and exports the port.
  - **A cleartext JWKS is refused at BOOT.** See `allowInsecureJwks` below.

  **`jwks`, `issuer` and `audience` are OPTIONAL, and bound from
  `HTTP_JWT_JWKS_URI`, `HTTP_JWT_ISSUER` and `HTTP_JWT_AUDIENCE` when they are
  not supplied.** The option is what a test pins, the variable what a
  deployment sets — `http({ port })` against `PORT`, one layer down — and the
  rule that decides it is the repository's own: something belongs in the
  environment when it varies by deployment, not when it is
  "configuration-shaped". All three do. Staging and production authenticate
  against different issuers, a JWKS endpoint moves, and the audience is the
  deployment's own name; none of it belongs in the image. A variable nobody
  pinned and nobody set is a `ConfigInvalid` naming it, at startup, with every
  offending variable in one message. **`variablePrefix` renames the three**
  (default `HTTP_JWT`), so a second scheme trusting another issuer is
  configured per deployment like the first, rather than pinned in code (issue
  #461). It is a prefix and not three names because the starter-prefix rule
  already decides the shape of every variable here; a scheme's KEY in
  `defineHttp` is not used, since renaming a key would then silently rename a
  deployment's configuration. `oidc()` takes the same option for its four
  `HTTP_OIDC_*` variables, so the two never disagree on how an instance is
  configured — and it is `variablePrefix`, not `prefix`, because `oidc()`'s
  `prefix` is already where its routes mount. The rest stay options: `algorithms`,
  `clockToleranceSec` and `allowInsecureJwks` because a value whose silent
  change is a security regression is not an environment's to change,
  `header`/`principal`/`scopes` because an environment carries no functions and
  no arrays.

  **`principal` reaches configuration and ports through `inject`** (#486), the
  way a provider does: `principal(claims, services)` receives the services
  `inject` names, resolved once with the scheme, and each port joins the
  scheme's needs, so a root that does not provide one does not compile. That is
  how a claim check that varies by deployment — the client subjects a
  delegation (`act`, RFC 8693) is trusted from — reads a `Config.provider`
  instead of a constant. `oidc()` takes the same pair. The application's keys
  are namespaced inside the provider's own `inject`, so a service named `env`
  cannot shadow the scheme's. A second argument rather than a
  `(services) => (claims) => …` factory: one call shape, and anything worth
  precomputing belongs in the provider being injected.

  **`allowInsecureJwks` is `oidc()`'s `allowInsecureIssuer` under another
  name, and the two now share one rule** (`@btravstack/config`'s `cleartext`). An `https:` URL is
  always fine, an `http:` one on `localhost`/`127.0.0.1`/`[::1]` is the dev
  loop, and any other `http:` URL is a `ConfigInvalid` at boot unless the
  option is pinned. `oidc()` had refused a cleartext issuer since it shipped
  while this scheme handed an `http:` JWKS URI straight to `jose` — the same
  class of value, two answers. The JWKS case is the sharper of the two: a key
  set carries public keys, so there is no secret an attacker had to steal
  before substituting a signing key and minting tokens this process accepts
  (RFC 8725 §3).

  **A second issuer is a second authenticator, under its own
  `variablePrefix`** (below). The `string | readonly string[]` forms of
  `issuer` and `audience` are gone for that reason: an environment carries one
  string, and two schemes reading the same three variables are one scheme.

  **The piece is a `make` arm.** Reading the environment can fail, so the
  scheme's provider carries `ConfigInvalid` on its error channel and a
  misconfigured deployment fails the BOOT — `runMain`'s `78`, naming the
  variables — instead of constructing happily and refusing every caller with a
  401 that carries no reason. `Config.parse` is what it runs, the step
  `Config.provider` performs, lifted so both have one home. Its `inject` is
  `{ env: Env, observers: Observers }`, and a root composing this scheme writes no `needs` line for
  it: `HttpModule` carries `Env` for every provider in the root, its schemes
  included, the same way it already carries the starter's own. A scheme owing any OTHER unmet port is
  still refused at the `HttpModule` call.

  **`jwks` is a `Config.url` field**, not a `Config.string` one:
  `createRemoteJWKSet` takes a `URL`, `new URL` throws, and a throw inside the
  piece's `make` is a `Defect` with no variable named. A scheme-less
  `HTTP_JWT_JWKS_URI` is the likeliest of the three slips, so it is the one that
  most needed to arrive as the `ConfigInvalid` this promises.

  **The `/jwt` subpath needs Node ≥22.12 under CommonJS.** `jose` is ESM-only,
  so the CJS build's `require("jose")` depends on `require(esm)`, which Node
  enables by default from 22.12. ESM consumers are unaffected on any Node 22, and
  so is every consumer that never imports the subpath — which is why this is
  stated here rather than paid for by raising the package's own `engines` floor,
  a breaking change for the many to serve the few.

  `principal(claims)` is the application's, and answering `undefined` is a
  **refusal** rather than a principal of `undefined`: no standard claim carries
  a tenant, and this is where one enters. `scopes` is the vocabulary, and the
  grant is its **intersection** with the token's `scope` (space-delimited, RFC 8693) or `scp` (an array — Entra, Okta); a token claiming a scope the scheme
  does not know grants nothing extra. Nothing new checks them: the grant goes
  through `granted()` and the existing walk produces the 403.

- **Signed evidence is not the request's authentication credential.**
  `jwtVerifier()` provides a configured verifier on `JwtVerifier` (or an
  application-declared verifier port). Its caller supplies an expected audience
  derived from authenticated recipient identity or trusted policy, rather than
  accepting an audience from the evidence itself. One verifier caches one
  issuer's keys across recipients; issuer trust cannot vary per call. The JWT
  scheme shares that verification implementation and preserves its existing
  refusal behavior. The evidence service distinguishes `CredentialRefused`
  from `AuthenticatorUnavailable`, since its caller still has to decide an
  authorization outcome. Claim-shape and scope policy remain application-owned.

- **`sessionAuthenticator<P>()({ scopes?, principal?, issuer?, clientId?, variablePrefix? })`
  → `Authenticator<P, Scopes[number], SessionCodec | Env, ConfigInvalid>`** — from
  **`@btravstack/http-server/session`**, beside `sessionCodec` and behind the
  same optional `jose` peer. The third scheme, and the only one whose
  credential this stack seals itself: it reads the `cookie` header, hands the
  named cookie to `SessionCodec`'s `unseal`, and answers what the session
  carries. `requires: [{ session: [] }]` on a fragment route and
  `authenticated({ session: [] })` on a procedure need nothing new — a scheme
  is a scheme.

  **It accepts only its own login's sessions** (issue #461). `oidc()` seals
  the issuer and client id it is configured with as `Session.iss` and
  `Session.clientId`, and the scheme refuses a session from any other login —
  binding both from `HTTP_OIDC_ISSUER` and `HTTP_OIDC_CLIENT_ID`, or under
  `<variablePrefix>`, the variables its login reads. The issuer alone is not a
  login: one provider hosts a staff client and a customer client, and both
  would seal the same `iss`. Two logins share one
  cookie and one key list, so a cookie NAME could not separate them (a client
  replays any value it holds under any name — the codec's own `typ` argument),
  and the default `principal` hands back whatever the session holds: a
  customer login's session authenticated on a staff route. The issuer sealed
  INSIDE the authenticated payload is the boundary. Sealing the CONFIGURED
  issuer rather than the token's `iss` claim keeps the comparison exact, since
  the two may differ by a trailing slash. A session sealed before this, with
  neither, is refused — a browser signs in once more after the upgrade.

  **It injects the codec's PORT rather than holding keys.** Its needs channel
  is `SessionCodec`, so a root composing the scheme without `sessionCodec()` is
  di's own unmet need naming `SessionCodec` — refused at the `HttpModule`
  call rather than at the first request — and the codec that reads a cookie is
  by construction the one that sealed it, key rotation included.

  **The cookie header is parsed here, by hand, and by name.** `node:http`
  delivers every cookie as ONE string, so the scheme splits on `;` and matches
  the name EXACTLY — `__Host-session-theme` is not `__Host-session` — splits
  the value on the FIRST `=` only, and takes the FIRST of a repeated name,
  which is the order a browser sends them in (most specific first), so a
  duplicate cannot shadow the session. Six lines and no dependency.

  **`SESSION_COOKIE` is `__Host-session`, and there is no knob at all — not
  `secure`, and not the NAME.** `__Host-` is a prefix the BROWSER enforces —
  `Secure`, `Path=/`, no `Domain` — so a sibling host cannot write the cookie
  and a downgrade to plain HTTP cannot carry it. An option that turned that off
  would be an option for shipping a session cookie insecurely. The name is
  fixed for a second reason: `oidc()` SEALS it. A scheme reading `sid` while
  the answerer wrote `__Host-session` is a deployment where every login
  succeeds into a cookie nothing reads — a loop between the fragment and
  `/auth/login`, with no compile error and no runtime error — so both sides
  name one exported constant instead of two options that must agree.

  **The lifetime is the codec's, not the scheme's**, and there is no sliding
  re-seal: a scheme has HEADERS, not a response, so it has nowhere to put a
  `Set-Cookie`. The session ends when `sessionCodec`'s `ttlSec` says it does,
  and the browser logs in again. Rotation is the codec's too — append,
  promote, drop, one rollout each, so a key is unsealable on every pod before
  any pod seals with it.

  **The vocabulary is decided once at composition**, `apiKeyAuthenticator`'s
  own rule: `scopes` present makes the scheme scoped, so a session holding
  nothing answers an empty grant rather than a bare identity, and the grant is
  the INTERSECTION of the vocabulary with the session's own `scopes` — a
  session naming a scope the scheme does not know grants nothing extra.
  `Session.scopes` is what the login answerer (`oidc()`) writes from the token's `scope`
  claim; a session sealed without it grants nothing.

  **`principal(session)` defaults to the session's own, and refuses a `null`
  one.** The codec cannot know `P`, so `{ principal: null }` unseals happily —
  refusing it is the scheme's job, exactly as `jwtAuthenticator`'s
  `principal(claims)` may answer `undefined`. Override it for a session this
  endpoint will not take (one no OIDC login minted, one missing a tenant).

  No cookie, a cookie no key opens, an expired session and a declined
  principal are ONE answer: `Unauthenticated`, carrying no reason.

  **The codec seals a second thing, and this scheme never reads it.**
  `SessionCodec`'s `transient` pair seals the login flow's own state — a PKCE
  verifier, `state`, `nonce`, where to return to — with the same keys under
  `typ: "oidc"` and a fixed `TRANSIENT_TTL_SEC` of five minutes. A scheme reads
  `typ: "session"` only, so a client replaying its transient under the session
  cookie's name is anonymous, and the mirror holds too — which is what lets one
  key list serve both purposes. See `packages/http-server/AGENTS.md` for why
  the pair is on the codec rather than a provider of its own.

  **Composing it turns CSRF on**, which is the one thing this scheme does that
  no header-borne one does. Its description carries `cookie: true` — the
  option any `HttpAuthenticator` takes, so a hand-written cookie scheme gets
  the same default by saying the same thing;
  `defineHttp` turns that into a `CookieSchemes` member beside the scheme's
  own provider, and the HTTP listener refuses a cross-site state change
  carrying cookies with a bodyless `403` before any answerer sees it. Nothing
  is written at the composition root, and `csrf: false` on
  `HttpModule` is what turns it back off — see `csrf` in
  `packages/http-server/AGENTS.md`. The other two shipped schemes read a
  header, and a caller presenting a header credential is not a CSRF target, so
  neither sets the marker.

- **`oidc()({ principal, inject?, loginContext?, issuer?, clientId?, clientSecret?, redirectUri?, postLogoutRedirectUri?, variablePrefix?, prefix?, scope?, tokens?, postLogout?, allowInsecureIssuer? })`
  and `OidcUnreachable` / `OidcLoginRefused`** (`oidc.ts`, from `@btravstack/http-server/oidc`) —
  **the one thing in this package on the ISSUING side of the line above, and
  the exception that proves it.** It mints no credential: it walks a browser
  through somebody else's authorization-code flow and hands what comes back to
  `sessionCodec` to seal. Everything it verifies — the ID token's signature,
  `state`, `nonce`, PKCE — is verification, and the identity is still the
  provider's.

  It is an **answerer**, not a scheme: `Provider.member(HttpHandler)` beside
  `orpc()` and `htmx()`, mounted at `prefix` (default `/auth`), serving
  `GET /login`, `GET /callback` and `POST /logout` and answering `404` for
  anything else below its mount. A login is a REDIRECT protocol — three
  requests, a cookie written on two of them — and an `AuthenticatorService` is
  handed headers and answers a principal, so there is nowhere in that shape to
  put any of it. The two halves meet at exactly one place, the cookie:
  `oidc()` seals it and `sessionAuthenticator` reads it, both through the same
  `SessionCodec` port.

  **`principal(claims)` is the same hook `jwtAuthenticator` takes**, on
  `openid-client`'s `IDToken` — so an application writes ONE function and
  passes it to both, and the answer is what goes into `Session.principal`.
  Answering `undefined` refuses the login with a `400`: the claim this
  application requires and the standard does not, a tenant being the usual one.

  **Application login intent is opt-in, not inferred from a hint.**
  `oidc<P, C>()` accepts `loginContext` to resolve application-owned JSON input
  from immutable request metadata and injected services. Its Standard Schema
  validates that input before it is sealed and again after recovery; the
  resulting context is the third argument of `principal(claims, services, context)`.
  Principal admission still sees verified claims, and completes before the
  current session or retained credentials are replaced. Without the option,
  context is `undefined` and existing callbacks retain their behavior.

  The original JSON input is bounded and encrypted with the protocol state;
  transformed schema output is not serialized and revalidated as a new input.
  The flow binds its issuer, client, redirect URI in use and mount. Context and request
  details never become observation dimensions. Tenant discovery, federation
  configuration and matching the authenticated account remain application
  policy, with no tenant type added to the starter.

  **Provider parameters require both derivation and an explicit allowlist.**
  `authorizationParameters` runs on validated context and injected services,
  not an unchecked request parameter record. Protocol-owned parameters cannot
  be admitted even through the allowlist. The detailed option contract and
  bounds live in the HTTP reference's application login context section.

  **A redirect URI per context comes from the context, never from `Host`.**
  `loginContext.redirectUri` and `loginContext.postLogoutRedirectUri` derive
  absolute URIs from the validated context and injected services, so one
  `oidc()` serves an application whose hosts each register their own redirect
  URI. Both meet the rule of a configured `postLogoutRedirectUri` (absolute
  HTTP(S), no credentials, no fragment), and the redirect URI must name this
  mount's own `<prefix>/callback`; one that fails refuses the login before the
  provider redirect. The configured `redirectUri` keeps its `Config.url` rule:
  tightening it would change existing deployments. The derived redirect URI is
  the authorization request's and the code exchange's `redirect_uri`, and takes
  the configured one's place in the transaction binding. The callback derives
  it again from the recovered context and refuses, as `redirect_uri_mismatch`,
  one that did not arrive on its host and path — compared with the request
  target's authority or `Host`, never built from them — before principal
  admission, token retention or session replacement. The derived post-logout
  URI is stored with the retained credentials, so logout returns to the
  destination the session was admitted with, whichever host submits it; it
  requires `tokens`, like the configured one.

  **The static redirect URI is not required beside a derived one.** With
  `loginContext.redirectUri`, the answerer reads neither the `redirectUri` pin
  nor `<variablePrefix>_REDIRECT_URI`, and its typed environment drops the
  variable — required, optional or absent exactly as `Unpinned`/`MaybePinned`
  already decide for a pin, with the derivation counted as one. A fallback
  would be a URI no context asked for, sent to a provider that may not have it
  registered for that host.

  **`Session.scopes` comes from the ID token's `scope` claim** — space
  delimited, and a claim the standard does not put in an ID token at all, so
  a provider that does not write one leaves the field absent and a scoped
  `sessionAuthenticator` grants nothing. `Session.sid` comes from `sid`, when
  there is one. Neither is invented here.

  **The transient cookie is the flow's whole memory.** `__Host-oidc` holds the
  PKCE verifier, `state`, `nonce` and where to return to, sealed by
  `codec.transient` under its own purpose marker with a five-minute lifetime —
  so the login is stateless like the session is, and a replay of it under the
  session cookie's name is anonymous. The callback checks the returned `state`
  against it before anything is exchanged; no cookie, an unopenable one, an
  expired one and a mismatch are one `400` that seals no session — and, like
  every other refusal here, clears the transient on its way out.

  **`return` is decoded exactly ONCE and must stay on this site.** The query
  parser is that decode; the value survives only if it starts with `/` and its
  second character is neither `/` nor `\`. A second `decodeURIComponent` would
  turn `%255C` back into `\`, and `new URL("/\\evil.com", base)` resolves to
  `https://evil.com/` — the WHATWG parser reads `\` as `/` in relative-slash
  state — so a value that already passed the guard could be walked past it
  again. `htmx({ login })` guards the same thing where it MINTS the value —
  one `returnTo` in `redirect.ts` that both call — and this guards it again
  where it is sealed and once more where it is followed, because the query is
  the caller's either way.

  **What a header accepts is the header's business.** Node refuses control
  characters and every code point above U+00FF alike, so `/订单/1` — an
  ordinary path — passed the same-site guard and then `ERR_INVALID_CHAR`ed the
  callback with the code already spent. The value goes through `forLocation`
  where it becomes a `Location`, which closes that class and the CR/LF one
  together and keeps the guard about the one thing it is for — and it is
  `forLocation` rather than `encodeURI` because the browser's own target is
  already percent-encoded and the seam decodes it exactly once, so re-encoding
  that `%` would land a real user on `/orders/a%2520b/row`.

  **The code grant is checked against the REGISTERED redirect URI, never
  `Host`.** `currentUrl` is the bound redirect URI — `redirectUri`, or the one
  the login context derived — carrying this request's query, so a
  forged `Host` cannot move the check — and a deployment behind a proxy needs
  no trust in that header for this to be right.

  **A cleartext issuer is refused at boot unless it never leaves the machine.**
  `Config.url` says a value parses, not that it is safe, and `http:` here is
  not a cosmetic difference: the client secret, the authorization code and
  every token cross the wire in the open, and `allowInsecureRequests` — which
  this package applies for exactly such an issuer — is the one check that would
  have refused. So an `http:` issuer on a **loopback** host (`localhost`,
  `127.0.0.1`, `[::1]`) is taken as it stands, because plaintext that never
  leaves the machine is the dev loop's own Ory; any other is a `ConfigInvalid`
  naming `HTTP_OIDC_ISSUER` unless `allowInsecureIssuer: true` is pinned at the
  call. An OPTION rather than a variable, on rule 6's own test and
  `securityHeaders`' argument: a deployment that can silently turn this off is
  a deployment that can silently downgrade every login.

  **Discovery runs once, in `make`.** A provider that is not there is
  `OidcUnreachable` naming the issuer — a modeled startup failure beside
  `ConfigInvalid`, which `runMain` turns into an exit code — rather than a
  `500` on the first login, and the JWKS cache is one per process. The
  configuration enables the ID token **signature** check explicitly
  (`enableNonRepudiationChecks`): OIDC Core permits a client to trust a token
  that came over TLS from the token endpoint, and that is not a trust this
  package extends.

  **Signature verification is tested independently of provider success.** The
  loopback signed-provider fixture in `oidc-login-context.integration.spec.ts`
  answers an ID token signed by a key its JWKS does not publish. The callback
  refuses it before principal admission or retained-token mutation, so removing
  signature verification cannot silently pass on the strength of Ory signing
  correctly. The shared Ory flows continue to exercise the real provider's
  authorization-code protocol.

  **A refused login is an OPERATION, reported to `Observers` like a cache
  miss.** Each of the three routes is one, `component: "oidc"`, and a refusal
  settles `error` carrying its own `reason` — `transient_missing`,
  `state_mismatch`, `login_context_refused`, `redirect_uri_mismatch`, `transient_too_large`, `provider_refused`, `grant_failed`, `principal_refused`,
  `token_store_failed`.
  That matters because a refused login is the one refusal in this package that
  DESTROYS information: the provider's reason must not cross the wire, a `401`
  is not an error the runtime's RED metrics count, and a rotated client secret,
  a dead token endpoint and a genuinely bad code all look identical from
  outside. `reason` is a dimension and is bounded — a fixed set of literals — while the
  provider's own `error_description` and the library error's message are
  caller-controlled and unbounded, so they ride the `cause`, which an observer
  puts on a line or a span and never on an instrument. It costs a root nothing:
  `httpServer` contributes the no-op member every reader of a set port owes,
  and now EXPORTS the port as well — because `oidc()` answers providers rather
  than a module, so it has nowhere to put a no-op member of its own, and
  without the export the set port every other
  starter here gets for free would have been the one thing a login answerer
  charged a root for. Composing `observability()` is what turns the line on;
  composing none leaves an inert call per route.

  **The transient is cleared on EVERY exit of the callback**, not on success
  alone: it is spent the moment a callback has been seen, and one left for five
  minutes is what the next tab's login collides with. The consequence, stated
  because nothing else states it: **two concurrent logins in one browser share
  one transient and the last `/login` wins** — the other tab's callback finds a
  `state` that does not match and is refused. The cookie is the whole memory of
  the flow and there is one of it; the refused tab logs in again.

  **It contributes a `cookieScheme()` member of its own**, which is why it is
  spread: `...oidc()({ principal })`, two providers, the answerer and the marker.
  It used to contribute none, on the argument that CSRF rode a session scheme
  composed in the same root and that an `oidc()` with no session scheme "seals
  a cookie nothing reads, so the composition does not work at all". The second
  half of that is false as a security claim, however true it is as a design
  one: a root composing `oidc()` and `sessionCodec()` with no
  `sessionAuthenticator` still logs a browser in and still serves a
  state-changing `POST <prefix>/logout` over a cookie — with CSRF off. A
  default computed from the graph has to see every cookie surface in it, and
  this was the one it could not.

  **Logout is a `POST`, parameterless unless a registered return is configured.**
  `postLogoutRedirectUri` pins optional `<variablePrefix>_POST_LOGOUT_REDIRECT_URI`.
  It requires `tokens` and an absolute HTTP(S) URI without credentials or a
  fragment; invalid configuration fails boot. With a retained ID token, logout
  atomically deletes the credentials and obtains their issuer/client-bound hint,
  then sends `id_token_hint` and `post_logout_redirect_uri` to the discovered
  end-session endpoint. The cookie still carries no token. Neither destination
  comes from request parameters or `Host`, and access/refresh tokens never enter
  the redirect. A return the login context derived is stored with the session's
  credentials and replaces the configured one for that session. Without the setting or an available hint, provider logout keeps
  its parameterless behavior. An issuer without an end-session endpoint still
  uses `postLogout`, default `/`. `POST` makes the state change subject to the
  CSRF protection the answerer itself enables. Every redirect is a `303`.

- **`protectedResource({ resource?, authorizationServers?, scopes?, allowInsecure? })`**
  (`protected-resource.ts`, on the main entry point — no peer) — discovery for a
  client that holds no token, as RFC 9728 states it: the metadata document under
  `/.well-known/oauth-protected-resource<path>`, and a
  `WWW-Authenticate: Bearer resource_metadata="…"` challenge. Like `oidc()`, it
  verifies nothing and mints nothing; it says where a credential comes from.

  **Discovery rides a `401` for the resource's own URL.** RFC 9728 §3.3 has a client discard metadata whose `resource` is not
  identical to the URL it called, so any other URL — another scheme where the request line names one, another host, a path below the resource, the same path without its trailing slash or under
  another query — is another resource, and a
  challenge there points the client at a document it must refuse. Matching
  the path and everything below it was tried second and was wrong for that
  reason; an MCP client calls exactly the resource's URL, so nothing needs
  more. And §5.2 reads a
  challenge on any answer as "the metadata changed, fetch it again", so one on
  every `200` costs a conforming client a refetch per call. Setting the header
  up front, beside `securityHeaders`, was tried first and was wrong on both
  counts.

  **A verified Bearer credential missing a required scope gets a `403`
  challenge** with `error="insufficient_scope"`, the same `resource_metadata`
  and the complete first unsatisfied Bearer alternative as `scope`. Alternatives
  are OR: their scopes are never unioned, and a scheme that rejected the token
  supplies no hint. `jwtAuthenticator` marks its standard Authorization-header
  service as Bearer; a custom `HttpAuthenticator` opts in with `bearer: true`.
  Cookie/API-key scope refusals, business refusals and bare `403` responses do
  not acquire this error. Invalid custom scope tokens omit only `scope`, never
  write unsafe header bytes. All four HTTP answerers use `resolveRequestScheme`,
  which marks the request only after the shared walk returns `UnderScoped`;
  a private global symbol lets the runtime read that mark across entrypoints.

  **So the runtime wraps `writeHead` on a matching request's response**, before
  dispatch: the status is decided by whichever answerer refuses — oRPC's error
  serializer, `htmx()`, Yoga — none of which this package can reach after the
  fact, and Node's implicit header (`statusCode = 401; end()`) goes through
  `writeHead` as well. A header the answerer set itself is left alone.

  **It reaches the runtime through `HttpChallenges`, `CookieSchemes`' shape**: a
  set port the starter keeps non-empty with an empty member and reads at
  composition, because the runtime never sees the providers a root puts beside
  it, and di's `Context` has no `has`. Each member carries the request it
  answers — its host, its path and its query, a request's bare `?` read as no
  query because clients disagree on sending it, and an identifier ending in
  one refused at boot for the same reason —
  beside its value; an empty challenge is dropped, so a root composing none
  sends no header and wraps nothing.

  **Both URLs are checked by the `cleartext` rule at boot**, under one
  `allowInsecure` option: a client sends its token to the resource and its
  credentials to the authorization server, so either in cleartext off a loopback
  host is a `ConfigInvalid` naming its variable.

- **`protectedResourcePerHost({ path?, authorizationServers?, scopes?, allowInsecure? })`**
  — the same discovery on every host the application serves, for a deployment
  answering on one domain per tenant: the identifier is the request's own
  `<scheme>//<host>` plus `path`. Several fixed resources per process, each
  with its own variables, is the other shape the need allows, and is deferred
  (`docs/explanation/deferred-decisions.md`).

  **A host is admitted only when the application vouches for it**, through
  the `ServedHosts` port it provides: verified domains are tenancy data, added
  at run time, never environment. The metadata and the challenge name exactly
  the host the port was asked about, so a forged `Host` mints discovery for no
  domain the application did not vouch for. The port cannot fail (`never`):
  its answer is yes or no, and a defect is the runtime's `500`.

  **The scheme is not on the request.** An origin-form request names none, and
  the listener speaks only cleartext, so it is `https:` — what a proxy
  terminating TLS serves — except on a loopback host, which a client reaches
  directly, where it is `http:`. An absolute-form target names its own, admitted
  over `http:` off loopback only with `allowInsecure`.

  **Its challenge is decided per request, so the runtime awaits it.**
  `HttpChallenges` also takes an `HttpRequestChallenge`: a path and a resolver.
  For a request whose path is that one, and no other, the runtime settles the
  resolver inside the unit and before dispatch, since `writeHead` is
  synchronous and the answerer decides the status; every other request applies
  the static members synchronously, as before. The metadata answerer asks the
  port itself.

  **The lookup is raced against the response, and handed the unit's signal.**
  The unit's lifetime is the response's, so a client that leaves while the
  lookup is pending settles the unit at once, nothing is dispatched, and the
  signal the port was given aborts as the unit settles. The race alone would
  release the unit but leave the query running; the signal alone would rest
  the guarantee on the application honouring it. A lookup defect that arrives
  first is still the `500`.

- **Password hashing and credential ISSUING are out of scope, deliberately.**
  All three authenticators above are on the **verifying** side, and that is
  the line: the credential is minted by whoever owns the identity — an OIDC
  provider, a partner's key vault — and this package reads what arrives.
  A session cookie does not change it: `sessionCodec` seals a principal
  somebody else already authenticated. So a password hasher here would be a
  primitive with no surface calling it. Reach for `argon2` or
  `@node-rs/argon2` directly at whatever mints your tokens; that is one
  dependency and no framework opinion, which is the right size for it.

- **`defineHttp({ authenticators })` → `Http<A>`, carrying `OrpcController`,
  `OrpcRouter`, `authenticators`, `principals` and `units`** (`define-http.ts`)
  — **the one door** to
  the marker-typed entities, and the place a scheme registry is stated.
  `namespace` optionally names the oRPC controller identity; it is preserved
  in `Http<A, Units, Namespace>` and through `units()`, and changes no scheme,
  principal port or wire path. The oRPC package's `AGENTS.md` holds that rule.
  **The contract says which schemes protect a route; this says what each one
  resolves to.** `SchemesFrom<A>` reads the registry off the authenticators
  (`{ [K in keyof A]: A[K]["principal"] }`) rather than having it declared a
  second time, and `Implementation<C, Schemes>` / `ContextOf<C, R, Schemes>`
  carry it down to each leaf. Declaring a scheme and implementing it are **the
  same act**, so a scheme with no authenticator is not a state this can reach —
  there is no coverage gate because there is nothing to forget.
  `Schemes = never` is "no factory": a marked fragment reached through anything
  but a `defineHttp` call types `principal: never` and **any read of it is a
  compile error** (measured: TS2339 on a property of `never`). That is the
  "use the factory" signal. `controllerFor` and
  `routerFor` are exported from their own files for this factory alone, not
  from `index.ts`, and there is **no** top-level `OrpcController` / `OrpcRouter`
  any more: a form whose principal could only ever be `never` was a trap with
  no correct use.
  The default type argument is `Record<never, never>`, **not**
  `Record<string, never>`: an index signature over `string` would make every
  scheme's port look available to di, so a marked contract composed under
  `defineHttp()` would type-check and then fail at build. Empty, the port stays
  unmet and the composition is refused.
  **The result is held as ONE binding and never destructured.** Each binding of
  a destructured member expands to a type mentioning `@btravstack/contract`'s
  inaccessible `unique symbol`, which is TS2527 (measured); held whole, the
  inferred type collapses to `Http<A>`, which is nameable — so an application
  writes **no type annotation at all**, and the three `…Of<Identity>` aliases
  the previous factory needed are gone with the annotations they existed for.
  **`principals` and `units<U>()`** are the unit-kinds half: one principal port
  per declared scheme, and a second call that retypes the same object by the
  module each kind binds. The ports also reach the answerers at RUNTIME —
  `defineHttp` hands the record to `routerFor` and `htmxFragmentsFor` beside
  the authenticators — since a seed needs the port object, not only its type. The two steps exist because a unit module names
  `auth.principals.<scheme>` in its `needs`, so folding the kinds into
  `defineHttp` itself would make `auth` reference its own type — TS7022. The
  reasoning, the `UnitsOf` weak-type rule, and why that second call takes the
  modules as a type argument rather than as values (#384, measured) are in
  `packages/http-server/AGENTS.md`.
  At runtime the call binds one provider per scheme —
  `Provider(authenticatorPort(scheme))(options)`, the very options object
  `HttpAuthenticator` held on to — and hands them to
  `routerFor`, which carries them out on `provider.authenticators`.
  It is **per application, not per slice**, and that is forced rather than
  chosen: a handler's parameter types are fixed where the arrow is written, so
  a composition root cannot retroactively re-type a `sync` callback in another
  module. The registry must be in scope where the handler is, and the factory
  is how it gets there with no per-call-site annotation.
  What it replaced: a principal type named in the contract, which put the
  server's own view of a caller — a user id, roles — in the artifact a client
  imports; and then a single-identity factory, which named **one** identity per
  application and so could not describe a route two different kinds of caller
  may reach. Pinned by `define-http.test-d.ts` (the registry inferred from the
  authenticators, the no-argument call, an authenticator's own dependency
  riding through), by `auth.test-d.ts`'s arms 7–12, and at runtime by
  `auth.spec.ts`'s `rpcAuthed`, `rpcRootMarked` and `rpcVerified` fixtures.
- **A root owes every DECLARED scheme, reachable or not, and that is the
  decision** (#288). `api` carries every authenticator `defineHttp` was
  given, `OrpcRouter` and `HtmxFragments` carry all of them onto the piece,
  and `HttpModule` spreads them into `provides` — so each scheme's own needs
  are needs of every root composing the router, including one whose pieces
  reach no marked procedure. `sessionAuthenticator` injects `SessionCodec`,
  so a root serving only public procedures still provides `sessionCodec()`
  and its deployment still sets `HTTP_SESSION_KEYS`.
  Narrowing to the **reachable** set — the schemes the composed pieces'
  markers and `requires` actually name — was weighed and declined, because
  the declared set is **stable**: a contract gaining a marker never silently
  changes a root's `Needs`. The compile error stays at the root composing
  what `defineHttp` declared, where narrowing would move it to whichever root
  later composes the piece that grew a marker — later, and further from the
  declaration — and `NeedsGate` would have to compute the same narrowing at
  the type level.
  **So a scheme is not free to add, and the bill is visible.** Declaring one
  costs every root composing the application's router that scheme's needs —
  a line in `provides`, a variable in the manifest — and costs every rule
  over `Caller` a decision, since `Caller` is derived from the declared
  schemes: `examples/order-api`'s `exportable` failed to compile until it
  said whether a browser exports like a user or like a machine. A scheme
  belongs in `defineHttp` when the application serves it; the site's
  router-only samples compose `examples/order-api`'s router, so they carry
  `sessionCodec()` for exactly this reason.
- **`resolveScheme(requirements, authenticators, headers, query)` →
  `AsyncResult<{ scheme, identity }, Unauthenticated | UnderScoped | AuthenticatorUnavailable>`**
  (`auth.ts`) — the authentication walk, protocol-neutral: headers in, the
  scheme that answered and what it answered with, or a typed refusal, out —
  with no oRPC in the signature. It tries the requirements **in the order the
  contract declared them**, taking the first a caller satisfies. Every answerer
  shares this one walk, so a scope check cannot drift between protocols. It
  reports the SCHEME on every success rather than only on a multi-scheme leaf,
  because the scheme is also the **unit kind** the request opens under, which
  every leaf has whether or not its handler is told which one answered.
  `principalOf(requirements, resolved)` is the fold to what a handler is
  injected, and `resolvePrincipal` is the two composed — the shape `index.ts`
  exports, unchanged. Four decisions live here, each pinned by `auth.spec.ts`:
  - **Tagged when the leaf names more than one SCHEME**, not more than one
    requirement — `new Set(requirements.flatMap(Object.keys)).size > 1`, in
    `principalOf`, the one site both answerers fold through. One
    requirement may name several schemes, and counting requirements disagreed
    with `SchemesOf`, which unions scheme names across all of them: the handler
    typed `Tagged` while this injected bare, so `principal.scheme` read
    `undefined` with **no type error to catch it**.
  - **A required scope is not satisfied by a credential reporting none.** A
    scheme declared without a vocabulary answers bare, and skipping the
    comparison for it admitted the caller outright — the one place in this
    package where the failure direction matters. An empty `required` still
    passes trivially.
  - **`UnderScoped` is not `Unauthenticated`.** A credential that was valid but
    under-scoped answers `UnderScoped`; only a caller no requirement accepted
    at all answers `Unauthenticated`. Neither carries a message. `UnderScoped.scopes` optionally carries one
    complete verified Bearer requirement so HTTP can advertise a useful retry;
    `new UnderScoped()` remains valid and carries no scope hint. **The distinction is what makes `htmx({ login })` possible**:
    only `Unauthenticated` is a caller a login can help, so that is the one
    case sent to the login ROUTE — `/auth/login`, not the `/auth` mount
    `oidc()` sits on — and an `UnderScoped` caller — logged in, and still
    not allowed — keeps its `403` rather than being taught a loop through a
    login it already completed.
  - **A defect short-circuits rather than falling through.** A defect is a bug
    in the authenticator, not a refusal; falling through would let a broken
    verifier silently promote every caller to the next scheme. It stays on the
    defect channel rather than becoming an `Err`.

  The authenticators arrive as a plain record keyed by scheme, and the lookup
  is **asserted, not guarded**: the router declares one dep per scheme its
  contract names, so every scheme a requirement names is a key here and di
  refuses the graph long before a request lands. That is also why
  `noAuthenticator` — the fail-closed stand-in the single-scheme design needed
  — is gone: there is no "marked but unwired" state left for it to cover.

- **`principalMiddleware(requirements, authenticators)`** (`auth.ts`, internal —
  not exported from `index.ts`) — oRPC's adapter over `resolvePrincipal`, and
  the one middleware this package installs, only on a leaf whose effective
  requirements say so. It reads the request off oRPC's **initial context**
  (`orpc()` passes `context: { request }` to `RPCHandler.handle`, which is what
  initial context is for), calls `resolveScheme` with the headers, and turns
  its two error cases into `throw new ORPCError("UNAUTHORIZED")` for
  `Unauthenticated` and `("FORBIDDEN")` for `UnderScoped` — oRPC's middleware
  protocol has no returned-error arm, which is the one place in this package a
  `throw` is right, carried by an `unthrown/no-throw` disable naming why, and
  **neither derives a message from the refusal**: oRPC serializes `message` to
  the client, so the caller gets oRPC's default and the reason never leaves the
  process. A defect from the walk is rethrown as its own cause, so it stays
  oRPC's `INTERNAL_SERVER_ERROR` collapse. On success it injects
  `{ context: { principal, resolved } }` through `next` — `principal` for the
  handler, `resolved` for `unitScope`, which reads `resolved.scheme` as the
  unit KIND and seeds the fork with `resolved.identity` on that scheme's
  principal port. The kind selects `units[scheme] ?? units.anonymous` — a
  scheme that binds no module of its own falls back, so binding `{ anonymous }`
  alone keeps forking on every leaf, and a scheme's module is how one kind is
  specialised rather than how the others are switched off. The seed lands
  whichever module is forked; an unread entry is the whole cost.

- **A contract may name a scope only if the scheme's authenticator can grant
  it — for an oRPC contract.** `routerFor` intersects `ScopeGate<C, Vocab>`
  onto its `contract` parameter — `unknown` when satisfied, an object with one
  required property when not, which is what makes the diagnostic end on the
  offending scope (measured: `… "UNGRANTABLE SCOPE — its scheme's
  authenticator cannot grant it": "order:export"`). `VocabFrom<A>` reads the
  vocabulary off the same authenticators `SchemesFrom<A>` reads the principals
  off — two projections because they answer different questions at different
  call sites: the principal types the handler, the vocabulary checks the
  contract.

  **The fragment path carries the same gate, at the route's own mint.**
  `htmx-route.ts`'s `HtmxGet`/`HtmxPost` intersect `RequiresGate<R, Vocab>`
  onto their `requires` option — `ScopeGate` with the contract fold removed,
  since a route's `requires` is data rather than a tree to walk — so
  `api.HtmxGet("/orders", { requires: [{ user: ["orders:export"] }] })` against
  a `user` authenticator that can never grant it fails the same
  `"UNGRANTABLE SCOPE — its scheme's authenticator cannot grant it"` sentence
  `routerFor` gives an oRPC contract, named at the mint rather than discovered
  in production.

  Two cases the oRPC gate catches, and both used to be silent (#90): a typo, and a scope
  asked of a scheme declared with no vocabulary at all — `Scope = never`, so
  everything is ungrantable. Both compiled, passed all six gate commands, and
  then refused every caller on that route with a permanent 403 and no
  diagnostic anywhere. It is the sibling of the scheme-NAME check, which di
  performs already by leaving an unknown scheme's port unmet — and the two do
  NOT overlap: a scheme the registry does not know is skipped by this gate
  entirely, so a misspelled scheme naming scopes reports the port it cannot
  discharge (`PortInstance<"HttpAuthenticator:usre", …>`) rather than a scope
  complaint. Treating an unknown scheme as an empty vocabulary made every scope
  it named ungrantable, which was the wrong diagnostic AND the earlier one,
  since this gate sits on the router mint and the unmet port on the composition
  root.

  A requirement naming no scopes contributes `never` and costs nothing, which
  is the common case. One shape inside is load-bearing: `ScopesIn` asks
  `K extends keyof R[I]` **before** indexing, because indexing a requirement
  that does not name `K` gives `never`, and inferring the element type from
  `never` falls back to its constraint — `string` — so every scope looked
  grantable the moment two requirements named different schemes. Measured; do
  not "simplify" it back to `R[I][K & keyof R[I]]`.

- **The scheme dependencies are read off the contract, and the two halves must
  agree — a disagreement is an auth bypass.** `routerOf` walks the
  **contract** alongside the implementer, carrying an `inherited` requirements
  value —
  `isAuthenticated(node)` answers for one node only, so a marked record's
  requirements are
  pushed down by the walk exactly as `Inherit<T, R>` pushes them in the types,
  and a node's own mark **replaces** what it inherited, exactly as
  `Effective<C, R>` does — and a leaf with effective requirements becomes
  `node.use(principalMiddleware(effective, authenticators)).result(fn)`. **`.use` before
  `.result`, never the reverse**: `.result` returns an `ImplementedProcedure`
  whose own `.use` has no `.result` left. Three things keep the two halves
  from parting:
  - **The walk is seeded with `isAuthenticated(contract)`, not `undefined`.** The
    root node has no `contract[key]` to be read from, so a marked **root** —
    `api.OrpcRouter(authenticated({ user: [] })(contract))` — would otherwise wrap nothing at
    all while `Implementation<C, Schemes>`'s record arm typed every leaf with a
    principal that never arrived. Pinned by `auth.spec.ts`'s
    `rpcRootMarked` fixture, mutation-verified.
  - **`schemesOf` enters every object, not only plain records**, cycle-guarded
    by a `WeakSet` (a schema is free to be recursive), and does **not** stop at
    a mark — a procedure inside a marked record may name a scheme of its own,
    and that scheme still needs a port. Anything it declines to
    enter is a mark it can miss and the walk cannot, and missing one is the
    unsafe direction; over-approximating only ever declares a port nothing
    uses. Its type-level twin is `SchemePortsOf<C>`, built on
    `AllRequirementsOf<C>` — a tree walk keeping every requirement it finds —
    and the two must agree.
  - **A scheme with no authenticator behind it does not build.** There is no
    fail-closed stand-in any more, and none is wanted: the router names one
    port per scheme, `defineHttp` binds one provider per authenticator, and a
    scheme in the first set but not the second is di's own unmet need naming
    `HttpAuthenticator:<scheme>` — refused before a request can arrive rather
    than answered `401` once one has.

  It also takes **`needs`**, forwarded to di's own — what this root's OWN
  providers expect from outside. `Env` is never among them: the starter is an
  import, and an import's needs travel without being restated, while a scheme
  that configures itself from the environment is a provider of this root's and
  would otherwise have to be declared — so the sugar adds `Env` to what the gate
  counts as declared (`EnvAnd<N>`), which is legal because di's `needs` array is
  type-level only and over-declaring is free. Another starter's sugar makes no
  such promise: an `AmqpModule` root that provides a `Config.provider` of its
  own owes `Env` by inference, and states it only with a `needs` list. The sugar
  **re-declares di's `NeedsGate`** over its augmented tuples, so a root that
  states `needs` is checked at THIS call; one that does not (the usual root)
  has its needs inferred and `start` names any it leaves unsupplied — see
  `packages/di/AGENTS.md`'s **Module visibility**.

  For every scheme `schemesOf(contract)` found, that scheme's port joins the
  provider's `inject` record under the **namespaced**
  key `auth.ts`'s `AUTHENTICATOR` constant builds — `"@btravstack/http-server/authenticator"`
  plus a trailing colon, then the scheme name — namespaced for the same reason
  `tapped`'s port id is, since every other key on that record is a name the
  caller chose and these must not be able to collide with a dependency
  somebody called `user`. `schemeDeps` writes those keys and `schemeServices`
  reads them back into the record `principalMiddleware` takes — the same pair
  `HtmxFragments` uses for its routes' schemes, so the key is spelled once —
  and the caller's own `sync` is handed only the keys it declared. All three `build` overloads add
  `SchemePortsOf<C>` to the needs channel
  plus `readonly authenticators` to the result.
  A router naming a scheme nobody implements is therefore an
  ordinary unmet need refused at `start` — no new gate, and not di's dependency
  gate. There is nothing left for a
  gate to check afterwards: the registry that types the handlers and the
  providers that discharge the ports come from the **same** `defineHttp` call,
  so they cannot disagree. Note
  `oc.router(...)` **rebuilds** every node, so a marker applied inside a
  builder chain is lost — on **both** sides at once
  (`AugmentedContractRouter<T, …>` maps `[K in keyof T]` and answers `never`
  for the phantom key, so `IsMarked` loses it too), which makes it a
  dropped protection rather than a bypass. `authenticated(...)` is applied to
  the finished node, which is what `@btravstack/contract` already documents.

## Opt-in delegated OIDC credentials

`oidcTokens()` on `/oidc-tokens` supplies the server-only capability a login
uses when `tokens` names its port. `OidcTokenStore` is application-provided:
its transaction callback holds exclusive ownership across replicas until its
replacement commits, including deletion and missing records. Fencing expired
lease holders is part of that contract. A per-process lock is not an adapter.

`Session.tokenRef` is opaque and encrypted; credentials never enter the
principal or cookie. A token-aware scheme checks the store on each request,
and a stateless scheme refuses referenced sessions. That refusal makes a
forgotten `tokens` option fail closed instead of bypassing logout. Refresh
rotation and invalidation share one store transaction; neither extends the
absolute session lifetime. Local deletion cannot recall an access token already
handed to an in-flight call. The provider-wide revocation protocol is not used.

**A refresh deletes the record only when something decided.** A refusal from
the issuer, a response it cannot use, a replacement that fails validation or
names another subject each invalidate the session. A refresh nothing answered —
`fetch` failing, or the request timing out — keeps the record untouched:
that call gets no token (`Unauthenticated`, as for any session without one),
the `refresh` observation settles `error`, and the next call retries. Deleting
there logged every user out the moment the issuer was unreachable, for a fault
no credential caused. The trade-off is that nothing backs off: while the
outage lasts, every call for an expired token makes one attempt inside the
store transaction, holding that session's ownership for up to the client's
request timeout. The absolute session lifetime still bounds it.

**A store that cannot answer is `AuthenticatorUnavailable`, not an anonymous
caller.** The token-aware scheme maps `OidcTokenStoreUnavailable` onto it, so
an outage answers `503` through the path below rather than `401` or a redirect
to a login that could not succeed either. It stays closed: the cookie alone
never authenticates.

The store also retains the optional ID token. A validated refresh replaces it
only for the same subject; an omitted ID token preserves the previous hint.
`logout(cookie)` returns `OidcLogoutContext` (`{ idToken }`) only after the same
transaction deletes the matching live record. Missing, expired, stateless and
legacy sessions without a hint return `undefined`; a foreign issuer/client
reveals no hint and cannot delete another login's record. `invalidate(cookie)`
keeps its void result. Storage failure clears the cookie and answers `503`
without a redirect. The hint leaves the server only in the configured
provider logout redirect, never in principal data, cookies or observations.

The framework-neutral factory accepts an already-discovered client, the codec
and store; it owns the same lifecycle without a Node listener. Its caller must
enable signature validation and use that client's configured issuer/client ID.
The provider form discovers and validates configuration at construction. Login
and manager configurations must match. Token observations carry no credentials
or SDK error bodies, only bounded operation names and sanitized failures.
The public surface and store obligations are in
`docs/reference/http-server.md#server-side-oidc-tokens`.

## Authentication dependency outages

`AuthenticatorUnavailable` carries no credential details. It short-circuits
the authentication walk, like a defect, so an unavailable verifier never
promotes a caller to another scheme. Every HTTP answerer maps it to `503`;
htmx does not redirect it to login. The request adapter reports an `auth` /
`authenticate` diagnostic operation with the scheme and `outcome: "error"`
(`traced: false`, since it is a failure report rather than a timed verifier span). A defect
remains `500`. The JWT scheme does not use this path: it answers an
unobtainable or unusable key set `Unauthenticated` with its own `jwt` /
`verify` observation, and a `kid` and `alg` that select no published key
`Unauthenticated` in silence.
