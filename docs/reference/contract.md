---
title: "@btravstack/contract"
description: The contract tier — authentication markers, cursor pages, and typed oRPC schema accessors.
---

# @btravstack/contract

> **Reference.** A complete, structured description of the contract tier's
> public surface: every export of `@btravstack/contract` and its `/zod` and `/orpc`
> subpaths — what a marked node carries and what reads it, and the one shape of
> a page. For the task, see
> [Protect a procedure](/how-to/protect-a-procedure); for how the HTTP starter
> turns the marker into a typed `opts.context.principal`, see
> [`@btravstack/http-server`](/reference/http-server). Generated signatures are under
> [API reference](/api/contract/).

A marker a contract puts on a node — a record of procedures, or a single
procedure — to say _"this requires a caller satisfying one of these security
requirements"_, readable by both the client that imports the contract and the
server that implements it. A requirement is OpenAPI's own shape: a security
scheme's name, mapped to the scopes it must grant. The root never talks to oRPC,
HTTP, AMQP or Temporal: it is a plain marker over `WeakMap` identity,
transport-agnostic by construction.

**The contract says _which schemes_ protect a route and _which scopes_ each
must grant; the application's `defineHttp({ authenticators })` says _what each
scheme resolves to_.** No identity type is named here at all, so nothing about
the server's view of a caller reaches a client.

## Exports

`packages/contract/src/index.ts` exports exactly this:

| Export                | Kind  | What it is                                                                                                                                                                                                       |
| --------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `authenticated`       | value | `<const R extends Requirements & { readonly [I in keyof R]: OneScheme<R[I]> }>(...requirements: R) => <T extends object>(node: T) => Authenticated<T, R>` — curried; marks a node with the requirements it names |
| `isAuthenticated`     | value | `(node: object) => Requirements \| undefined` — what **this exact node** requires, or `undefined` when nobody marked it                                                                                          |
| `Requirement`         | type  | `Readonly<Record<string, readonly string[]>>` — one security scheme's name mapped to the scopes it must grant; a second key is refused at the mark                                                               |
| `Requirements`        | type  | `readonly Requirement[]` — ORed, tried in declaration order                                                                                                                                                      |
| `OneScheme<Q>`        | type  | `SeveralKeys<keyof Q> extends false ? Q : never` — the refusal above as a constraint a consumer can intersect into a requirement-typed surface of its own                                                        |
| `Authenticated<T, R>` | type  | `T & { readonly [PrincipalKey]: R }` — `T`'s own keys plus one phantom key holding the exact requirements, for the type checker only                                                                             |
| `PrincipalKey`        | type  | `typeof PRINCIPAL`, the marker's key — exported so a consumer's mapped type can `Exclude<keyof C, PrincipalKey>` and land on the contract's own keys                                                             |
| `IsMarked<T>`         | type  | `T extends { readonly [PrincipalKey]: Requirements } ? true : false` — whether **this exact node** carries the marker, as a yes/no rather than a type                                                            |
| `RequirementsOf<T>`   | type  | the exact `Requirements` **this exact node** was marked with, `never` when it is unmarked                                                                                                                        |

### The page, under `@btravstack/contract/zod`

`packages/contract/src/pagination.ts` adds these to the root, and
`src/zod.ts` is the subpath:

