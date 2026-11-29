import { Ok, type Result } from "unthrown";
import { describe, expect } from "vitest";

import { it, settingsSchema } from "./__tests__/test-fixtures.js";
import { Config, ConfigInvalid, Env, type ConfigField, type ConfigFieldInvalid } from "./config.js";

const validate = (env: Record<string, string | undefined>) =>
  settingsSchema["~standard"].validate(env);

describe("Config.object", () => {
  it("falls back to each field's default when nothing is set", () => {
    // GIVEN an environment with none of the variables set
    const env = {};

    // WHEN it is validated
    const result = validate(env);

    // THEN every field carries its default, typed
    expect(result).toEqual({
      value: { port: 3000, host: "0.0.0.0", retries: 3 },
    });
  });

  it("reads what a deployment actually supplies, parsed", () => {
    // GIVEN every variable set, as the strings an environment always holds
    const env = { PORT: "8080", HOST: "127.0.0.1", RETRIES: "0" };

    // WHEN it is validated
    const result = validate(env);

    // THEN they arrive as their own types rather than as strings
    expect(result).toEqual({
      value: { port: 8080, host: "127.0.0.1", retries: 0 },
    });
  });

  it("keeps port 0 expressible, because an ephemeral bind is legal", () => {
    // GIVEN the port a deployment sets when it wants the OS to pick one
    const env = { PORT: "0" };

    // WHEN it is validated
    const result = validate(env);

    // THEN it survives — which is why the guard against a blank value cannot
    // be a lower bound
    expect(result).toEqual(
      expect.objectContaining({ value: expect.objectContaining({ port: 0 }) }),
    );
  });

  it("rejects a variable that is set but empty, rather than defaulting it", () => {
    // GIVEN the shape `Number()` reads as `0`
    const env = { PORT: "" };

    // WHEN it is validated
    const result = validate(env);

    // THEN it is a configuration error, not an absent variable: the default is
    // for a variable nobody set, not one set to nothing
    expect(result).toEqual({ issues: [{ message: "is set but empty", path: ["PORT"] }] });
  });

  it("names every offending variable at once, in declaration order", () => {
    // GIVEN two variables blank and one malformed
    const env = { PORT: "   ", HOST: "\t\n", RETRIES: "abc" };

    // WHEN it is validated
    const result = validate(env);

    // THEN all three are issues, so an operator fixes the deployment in one
    // round trip
    expect(result).toEqual({
      issues: [
        { message: "is set but empty", path: ["PORT"] },
        { message: "is set but empty", path: ["HOST"] },
        { message: "is not a decimal whole number", path: ["RETRIES"] },
      ],
    });
  });

  it("rejects a fraction where a whole number is expected", () => {
    // GIVEN a number that is not an integer
    const env = { PORT: "3.5" };

    // WHEN it is validated
    const result = validate(env);

    // THEN it is named, not truncated
    expect(result).toEqual({
      issues: [{ message: "is not a decimal whole number", path: ["PORT"] }],
    });
  });

  it("enforces bounds, both ends inclusive", () => {
    // GIVEN a port past the OS's range and a retry count past its ceiling
    const env = { PORT: "70000", RETRIES: "11" };

    // WHEN it is validated
    const result = validate(env);

    // THEN both are out of range, and the message says what the range is
    expect(result).toEqual({
      issues: [
        { message: "must be between 0 and 65535", path: ["PORT"] },
        { message: "must be between 0 and 10", path: ["RETRIES"] },
      ],
    });
  });

  it("requires a field with no default", () => {
    // GIVEN a schema whose one field has no default, and an environment without it
    const schema = Config.object({ url: Config.string("DATABASE_URL") });

    // WHEN it is validated
    const result = schema["~standard"].validate({});

    // THEN the absence is the issue
    expect(result).toEqual({ issues: [{ message: "is required", path: ["DATABASE_URL"] }] });
  });

  it("reports a field whose parser defects against its variable", () => {
    // GIVEN a field whose parse blows up — a bug in the field, not the environment
    const broken: ConfigField<number> = {
      variable: "BROKEN",
      parse: () =>
        Ok(1).map(() => {
          // oxlint-disable-next-line unthrown/no-throw -- the defect IS the subject under test, and a Defect has no public constructor
          throw new Error("parser bug");
        }),
    };
    const schema = Config.object({ n: broken });

    // WHEN it is validated
    const result = schema["~standard"].validate({ BROKEN: "1" });

    // THEN the validation still answers with issues rather than throwing
    expect(result).toEqual({ issues: [{ message: "Error: parser bug", path: ["BROKEN"] }] });
  });

  it("reports a field whose parser throws outright against its variable", () => {
    // GIVEN a hand-written field that throws instead of returning — the other
    // half of "a bug in the field", and the half that used to escape
    const broken: ConfigField<number> = {
      variable: "BROKEN",
      parse: () => {
        // oxlint-disable-next-line unthrown/no-throw -- the throw IS the subject under test: a field whose `parse` escapes the fold is what this guards
        throw new Error("field bug");
      },
    };
    const schema = Config.object({ n: broken });

    // WHEN it is validated
    const result = schema["~standard"].validate({ BROKEN: "1" });

    // THEN it answers with issues rather than throwing out of a `validate` this
    // package promises never throws. `start` calls `validate` directly for the
    // kernel's own fields, so the escape landed as a defect and exit `70` where
    // a bad environment is meant to be a modeled `Err` and exit `78`.
    expect(result).toEqual({ issues: [{ message: "Error: field bug", path: ["BROKEN"] }] });
  });
});

