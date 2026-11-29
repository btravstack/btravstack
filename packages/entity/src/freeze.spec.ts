import { expect, test } from "vitest";
import { z } from "zod";

import { deepFreeze } from "./freeze.js";
import { Entity } from "./index.js";

const JobId = z.uuid().brand("JobId");
const jobId = "0199b1f4-1b1e-7000-8000-000000000001";

test("a primitive passes straight through", () => {
  expect(deepFreeze("a")).toBe("a");
  expect(deepFreeze(null)).toBe(null);
  expect(deepFreeze(undefined)).toBe(undefined);
});

test("the same reference comes back, so it can wrap the value it guards", () => {
  const value = { a: 1 };
  expect(deepFreeze(value)).toBe(value);
});

test("plain objects and arrays are frozen all the way down", () => {
  const value = deepFreeze({ list: [{ deep: ["x"] }] });
  expect(Object.isFrozen(value)).toBe(true);
  expect(Object.isFrozen(value.list)).toBe(true);
  expect(Object.isFrozen(value.list[0])).toBe(true);
  expect(Object.isFrozen(value.list[0]?.deep)).toBe(true);
});

test("a cyclic structure terminates instead of recursing forever", () => {
  const node: Record<string, unknown> = { name: "root" };
  node["self"] = node;
  node["child"] = { parent: node };
  expect(Object.isFrozen(deepFreeze(node))).toBe(true);
  expect(Object.isFrozen(node["child"])).toBe(true);
});

test("a canonical copy points its cycle at itself", () => {
  // GIVEN a sealed object with an unset optional key and a self reference
  const schema = z.object({ note: z.string().optional(), self: z.unknown() });
  const value: Record<string, unknown> = { note: undefined };
  value["self"] = value;
  Object.seal(value);
  // WHEN the object is canonicalised
  const copy = deepFreeze(value, undefined, schema);
  // THEN the omitted key cannot be reached through the cycle
  expect({ keys: Object.keys(copy), self: copy["self"] === copy }).toEqual({
    keys: ["self"],
    self: true,
  });
});

test("a sealed parent keeps a child backlink to its canonical copy", () => {
  const child: { parent?: object } = {};
  const parent = Object.seal({ child });
  child.parent = parent;
  const frozen = deepFreeze(parent);
  expect(frozen.child.parent).toBe(frozen);
});

test("an optional undefined key with a non-configurable descriptor is omitted", () => {
  // GIVEN an extensible object whose optional key cannot be deleted
  const schema = z.object({ note: z.string().optional() });
  const value = {} as { note?: string };
  Object.defineProperty(value, "note", { value: undefined, enumerable: true });
  // WHEN the object is canonicalised
  const copy = deepFreeze(value, undefined, schema);
  // THEN the projection omits the key
  expect(Object.keys(copy)).toEqual([]);
});

test("a union keeps an undefined key required by one branch", () => {
  const schema = z.union([
    z.object({ kind: z.literal("required"), result: z.undefined() }),
    z.object({ kind: z.literal("optional"), result: z.string().optional() }),
  ]);
  const value = { kind: "required", result: undefined };
  expect(Object.keys(deepFreeze(value, undefined, schema))).toEqual(["kind", "result"]);
});

test("a union omits an undefined key optional in the selected branch", () => {
  const schema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("required"), result: z.undefined() }),
    z.object({ kind: z.literal("optional"), result: z.string().optional() }),
  ]);
  const value = { kind: "optional", result: undefined };
  expect(Object.keys(deepFreeze(value, undefined, schema))).toEqual(["kind"]);
});

test("an ambiguous union omits a key optional in every branch", () => {
  const schema = z.union([
    z.object({ result: z.string().optional() }),
    z.object({ result: z.number().optional() }),
  ]);
  const value = { result: undefined };
  expect(Object.keys(deepFreeze(value, undefined, schema))).toEqual([]);
});

test("a literal match does not override a branch without a discriminator", () => {
  const schema = z.union([
    z.object({ kind: z.literal("a"), payload: z.string(), result: z.string().optional() }),
    z.object({ kind: z.string(), payload: z.number(), result: z.undefined() }),
  ]);
  const value = { kind: "a", payload: 1, result: undefined };
  expect(Object.keys(deepFreeze(value, undefined, schema))).toEqual(["kind", "payload", "result"]);
});