| Export              | Where  | Kind  | What it is                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | ------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Page<T>`           | root   | type  | `{ items: readonly T[] }` and, per side, either a `true` flag with its cursor or a `false` flag with no cursor field                                                                                                                                                                                                                                                                                                            |
| `page`              | root   | value | `<T>(items: readonly T[], cursors: { previous: string \| null; next: string \| null }) => Page<T>` — the flags are derived                                                                                                                                                                                                                                                                                                      |
| `Sort<F>`           | root   | type  | `{ field: F; direction: "asc" \| "desc" }` — one sort key, not a list; both halves required, so a field with no direction is unrepresentable                                                                                                                                                                                                                                                                                    |
| `PageRequest<F>`    | root   | type  | `{ limit: number }` with `after` **or** `before`, never both, and — when `F` is not `never` — a required `sort: Sort<F>`; a listing that names no sortable vocabulary can never carry one                                                                                                                                                                                                                                       |
| `PageQuery`         | root   | type  | `{ limit: number; after?: string; before?: string }` and either a required `sort: Sort` or no `sort` field — the flat shape a schema validates to, keeping `PageRequest`'s two states                                                                                                                                                                                                                                           |
| `SortIsDecided<Q>`  | root   | type  | `"sort" extends keyof Q ? (Q extends { sort: Sort } ? unknown : { sort: "A SORT IS REQUIRED OR ABSENT — an optional one is neither" }) : unknown` — the gate `pageRequest` intersects into its parameter, refusing a `Q` whose `sort` is optional rather than required or absent, with that literal as the message the compiler shows; a wrapper around `pageRequest` restates it as `<Q extends PageQuery & SortIsDecided<Q>>` |
| `pageRequest`       | root   | value | `<Q extends PageQuery>(query: Q & SortIsDecided<Q>) => (Q extends { readonly sort: Sort<infer F> } ? PageRequest<F> : PageRequest) & Omit<Q, "after" \| "before">` — the crossing, filters and sort carried through; an OPTIONAL `sort` is refused at the call rather than narrowed to the unsorted request                                                                                                                     |
| `Keyset`            | root   | type  | `{ take: number; backward: boolean; cursor: string \| undefined; page }` — one keyset window, both halves                                                                                                                                                                                                                                                                                                                       |
| `SortedKeyset<F>`   | root   | type  | `{ resumable: true; take: number; backward: boolean; sort: Sort<F>; cursor: readonly [sortValue: string, key: string] \| undefined; page }` — a keyset for a sorted listing; `page`'s `cursorOf` returns the sort value AND the tiebreak                                                                                                                                                                                        |
| `CursorRefused`     | root   | type  | `{ resumable: false; cursor: string; reason: "malformed" \| "sort-mismatch" }` — a cursor a sorted `keyset` could not honour, and why                                                                                                                                                                                                                                                                                           |
| `keyset`            | root   | value | `(request: PageRequest) => Keyset`; overloaded `<F extends string>(request: PageRequest<F>) => SortedKeyset<F> \| CursorRefused` for a sorted request — the over-fetch, the direction, the trim and both cursors. It does not run the query                                                                                                                                                                                     |
| `pageOf`            | `/zod` | value | `<Item extends z.ZodType>(item: Item)` — the four pages that exist, as a union of four `strictObject`s                                                                                                                                                                                                                                                                                                                          |
| `sortableBy`        | `/zod` | value | `<Item extends z.ZodObject, const Keys extends readonly [string, ...string[]]>(item: Item, keys: Keys) => Keys` — the sortable vocabulary, checked against `item`'s own schema; a name outside its shape, or a nullable or optional key, is a compile error                                                                                                                                                                     |
| `SortOptions<Keys>` | `/zod` | type  | `{ sortableBy: Keys; defaultSort: Sort<Keys[number]> }` — `pageRequestOf`'s sorted overload; `defaultSort` is **required** alongside `sortableBy`                                                                                                                                                                                                                                                                               |
| `pageRequestOf`     | `/zod` | value | `(filters, limits?: PageLimits)`; overloaded `(filters, options: PageLimits & SortOptions<Keys>)` for a sorted listing — the input schema, refusing both cursors, with this listing's filters and, when sorted, its `sort` field `prefault`ed to `defaultSort`. `limit`, `after`, `before` and `sort` are reserved                                                                                                              |
| `PageLimits`        | `/zod` | type  | `{ defaultLimit?: number; maxLimit?: number }` — default `20` (the ceiling, when that is lower), ceiling `100`                                                                                                                                                                                                                                                                                                                  |

A cursor is an **opaque string**. The server mints it and is the only side
that may read it; the client hands it back verbatim and interprets nothing.

### Procedure schemas, under `@btravstack/contract/orpc`

Install `@orpc/contract` and `zod` alongside this optional subpath. It has no
GraphQL or server dependency; the root still needs neither peer.

| Export                            | What it returns                                                            |
| --------------------------------- | -------------------------------------------------------------------------- |
| `contractInputSchema(procedure)`  | The procedure's single Zod input schema, with its exact type and identity  |
| `contractOutputSchema(procedure)` | The procedure's single Zod output schema, with its exact type and identity |

These accessors preserve object composition, defaults, refinements, brands
and codecs. Contracts can export their operations alone: a consumer derives
the schema and chooses the input or output type appropriate to its side.

```ts
import { contractInputSchema, contractOutputSchema } from "@btravstack/contract/orpc";
import { oc } from "@orpc/contract";
import { z } from "zod";