describe("Config.list", () => {
  it("splits on commas, trims every entry and drops the empty ones", () => {
    // GIVEN a list field with a default
    const field = Config.list("HTTP_SESSION_KEYS", { default: ["fallback"] });

    // WHEN a single value, three values, a padded list and a trailing comma are
    // read, plus the variable nobody set
    const read = {
      one: field.parse("alpha").getOrThrow(),
      three: field.parse("alpha,beta,gamma").getOrThrow(),
      padded: field.parse("  alpha ,\tbeta\n").getOrThrow(),
      trailing: field.parse("alpha,beta,").getOrThrow(),
      absent: field.parse(undefined).getOrThrow(),
    };

    // THEN a list is what the entries say, whitespace around an entry is not
    // part of it, and a trailing separator is not an entry
    expect(read).toEqual({
      one: ["alpha"],
      three: ["alpha", "beta", "gamma"],
      padded: ["alpha", "beta"],
      trailing: ["alpha", "beta"],
      absent: ["fallback"],
    });
  });

  it("names a variable that lists nothing, however it was written", () => {
    // GIVEN a list field with no default, and one wanting two entries
    const field = Config.list("HTTP_SESSION_KEYS");
    const pair = Config.list("HTTP_SESSION_KEYS", { min: 2 });
    const reasonOf = (result: Result<readonly string[], ConfigFieldInvalid>): string =>
      result.isErr() ? result.error.reason : "WRONGLY ACCEPTED";

    // WHEN the blank, separator-only, absent and one-short spellings are read
    const read = {
      blank: reasonOf(field.parse("")),
      separators: reasonOf(field.parse(" , ")),
      absent: reasonOf(field.parse(undefined)),
      short: reasonOf(pair.parse("alpha")),
      shortDefault: reasonOf(Config.list("X", { min: 2, default: ["alpha"] }).parse(undefined)),
    };

    // THEN a blank variable is the shared "set but empty" — blank is not absent
    // — and every other way of listing too little is named against the floor,
    // by both routes into a value
    expect(read).toEqual({
      blank: "is set but empty",
      separators: "must list at least 1, got 0",
      absent: "is required",
      short: "must list at least 2, got 1",
      shortDefault: "must list at least 2, got 1",
    });
  });

  it("lets a supplied default be the empty list, without blaming the variable", () => {
    // GIVEN a field whose composition root says "nothing, unless the
    // deployment says otherwise" — `{ default: [] }`, which the flat floor of
    // one refused outright
    const field = Config.list("HTTP_CORS_ORIGIN", { default: [] });

    // WHEN the variable nobody set is read, and one that was
    const read = {
      absent: field.parse(undefined).getOrThrow(),
      supplied: field.parse("a.example,b.example").getOrThrow(),
    };

    // THEN the default comes through as the empty list it was written as. It
    // used to answer `must list at least 1, got 0` — a message naming a
    // variable the deployment never touched, for a decision the code made.
    expect(read).toEqual({ absent: [], supplied: ["a.example", "b.example"] });
  });
});

