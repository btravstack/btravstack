import type { IncomingHttpHeaders } from "node:http";

import type { Requirements } from "@btravstack/contract";
import { observe, type Observers } from "@btravstack/core";
import { Port, type AnyPort, type PortClassOf, type ServiceOf } from "@btravstack/di";
import { Err, Ok, TaggedError, fromSafePromise, type AsyncResult, type Result } from "unthrown";

/**
 * A caller was refused. Carries nothing: the starter surfaces no reason — a
 * rejected caller gets an `UNAUTHORIZED` and oRPC's default message — so a
 * payload here would be write-only.
 *
 * An authenticator that wants to record why reports it to `Observers` before
 * returning this — `jwtAuthenticator` is the worked case, and note WHAT it
 * records: a refusal its DEPENDENCY caused, never one the caller's credential
 * caused. A line per refused credential is how a scanner writes an
 * application's logs for it.
 */
export class Unauthenticated extends TaggedError("Unauthenticated") {}

/**
 * A credential the caller presented was refused — a capability URL whose
 * signature does not verify, or that has expired. Distinct from
 * {@link Unauthenticated} because a login cannot help: the walk answers it as
 * {@link UnderScoped}, `403`, unless another requirement accepts the caller.
 * Carries nothing, for `Unauthenticated`'s reason.
 */
export class CredentialRefused extends TaggedError("CredentialRefused") {}

/** Authentication cannot decide because its dependency is unavailable. Carries no credential details. */
export class AuthenticatorUnavailable extends TaggedError("AuthenticatorUnavailable") {}

/**
 * A credential was valid but lacks one or more scopes the endpoint declared,
 * or a scheme refused a credential the caller presented
 * ({@link CredentialRefused}). Distinct from {@link Unauthenticated} because
 * the answers differ: an anonymous caller gets `401`, a refused one `403`.
 */
export class UnderScoped extends TaggedError("UnderScoped") {
  /** One sufficient Bearer alternative, in declaration order; absent for other credentials. */
  readonly scopes: readonly string[] | undefined;

  constructor(scopes?: readonly string[]) {
    super();
    this.scopes = scopes;
  }
}

// Module-private, so `granted` is the only thing that mints a grant. The type
// parameter is erased at runtime, so structure is all the middleware has to go
// on — and `{ userId, tenantId, scopes }` is an ordinary JWT-claims identity, a
// BARE answer a `"scopes" in granted` test misread as the scoped one.
// `Symbol.for` rather than `Symbol()`: two copies of this package would
// otherwise read each other's grants as bare.
const GRANT: unique symbol = Symbol.for("@btravstack/http-server/grant") as never;

/**
 * The scoped answer, and the reason `granted()` is mandatory rather than
 * advisory: the brand is what tells it from an identity that merely happens to
 * carry a `scopes` field.
 */
export type Grant<P, Scope extends string> = {
  readonly identity: P;
  readonly scopes: readonly Scope[];
  readonly [GRANT]: true;
};

/**
 * What an authenticator hands back. A scheme with no scope vocabulary returns
 * the identity bare — byte-for-byte what applications write today — and one
 * with a vocabulary reports what the credential actually granted, so the
 * starter can compare it against what the endpoint declared.
 */
export type Granted<P, Scope extends string> = [Scope] extends [never] ? P : Grant<P, Scope>;

/**
 * What a scoped scheme answers with:
 *
 * ```ts
 * OkAsync(granted({ userId }, ["orders:export"]));
 * ```
 *
 * `Scope` is not inferred from the vocabulary — an empty grant would collapse
 * it to `never` and take the return type back to the bare arm — so the array is
 * what states it, checked against the vocabulary by the assignment.
 */
export const granted = <P, const Scope extends string = never>(
  identity: P,
  scopes: readonly Scope[],
): Grant<P, Scope> => ({ identity, scopes, [GRANT]: true });

/**
 * A shipped scheme's answer: the identity bare when it declared no vocabulary,
 * else a grant of the vocabulary's INTERSECTION with what the credential held,
 * so a credential naming a scope the scheme does not know grants nothing extra.
 */
export const grantOf = (
  principal: unknown,
  vocabulary: readonly string[] | undefined,
  held: Iterable<string> | undefined,
): unknown => {
  if (vocabulary === undefined) return principal;
  const holds = new Set(held);
  return granted(
    principal,
    vocabulary.filter((scope) => holds.has(scope)),
  );
};

/**
 * Headers and the URL's query, not the request: an authenticator has no
 * business reading a body, and the narrower arguments are what keep it testable
 * without a socket. The query carries a credential a browser follows as a
 * plain link — a capability URL's signed grant — where no header can.
 */