const amount = z.codec(z.string(), z.bigint(), { decode: BigInt, encode: String });
const payment = oc
  .input(z.object({ amount, reference: z.string().default("payment") }))
  .output(z.object({ receipt: amount }));

const paymentRequest = contractInputSchema(payment);
const paymentResponse = contractOutputSchema(payment);
export type ClientInput = z.input<typeof paymentRequest>;
export type ServerInput = z.output<typeof paymentRequest>;
export type ServerOutput = z.input<typeof paymentResponse>;
export type ClientOutput = z.output<typeof paymentResponse>;
export const paymentAmount = paymentRequest.pick({ amount: true });
```

For the input schema, the client supplies a string amount and may omit the
reference; the handler receives a bigint and a required reference. For the
output schema, the handler supplies its input and the client receives its
validated output. A transport's own wire encoding is a separate boundary.

An absent schema or a non-Zod Standard Schema is rejected by the types. At
runtime, each accessor requires exactly one Zod schema and throws a
`ZodError` during composition for absent, non-Zod or chained schemas. Returning
only one stage of a chain would drop validation. Pothos's `contractInput`
remains available as an alias of `contractInputSchema`.

## `authenticated(...requirements)(node)`

**Curried.** The first call takes one or more `Requirement`s — a scheme name
mapped to the scopes it must grant — and returns the function that marks a
node. Apply that to a record of procedures (the **default** for every procedure
beneath it) or to a single procedure (which **replaces** that default for
itself):

```ts
import { authenticated } from "@btravstack/contract";
import { oc } from "@orpc/contract";
import { z } from "zod";

const ordersContract = authenticated({ user: [] })({
  place: oc
    .input(z.object({ id: z.string(), quantity: z.number() }))
    .output(z.object({ id: z.string() })),

  // Its own mark replaces the group default: a `user` token granting the
  // `orders:export` scope, or a `service` token needing no scope at all.
  export: authenticated(
    { user: ["orders:export"] },
    { service: [] },
  )(oc.output(z.object({ csv: z.string() }))),
});

export const contract = {
  orders: ordersContract,
  customers: {
    find: oc
      .input(z.object({ id: z.string() }))
      .output(z.object({ name: z.string() })),
  },
};
```

Three rules, and they are OpenAPI's own:

- **Requirements are ORed**, tried in the order given: the first one a caller
  satisfies wins.
- **A requirement names one scheme**, and a second key is a **compile error**
  rather than a documented caveat. AND-within-a-requirement is deliberately
  not modelled — requiring two credentials at once would put a record rather
  than a single identity on the handler — and the discrepancy runs the wrong
  way: OpenAPI reads `{ user: [], mtls: [] }` as AND while the starter walks
  the entries and takes the first that satisfies, which is OR, so a
  requirement copied out of an OpenAPI document would silently admit a caller
  presenting either. A composite scheme models it where it is genuinely
  needed.
- **Nearest mark wins.** A marked record is a default; a marked procedure
  beneath it replaces that default for itself rather than adding to it.

Nothing about identity is stated here, and nothing has to be kept in step
between two contracts: `{ user: [] }` says a caller must present the `user`
scheme, not who a `user` is.

## `IsMarked`, `RequirementsOf` and `isAuthenticated`

`IsMarked` answers yes/no at the type level, `RequirementsOf` reads the exact
requirements back, and `isAuthenticated` answers the same question at runtime,
for one node:

```ts
import {
  authenticated,
  isAuthenticated,
  type IsMarked,
  type Requirements,
  type RequirementsOf,
} from "@btravstack/contract";
import { oc } from "@orpc/contract";
import { z } from "zod";

const quote = authenticated({ user: ["quotes:read"] })(
  oc
    .input(z.object({ id: z.string() }))
    .output(z.object({ total: z.number() })),
);