test("a Date is frozen, but only against added properties", () => {
  const date = deepFreeze(new Date(0));
  expect(Object.isFrozen(date)).toBe(true);
  // its timestamp lives in an internal slot, so freezing cannot lock it —
  // this is why `freeze.ts` documents Date as a partial guarantee
  date.setTime(1);
  expect(date.getTime()).toBe(1);
});

test("objects freezing would not help, or would break, are left alone", () => {
  // a frozen Map still accepts `.set`, and a class instance may rely on
  // writing its own fields — freezing either buys nothing and can destroy
  // behaviour, so `deepFreeze` skips them and the README scopes the
  // guarantee to plain data
  const map = deepFreeze(new Map([["k", { v: 1 }]]));
  expect(Object.isFrozen(map)).toBe(false);
  expect(Object.isFrozen(map.get("k"))).toBe(false);

  class Counter {
    count = 0;
    bump(): void {
      this.count += 1;
    }
  }
  const counter = deepFreeze(new Counter());
  counter.bump();
  expect(counter.count).toBe(1);
});

test("a null-prototype object counts as plain data", () => {
  const bare = Object.assign(Object.create(null) as object, { a: 1 });
  expect(Object.isFrozen(deepFreeze(bare))).toBe(true);
});

test("a shared `seen` map freezes a subtree reachable from two fields once", () => {
  const shared = { tags: ["a"] };
  const left = { shared };
  const right = { shared };

  // what the entity constructor does: one map across every field
  const seen = new WeakMap<object, object>();
  deepFreeze(left, seen);
  deepFreeze(right, seen);

  expect(Object.isFrozen(shared)).toBe(true);
  expect(Object.isFrozen(shared.tags)).toBe(true);
  expect(Object.isFrozen(left)).toBe(true);
  expect(Object.isFrozen(right)).toBe(true);
});

test("omitting `seen` still freezes, so a standalone call is unchanged", () => {
  const value = { nested: { tags: ["a"] } };
  deepFreeze(value);
  expect(Object.isFrozen(value.nested.tags)).toBe(true);
});

/**
 * The freeze decides by schema, not by the runtime shape of the value. A
 * `z.custom` field hands the caller's own reference straight through, and
 * freezing it in place mutated an object the caller still owns — the exact
 * risk this module's docstring names.
 */
test("a z.custom field is left alone, so the caller's object stays writable", () => {
  type Config = { retries: number; nested: { a: number } };
  const ConfigSchema = z.custom<Config>((v) => typeof v === "object" && v !== null).brand("Config");
  class Job extends Entity("Job")({ id: JobId, config: ConfigSchema }) {}

  const caller: Config = { retries: 1, nested: { a: 1 } };
  const job = Job.make({ id: jobId, config: caller }).getOrThrow();

  expect(Object.isFrozen(caller)).toBe(false);
  expect(Object.isFrozen(caller.nested)).toBe(false);
  caller.retries = 5;
  expect(caller.retries).toBe(5);
  // and the entity holds that same reference, as z.custom promises
  expect(job.config).toBe(caller);
});

test("an ordinary object field is still deep-frozen", () => {
  const Address = z.object({ city: z.string() }).brand("Address");
  class Place extends Entity("Place")({ id: JobId, address: Address }) {}
  const p = Place.make({ id: jobId, address: { city: "Paris" } }).getOrThrow();
  expect(Object.isFrozen(p.address)).toBe(true);
});

/**
 * The skip has to work at any depth, not only when the custom value *is* the
 * field: the walk carries the schema down with the value. Reported in review
 * after the first fix, which only compared top-level field schemas.
 */
type Cfg = { retries: number; nested: { a: number } };
const CfgSchema = z.custom<Cfg>((v) => typeof v === "object" && v !== null);
const cfg = (): Cfg => ({ retries: 1, nested: { a: 1 } });

test("a z.custom nested in an object field stays writable", () => {
  const Wrapper = z.object({ cfg: CfgSchema, label: z.string() }).brand("Wrapper");
  class Job extends Entity("Job")({ id: JobId, wrapper: Wrapper }) {}

  const caller = cfg();
  const job = Job.make({ id: jobId, wrapper: { cfg: caller, label: "x" } }).getOrThrow();

  expect(Object.isFrozen(caller)).toBe(false);
  caller.retries = 5;
  expect(caller.retries).toBe(5);
  // the wrapper itself is ordinary decoded data, so it is still frozen
  expect(Object.isFrozen(job.wrapper)).toBe(true);
});