export type AuthenticatorService<P, Scope extends string = never> = ((
  headers: IncomingHttpHeaders,
  query: URLSearchParams,
) => AsyncResult<
  Granted<P, Scope>,
  Unauthenticated | CredentialRefused | AuthenticatorUnavailable
>) & {
  /** Verifies an RFC 6750 Bearer credential from Authorization. */
  readonly bearer?: true;
};

const ports = new Map<string, unknown>();

// Memoised for the WARNING, not for resolution: two classes under one id are
// the same type and the same lookup, but a second `Port(id)` call costs di's
// duplicate-id warning — and binding in `defineHttp` plus depending in
// `routerFor` is the designed two-call pattern, not the declaration bug it
// exists to catch.
const memoised = (id: string, mint: () => unknown): never => {
  if (!ports.has(id)) ports.set(id, mint());
  return ports.get(id) as never;
};

/**
 * One port per scheme, its id carrying the scheme name. The service type is
 * erased to `AuthenticatorService<unknown>`, since di identifies a port by id;
 * the principal and scope types ride the description `HttpAuthenticator`
 * returns.
 *
 * The id is a LITERAL type, so a contract naming a scheme the registry has no
 * authenticator for leaves that scheme's port unmet — di's own diagnostic,
 * naming the port, rather than a gate this package writes.
 *
 * Exported for the consumer `defineHttp` does not cover: a test substituting
 * ONE scheme's authenticator provides its own on this port instead of minting a
 * second registry.
 */
export const authenticatorPort = <const S extends string>(
  scheme: S,
): PortClassOf<`HttpAuthenticator:${S}`, AuthenticatorService<unknown>> => {
  const id = `HttpAuthenticator:${scheme}`;
  // oxlint-disable-next-line typescript/no-extraneous-class -- a port is a phantom token; only a class expression carries the construct signature `PortClassOf` describes
  return memoised(id, () => class extends Port(id)<AuthenticatorService<unknown>> {});
};

/**
 * One port per scheme carrying that scheme's PRINCIPAL, so a unit module the
 * kind binds may name it in `needs` and inject the caller it was opened for.
 * Minted from the scheme name alone — the seed lands on it per unit.
 *
 * Memoised on the same map as {@link authenticatorPort}, and for the same
 * reason: `defineHttp` mints, a unit module depends, and a second `Port(id)`
 * call would cost di's duplicate-id warning for what is the designed pattern.
 */
export const principalPort = <const S extends string, P = unknown>(
  scheme: S,
): PortClassOf<`HttpPrincipal:${S}`, P> => {
  const id = `HttpPrincipal:${scheme}`;
  // oxlint-disable-next-line typescript/no-extraneous-class -- a port is a phantom token; only a class expression carries the construct signature `PortClassOf` describes
  return memoised(id, () => class extends Port(id)<P> {});
};

// The key a scheme's port is injected under: namespaced so it cannot collide
// with a dependency the caller named, and the scheme name follows the colon.
const AUTHENTICATOR = "@btravstack/http-server/authenticator:";

/** One injected dependency per scheme, keyed by {@link AUTHENTICATOR}. */
export const schemeDeps = (schemes: readonly string[]): Record<string, AnyPort> =>
  Object.fromEntries(
    schemes.map((scheme) => [`${AUTHENTICATOR}${scheme}`, authenticatorPort(scheme)]),
  );

/** What {@link schemeDeps} injected, read back off a services record keyed by scheme. */
export const schemeServices = (
  schemes: readonly string[],
  services: Readonly<Record<string, unknown>>,
): Readonly<Record<string, AuthenticatorService<unknown>>> =>
  Object.fromEntries(
    schemes.map((scheme) => [
      scheme,
      services[`${AUTHENTICATOR}${scheme}`] as AuthenticatorService<unknown>,
    ]),
  );

/**
 * What `HttpAuthenticator` hands back: a description `defineHttp` binds to a
 * port once the scheme name is known, carrying its principal and scope types
 * so the registry can be inferred rather than declared.
 */
export type Authenticator<P, Scope extends string, N, E = never> = {
  readonly options: unknown;
  readonly principal: P;
  readonly scope: Scope;
  readonly needs: N;
  readonly error: E;
  /**
   * Set by a scheme that resolves a caller from a **cookie**, which is what
   * makes a deployment a CSRF target: `defineHttp` turns it into a
   * `CookieSchemes` member, and the HTTP runtime's `csrf` default is "any
   * member". Absent on a scheme reading a header, where ambient authority is
   * not in play.
   */
  readonly cookie?: true;
};