export type QuoteIsMarked = IsMarked<typeof quote>; // true
export type QuoteNeeds = RequirementsOf<typeof quote>; // [{ user: ["quotes:read"] }]
export const required: Requirements | undefined = isAuthenticated(quote);
```

`isAuthenticated` answers for **one node only**, and answers `undefined` — not
an empty array — when nobody marked it, so "public" cannot be confused with
"protected by nothing satisfiable". Ancestry — a marked parent implying a
marked child — is the caller's to carry: this package tracks nodes, not trees.
`@btravstack/http-server`'s router walk carries the inherited requirements for exactly
that, mirroring what the types do when a marked record pushes its requirements
onto each child that declares none of its own.

## The contract says which schemes; the application says what each one is

Nothing here names an identity type, so there is nothing in the contract to
keep minimal and nothing in it to leak. What each scheme resolves to is stated
once, server-side, by `@btravstack/http-server`'s
[`defineHttp({ authenticators })`](/reference/http-server) — and a handler minted from
that call sees it with no annotation of its own.

Two things follow. Enriching what a deployment knows about its callers —
roles, an org tier, an internal id — is never a contract change and reaches no
client. And there is no identity pair left to compare: declaring a scheme and
implementing it are the same act, so a scheme the contract names with no
authenticator behind it is di's own unmet need on `HttpAuthenticator:<scheme>`,
not a gate either package writes.

A marked fragment reached through anything but a `defineHttp` call types
`principal: never`, so every read of it is a compile error. That is the signal
to use the factory, not a fallback.

## Three load-bearing properties

**Zero dependencies and no required peers.** Nothing in the root imports
oRPC, `di`, `core` or `unthrown`; `/zod` and `/orpc` isolate their optional
vendor peers. That is what lets a client take a contract without pulling in
the server that implements it, and what would let an AMQP or Temporal contract
reuse the same marker: it has no opinion about which transport reads it.

**The combinator returns the node unchanged and sets no property on it.**
`authenticated(...requirements)(node) === node`, with nothing added —
`PRINCIPAL` is `declare`d
and never assigned, so it exists only in the type system. There is no key for
oRPC's `implement()` to walk as a procedure and nothing for its builders to
strip; the mark lives in a `WeakMap` keyed by identity, mapping each node to
the requirements it was marked with, shared across copies of
this package (see the warning below).

**Applied after a builder chain is finished, never inside one.**
`authenticated(...requirements)` wraps a finished node — the last call in a chain, or a whole
record of finished nodes. Applied mid-chain it is lost, because
`oc.router(...)` rebuilds every node: lost on **both** sides at once, the type
and the runtime mark together, which makes it a dropped protection rather than
a bypass. No oRPC builder has to know the marker exists.

## What it does not do

- **It does not enforce anything.** A node with no mark on it or above it is public, and forgetting
  the marker fails nothing — the contract makes a protected route _legible_,
  not mandatory. Opt-in by construction; see
  [Protect a procedure](/how-to/protect-a-procedure).
- **It does not authenticate, and it does not name a principal.** Turning a
  request into a principal is `@btravstack/http-server`'s `HttpAuthenticator`, what
  each scheme resolves to is `defineHttp({ authenticators })`, and what a token
  means is the application's.
- **It does not check a scope either.** It declares one; comparing a
  credential's granted scopes against it — and answering `403` rather than
  `401` — is the starter's.
- **It does not model resource-dependent authorization.** A scope is a property
  of the credential and is answerable before dispatch, which is why it is here.
  "Is this caller the order's owner?" is not, and stays in the handler — see
  [Authorize a request](/how-to/authorize-a-request).
- **It carries no OpenAPI document metadata.** A scheme's own definition —
  `type: http`, `bearerFormat`, an OAuth flow — belongs beside the contract,
  not in the marker.

## Paging a listing

One page, described once. The type a port speaks and the schema a contract
publishes are the same shape:

<!-- doctest: prelude
declare const orderView: import("zod").ZodObject<{
  id: import("zod").ZodString;
  quantity: import("zod").ZodNumber;
}>;
declare const rows: readonly { readonly id: string }[];
declare const startCursor: string | null;
declare const endCursor: string | null;
declare const sortedRequest: import("@btravstack/contract").PageRequest<"quantity">;
declare const sortedRows: readonly { readonly id: string; readonly quantity: number }[];
-->

```ts
import { pageOf, pageRequestOf } from "@btravstack/contract/zod";

