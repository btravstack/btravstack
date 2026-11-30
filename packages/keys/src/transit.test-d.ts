/**
 * What `transitKeys()` needs is in its type: the variables it reads, and a
 * `TransitToken` the root must supply. A provider written against
 * `EnvelopeKeys` composes with either adapter unchanged.
 *
 * Type-checked by this package's `typecheck` script, never executed.
 */
import { Env } from "@btravstack/config";
import { Clock, systemClock, type StartEnvironment } from "@btravstack/core";
import { Module, Port, Provider } from "@btravstack/di";
import { OkAsync, type AsyncResult } from "unthrown";

import { EnvelopeKeys, type KeyErased, type KeyGeneration, type KeysUnavailable } from "./keys.js";
import { kmsKeys } from "./kms.js";
import { TransitToken, transitJwtLogin, transitKeys, transitTokenFile } from "./transit.js";

const Root = Module("Root")({
  imports: [transitKeys()],
  provides: [transitTokenFile()],
  exports: [EnvelopeKeys],
});

const _complete: StartEnvironment<typeof Root> = {
  KEYS_TRANSIT_ADDRESS: "https://openbao.internal:8200",
  KEYS_TRANSIT_KEY_PREFIX: "tenant-",
  KEYS_TRANSIT_TOKEN_FILE: "/var/run/secrets/openbao/token",
  KEYS_TRANSIT_MOUNT: "transit",
  KEYS_TRANSIT_TIMEOUT_MS: "10000",
  KEYS_CACHE_TTL_MS: "300000",
};

// @ts-expect-error — `KEYS_TRANSIT_KEY_PREFIX` is required: no owner's key can be named without it.
const _missing: StartEnvironment<typeof Root> = {
  KEYS_TRANSIT_ADDRESS: "https://openbao.internal:8200",
  KEYS_TRANSIT_TOKEN_FILE: "/var/run/secrets/openbao/token",
};

// @ts-expect-error — the address is the environment's, never an option.
const _pinnedAddress = transitKeys({ address: "https://openbao.internal:8200" });

const Login = Module("Login")({
  imports: [transitKeys()],
  provides: [transitJwtLogin({ mount: "jwt" })],
  exports: [EnvelopeKeys],
});

const _login: StartEnvironment<typeof Login> = {
  KEYS_TRANSIT_ADDRESS: "https://openbao.internal:8200",
  KEYS_TRANSIT_KEY_PREFIX: "tenant-",
  KEYS_TRANSIT_LOGIN_ROLE: "documents",
  KEYS_TRANSIT_LOGIN_JWT_FILE: "/var/run/secrets/tokens/openbao",
};

const _fileless: StartEnvironment<typeof Login> = {
  KEYS_TRANSIT_ADDRESS: "https://openbao.internal:8200",
  KEYS_TRANSIT_KEY_PREFIX: "tenant-",
  KEYS_TRANSIT_LOGIN_ROLE: "documents",
  // @ts-expect-error — the token file is the other provider's variable, which this root does not read.
  KEYS_TRANSIT_TOKEN_FILE: "/var/run/secrets/openbao/token",
};

const env = Provider(Env)({ inject: {}, value: {} });
const clock = Provider(Clock)({ inject: {}, value: systemClock });

const Tokenless = Module("Tokenless")({
  imports: [transitKeys()],
  provides: [env, clock],
  exports: [EnvelopeKeys],
});
// @ts-expect-error — UNSATISFIED DEPENDENCIES: nothing provides `TransitToken`.
const _tokenless = Module.scoped(Tokenless, () => OkAsync());

const PerOwner = Module("PerOwner")({
  imports: [transitKeys()],
  provides: [
    env,
    clock,
    Provider(TransitToken)({
      inject: {},
      value: { token: (owner) => OkAsync(`a token whose policy covers ${owner} alone`) },
    }),
  ],
  exports: [EnvelopeKeys],
});
const _perOwner = Module.scoped(PerOwner, () => OkAsync());

class Readable extends Port("Readable")<{
  readonly check: (generation: KeyGeneration) => AsyncResult<void, KeyErased | KeysUnavailable>;
}> {}

const readable = Provider(Readable)({
  inject: { keys: EnvelopeKeys },
  sync: ({ keys }) => ({
    check: (generation) => keys.rootKey(generation).map((): void => undefined),
  }),
});

const _onKms = Module("OnKms")({ imports: [kmsKeys()], provides: [readable], exports: [Readable] });
const _onTransit = Module("OnTransit")({
  imports: [transitKeys()],
  provides: [readable, transitTokenFile()],
  exports: [Readable],
});

void _complete;
void _missing;
void _pinnedAddress;
void _login;
void _fileless;
void _tokenless;
void _perOwner;
void _onKms;
void _onTransit;
