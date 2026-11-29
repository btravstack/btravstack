import { Config, Env, type ConfigInvalid, type EnvReading } from "@btravstack/config";
import {
  HealthCheckFailed,
  HealthChecks,
  Observers,
  noObserverMember,
  observe,
} from "@btravstack/core";
import type { Scope } from "@btravstack/di";
import { Module, Port, Provider } from "@btravstack/di";
import { createTransport, type Transporter } from "nodemailer";
import { Err, Ok, fromPromise } from "unthrown";

/**
 * How long the relay gets to answer before the check is called unhealthy.
 *
 * Declared on the CONTRIBUTION rather than raced here: `runHealthChecks` owns
 * the deadline now, and only this package knows that an unanswering relay can
 * hold `verify()` for its whole greeting timeout, where the kernel's default is
 * sized for a `SELECT 1`. Five seconds sits under a stock `periodSeconds`, so a
 * slow relay is reported rather than skipped.
 */
const HEALTH_TIMEOUT_MS = 5_000;

import { MailNotSent, MailerBackend, type MailerService } from "./mailer.js";

/** What the graph bound from the environment for the SMTP adapter. */
class MailerConfig extends Port("MailerConfig")<{ readonly url: string }> {}

/**
 * `SMTP_URL`, required. One URL rather than a host/port/user/password quartet:
 * it is what the transport takes and what a deployment already stores as one
 * secret. An unset variable is a `ConfigInvalid` naming it, at graph build.
 */
const smtpSchema = Config.object({ url: Config.string("SMTP_URL") });

/**
 * The transport, as a port of its own: a resourceful provider is handed back the
 * service it acquired, and a mailer's one method is not something you can close
 * — so the transporter rides the graph and the scope closing closes its pool.
 */
class SmtpTransport extends Port("SmtpTransport")<Transporter> {}

/**
 * The adapter's service over a transport. A rejected send becomes a modeled
 * `MailNotSent` carrying the envelope and the transport's own words — never the
 * body.
 */
export const smtpMailerBackend = (transport: Transporter): MailerService => ({
  send: (mail) =>
    fromPromise(
      transport.sendMail({
        from: mail.from,
        to: [...mail.to],
        ...(mail.cc === undefined ? {} : { cc: [...mail.cc] }),
        ...(mail.bcc === undefined ? {} : { bcc: [...mail.bcc] }),
        subject: mail.subject,
        text: mail.text,
        ...(mail.html === undefined ? {} : { html: mail.html }),
        ...(mail.headers === undefined ? {} : { headers: { ...mail.headers } }),
        ...(mail.attachments === undefined
          ? {}
          : {
              attachments: mail.attachments.map((attachment) => ({
                filename: attachment.filename,
                // A string is handed over as it is — nodemailer encodes it —
                // and bytes ride a Buffer VIEW over the same memory, so an
                // attachment is never copied on its way out.
                content:
                  typeof attachment.content === "string"
                    ? attachment.content
                    : Buffer.from(
                        attachment.content.buffer,
                        attachment.content.byteOffset,
                        attachment.content.byteLength,
                      ),
                ...(attachment.contentType === undefined
                  ? {}
                  : { contentType: attachment.contentType }),
              })),
            }),
      }),
      (cause) =>
        new MailNotSent({
          to:
            typeof cause === "object" &&
            cause !== null &&
            "rejected" in cause &&
            Array.isArray(cause.rejected) &&
            cause.rejected.length > 0 &&
            cause.rejected.every((recipient: unknown) => typeof recipient === "string")
              ? cause.rejected
              : [...mail.to, ...(mail.cc ?? []), ...(mail.bcc ?? [])],
          subject: mail.subject,
          reason: cause instanceof Error ? cause.message : String(cause),
        }),
    ).flatMap(({ rejected }) =>
      rejected !== undefined && rejected.length > 0
        ? Err(
            new MailNotSent({
              to: rejected,
              subject: mail.subject,
              reason:
                "SMTP rejected some recipients; other recipients may already have been accepted",
            }),
          )
        : Ok(),
    ),
});

/**
 * The SMTP adapter: one pooled transport, opened with the scope and closed with
 * it, and `MailerBackend` over it. `nodemailer` is an **optional** peer reached
 * only through this subpath.
 */
export const smtpMailer = (): Module<
  MailerBackend | HealthChecks,
  ConfigInvalid,
  EnvReading<"SMTP_URL", never> | Scope
> =>
  Module("SmtpMailer")({
    needs: [Env],
    provides: [
      Config.provider(MailerConfig)(smtpSchema),
      Provider(SmtpTransport)({
        inject: { config: MailerConfig },
        acquire: ({ config }) => Ok(createTransport(config.url)),
        release: (transport) => {
          transport.close();
        },
      }),
      Provider(MailerBackend)({
        inject: { transport: SmtpTransport },
        sync: ({ transport }) => smtpMailerBackend(transport),
      }),
      noObserverMember,
      Provider.member(HealthChecks)({
        inject: { transport: SmtpTransport, observers: Observers },
        sync: ({ transport, observers }) => ({
          name: "mailer",
          timeoutMs: HEALTH_TIMEOUT_MS,
          // `verify()` answers a bare promise, and its rejection is the
          // unhealthy news rather than a defect.
          check: () =>
            fromPromise(
              transport.verify().then((): void => undefined),
              (cause: unknown) => {
                // The transport's words name the relay's address, and `/healthz`
                // is served off the loopback interface: the observers get them.
                observe(observers, {
                  component: "mail",
                  name: "health",
                  attributes: {},
                  traced: false,
                })({ outcome: "error", cause });
                return new HealthCheckFailed({ reason: "the relay did not answer" });
              },
            ),
        }),
      }),
    ],
    exports: [MailerBackend, HealthChecks],
  });