describe("Config.boolean", () => {
  it("reads every spelling of a flag, in either case, and refuses anything else", () => {
    // GIVEN a flag field
    const field = Config.boolean("HTTP_COMPRESSION", { default: false });

    // WHEN every spelling this stack accepts is read, plus one it does not
    const read = {
      on: ["true", "1", "yes", "on", "TRUE", "On"].map((raw) => field.parse(raw).getOrThrow()),
      off: ["false", "0", "no", "off", "FALSE", "Off"].map((raw) => field.parse(raw).getOrThrow()),
      absent: field.parse(undefined).getOrThrow(),
      wrong: field.parse("enabled"),
    };

    // THEN a spelling it knows is the flag it names, an unset variable is the
    // default, and a spelling it does not know is an error rather than falsy
    expect(read).toEqual({
      on: [true, true, true, true, true, true],
      off: [false, false, false, false, false, false],
      absent: false,
      wrong: expect.objectContaining({
        error: expect.objectContaining({
          reason: "is not a flag (true/false, 1/0, yes/no, on/off)",
        }),
      }),
    });
  });
});

describe("Config.url", () => {
  it("keeps the string a deployment wrote, and names one `new URL` would refuse", () => {
    // GIVEN a URL field, read three ways: a good value, a scheme-less one — the
    // ordinary operator slip, and the shape that actually throws — and the same
    // bad value PINNED
    const field = Config.url("HTTP_JWT_JWKS_URI");

    // WHEN each is read
    const read = {
      good: field.parse("https://issuer.example/.well-known/jwks.json"),
      malformed: field.parse("issuer.example/jwks.json"),
      pinned: Config.pinned("issuer.example/jwks.json", field).parse(undefined),
    };

    // THEN the value survives as the string a consumer hands to `new URL`, and
    // both routes into a bad one are named here — never a `Defect` from
    // wherever the URL is finally constructed
    expect(read).toEqual({
      good: Ok("https://issuer.example/.well-known/jwks.json"),
      malformed: expect.objectContaining({
        error: expect.objectContaining({ reason: "is not a URL" }),
      }),
      pinned: expect.objectContaining({
        error: expect.objectContaining({ reason: "is not a URL" }),
      }),
    });
  });

  it("keeps the password out of the message when a connection URL is malformed", () => {
    // GIVEN the ordinary shape of `DATABASE_URL`, with a port that is not one —
    // the message reaches stderr through `runMain`'s `startFailed` line, which
    // is the log an operator pastes into a ticket
    const field = Config.url("DATABASE_URL");

    // WHEN the malformed value is read
    const read = field.parse("postgres://user:hunter2@db.internal:notaport/orders");

    // THEN the invalid value never reaches diagnostics
    expect(read).toEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          reason: "is not a URL",
        }),
      }),
    );
  });

  it.each(["hun/ter2", "hun?ter2", "hun#ter2"])(
    "does not quote malformed credentials containing %s",
    (password) => {
      // GIVEN a connection string whose unescaped password prevents reliable URL parsing
      const field = Config.url("DATABASE_URL");

      // WHEN validation rejects the malformed connection string
      const result = field.parse(`postgres://user:${password}@db.internal:notaport/orders`);

      // THEN neither credentials nor the raw connection string reach diagnostics
      expect(result).toBeErrWith(expect.objectContaining({ reason: "is not a URL" }));
    },
  );
});

describe("Config.integer, on the grammar it accepts", () => {
  it("never quotes what a variable held, since a secret can land in the wrong one", () => {
    // GIVEN a secret pasted into an integer and into a flag, and an all-digit one
    const retries = Config.integer("RETRIES", { min: 0, max: 10 });
    const reasonOf = (result: Result<unknown, ConfigFieldInvalid>): unknown =>
      result.isErr() ? result.error.reason : result.getOrThrow();

    // WHEN each is read
    const read = {
      integer: reasonOf(retries.parse("sk-live-4242")),
      outOfRange: reasonOf(retries.parse("424242424242")),
      flag: reasonOf(Config.boolean("COMPRESSION").parse("sk-live-4242")),
    };

    // THEN each reason is the rule that was broken, and nothing of the value
    expect(read).toEqual({
      integer: "is not a decimal whole number",
      outOfRange: "must be between 0 and 10",
      flag: "is not a flag (true/false, 1/0, yes/no, on/off)",
    });
  });

  it("reads decimal only, so a port written another way is named rather than guessed", () => {
    // GIVEN a port field, and the spellings `Number()` accepts silently
    const field = Config.port("PORT");
    const reasonOf = (result: Result<number, ConfigFieldInvalid>): string | number =>
      result.isErr() ? result.error.reason : result.getOrThrow();

    // WHEN each is read
    const read = {
      decimal: reasonOf(field.parse("8080")),
      hex: reasonOf(field.parse("0x1F90")),
      exponent: reasonOf(field.parse("1e3")),
      binary: reasonOf(field.parse("0b101")),
      octal: reasonOf(field.parse("0o17")),
      trailingZero: reasonOf(field.parse("7.0")),
    };

    // THEN only the decimal one binds. `0x1F90` used to bind 8080 — a hex port
    // in a manifest is far likelier to be a typo than an intention, and a field
    // that guesses is worse than one that names it.
    expect(read).toEqual({
      decimal: 8080,
      hex: "is not a decimal whole number",
      exponent: "is not a decimal whole number",
      binary: "is not a decimal whole number",
      octal: "is not a decimal whole number",
      trailingZero: "is not a decimal whole number",
    });
  });
});

