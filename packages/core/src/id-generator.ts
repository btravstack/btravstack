import { randomUUIDv7 } from "node:crypto";

import { Port } from "@btravstack/di";

/**
 * Mints identifiers. `start` seeds it from `StartOptions.ids` (default
 * {@link systemIds}), so a provider injects it rather than calling a generator
 * directly, and a test can pin the ids it mints.
 */
export class IdGenerator extends Port("IdGenerator")<() => string> {}

/** A time-ordered version 7 UUID per call. */
export const systemIds = (): string => randomUUIDv7();
