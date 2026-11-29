import { Env } from "@btravstack/config";
import { HealthChecks, Observers, runHealthChecks } from "@btravstack/core";
import { Module, Provider } from "@btravstack/di";
import { OkAsync } from "unthrown";
import { describe, expect } from "vitest";
import { vi } from "vitest";
import { inject } from "vitest";

import { aMail, it } from "./__tests__/test-fixtures.js";
import { smtpMailer } from "./smtp.js";

describe("smtpMailer", () => {
  it("reports the recipient refused after the shared relay's limit", async ({
    smtp,
    recipient,
  }) => {
    // GIVEN one more recipient than Mailpit's SMTP maximum of 100
    const to = Array.from({ length: 101 }, (_, index) => `${index}-${recipient}`);

    // WHEN the real relay accepts the first 100 and refuses the final recipient
    const sent = await smtp.send({ ...aMail(recipient), to });

    // THEN the refusal names only the recipient safe to retry
    expect(sent).toBeErrWith(
      expect.objectContaining({
        _tag: "MailNotSent",
        to: [to[100]],
        subject: "your order",
        reason: "SMTP rejected some recipients; other recipients may already have been accepted",
      }),
    );
  });

  it("delivers the message to the server", async ({ smtp, recipient, delivered }) => {
    // GIVEN a mailer over the shared SMTP server
    // WHEN a message is sent to this test's own recipient
    (await smtp.send(aMail(recipient))).getOrThrow();

    // THEN the server received it, addressed and titled as sent — waiting on
    // the mailbox rather than asserting through it, so the one expect is the
    // assertion and not the barrier
    await vi.waitUntil(async () => (await delivered(recipient)).length === 1, { timeout: 10_000 });
    expect((await delivered(recipient))[0]).toEqual(
      expect.objectContaining({
        To: [expect.objectContaining({ Address: recipient })],
        Subject: "your order",
      }),
    );
  });

  it("delivers an html body beside the text one", async ({ smtp, recipient, delivered }) => {
    // GIVEN a message carrying both bodies — the optional half of `Mail`
    // WHEN it is sent
    (await smtp.send({ ...aMail(recipient), html: "<p>thank you</p>" })).getOrThrow();

    // THEN the server received one message for this recipient: the html arm
    // rides the same envelope rather than a second send
    await vi.waitUntil(async () => (await delivered(recipient)).length === 1, { timeout: 10_000 });
    expect((await delivered(recipient))[0]).toEqual(
      expect.objectContaining({ Subject: "your order" }),
    );
  });

  it("delivers a cc and an attachment", async ({ smtp, recipient, delivered }) => {
    // GIVEN a message carrying the envelope beyond `to`
    const copied = `cc-${recipient}`;

    // WHEN it is sent
    (
      await smtp.send({
        ...aMail(recipient),
        cc: [copied],
        attachments: [{ filename: "invoice.txt", content: "total: 42" }],
      })
    ).getOrThrow();

    // THEN the server received both, rather than an envelope the adapter
    // quietly dropped on its way to `sendMail`
    await vi.waitUntil(async () => (await delivered(recipient)).length === 1, { timeout: 10_000 });
    expect((await delivered(recipient))[0]).toEqual(
      expect.objectContaining({
        Cc: [expect.objectContaining({ Address: copied })],
        Attachments: 1,
      }),
    );
  });

  it("delivers a bcc and an attachment given as bytes with its own type", async ({
    smtp,
    recipient,
    delivered,
  }) => {
    // GIVEN the other half of the envelope and the other half of an attachment:
    // a `bcc`, and `content` as BYTES with an explicit `contentType` — the arms
    // the string-and-cc test above never reaches
    const blind = `bcc-${recipient}`;

    // WHEN it is sent
    (
      await smtp.send({
        ...aMail(recipient),
        bcc: [blind],
        attachments: [
          {
            filename: "invoice.pdf",
            content: new Uint8Array([37, 80, 68, 70]),
            contentType: "application/pdf",
          },
        ],
      })
    ).getOrThrow();

    // THEN the bytes rode the same envelope. The adapter builds a Buffer VIEW
    // over the caller's memory rather than copying it, which is the line this
    // covers — and `bcc` is by definition invisible on the delivered message,
    // so the assertion is that the message arrived at all with its attachment.
    await vi.waitUntil(async () => (await delivered(recipient)).length === 1, { timeout: 10_000 });
    expect((await delivered(recipient))[0]).toEqual(
      expect.objectContaining({ Subject: "your order", Attachments: 1 }),
    );
  });

  it("delivers an extra header", async ({ smtp, recipient, delivered, headersOf }) => {
    // GIVEN a message carrying a header the port does not name
    // WHEN it is sent
    (await smtp.send({ ...aMail(recipient), headers: { "X-Order-Id": "o-1" } })).getOrThrow();

    // THEN the header is on the delivered message — the one place a
    // passthrough is visible, since the summary does not carry it
    await vi.waitUntil(async () => (await delivered(recipient)).length === 1, { timeout: 10_000 });
    const [message] = await delivered(recipient);
    expect(await headersOf(message?.ID ?? "")).toEqual(
      expect.objectContaining({ "X-Order-Id": ["o-1"] }),
    );
  });

  it("answers MailNotSent when the relay is unreachable", async ({ unreachable, recipient }) => {
    // GIVEN a mailer over a relay that is not listening
    // WHEN a message is sent
    const sent = unreachable.send(aMail(recipient));

    // THEN the failure is modeled, carrying the envelope and the transport's
    // own words — and never the body
    await expect(sent).toBeErrWith(
      expect.objectContaining({
        to: [recipient],
        subject: "your order",
        reason: expect.any(String),
      }),
    );
  });

  it.for([
    {
      to: ["to@example.test"],
      cc: ["cc@example.test"],
      bcc: ["bcc@example.test"],
      expected: ["to@example.test", "cc@example.test", "bcc@example.test"],
    },
    { to: [], cc: ["cc@example.test"], expected: ["cc@example.test"] },
  ])(
    "keeps every envelope recipient on connection failure: $expected",
    async ({ to, cc, bcc, expected }, { unreachable, recipient }) => {
      // GIVEN a mailer pointed at a relay that is not listening
      const mail = { ...aMail(recipient), to, cc, ...(bcc === undefined ? {} : { bcc }) };

      // WHEN the transport fails before accepting any recipient
      const sent = await unreachable.send(mail);

      // THEN every intended recipient remains available to the caller's retry
      expect(sent).toBeErrWith(expect.objectContaining({ to: expected }));
    },
  );

  it("contributes a health check the kernel folds into /healthz", async () => {
    // GIVEN the adapter composed over the shared SMTP server
    const env = { SMTP_URL: inject("__TESTCONTAINERS_SMTP_URL__") };
    const root = Module("HealthFixture")({
      imports: [smtpMailer()],
      provides: [Provider(Env)({ inject: {}, value: env })],
      exports: [HealthChecks],
    });

    // WHEN the contributed check is run
    const report = await Module.scoped(root, (ctx) => runHealthChecks(ctx.get(HealthChecks)));

    // THEN the relay answered `verify()` — a connection and an authentication,
    // which is the half of a send provable without sending
    expect(report).toBeOkWith({
      status: "healthy",
      components: [{ name: "mailer", status: "healthy" }],
    });
  });

  it("reports the mailer unhealthy in its own words, and the transport's to Observers", async () => {
    // GIVEN the adapter pointed at a port nothing is listening on, and an observer
    const seen: unknown[] = [];
    const root = Module("UnhealthyFixture")({
      imports: [smtpMailer()],
      provides: [
        Provider(Env)({ inject: {}, value: { SMTP_URL: "smtp://127.0.0.1:1" } }),
        Provider.member(Observers)({
          inject: {},
          value:
            ({ component, name }) =>
            ({ outcome, cause }) => {
              seen.push({ component, name, outcome, cause });
            },
        }),
      ],
      exports: [HealthChecks],
    });

    // WHEN the contributed check is run
    const report = await Module.scoped(root, (ctx) => runHealthChecks(ctx.get(HealthChecks)));

    // THEN the report names the failure without the transport's text — which
    // carries the relay's address — and the observer received that instead
    expect({ report: report.getOrThrow(), seen }).toEqual({
      report: {
        status: "unhealthy",
        components: [{ name: "mailer", status: "unhealthy", reason: "the relay did not answer" }],
      },
      seen: [{ component: "mail", name: "health", outcome: "error", cause: expect.any(Error) }],
    });
  });

  it("declares a deadline of its own on the contribution", async () => {
    // GIVEN the adapter composed anywhere at all — the deadline is a property
    // of what it CONTRIBUTES, not of any relay it is pointed at
    const root = Module("DeadlineFixture")({
      imports: [smtpMailer()],
      provides: [Provider(Env)({ inject: {}, value: { SMTP_URL: "smtp://127.0.0.1:1" } })],
      exports: [HealthChecks],
    });

    // WHEN the contributed check is inspected rather than run
    const declared = await Module.scoped(root, (ctx) =>
      OkAsync(
        ctx.get(HealthChecks).map((check) => ({ name: check.name, timeoutMs: check.timeoutMs })),
      ),
    );

    // THEN it names a `timeoutMs` of its own. An SMTP greeting and a `SELECT 1`
    // over a warm pool are two orders of magnitude apart, which is why the
    // number is on the contribution — and why the fold's 800 ms default would
    // be a false unhealthy here. What that deadline DOES is
    // `packages/core/src/health.spec.ts`'s: this asserts only that the adapter
    // still declares one, which a test that overwrote it could not.
    expect(declared).toBeOkWith([{ name: "mailer", timeoutMs: 5_000 }]);
  });
});