export const listing = oc
  .input(pageRequestOf({ minQuantity: z.number().int().min(1).optional() }))
  .output(pageOf(orderView));
```

**A flag and its cursor are one fact.** `hasNextPage: true` carries the
`nextCursor` that continues the listing; `hasNextPage: false` has no
`nextCursor` field at all. So "there is more, and nothing to follow it with" —
and its twin, a cursor nobody may use — are unrepresentable rather than merely
unexpected, and a client that checked the flag holds the cursor with no null
to widen it.

**A page runs in one direction.** `after` and `before` are a union in
`PageRequest` and a refusal in `pageRequestOf`'s schema, so the type and the
wire say the same thing: "after X and before Y" is a range query wearing a
page's clothes. The schema refuses it rather than a handler, so the rule is
published in the OpenAPI document and answered as a validation error.

`pageOf` emits a **union** of four closed objects rather than an
intersection: `allOf` of closed objects validates nothing in JSON Schema, and
the emitted document is an interop surface. `strictObject`, so a cursor on a
closed side is refused rather than stripped — a stripping parser would accept
what its own published schema rejects.

**The two halves cannot drift.** A type test pins that what `pageOf` parses to
is a `Page`, and a spec pins that every page `page()` builds parses against
`pageOf` — so a field dropped, loosened or renamed on either side fails a
check.

The limit uses zod's `prefault` rather than `default`, because a default is
handed back **unparsed**: a listing whose `defaultLimit` sat above its own
`maxLimit` would otherwise serve a page larger than it published. The emitted
input schema is identical either way.

### Sorting a listing

A listing that wants one declares its own vocabulary, checked against the
item it already publishes, and a default — `defaultSort` is **required**
alongside `sortableBy`, because an implicit default is a listing sorted by
something nobody chose:

```ts
import { sortableBy } from "@btravstack/contract/zod";

export const sortedListing = oc
  .input(
    pageRequestOf(
      { minQuantity: z.number().int().min(1).optional() },
      {
        sortableBy: sortableBy(orderView, ["quantity"]),
        defaultSort: { field: "quantity", direction: "desc" },
      },
    ),
  )
  .output(pageOf(orderView));
```

A name outside the item's shape, or a nullable or optional one, is refused at
`sortableBy` itself — a compile error rather than a `400`, and rather than
handled per adapter: a null in a sort key breaks the comparison that walks
the keyset, so refusing it once here is what keeps every adapter from having
to.

**The wire cursor carries the sort verbatim, not hashed.** `field:direction`
is the head of a sorted cursor — the field half `encodeURIComponent`d, like
the sort value and the tiebreak that follow it — and legible on purpose: the
vocabulary is already public in the emitted OpenAPI document (`sortableBy`'s
own keys), so hashing it would hide nothing a reader could not already see.

**A cursor is valid only for the sort it was issued under, and a mismatch is
refused.** Sorted, `keyset(request)` answers `SortedKeyset<F> |
CursorRefused` — a union the adapter must branch on, discriminated by
`resumable`, rather than an unfiltered page served from the wrong side:

```ts
import { keyset } from "@btravstack/contract";

const sortedKeys = keyset(sortedRequest);
const sorted = sortedKeys.resumable
  ? sortedKeys.page(sortedRows, (row) => [String(row.quantity), String(row.id)])
  : sortedKeys.reason; // "malformed" or "sort-mismatch"
```

`SortedKeyset<F>.page`'s `cursorOf` returns **both** values a sorted seek
needs — the sort key's and the tiebreak's — because a store queried with only
the first seeks on one column and silently skips every row that ties on it: a
forgotten tiebreak is a compile error here, not a keyset that drops rows in
production. `CursorRefused.reason` is `"malformed"` or `"sort-mismatch"`,
told apart because they are separately triageable — the first is not
actionable, the second tells a caller to re-issue from the first page.

### The three call sites

An adapter pages a listing with `keyset`. It answers one object holding both
halves of a keyset page — what to ask the store for, and how to fold what comes
back — and the store's own seek call goes in between:

<!-- doctest: prelude
declare const store: {
  seek: (keys: { take: number; backward: boolean; cursor: string | undefined }) =>
    readonly { readonly id: number; readonly name: string }[];
};
declare const request: import("@btravstack/contract").PageRequest;
-->

```ts
import { keyset } from "@btravstack/contract";

