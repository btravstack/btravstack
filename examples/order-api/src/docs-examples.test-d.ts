// The HTTP code samples the documentation site ships for this deployment,
// compiled. A sample that stops compiling fails `pnpm typecheck`. Each section
// names the page it mirrors.
//
// Every call below is made against the REAL contract, the REAL use cases and the
// application's own `auth.ts`, because a stub would have accepted the broken
// calls that drifted here: six pages went on passing an order id where a tenant
// goes, long after the use cases grew one.
//
// What it does NOT cover is the pages' own contract declarations, whose
// dependencies belong to the contract workspace. The controllers here are
// typed by that contract, so a marker removed from it still fails this file;
// the htmx route below needs no contract at all, so it is pinned directly.

import { Env } from "@btravstack/config";
import { Clock, Logger } from "@btravstack/core";
import { Module } from "@btravstack/di";
import {
  contract,
  type CustomerView,
  type OrderView,
} from "@btravstack/example-order-api-contract";
import {
  CustomerApplicationModule,
  FindCustomer,
  FindOrder,
  ListOrders,
  PlaceOrder,
} from "@btravstack/example-order-application";
import {
  TenantId,
  TenantIdSchema,
  type Customer,
  type Order,
} from "@btravstack/example-order-domain";
import {
  CustomerPersistenceModule,
  OrderPersistenceModule,
} from "@btravstack/example-order-infrastructure";
import { html } from "@btravstack/htmx-server";
import { jwtAuthenticator } from "@btravstack/http-server/jwt";
import { sessionCodec } from "@btravstack/http-server/session";
import { observability } from "@btravstack/observability";
import { HttpModule } from "@btravstack/orpc-server";
import { P } from "unthrown";

import { api } from "./auth.js";
import { RequestModule, ServiceModule, UserModule } from "./request-scope.js";
import { exportable, renderCsv } from "./slices/orders/authorize.js";

const docsUnits = {
  anonymous: RequestModule,
  user: UserModule,
  service: ServiceModule,
} as const;

const view = (order: Order): OrderView => ({ id: order.id, quantity: order.quantity });

const customerViewOf = (customer: Customer): CustomerView => ({
  id: customer.id,
  name: customer.name,
});

// "Step 2 — a controller per slice" — docs/how-to/split-a-router-into-controllers.md;
// "The slices" — docs/examples/order-api.md; "The kernel maps nothing"'s
// `place` fragment — docs/explanation/the-kernel-maps-nothing.md.
//
// The controllers are `./auth.ts`'s `api`, the one `defineHttp` call this
// application makes: reached through anything else, a marked fragment types
// `principal: never` and every read below is a compile error. `place` and `find`
// read the identity bare — one scheme — while `export` narrows a tagged union,
// which is the contrast every page draws. The use cases come off
// `context.unit`, which the `user` kind's module built over that identity's
// tenant.

const ordersController = api.OrpcController(
  contract,
  "orders",
)({
  inject: { logger: Logger },
  unit: { place: PlaceOrder, find: FindOrder, list: ListOrders },
  sync: ({ logger }) => ({
    place: ({ errors, context }, input) => {
      logger.info("order placement requested", { userId: context.principal.userId });
      return context.unit.place
        .execute(input.id, input.quantity)
        .map(view)
        .mapErrCases((matcher) =>
          matcher
            .with(P.tag("InvalidQuantity"), (error) =>
              errors.INVALID_QUANTITY({ message: error.message, data: { id: error.id } }),
            )
            .with(P.tag("InvalidOrderId"), (error) =>
              errors.BAD_REQUEST({ message: error.message, data: { id: error.id } }),
            )
            .with(P.tag("DuplicateOrder"), (error) =>
              errors.CONFLICT({ message: error.message, data: { id: error.id } }),
            ),
        );
    },
    find: ({ errors, context }, input) =>
      context.unit.find
        .execute(input.id)
        .map(view)
        .mapErrCases((matcher) =>
          matcher.with(P.tag("OrderNotFound"), (error) =>
            errors.NOT_FOUND({ message: error.message, data: { id: error.id } }),
          ),
        ),
    list: ({ errors, context }, { after, before, ...page }) =>
      context.unit.list
        .execute(
          before === undefined
            ? { ...page, ...(after === undefined ? {} : { after }) }
            : { ...page, before },
        )
        .map((found) => ({ ...found, items: found.items.map(view) }))
        .mapErrCases((matcher) =>
          matcher
            .with(P.tag("MalformedCursor"), (error) =>
              errors.BAD_REQUEST({
                message: "the cursor could not be read",
                data: { cursor: error.cursor, reason: "malformed" },
              }),
            )
            .with(P.tag("CursorSortMismatch"), (error) =>
              errors.BAD_REQUEST({
                message: "this cursor was issued under a different sort; start from the first page",
                data: { cursor: error.cursor, reason: "sort-mismatch" },
              }),
            ),
        ),
    export: ({ errors, context }, input) => {
      logger.info("order export requested", {
        id: input.id,
        scheme: context.principal.scheme,
      });
      return context.unit.find
        .execute(input.id)
        .flatMap((order) => exportable(context.principal, order).toAsync())
        .map((authorized) => ({ csv: renderCsv(authorized) }))
        .mapErrCases((matcher) =>
          matcher
            .with(P.tag("OrderNotFound"), (error) =>
              errors.NOT_FOUND({ message: error.message, data: { id: error.id } }),
            )
            .with(P.tag("Forbidden"), (error) =>
              errors.FORBIDDEN({
                message: error.message,
                data: { id: error.id, reason: error.reason },
              }),
            ),
        );
    },
  }),
});

