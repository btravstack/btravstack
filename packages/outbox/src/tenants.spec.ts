import { HealthChecks, runHealthChecks } from "@btravstack/core";
import { fromSafePromise } from "unthrown";
import { describe, expect } from "vitest";

import { it } from "./__tests__/test-fixtures.js";

const order = (tenantId: string, subjectId: string) => ({
  tenantId,
  kind: "order",
  subjectId,
  payload: "{}",
});

describe("the relay's tenants", () => {
  it("serves a tenant the source lists at its next refresh", async ({
    store,
    publisher,
    clock,
    directory,
    relaying,
  }) => {
    // GIVEN a fact for a tenant the source does not list yet
    directory.serve(["acme"]);
    store.append(order("globex", "g"));

    // WHEN the source lists it, and the refresh interval passes
    const swept = await relaying({ source: directory }, () =>
      clock
        .advance(0)
        .map(() => [...publisher.sent()])
        .flatMap((before) => {
          directory.serve(["acme", "globex"]);
          return clock.advance(10_000).map(() => ({ before, after: publisher.sent() }));
        }),
    );

    // THEN its fact went out without a restart, and not before it was listed
    expect(swept).toBeOkWith({ before: [], after: ["g"] });
  });

  it("serves a tenant the source no longer lists until a sweep finds nothing pending", async ({
    store,
    publisher,
    clock,
    directory,
    observations,
    relaying,
  }) => {
    // GIVEN a tenant delisted while its last fact is still refused
    directory.serve(["acme"]);
    store.append(order("acme", "last"));
    publisher.refuse("last", 2);
    const claims = () => observations.filter(({ name }) => name === "claim").length;

    // WHEN the refusal lifts, the outbox drains, and a fact is written afterwards
    const swept = await relaying(
      { source: directory, pollMs: 1_500, tenantsRefreshMs: 1_000 },
      () =>
        clock
          .advance(0)
          .flatMap(() => {
            directory.serve([]);
            return clock.advance(1_000);
          })
          .flatMap(() => clock.advance(2_000))
          .map(() => [...publisher.sent()])
          .flatMap((delisted) =>
            clock
              .advance(6_000)
              .flatMap(() => clock.advance(1_500))
              .map(claims)
              .flatMap((retired) => {
                store.append(order("acme", "late"));
                return clock.advance(60_000).map(() => ({
                  delisted,
                  sent: publisher.sent(),
                  claimsAfterRetiring: claims() - retired,
                }));
              }),
          ),
    );

    // THEN the pending fact outlived the delisting, and the tenant was let go
    // only once it had gone out
    expect(swept).toBeOkWith({ delisted: [], sent: ["last"], claimsAfterRetiring: 0 });
  });

  it("does not let a tenant go on a sweep that began before it was delisted", async ({
    store,
    publisher,
    clock,
    directory,
    relaying,
  }) => {
    // GIVEN a sweep held mid-publish, behind which a fact is committed as the
    // tenant is delisted
    directory.serve(["acme"]);
    store.append(order("acme", "a"));
    const held = publisher.hold("a");

    // WHEN that sweep ends with nothing left of its own batch
    const swept = await relaying({ source: directory, tenantsRefreshMs: 1_000 }, () =>
      fromSafePromise(held.entered)
        .flatMap(() => {
          store.append(order("acme", "b"));
          directory.serve([]);
          return clock.advance(1_000);
        })
        .flatMap(() => {
          held.release();
          return clock.advance(0);
        })
        .flatMap(() => clock.advance(200))
        .map(() => publisher.sent()),
    );

    // THEN the tenant was swept once more, and the fact behind went out
    expect(swept).toBeOkWith(["a", "b"]);
  });

  it("reports the lag of a tenant the source no longer lists while its outbox is stuck", async ({
    store,
    publisher,
    clock,
    directory,
    relaying,
  }) => {
    // GIVEN a tenant whose only fact the transport refuses forever
    directory.serve(["acme"]);
    store.append(order("acme", "stuck"));
    publisher.refuse("stuck");

    // WHEN the source drops it, and /healthz asks past the allowed lag
    const report = await relaying({ source: directory, maxLagMs: 5_000 }, (ctx) =>
      clock
        .advance(0)
        .flatMap(() => {
          directory.serve([]);
          return clock.advance(10_000);
        })
        .flatMap(() => clock.advance(30_000))
        .flatMap(() => runHealthChecks(ctx.get(HealthChecks))),
    );

    // THEN the pending fact is still the relay's to report
    expect(report).toBeOkWith({
      status: "unhealthy",
      components: [
        {
          name: "outbox",
          status: "unhealthy",
          reason: "the oldest pending message is older than the allowed lag",
        },
      ],
    });
  });

  it("keeps a tenant listed again while its last sweep was in flight, on one loop", async ({
    store,
    publisher,
    clock,
    directory,
    observations,
    relaying,
  }) => {
    // GIVEN a delisted tenant whose retiring sweep is held mid-publish
    directory.serve(["acme"]);
    const held = publisher.hold("b");

    // WHEN the source lists it again before that sweep ends, and a fact
    // follows one poll later — sooner than the next refresh
    const swept = await relaying({ source: directory, pollMs: 400, tenantsRefreshMs: 1_000 }, () =>
      clock
        .advance(0)
        .flatMap(() => clock.advance(400))
        .flatMap(() => clock.advance(400))
        .flatMap(() => {
          directory.serve([]);
          return clock.advance(200);
        })
        .flatMap(() => {
          store.append(order("acme", "b"));
          return clock.advance(200);
        })
        .flatMap(() => fromSafePromise(held.entered))
        .flatMap(() => {
          directory.serve(["acme"]);
          return clock.advance(800);
        })
        .flatMap(() => {
          held.release();
          store.append(order("acme", "c"));
          return clock.advance(0);
        })
        .flatMap(() => clock.advance(400))
        .map(() => ({
          sent: publisher.sent(),
          claims: observations.filter(({ name }) => name === "claim").length,
        })),
    );

    // THEN it was never let go, and never given a second loop: a claim per
    // poll, the held one among them
    expect(swept).toBeOkWith({ sent: ["b", "c"], claims: 5 });
  });

  it("gives a tenant listed twice one loop", async ({ store, clock, observations, relaying }) => {
    // GIVEN a list naming one tenant twice
    store.append(order("acme", "a"));

    // WHEN the relay sweeps
    const claims = await relaying({ tenants: ["acme", "acme"] }, () =>
      clock.advance(0).map(() => observations.filter(({ name }) => name === "claim").length),
    );

    // THEN the tenant was claimed once, not once per mention
    expect(claims).toBeOkWith(1);
  });

  it("makes a tenant that appears mid-batch wait its turn for a slot", async ({
    store,
    publisher,
    clock,
    directory,
    relaying,
  }) => {
    // GIVEN one slot, held by a tenant's publish, and facts for a tenant not listed yet
    directory.serve(["acme"]);
    store.append(order("acme", "held"));
    for (const id of ["g-1", "g-2", "g-3"]) store.append(order("globex", id));
    const held = publisher.hold("held");
    let open = 0;
    let peak = 0;
    const counted = {
      ...store,
      claim: (...args: Parameters<typeof store.claim>) => {
        open += 1;
        peak = Math.max(peak, open);
        return store.claim(...args).tap(() => {
          open -= 1;
        });
      },
    };

    // WHEN the second tenant is listed while that batch is in flight
    const swept = await relaying(
      { source: directory, concurrency: 1, tenantsRefreshMs: 1_000 },
      () =>
        fromSafePromise(held.entered)
          .flatMap(() => {
            directory.serve(["acme", "globex"]);
            return clock.advance(1_000);
          })
          .map(() => [...publisher.sent()])
          .flatMap((during) => {
            held.release();
            return clock.advance(0).map(() => ({ during, after: publisher.sent(), peak }));
          }),
      counted,
    );

    // THEN it claimed nothing beside the batch in flight, and then went out in order
    expect(swept).toBeOkWith({ during: [], after: ["held", "g-1", "g-2", "g-3"], peak: 1 });
  });

  it("keeps serving the tenants it knows while the source refuses, and says so", async ({
    store,
    publisher,
    clock,
    directory,
    observations,
    relaying,
  }) => {
    // GIVEN a relay serving one tenant, whose source then refuses
    directory.serve(["acme"]);

    // WHEN a fact is committed and the refresh fails
    const answered = await relaying({ source: directory }, (ctx) =>
      clock
        .advance(0)
        .flatMap(() => {
          directory.refuse();
          store.append(order("acme", "a"));
          return clock.advance(10_000);
        })
        .flatMap(() => runHealthChecks(ctx.get(HealthChecks)))
        .map((report) => ({
          sent: publisher.sent(),
          report,
          listings: observations
            .filter(({ name }) => name === "tenants")
            .map(({ outcome }) => outcome),
        })),
    );

    // THEN the fact went out, the refusal was observed, and /healthz names it
    // in a fixed sentence
    expect(answered).toBeOkWith({
      sent: ["a"],
      report: {
        status: "unhealthy",
        components: [
          { name: "outbox", status: "unhealthy", reason: "the tenant source did not answer" },
        ],
      },
      listings: ["ok", "error"],
    });
  });

  it("asks a source that refused again after a back-off, sooner than the refresh", async ({
    store,
    publisher,
    clock,
    directory,
    relaying,
  }) => {
    // GIVEN a source that refuses the relay's first question
    directory.serve(["acme"]);
    directory.refuse(1);
    store.append(order("acme", "a"));

    // WHEN twice the poll interval passes
    const swept = await relaying({ source: directory, pollMs: 100 }, (ctx) =>
      clock
        .advance(0)
        .map(() => [...publisher.sent()])
        .flatMap((before) =>
          clock
            .advance(200)
            .flatMap(() => runHealthChecks(ctx.get(HealthChecks)))
            .map(({ status }) => ({ before, sent: publisher.sent(), status })),
        ),
    );

    // THEN the tenant is served and the check has recovered
    expect(swept).toBeOkWith({ before: [], sent: ["a"], status: "healthy" });
  });

  it("treats a source that defects as one that refused", async ({ clock, relaying }) => {
    // GIVEN a source whose call dies
    const source = { list: () => fromSafePromise<never>(Promise.reject(new Error("down"))) };

    // WHEN the relay starts and /healthz asks
    const report = await relaying({ source }, (ctx) =>
      clock.advance(0).flatMap(() => runHealthChecks(ctx.get(HealthChecks))),
    );

    // THEN the relay is running, and unhealthy
    expect(report).toBeOkWith(expect.objectContaining({ status: "unhealthy" }));
  });

  it("serves nothing, healthily, while the source lists no tenant", async ({
    store,
    publisher,
    clock,
    directory,
    relaying,
  }) => {
    // GIVEN a source with no tenant yet, and a fact nobody is listed for
    store.append(order("acme", "a"));

    // WHEN the relay runs
    const idle = await relaying({ source: directory }, (ctx) =>
      clock
        .advance(0)
        .flatMap(() => runHealthChecks(ctx.get(HealthChecks)))
        .map(({ status }) => ({ status, sent: publisher.sent() })),
    );

    // THEN an empty answer is an answer
    expect(idle).toBeOkWith({ status: "healthy", sent: [] });
  });

  it("refuses a refresh interval under a second", async ({ clock, relaying }) => {
    // GIVEN an environment asking for a listing every poll
    // WHEN the relay is composed
    const started = await relaying(
      { tenants: ["acme"], env: { OUTBOX_TENANTS_REFRESH_MS: "200" } },
      () => clock.advance(0),
    );

    // THEN the graph fails to build, naming the variable
    expect(started).toBeErrWith(
      expect.objectContaining({
        _tag: "ConfigInvalid",
        message: expect.stringContaining("OUTBOX_TENANTS_REFRESH_MS"),
      }),
    );
  });
});
