import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { Env, type ConfigInvalid, type Environment } from "@btravstack/config";
import {
  Clock,
  HealthChecks,
  Observers,
  type Operation,
  type Settle,
  type Settled,
  systemClock,
} from "@btravstack/core";
import { Module, Port, Provider, type Context } from "@btravstack/di";
import { createExchangeClient } from "@btravstack/internal-test-infra/keycloak";
import {
  ORY_ISSUER,
  createServiceClient,
  type OryServiceClient,
} from "@btravstack/internal-test-infra/ory";
import { createFakeClock, type FakeClock } from "@btravstack/testing";
import { allAsync, type AsyncResult } from "unthrown";
import { test } from "vitest";

import { oauthClient, type OAuthClientOptions } from "../client.js";
import { TokenSource, type TokenSourceService } from "../token-source.js";

/** The callee every provisioned client may ask a token for. */
export const AUDIENCE = "https://orders.example.test";

/** The one scope every provisioned client is granted. */
export const SCOPE = "orders:read";

/** One operation an observer was handed, with how it settled. */
export type Observation = {
  readonly operation: Operation;
  settled?: Settled;
};

type ControlledGrant = {
  readonly parameters: Record<string, string>;
  readonly succeed: () => void;
  readonly refuse: () => void;
};

/** A graph around `oauthClient(options)`, over the fixtures' clock and observer, run for the length of `body`. */
export type Tokens = <T, E>(
  options: OAuthClientOptions & { readonly env: Environment },
  body: (ctx: Context<TokenSource | HealthChecks>) => AsyncResult<T, E>,
) => AsyncResult<T, E | ConfigInvalid>;

export type OAuthFixtures = {
  readonly exchange: Awaited<ReturnType<typeof createExchangeClient>>;
  readonly clock: FakeClock;
  /** A client of this test's own, allowed {@link AUDIENCE} and {@link SCOPE}. */
  readonly client: OryServiceClient;
  /** The environment a deployment of {@link client} sets. */
  readonly env: Environment;
  /** Every fetch the source reported, in order. */
  readonly observations: Observation[];
  readonly tokens: Tokens;
  /** What Hydra says a token it issued is. */
  readonly introspect: (token: string) => Promise<unknown>;
  /**
   * Scripted issuers answering what the gate's Hydra never does: `challenging`
   * refuses every client as RFC 6749 §5.2 spells it for Basic authentication —
   * `401` with a `WWW-Authenticate` challenge — and `failing` answers every
   * token request with a `503` and an OAuth error body. `issuing` answers each
   * token request with a fresh bearer.
   */
  readonly scripted: {
    readonly requests: readonly {
      readonly path: string;
      readonly authorization: string | undefined;
    }[];
    readonly challenging: string;
    readonly failing: string;
    readonly issuing: string;
    readonly controlled: {
      readonly issuer: string;
      readonly discoveryReached: Promise<void>;
      readonly releaseDiscovery: () => void;
      readonly nextGrant: () => Promise<ControlledGrant>;
    };
  };
};