// The unmarked half, and the contrast every page draws: no `principal` on the
// context at all, the tenant off the input instead.
const customersController = api.OrpcController(
  contract,
  "customers",
)({
  inject: { find: FindCustomer },
  sync: ({ find }) => ({
    find: ({ errors }, input) =>
      find
        .execute(TenantId(input.tenantId), input.id)
        .map(customerViewOf)
        .mapErrCases((matcher) =>
          matcher.with(P.tag("CustomerNotFound"), (error) =>
            errors.NOT_FOUND({ message: error.message, data: { id: error.id } }),
          ),
        ),
  }),
});

const DocsOrdersSlice = Module("DocsOrdersSlice")({
  needs: [Env, Logger],
  provides: [ordersController],
  exports: [ordersController],
});

const DocsCustomersSlice = Module("DocsCustomersSlice")({
  needs: [Env],
  imports: [CustomerApplicationModule, CustomerPersistenceModule],
  provides: [customersController],
  exports: [customersController],
});

// "Step 3 — the composed root" — docs/how-to/split-a-router-into-controllers.md;
// "The router" and "The composition root" — docs/examples/order-api.md.

const docsRouter = api.OrpcRouter(contract)([ordersController, customersController]);

const _DocsOrderApi = HttpModule("DocsOrderApi")({
  needs: [Env, Clock],
  router: docsRouter,
  unit: docsUnits,
  provides: [sessionCodec()],
  imports: [DocsOrdersSlice, DocsCustomersSlice, OrderPersistenceModule, observability()],
  exports: [Logger],
});

// "Step 4 — lifting a slice into its own process" —
// docs/how-to/split-a-router-into-controllers.md; the same call quoted in
// docs/examples/order-api.md and docs/reference/http-server.md.
//
// The do-not-break property: the slice, its module and its controller are the
// very ones composed above — a new composition root and one fewer import, not a
// rewrite. The lifted fragment carries its marker, and the router brings the
// same schemes with it.

const liftedOrdersRouter = api.OrpcRouter(contract.orders)({
  inject: { implementation: ordersController.port },
  sync: ({ implementation }) => implementation,
});

const _DocsOrdersApi = HttpModule("DocsOrdersApi")({
  needs: [Env, Clock],
  router: liftedOrdersRouter,
  unit: docsUnits,
  provides: [sessionCodec()],
  imports: [DocsOrdersSlice, OrderPersistenceModule, observability()],
});

// "Step 2 — the router, as a provider" — docs/how-to/serve-orpc-over-http.md;
// "`OrpcRouter(contract)({ inject: { name: Dep }, sync })`" — docs/reference/http-server.md; "At a
// glance" — docs/index.md. The deps form over the same marked fragment, with no
// controller layer: the three pages that show a router rather than a
// controller all reduce to this call.