test("a z.custom inside an array field stays writable", () => {
  const List = z.array(CfgSchema.brand("Cfg")).brand("List");
  class Job extends Entity("Job")({ id: JobId, list: List }) {}

  const caller = cfg();
  const job = Job.make({ id: jobId, list: [caller] }).getOrThrow();

  expect(Object.isFrozen(caller)).toBe(false);
  // the array holding it is decoded data, and is frozen
  expect(Object.isFrozen(job.list)).toBe(true);
});

test("a z.custom behind optional/default wrappers is still recognised", () => {
  const Wrapper = z.object({ cfg: CfgSchema.optional() }).brand("Wrapper2");
  class Job extends Entity("Job2")({ id: JobId, wrapper: Wrapper }) {}

  const caller = cfg();
  Job.make({ id: jobId, wrapper: { cfg: caller } }).getOrThrow();
  expect(Object.isFrozen(caller)).toBe(false);
});

test("a z.custom inside a record value stays writable", () => {
  const Map_ = z.record(z.string(), CfgSchema).brand("CfgMap");
  class Job extends Entity("Job3")({ id: JobId, cfgs: Map_ }) {}

  const caller = cfg();
  Job.make({ id: jobId, cfgs: { a: caller } }).getOrThrow();
  expect(Object.isFrozen(caller)).toBe(false);
});

/**
 * The walk must not lose schema context at a union boundary: `childSchema` had
 * no `"union"` case, so a `z.custom` nested in an object *inside a branch* was
 * walked with no context and frozen — the caller-owned mutation the module's
 * own docstring calls the worse of the two errors.
 */
test("a z.custom nested in an object under a union branch stays writable", () => {
  const Wrapped = z
    .union([z.object({ cfg: CfgSchema, k: z.literal("a") }), z.literal("none")])
    .brand("Wrapped");
  class Job extends Entity("Job4")({ id: JobId, wrapper: Wrapped }) {}

  const caller = cfg();
  const job = Job.make({ id: jobId, wrapper: { cfg: caller, k: "a" } }).getOrThrow();

  expect(Object.isFrozen(caller)).toBe(false);
  caller.retries = 5;
  expect(caller.retries).toBe(5);
  // the branch's own object is decoded data, and is still frozen
  expect(Object.isFrozen(job.wrapper)).toBe(true);
});

test("a z.custom behind a pipe is recognised through the out side", () => {
  const schema = z.object({ cfg: z.unknown().pipe(CfgSchema) });
  const caller = cfg();
  const value = { cfg: caller };
  deepFreeze(value, undefined, schema);
  expect(Object.isFrozen(value)).toBe(true);
  expect(Object.isFrozen(caller)).toBe(false);
});

test("a lazy schema still protects the caller's nested custom value", () => {
  // GIVEN a lazily resolved custom field
  const schema = z.object({ cfg: z.lazy(() => CfgSchema) });
  const caller = cfg();
  // WHEN the parsed wrapper is frozen
  deepFreeze({ cfg: caller }, undefined, schema);
  // THEN the caller-owned value remains writable
  expect(Object.isFrozen(caller)).toBe(false);
});

test("ambiguous union branches preserve a caller-owned nested value", () => {
  // GIVEN two object branches that could describe the same key
  const schema = z.union([
    z.object({ cfg: CfgSchema }),
    z.object({ cfg: z.object({ retries: z.number() }) }),
  ]);
  const caller = cfg();
  // WHEN the wrapper is frozen with both schema candidates
  deepFreeze({ cfg: caller }, undefined, schema);
  // THEN the custom branch prevents freezing the caller's value
  expect(Object.isFrozen(caller)).toBe(false);
});

test("an intersection whose side is passthrough leaves the value alone", () => {
  const schema = z.object({
    wrap: z.intersection(
      CfgSchema,
      z.custom<Cfg>(() => true),
    ),
  });
  const caller = cfg();
  deepFreeze({ wrap: caller }, undefined, schema);
  expect(Object.isFrozen(caller)).toBe(false);
});