/** Internal: the services record an arm receives, keyed exactly as `inject` was. */
type ServicesOf<D extends Readonly<Record<string, AnyPort>>> = {
  readonly [K in keyof D]: ServiceOf<InstanceType<D[K]>>;
};

/**
 * The two ways an authenticator is built — di's `Provider` construction family,
 * narrowed to the one service this mints. Each arm gives the other its key as
 * an optional `never`, so a literal naming both fails both arms rather than
 * matching one and ignoring the other.
 */
type SyncArm<D extends Readonly<Record<string, AnyPort>>, P, Scope extends string> = {
  readonly sync: (services: ServicesOf<D>) => AuthenticatorService<P, Scope>;
  readonly make?: never;
};

type MakeArm<D extends Readonly<Record<string, AnyPort>>, P, Scope extends string> = {
  readonly sync?: never;
  // Bounded by `unknown`, not `never`: this arm is both the constraint and
  // `ErrorOfArm`'s inference source, and a `never` bound rejects every function
  // whose `Err` branch carries a real error.
  // oxlint-disable-next-line unthrown/no-ambiguous-error-type
  readonly make: (services: ServicesOf<D>) => AsyncResult<AuthenticatorService<P, Scope>, unknown>;
};

/** Recovers the error the supplied `make` reports, rather than the `unknown` its constraint checks against. */
type ErrorOfArm<O> = O extends { readonly make: (...args: never) => AsyncResult<unknown, infer E> }
  ? E
  : never;

/**
 * The authenticator for one scheme, with its principal type — and the scopes it
 * can grant — stated at the call:
 *
 * ```ts
 * export const userAuth = HttpAuthenticator<Identity, "orders:export">()({
 *   inject: { verify: JwtVerifier },
 *   sync: ({ verify }) => (headers) => verify(headers.authorization),
 * });
 *
 * // An authenticator that reads nothing but the headers declares no deps:
 * export const serviceAuth = HttpAuthenticator<ServiceIdentity>()({
 *   inject: {},
 *   sync: () => (headers) => apiKey(headers["x-api-key"]),
 * });
 *
 * // `make` where building the scheme can FAIL, and the failure is startup's:
 * export const jwtAuth = HttpAuthenticator<Identity>()({
 *   inject: { env: Env },
 *   make: ({ env }) => Config.parse("HttpJwt", schema)(env).map(verifier),
 * });
 * ```
 *
 * A scheme that reads a **cookie** says so with `cookie: true`, beside
 * `inject`: that is what turns the runtime's `csrf` default on, and a scheme
 * that omits it is served cross-site state changes carrying its cookie.
 *
 * `sync` and `make` are the same pair di's `Provider` has, and naming both is
 * refused. `make` answers an `AsyncResult`, so its `Err` is the graph's — a
 * scheme whose configuration is wrong fails the boot, still typed, rather than
 * refusing every caller at runtime.
 *
 * The type arguments are explicit rather than inferred from the arm: inference
 * through a returned function's `AsyncResult` is where a principal silently
 * widens to `unknown`. The scheme NAME is not stated here — it is the key this
 * authenticator sits under in `defineHttp({ authenticators })`.
 */
export const HttpAuthenticator = <P, Scope extends string = never>() => {
  // The port is minted by `defineHttp`, which is the only place the scheme
  // NAME exists; this description is bound onto it there.
  return <
    const D extends Readonly<Record<string, AnyPort>>,
    O extends SyncArm<D, P, Scope> | MakeArm<D, P, Scope>,
  >(
    options: {
      readonly inject: D;
      readonly bearer?: true;
      /** Says the scheme resolves its caller from a cookie, which turns the `csrf` default on. */
      readonly cookie?: true;
    } & O,
  ): Authenticator<P, Scope, InstanceType<D[keyof D]>, ErrorOfArm<O>> => {
    // Mark the built service, where the shared authentication walk can see it.
    // Wrap rather than mutate a service the application's factory may share.
    const marked = (service: AuthenticatorService<P, Scope>): AuthenticatorService<P, Scope> =>
      Object.assign(
        (headers: IncomingHttpHeaders, query: URLSearchParams) => service(headers, query),
        { bearer: true as const },
      );
    const cookie = options.cookie === true ? { cookie: true as const } : {};
    if (options.bearer !== true) return { options, ...cookie } as never;
    return {
      options: {
        ...options,
        ...(options.sync !== undefined
          ? { sync: (services: ServicesOf<D>) => marked(options.sync!(services)) }
          : { make: (services: ServicesOf<D>) => options.make!(services).map(marked) }),
      },
      ...cookie,
    } as never;
  };
};

/** Which scheme answered, and what it answered with — the unit kind a request opens under. */
export type Resolved = { readonly scheme: string; readonly identity: unknown };