const depsOrdersRouter = api.OrpcRouter(contract.orders)({
  unit: { place: PlaceOrder, find: FindOrder, list: ListOrders },
  sync: () => ({
    place: ({ errors, context }, input) =>
      context.unit.place
        .execute(input.id, input.quantity)
        .map(view)
        .mapErrCases((matcher) =>
          matcher
            .with(P.tag("InvalidQuantity"), (error) =>
              errors.INVALID_QUANTITY({ message: error.message, data: { id: error.id } }),
            )
            .with(P.tag("InvalidOrderId"), (error) =>
              errors.BAD_REQUEST({ message: error.message, data: { id: error.id } }),
            )
            .with(P.tag("DuplicateOrder"), (error) =>
              errors.CONFLICT({ message: error.message, data: { id: error.id } }),
            ),
        ),
    find: ({ errors, context }, input) =>
      context.unit.find
        .execute(input.id)
        .map(view)
        .mapErrCases((matcher) =>
          matcher.with(P.tag("OrderNotFound"), (error) =>
            errors.NOT_FOUND({ message: error.message, data: { id: error.id } }),
          ),
        ),
    list: ({ errors, context }, { after, before, ...page }) =>
      context.unit.list
        .execute(
          before === undefined
            ? { ...page, ...(after === undefined ? {} : { after }) }
            : { ...page, before },
        )
        .map((found) => ({ ...found, items: found.items.map(view) }))
        .mapErrCases((matcher) =>
          matcher
            .with(P.tag("MalformedCursor"), (error) =>
              errors.BAD_REQUEST({
                message: "the cursor could not be read",
                data: { cursor: error.cursor, reason: "malformed" },
              }),
            )
            .with(P.tag("CursorSortMismatch"), (error) =>
              errors.BAD_REQUEST({
                message: "this cursor was issued under a different sort; start from the first page",
                data: { cursor: error.cursor, reason: "sort-mismatch" },
              }),
            ),
        ),
    export: ({ errors, context }, input) =>
      context.unit.find
        .execute(input.id)
        .flatMap((order) => exportable(context.principal, order).toAsync())
        .map((authorized) => ({ csv: renderCsv(authorized) }))
        .mapErrCases((matcher) =>
          matcher
            .with(P.tag("OrderNotFound"), (error) =>
              errors.NOT_FOUND({ message: error.message, data: { id: error.id } }),
            )
            .with(P.tag("Forbidden"), (error) =>
              errors.FORBIDDEN({
                message: error.message,
                data: { id: error.id, reason: error.reason },
              }),
            ),
        ),
  }),
});

const _DocsDepsApi = HttpModule("DocsDepsApi")({
  needs: [Env, Clock],
  router: depsOrdersRouter,
  unit: docsUnits,
  provides: [sessionCodec()],
  imports: [OrderPersistenceModule, observability()],
  exports: [Logger],
});

// "Declare the schemes" — docs/how-to/protect-a-procedure.md, and "One file
// per application" — docs/examples/order-api.md.
//
// The authenticator half of those pages drifted while ungated: both showed a
// scoped scheme answering a hand-built `{ identity, scopes }`, which does not
// type-check — and, cast past, is read as a BARE identity, refusing every caller
// on a scoped route forever. What they show now is `jwtAuthenticator` with
// nothing pinned, whose `principal` is the one place a claim becomes a tenant.

const _docsUserAuth = jwtAuthenticator<{
  readonly tenantId: TenantId;
  readonly userId: string;
}>()({
  scopes: ["orders:export"],
  principal: (claims) => {
    const tenant = claims["tenant"];
    return typeof claims.sub === "string" &&
      claims.sub !== "" &&
      typeof tenant === "string" &&
      TenantIdSchema.safeParse(tenant).success
      ? { tenantId: TenantId(tenant), userId: claims.sub }
      : undefined;
  },
});

// "Step 1 — the route" through "Step 3 — the composition root" —
// docs/how-to/serve-htmx-fragments.md.
//
// The real `FindOrder`, served by a route minted straight from its method
// and path — an htmx route, not an oRPC contract fragment — so a drift in it
// breaks this file rather than only the how-to page's own inline copy.

const _docsOrderRowFragment = api.HtmxGet("/orders/:id/row", { requires: [{ user: [] }] })({
  unit: { find: FindOrder },
  sync: () => (context, params) =>
    context.unit.find
      .execute(params.id)
      .map((order) => html`<tr id="order-${order.id}"><td>${order.quantity}</td></tr>`)
      .recoverErrCases((matcher) =>
        matcher.with(P.tag("OrderNotFound"), () => html`<tr><td>not found</td></tr>`),
      ),
});

const _docsOrderFragments = api.HtmxFragments([_docsOrderRowFragment]);

const _DocsFragmentsApi = HttpModule("DocsFragmentsApi")({
  needs: [Env, Clock],
  fragments: _docsOrderFragments,
  unit: docsUnits,
  provides: [_docsOrderRowFragment, sessionCodec()],
  imports: [OrderPersistenceModule, observability()],
  exports: [Logger],
});