test("a z.custom inside one side of an intersection stays writable", () => {
  const schema = z.intersection(z.object({ cfg: CfgSchema }), z.object({ n: z.number() }));
  const caller = cfg();
  const value = { cfg: caller, n: 1 };
  deepFreeze(value, undefined, schema);
  expect(Object.isFrozen(value)).toBe(true);
  expect(Object.isFrozen(caller)).toBe(false);
});

test("a z.custom in a tuple slot is skipped while the other slots freeze", () => {
  const schema = z.tuple([CfgSchema, z.object({ a: z.number() })]);
  const caller = cfg();
  const other = { a: 1 };
  const value = [caller, other];
  deepFreeze(value, undefined, schema);
  expect(Object.isFrozen(value)).toBe(true);
  expect(Object.isFrozen(caller)).toBe(false);
  expect(Object.isFrozen(other)).toBe(true);
});

/**
 * `z.unknown()` and `z.any()` hand the caller's reference back exactly as
 * `z.custom` does, but the entity still owes frozen data there — so the walk
 * canonicalises a copy and leaves the caller's graph alone.
 */
type Payload = { a: number; b?: undefined; nested: { list: { deep: number }[] } };
const payload = (): Payload => ({ a: 1, b: undefined, nested: { list: [{ deep: 1 }] } });
const frozenAt = (value: Payload): boolean[] =>
  [value, value.nested, value.nested.list, value.nested.list[0]].map((part) =>
    Object.isFrozen(part),
  );

test("a z.unknown field leaves the caller's object as it was handed in", () => {
  // GIVEN an entity with an opaque field, and a payload the caller keeps
  class Job extends Entity("Job5")({
    id: JobId,
    meta: Entity.field(z.unknown(), { unbranded: true }),
  }) {}
  const caller = payload();

  // WHEN the entity is made from it
  Job.make({ id: jobId, meta: caller }).getOrThrow();

  // THEN nothing of the caller's graph is frozen, and its undefined key is still there
  expect({ frozen: frozenAt(caller), keys: Object.keys(caller) }).toEqual({
    frozen: [false, false, false, false],
    keys: ["a", "b", "nested"],
  });
});

test("the entity's own copy of a z.unknown field is frozen all the way down", () => {
  // GIVEN the same opaque field
  class Job extends Entity("Job6")({
    id: JobId,
    meta: Entity.field(z.unknown(), { unbranded: true }),
  }) {}
  const caller = payload();

  // WHEN the entity is made from the caller's payload
  const meta = Job.make({ id: jobId, meta: caller }).getOrThrow().meta as Payload;

  // THEN it holds a canonical copy: another object, frozen, without the undefined key
  expect({ same: meta === caller, frozen: frozenAt(meta), keys: Object.keys(meta) }).toEqual({
    same: false,
    frozen: [true, true, true, true],
    keys: ["a", "nested"],
  });
});

test("a z.any position is copied like a z.unknown one", () => {
  // GIVEN a schema whose key is `any`
  const schema = z.object({ meta: z.any() });
  const caller = payload();

  // WHEN the parsed wrapper is frozen
  const frozen = deepFreeze({ meta: caller }, undefined, schema);

  // THEN the caller's graph is untouched and the stored one is frozen
  expect({ caller: frozenAt(caller), stored: frozenAt(frozen.meta) }).toEqual({
    caller: [false, false, false, false],
    stored: [true, true, true, true],
  });
});

test("each value of a record of unknown is copied", () => {
  // GIVEN a record whose values are opaque
  const schema = z.record(z.string(), z.unknown());
  const caller = payload();

  // WHEN the record zod produced is frozen
  const frozen = deepFreeze({ k: caller } as Record<string, Payload>, undefined, schema);

  // THEN the record is frozen in place, its value is a frozen copy, and the caller's is not
  expect({
    record: Object.isFrozen(frozen),
    caller: frozenAt(caller),
    stored: frozenAt(frozen["k"]!),
  }).toEqual({
    record: true,
    caller: [false, false, false, false],
    stored: [true, true, true, true],
  });
});