export const it = test.extend<OAuthFixtures>({
  // oxlint-disable-next-line no-empty-pattern -- a fixture with no dependencies still takes vitest's destructured first parameter
  exchange: async ({}, use) => {
    await use(await createExchangeClient());
  },
  // oxlint-disable-next-line no-empty-pattern -- vitest's fixture signature: one that names no other fixture still takes the destructured first parameter
  clock: async ({}, use) => {
    await use(createFakeClock());
  },
  // oxlint-disable-next-line no-empty-pattern -- see above
  client: async ({}, use) => {
    await use(await createServiceClient({ audience: [AUDIENCE], scope: SCOPE }));
  },
  env: async ({ client }, use) => {
    await use({
      OAUTH_ISSUER: ORY_ISSUER,
      OAUTH_CLIENT_ID: client.clientId,
      OAUTH_CLIENT_SECRET: client.clientSecret,
    });
  },
  // oxlint-disable-next-line no-empty-pattern -- see above
  observations: async ({}, use) => {
    await use([]);
  },
  tokens: async ({ clock, observations }, use) => {
    const recorder = (operation: Operation): Settle => {
      const observation: Observation = { operation };
      observations.push(observation);
      return (settled) => {
        observation.settled = settled;
      };
    };
    await use(({ env, ...options }, body) =>
      Module.scoped(
        Module("Tokens")({
          imports: [oauthClient(options)],
          provides: [
            Provider(Env)({ inject: {}, value: env }),
            Provider(Clock)({ inject: {}, value: clock }),
            Provider.member(Observers)({ inject: {}, value: recorder }),
          ],
          exports: [TokenSource, HealthChecks],
        }),
        body,
      ),
    );
  },
  // oxlint-disable-next-line no-empty-pattern -- see above
  scripted: async ({}, use) => {
    let issued = 0;
    const requests: { path: string; authorization: string | undefined }[] = [];
    let reachedDiscovery!: () => void;
    const discoveryReached = new Promise<void>((resolve) => {
      reachedDiscovery = resolve;
    });
    let releaseDiscovery!: () => void;
    const discoveryReleased = new Promise<void>((resolve) => {
      releaseDiscovery = resolve;
    });
    const grants: ControlledGrant[] = [];
    const waiting: Array<(grant: ControlledGrant) => void> = [];
    const server = createServer((request, response) => {
      requests.push({ path: request.url ?? "", authorization: request.headers.authorization });
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const [, name, rest] = (request.url ?? "").split(/^\/(\w+)/);
      response.setHeader("content-type", "application/json");
      if (rest === "/.well-known/openid-configuration") {
        const issuer = `${base}/${name}`;
        const answer = () =>
          response.end(JSON.stringify({ issuer, token_endpoint: `${issuer}/token` }));
        if (name === "controlled") {
          reachedDiscovery();
          void discoveryReleased.then(answer);
        } else answer();
        return;
      }
      if (name === "controlled") {
        let body = "";
        request.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });
        request.on("end", () => {
          const parameters = Object.fromEntries(new URLSearchParams(body));
          const grant = {
            parameters,
            succeed: () =>
              response.end(
                JSON.stringify({
                  access_token: JSON.stringify(parameters),
                  token_type: "Bearer",
                  expires_in: 3600,
                }),
              ),
            refuse: () => {
              response.statusCode = 400;
              response.end(JSON.stringify({ error: "invalid_request" }));
            },
          };
          const next = waiting.shift();
          if (next === undefined) grants.push(grant);
          else next(grant);
        });
        return;
      }
      if (name === "issuing") {
        issued += 1;
        response.end(
          JSON.stringify({
            access_token: `test-bearer-${issued}`,
            token_type: "Bearer",
            expires_in: 3600,
          }),
        );
        return;
      }
      if (name === "challenging") {
        response.statusCode = 401;
        response.setHeader("www-authenticate", 'Basic realm="challenging", error="invalid_client"');
        response.end(JSON.stringify({ error: "invalid_client" }));
        return;
      }
      response.statusCode = 503;
      response.end(JSON.stringify({ error: "temporarily_unavailable" }));
    });
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await use({
      requests,
      challenging: `${base}/challenging`,
      failing: `${base}/failing`,
      issuing: `${base}/issuing`,
      controlled: {
        issuer: `${base}/controlled`,
        discoveryReached,
        releaseDiscovery,
        nextGrant: () => {
          const grant = grants.shift();
          return grant === undefined
            ? new Promise<ControlledGrant>((resolve) => waiting.push(resolve))
            : Promise.resolve(grant);
        },
      },
    });
    await new Promise((closed) => server.close(closed));
  },
  // oxlint-disable-next-line no-empty-pattern -- see above
  introspect: async ({}, use) => {
    await use(async (token) => {
      const response = await fetch("http://localhost:4445/admin/oauth2/introspect", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
      });
      return response.json();
    });
  },
});

export class SecondaryTokens extends Port("OAuthTestSecondaryTokens")<TokenSourceService> {}

export function separateSources(env: Environment) {
  const module = Module("SeparateOAuthClients")({
    imports: [
      oauthClient(),
      oauthClient({ port: SecondaryTokens, variablePrefix: "BACKGROUND_OAUTH" }),
    ],
    provides: [
      Provider(Env)({ inject: {}, value: env }),
      Provider(Clock)({ inject: {}, value: systemClock }),
    ],
    exports: [TokenSource, SecondaryTokens, HealthChecks],
  });
  return Module.scoped(module, (ctx) => {
    const first = ctx.get(TokenSource);
    const second = ctx.get(SecondaryTokens);
    return allAsync([
      first.token({ audience: "jobs" }),
      second.token({ audience: "jobs" }),
    ]).flatMap((initial) =>
      allAsync([first.token({ audience: "jobs" }), second.token({ audience: "jobs" })]).map(
        (cached) => ({
          distinct: new Set(initial.map(({ bearer }) => bearer)).size,
          reused: cached.every((token, index) => token.bearer === initial[index]?.bearer),
          healthChecks: ctx.get(HealthChecks).map(({ name }) => name),
        }),
      ),
    );
  });
}

export function conflictingSources(env: Environment) {
  return Module.build(
    Module("ConflictingOAuthClients")({
      imports: [
        oauthClient({ port: SecondaryTokens, variablePrefix: "OAUTH" }),
        oauthClient({ port: SecondaryTokens, variablePrefix: "BACKGROUND_OAUTH" }),
      ],
      provides: [
        Provider(Env)({ inject: {}, value: env }),
        Provider(Clock)({ inject: {}, value: systemClock }),
      ],
      exports: [SecondaryTokens],
    }),
  );
}