describe("Config.pinned", () => {
  it("answers the pin over whatever the environment says, and reads the field otherwise", () => {
    // GIVEN a port field, once pinned and once left alone
    const field = Config.port("PORT", { default: 3000 });

    // WHEN both read an environment that sets PORT
    const read = {
      pinned: Config.pinned(0, field).parse("8080"),
      free: Config.pinned(undefined, field).parse("8080"),
    };

    // THEN the pin wins where given — explicit beats environment beats default —
    // and the field is itself where not
    expect({ pinned: read.pinned.getOrThrow(), free: read.free.getOrThrow() }).toEqual({
      pinned: 0,
      free: 8080,
    });
  });

  it("refuses a pinned NaN, the case that used to disable a limit in silence", () => {
    // GIVEN the body-limit shape: `size > NaN` is `false`, so a pinned NaN
    // turned the trust boundary off and reported nothing, ever
    const field = Config.integer("HTTP_BODY_LIMIT", { min: 0 });

    // WHEN a composition root pins it
    const pinned = Config.pinned(Number.NaN, field).parse(undefined);

    // THEN the field's own rule refuses it, naming the value it was handed —
    // `NaN`, not the `null` a JSON rendering would have printed
    expect(pinned).toBeErrTagged("ConfigFieldInvalid", {
      reason: "is not a whole number: NaN",
    });
  });

  it("gives a pin the message the environment route would have given", () => {
    // GIVEN one bounded field, and the same out-of-range value arriving by
    // both routes — pinned by a composition root, set by a deployment
    const field = Config.integer("HTTP_BODY_LIMIT", { min: 0 });
    const reasonOf = (result: Result<number, ConfigFieldInvalid>): string =>
      result.isErr() ? result.error.reason : "WRONGLY ACCEPTED";

    // WHEN both are read
    // THEN the diagnostic is the same one. A projection rather than a deep
    // assertion on either result: the claim is that the two routes AGREE,
    // which neither result carries on its own.
    expect({
      pinned: reasonOf(Config.pinned(-1, field).parse(undefined)),
      fromEnvironment: reasonOf(field.parse("-1")),
    }).toEqual({
      pinned: `must be between 0 and ${Number.MAX_SAFE_INTEGER}`,
      fromEnvironment: `must be between 0 and ${Number.MAX_SAFE_INTEGER}`,
    });
  });

  it("keeps a pinned 0 on a port, because the floor is 0 and not 1", () => {
    // GIVEN the ephemeral bind every spec in this repository relies on
    // WHEN it is pinned
    const bound = Config.pinned(0, Config.port("PORT")).parse(undefined);

    // THEN the check admits it
    expect(bound).toBeOkWith(0);
  });

  it("checks a default the same way, since it is the other route past `parse`", () => {
    // GIVEN a bounded field whose DEFAULT is out of its own bounds
    const field = Config.integer("RETRIES", { min: 0, max: 10, default: -1 });

    // WHEN nothing sets the variable, so the default is what binds
    const bound = field.parse(undefined);

    // THEN the default is refused rather than smuggled past the bound
    expect(bound).toBeErrTagged("ConfigFieldInvalid", {
      reason: "must be between 0 and 10",
    });
  });

  it("leaves a hand-written field with no `check` accepting whatever it is pinned", () => {
    // GIVEN the shape `docs/reference/config.md` shows a reader writing
    const handWritten: ConfigField<string> = {
      variable: "GREETING",
      parse: (raw) => Ok(raw ?? "hello"),
    };

    // WHEN a value is pinned over it
    const bound = Config.pinned("anything at all", handWritten).parse("ignored");

    // THEN it binds: `check` is optional, so nothing about the old shape breaks
    expect(bound).toBeOkWith("anything at all");
  });
});

