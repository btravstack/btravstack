<!-- doctest: prelude
import { TestRuntimePort } from "@btravstack/testing";
import { Env } from "@btravstack/config";
import { Port, type Module, type Scope } from "@btravstack/di";
class Logger extends Port("Logger")<{
  readonly info: (message: string) => void;
  readonly lines: () => readonly string[];
}> {}
declare const OrderApi: Module<
  InstanceType<typeof TestRuntimePort> | Logger,
  never,
  Env | Scope
>;
-->

# @btravstack/testing

> Test the applications [`@btravstack/core`](../core) boots. A `test.extend`
> fixture that starts a module with a test's defaults and stops every app it
> started when the test ends, a tap that hands back the very services a booted
> graph holds, an in-memory runtime, a clock that moves on demand — the way
> `@nestjs/testing` is to NestJS, and kept out of the kernel so a production
> bundle never pulls the fakes in.

📖 **[Documentation](https://btravstack.github.io/btravstack/how-to/test-an-application)** ·
[Reference](https://btravstack.github.io/btravstack/reference/testing) ·
[API Reference](https://btravstack.github.io/btravstack/api/testing/)

```sh
pnpm add -D @btravstack/testing @btravstack/core @btravstack/config @btravstack/di unthrown
```

`@btravstack/core`, `@btravstack/config`, `@btravstack/di` and `unthrown` are
peer dependencies; the package depends on nothing else — not even `vitest`:
`bootFixture` is a plain `(ctx, use) => Promise<void>` function, which is
vitest's fixture protocol, so no import is needed to hand it to `test.extend`.
`jose` is an **optional** peer behind the `@btravstack/testing/jwt` subpath —
see below — so a consumer that never imports it installs nothing extra. Node
`>=26.1`.

## A booted application, as a fixture

```ts
import { bootFixture, tapped, type Boot } from "@btravstack/testing";
import { expect, test } from "vitest";

const it = test.extend<{ boot: Boot }>({
  boot: bootFixture({ env: { PORT: "0", HOST: "127.0.0.1" } }),
});

it("serves on an ephemeral port", async ({ boot }) => {
  const app = boot(OrderApi);

  await expect(app.runtimeInfo()).toBeOkWith(
    expect.objectContaining({ port: expect.any(Number) }),
  );
});

it("holds the very logger the use cases write to", async ({ boot }) => {
  const tap = tapped(OrderApi, [Logger]);
  await boot(tap.module).runtimeInfo();

  const [logger] = tap.services();
  expect(logger.lines()).toEqual([]);
});
```

`boot` is `start` as a test hands it out: the same signature, the same
compile-time gate, minus `signals` — always off — with `probes: false` unless
a call asks for a port, `preDrainDelayMs: 0` and a silent `onEvent` as
defaults, each overridable by the fixture's `defaults` and again per call.
When the test ends every app it started is stopped, on every exit path, a
failing assertion included; a **`Defect`** on `exited` fails the test even
when the test never looked at it, while a modeled `Err` — a startup failure
the test may be asserting — passes through.

`tapped(module, [Port, …])` composes one more provider around `module`,
depending on those ports, and remembers what it was built with: `services()`
answers the very instances the running graph holds once it is built — after
`runtimeInfo()` resolves, say — and throws before. The gate refuses a port
`module` does not export.

## What it ships

- **`bootFixture(defaults?)`** — the fixture above; `Boot` and `BootDefaults`
  are its types.
- **`tapped(module, ports)`** → `{ module, services() }` — read services out
  of a booted application.
- **`testRuntime(name?, { unit? })`** / **`TestRuntimePort`** — an in-memory
  `Runtime` with `submit()` to hold a unit open across a drain, `host()` to
  reach the `RuntimeHost` it was last started with, and a `module` that
  provides it where a starter would; `unit` is a module every submitted unit
  forks, with no seed, before its work runs — and what that module needs joins
  `module`'s own, so `start` names it instead of the first `submit()` failing.
- **`overridden(module, [providers])`** — substitute named providers into your
  **real** composition root, rather than maintaining a parallel test root
  beside it. It replaces one **provider**, never a subsystem: the replaced
  provider's siblings still construct, so swapping a whole adapter stack is
  still a different module composed in its place. An override for a port the
  tree stopped providing is a `WiringDefect` ("nothing to override"), which is
  what keeps a test root from drifting silently away from the real one — the
  drift that four hand-maintained parallel roots had already produced here.
  `overridden(module, [providers], { unit: { user: [providers] } })` reaches
  inside a unit module the root binds, by kind, with the same drift gate at
  boot.
- **`createFakeClock(start?)`** — a `ClockService` for `StartOptions.clock` whose
  time moves only on `advance(ms)`. `start` seeds it as the graph's `Clock`
  port, so the drain and every provider and unit fork that injects `Clock` —
  a cache TTL, a cached access token's lifetime, a session cookie's expiry —
  move with it; a bearer JWT's `exp` and `nbf` checks read wall time.
  Fixed ids are `StartOptions.ids`, a plain `() => string`.

The teardown rule: a `Defect` on `exited` fails the test, a modeled `Err` does
not.

## A local JWT issuer, on its own subpath

```ts
import { localIssuer } from "@btravstack/testing/jwt";

const issuer = await localIssuer({
  issuer: "https://issuer.test",
  audience: "orders-api",
}).get();

const token = await issuer.sign({ sub: "u-1" }).get();
// verify `token` against `issuer.jwks`, the same way a real JWKS would be
await issuer.close();
```

`sign` accepts a string or readonly audience list, including deliberately broad
tokens for recipient-policy rejection tests.

`@btravstack/testing/jwt`'s `localIssuer(options)` mints a generated key
pair, a `node:http` listener answering its public key as a JWKS, and a
`sign(claims?, options?)` closing over the private key — a real fetch against
a real JWKS document, for a test that wants the verifying library's own
behaviour rather than a double's. `sign`'s `expiresIn: false` mints a token
with no `exp` claim, and the key is RS256. Under CommonJS the subpath relies on `require(esm)`: `jose` is
ESM-only, so the CJS build's `require("jose")` depends on `require(esm)`;
ESM consumers, and anyone who never imports the subpath, are unaffected.

## License

[MIT](./LICENSE) © Benoit TRAVERS