test("each element of an array of unknown is copied", () => {
  // GIVEN an array whose elements are opaque
  const schema = z.array(z.unknown());
  const caller = payload();

  // WHEN the array zod produced is frozen
  const frozen = deepFreeze([caller], undefined, schema);

  // THEN the element is a frozen copy and the caller's is not
  expect({ caller: frozenAt(caller), stored: frozenAt(frozen[0]!) }).toEqual({
    caller: [false, false, false, false],
    stored: [true, true, true, true],
  });
});

test("a cycle in a caller's opaque object closes on the copy", () => {
  // GIVEN a caller's object that references itself
  const schema = z.object({ meta: z.unknown() });
  const caller: Record<string, unknown> = { name: "root" };
  caller["self"] = caller;

  // WHEN it is frozen through the opaque key
  const stored = deepFreeze({ meta: caller }, undefined, schema).meta;

  // THEN the copy's cycle points at the copy, and the caller's object stays writable
  expect({
    closes: stored["self"] === stored,
    leaks: stored["self"] === caller,
    stored: Object.isFrozen(stored),
    caller: Object.isFrozen(caller),
  }).toEqual({ closes: true, leaks: false, stored: true, caller: false });
});

test("a subtree two opaque fields share is one copy", () => {
  // GIVEN two opaque keys holding the same caller object, frozen with one `seen`
  const schema = z.unknown();
  const shared = { tags: ["a"] };
  const seen = new WeakMap<object, object>();

  // WHEN each is frozen, as the entity constructor does per field
  const left = deepFreeze(shared, seen, schema);
  const right = deepFreeze(shared, seen, schema);

  // THEN both fields hold the same frozen copy, and the caller's is untouched
  expect({
    one: left === right,
    copy: left !== shared,
    stored: Object.isFrozen(left.tags),
    caller: Object.isFrozen(shared.tags),
  }).toEqual({ one: true, copy: true, stored: true, caller: false });
});

test("a Date in a caller's opaque object is copied, not frozen", () => {
  // GIVEN a caller's object carrying one Date twice
  const schema = z.object({ meta: z.unknown() });
  const at = new Date(5);

  // WHEN it is frozen through the opaque key
  const stored = deepFreeze({ meta: { at, again: at } }, undefined, schema).meta;

  // THEN the entity holds one frozen Date of its own, at the same instant
  expect({
    caller: Object.isFrozen(at),
    stored: Object.isFrozen(stored.at),
    one: stored.at === stored.again,
    time: stored.at.getTime(),
  }).toEqual({ caller: false, stored: true, one: true, time: 5 });
});

test("a copy the walk already made is handed back rather than copied again", () => {
  // GIVEN an opaque field already stored on an entity
  class Job extends Entity("Job7")({
    id: JobId,
    label: Entity.field(z.string(), { unbranded: true }),
    meta: Entity.field(z.unknown(), { unbranded: true }),
  }) {}
  const job = Job.make({ id: jobId, label: "a", meta: payload() }).getOrThrow();

  // WHEN another field is updated
  const updated = job.update({ label: "b" }).getOrThrow();

  // THEN the untouched opaque field is the very same frozen copy
  expect(updated.meta).toBe(job.meta);
});

test("a z.custom under a branch beside an opaque one still hands back the caller's reference", () => {
  // GIVEN a union where one branch is opaque and the other names a custom key
  const schema = z.union([z.object({ cfg: CfgSchema }), z.unknown()]);
  const caller = cfg();

  // WHEN the wrapper is frozen with both candidates
  const stored = deepFreeze({ cfg: caller }, undefined, schema);

  // THEN the wrapper is copied, and the custom value inside is the caller's own, unfrozen
  expect({ same: stored.cfg === caller, caller: Object.isFrozen(caller) }).toEqual({
    same: true,
    caller: false,
  });
});

test("an already frozen opaque object is copied all the same", () => {
  // GIVEN a caller's object that is frozen at the top and writable beneath
  const schema = z.unknown();
  const inner = { n: 1 };
  const caller = Object.freeze({ inner });

  // WHEN it is frozen through an opaque position
  const stored = deepFreeze(caller, undefined, schema);

  // THEN the caller's writable part stays writable, and the stored part is frozen
  expect({ caller: Object.isFrozen(inner), stored: Object.isFrozen(stored.inner) }).toEqual({
    caller: false,
    stored: true,
  });
});