describe("ConfigInvalid", () => {
  it("prints one line per issue, naming the variable", () => {
    // GIVEN issues with a plain path, an object-segment path and no path at all
    const error = new ConfigInvalid({
      port: "HttpConfig",
      issues: [
        { message: "is required", path: ["PORT"] },
        { message: "is set but empty", path: [{ key: "HOST" }] },
        { message: "is not an object" },
      ],
    });

    // WHEN its message is read
    const { message } = error;

    // THEN it names the port and every variable, in order
    expect(message).toBe(
      "HttpConfig could not be configured:\n  PORT: is required\n  HOST: is set but empty\n  (environment): is not an object",
    );
  });
});

describe("Config.provider", () => {
  it("binds the port from the Env the graph provides, parsed", async ({ bound }) => {
    // GIVEN a graph whose Env carries a hand-picked environment
    const env = { PORT: "8080", HOST: "::1" };

    // WHEN the port is resolved out of the built graph
    const settings = bound(env);

    // THEN it holds the parsed values, defaults filled in
    await expect(settings).toBeOkWith({ port: 8080, host: "::1", retries: 3 });
  });

  it("answers ConfigInvalid, naming the port and every offending variable", async ({ bound }) => {
    // GIVEN an environment the schema rejects on two counts
    const env = { PORT: "abc", HOST: "" };

    // WHEN the port is resolved
    const settings = bound(env);

    // THEN the modeled error carries the port id and both issues, in order
    await expect(settings).toBeErrWith(
      expect.objectContaining({
        constructor: ConfigInvalid,
        port: "ConfigFixtureSettings",
        issues: [
          { message: "is not a decimal whole number", path: ["PORT"] },
          { message: "is set but empty", path: ["HOST"] },
        ],
      }),
    );
  });

  it("mints the port when given a name, and hands it back on the provider", async ({
    mintedFrom,
  }) => {
    // GIVEN a slice bound with `Config.provider("…")(schema)` — no port class written anywhere
    const env = { RETRIES: "5" };

    // WHEN the minted port is resolved through `provider.port`
    const settings = mintedFrom(env);

    // THEN it holds the parsed value: the port exists, typed by the schema's output
    await expect(settings).toBeOkWith({ retries: 5 });
  });

  it("accepts any Standard Schema, an async one included", async ({ boundThrough }) => {
    // GIVEN a hand-written asynchronous schema over the environment
    const schema = {
      "~standard": {
        version: 1 as const,
        vendor: "spec",
        validate: async (input: unknown) => ({
          value: { name: String((input as Record<string, unknown>)["NAME"]) },
        }),
      },
    };

    // WHEN a port is bound through it
    const named = boundThrough(schema, { NAME: "async" });

    // THEN the awaited value is what the graph holds
    await expect(named).toBeOkWith({ name: "async" });
  });
});

describe("Config.parse", () => {
  it("validates an environment on its own, for a piece that is its own provider", async ({
    parsed,
  }) => {
    // GIVEN an environment the schema accepts, and no port to bind
    const env = { PORT: "8080", HOST: "::1" };

    // WHEN `Config.parse` runs the step `Config.provider` performs
    const settings = parsed(env);

    // THEN it answers the same value, defaults filled in
    await expect(settings).toBeOkWith({ port: 8080, host: "::1", retries: 3 });
  });

  it("names the port it was given and every offending variable", async ({ parsed }) => {
    // GIVEN an environment the schema rejects on two counts
    const env = { PORT: "abc", HOST: "" };

    // WHEN it is parsed
    const settings = parsed(env);

    // THEN one `ConfigInvalid` carries the port name the caller passed and both
    // issues — an operator fixes the deployment in one round trip
    await expect(settings).toBeErrWith(
      expect.objectContaining({
        constructor: ConfigInvalid,
        port: "ConfigFixtureParsed",
        issues: [
          { message: "is not a decimal whole number", path: ["PORT"] },
          { message: "is set but empty", path: ["HOST"] },
        ],
      }),
    );
  });
});

describe("Config.env", () => {
  it("answers the Env port itself, so a provider injecting it reads what the kernel provides", () => {
    // GIVEN a schema
    // WHEN the port typed by it is asked for
    const port = Config.env(settingsSchema);

    // THEN it is the very Env class: typed by the schema, one port at run time
    expect(port).toBe(Env);
  });
});
