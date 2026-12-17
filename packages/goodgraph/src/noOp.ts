// This file keeps all dummy flywheels and no-ops.

const EMPTY_ARRAY: readonly never[] = Object.freeze([]);

const EMPTY_SET: ReadonlySet<never> = Object.freeze(new Set<never>());

export { EMPTY_ARRAY, EMPTY_SET };