const keys = keyset(request);
const listed = keys.page(store.seek(keys), (row) => String(row.id));
```

The two halves ride one object because they have to **agree**. `take` is one
more row than the page — the extra row is how a page learns there is another,
without a second count query — and `page` subtracts that same row back out. A
store queried for `limit` and folded as though it had been queried for
`limit + 1` reports the last page as having a next one, forever.

**Backward is not forward reversed.** `before` walks the index descending, so
the rows arrive newest-first and `page` hands them back ascending — a previous
page reads the way a next one does. It also flips which side the extra row
proves: paging forward one more row means there is a page **after**, paging
backward it means there is one **before**. And a cursor is minted only from a
row actually on the page, so an empty page carries neither — which is what
keeps both flags honest.

`page` takes a third argument where the row a store seeks by is not the thing
the port hands back — an adapter pages on a surrogate key and answers domain
entities, so the cursor and the item come off the same row by two routes:

```ts
const named = keys.page(
  store.seek(keys),
  (row) => String(row.id),
  (row) => row.name,
);
```

What `keyset` deliberately does not do is run the query: the seek is the one
thing this tier cannot express, and every store spells it differently. Where a
store already reports both cursors itself, `page` takes them directly:

```ts
import { page } from "@btravstack/contract";

const built = page(rows, { previous: startCursor, next: endCursor });
```

A controller turns a validated input into what the port takes, carrying the
listing's own filters through untouched:

```ts
import { pageRequest } from "@btravstack/contract";

const requested = pageRequest({ limit: 20, after: "c", minQuantity: 2 });
```

A port names `Page` and `PageRequest` in its own signature, and neither the
adapter nor the transport gets to invent a different one.

### What it deliberately is not

**A branded cursor.** A brand would have to be minted by the schema to survive
parsing, and both zod's own brand and a `transform` change what
`toJSONSchema` emits — trading the interop target for a guarantee the server
already gives by refusing a cursor it cannot read.

**Offset pages, page numbers, totals.** A cursor page is one opinion, and a
second one is a second way to do the same thing. A listing that needs a count
returns it as its own field.

**An error.** A malformed cursor is the application's error, named in its own
vocabulary and triaged at each transport — the same reason this package ships
no shared `NotFound`.

## Peer dependencies

`zod`, optional, and only for the `/zod` subpath. The root has no runtime
dependencies and no required peers, so `pnpm add @btravstack/contract` is the
whole install for a contract that only marks its procedures; a contract that
uses `pageOf` or `pageRequestOf` already has `zod` for its own schemas.
Node `>=26.1`.

::: warning One copy — and a second one is a compile error, not an open route
`PrincipalKey` is a `unique symbol`, so two copies of this package mint two
different brands: a contract marked against one does not type as marked in the
other. The **runtime** registry does not split that way — it hangs off
`globalThis` under `Symbol.for("@btravstack/contract/requirements")`, so every
copy reads and writes one `WeakMap`.

That asymmetry is deliberate. A module-private map would make a second copy
silent: `isAuthenticated` `undefined` everywhere, no scheme dependency
declared, and a marked route **served open**. Sharing the registry makes the two halves fail
together, and the type half fails loudly. `@btravstack/http-server` peers on this
package so an application holds a single copy in the first place.

`PRINCIPAL` is also never exported as a value, and must stay that way: a
nameable brand could be written onto a contract node by hand without the
matching `WeakMap` entry — typed as protected, unmarked at runtime, so no
authenticator is demanded and a handler reads a principal nothing injected.
See
[Peer dependencies](/explanation/peer-dependencies).
:::

## See also

- [Protect a procedure](/how-to/protect-a-procedure) — mark, authenticate,
  compose.
- [`@btravstack/http-server`](/reference/http-server) — `defineHttp`, `HttpAuthenticator`,
  `Unauthenticated`, and what a marked leaf's handler receives.
- [Order API (HTTP)](/examples/order-api) — a contract with one marked
  fragment, one public one, and a procedure that overrides its group's
  default.