/**
 * The authentication walk, protocol-neutral: requirements in the order the
 * contract declared them, first satisfied wins. Shared by every answerer, so a
 * scope check cannot drift between protocols.
 *
 * A defect from an authenticator is a bug in that authenticator, not a
 * refusal — it stays on the defect channel rather than falling through, which
 * would let a broken verifier silently promote every caller to the next scheme.
 */
export const resolveScheme = (
  requirements: Requirements,
  authenticators: Readonly<Record<string, AuthenticatorService<unknown>>>,
  headers: IncomingHttpHeaders,
  query: URLSearchParams,
  observers: ServiceOf<typeof Observers> = [],
): AsyncResult<Resolved, Unauthenticated | UnderScoped | AuthenticatorUnavailable> =>
  fromSafePromise(walk(requirements, authenticators, headers, query, observers)).flatMap(
    (result) => result,
  );

/**
 * What a handler is injected: the identity bare, or `{ scheme, identity }` when
 * the endpoint names more than one scheme and the handler has to tell them
 * apart. One decision site, so the two answerers cannot drift.
 */
export const principalOf = (requirements: Requirements, resolved: Resolved): unknown =>
  // More than one SCHEME, not more than one requirement: one requirement may
  // name several schemes, and counting requirements disagreed with `SchemesOf`,
  // so the handler typed `Tagged` while this injected bare.
  new Set(requirements.flatMap((requirement) => Object.keys(requirement))).size > 1
    ? resolved
    : resolved.identity;

/** {@link resolveScheme} folded to what a handler is injected. */
export const resolvePrincipal = (
  requirements: Requirements,
  authenticators: Readonly<Record<string, AuthenticatorService<unknown>>>,
  headers: IncomingHttpHeaders,
  query: URLSearchParams = new URLSearchParams(),
): AsyncResult<unknown, Unauthenticated | UnderScoped | AuthenticatorUnavailable> =>
  resolveScheme(requirements, authenticators, headers, query).map((resolved) =>
    principalOf(requirements, resolved),
  );

const walk = async (
  requirements: Requirements,
  authenticators: Readonly<Record<string, AuthenticatorService<unknown>>>,
  headers: IncomingHttpHeaders,
  query: URLSearchParams,
  observers: ServiceOf<typeof Observers>,
  // oxlint-disable-next-line unthrown/prefer-async-result -- module-private; resolveScheme wraps it in fromSafePromise, which is the AsyncResult surface callers see
): Promise<Result<Resolved, Unauthenticated | UnderScoped | AuthenticatorUnavailable>> => {
  let underScoped = false;
  let scopes: readonly string[] | undefined;
  for (const requirement of requirements) {
    for (const [scheme, required] of Object.entries(requirement)) {
      // Asserted, not guarded: the router declares one dep per scheme its
      // contract names, so di refuses the graph long before a request lands.
      const authenticate = authenticators[scheme] as AuthenticatorService<unknown>;
      const resolved = await authenticate(headers, query);
      // Returned rather than unwrapped: the defect channel survives the
      // `flatMap` above, so a broken authenticator reaches the caller as a
      // defect instead of a refusal. `as never`: a defect carries no value, so
      // the Ok channel it declares is uninhabited whatever this walk answers.
      if (resolved.isDefect()) return resolved as never;
      if (resolved.isErr()) {
        if (resolved.error._tag === "AuthenticatorUnavailable") {
          observe(observers, {
            component: "auth",
            name: "authenticate",
            attributes: { scheme },
            traced: false,
          })({
            outcome: "error",
            cause: resolved.error,
          });
          return Err(resolved.error);
        }
        if (resolved.error._tag === "CredentialRefused") underScoped = true;
        continue;
      }
      const answer = resolved.value;
      // The BRAND, never a structural `"scopes" in answer` test, which misreads
      // a claims-shaped bare identity as the scoped answer.
      const scoped =
        typeof answer === "object" && answer !== null && GRANT in answer
          ? (answer as Grant<unknown, string>)
          : undefined;
      // A requirement naming scopes is NOT satisfied by a credential reporting
      // none. An empty `required` still passes trivially.
      const scopesGranted = scoped?.scopes ?? [];
      if (!required.every((scope) => scopesGranted.includes(scope))) {
        underScoped = true;
        // Alternatives are OR: advertise one complete requirement which would
        // suffice, never the union, and only from a verifier that accepted it.
        if (scopes === undefined && authenticate.bearer === true) scopes = [...required];
        continue;
      }
      const identity = scoped === undefined ? answer : scoped.identity;
      return Ok({ scheme, identity });
    }
  }
  return Err(underScoped ? new UnderScoped(scopes) : new Unauthenticated());
};
