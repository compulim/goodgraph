import { type JSONValue } from './schema/JSONLiteral.ts';

/** Property names which are not cloned, they could be used for prototype pollution. */
const DANGEROUS_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** Value of the "toJSON" property is not read yet. */
const NOT_READ: unique symbol = Symbol();

/** Returns `true` if the built-in `valueOf()` accepts the value, i.e. the value has the internal slot. */
function hasInternalSlot(valueOf: (this: unknown) => unknown, value: object): boolean {
  try {
    valueOf.call(value);

    return true;
  } catch {
    return false;
  }
}

/** Returns the type of primitive wrapper object (e.g. `new Number(1)` is "number"), or `undefined` if not a wrapper. */
function getWrapperType(value: object): 'bigint' | 'boolean' | 'number' | 'string' | undefined {
  // Same as `JSON.stringify()`, checks internal slots, prototype or `Symbol.toStringTag` cannot be faked.
  return hasInternalSlot(Number.prototype.valueOf, value)
    ? 'number'
    : hasInternalSlot(String.prototype.valueOf, value)
      ? 'string'
      : hasInternalSlot(Boolean.prototype.valueOf, value)
        ? 'boolean'
        : hasInternalSlot(BigInt.prototype.valueOf, value)
          ? 'bigint'
          : undefined;
}

/** Returns the primitive value of a primitive wrapper object (e.g. `new Number(1)`), or the object itself. */
function unwrapPrimitive(value: object): unknown {
  // Same as `JSON.stringify()`, `Number` and `String` objects are coerced, overridden `valueOf()` and `toString()` are
  // honored, `Boolean` objects use the internal slot.
  switch (getWrapperType(value)) {
    case 'number':
      return +value;

    case 'string':
      return `${value}`;

    case 'boolean':
      return Boolean.prototype.valueOf.call(value);

    case 'bigint':
      throw new TypeError('Cannot clone BigInt as JSON');

    default:
      return value;
  }
}

/**
 * Clones the value of the property into a frozen JSON value, returns `undefined` if the value is not serializable
 * (e.g. `undefined`, function, or symbol), so the caller can skip it (object) or replace it by `null` (array).
 *
 * @param ancestors Objects being cloned up the tree, to detect circular structure.
 */
function cloneProperty(key: string, value: unknown, ancestors: Set<object>): JSONValue | undefined {
  let toJSON: unknown = NOT_READ;

  if ((typeof value === 'object' && value !== null) || typeof value === 'bigint') {
    // Same as `JSON.stringify()`, `toJSON()` is read once and called with the key.
    toJSON = (value as { readonly toJSON?: unknown }).toJSON;

    if (typeof toJSON === 'function') {
      value = toJSON.call(value, key);

      // The value returned by `toJSON()` is a different object, its "toJSON" property is not read yet.
      toJSON = NOT_READ;
    }
  }

  // Probing internal slots throws for non-wrapper objects and is slow (~4.5 µs per object), plain arrays and objects are
  // assumed not wrappers.
  // Diverges from `JSON.stringify()`: wrapper objects with `Object.prototype` (i.e. `Object.setPrototypeOf()`) are cloned
  // as plain objects, e.g. `Object.setPrototypeOf(new Number(1), Object.prototype)` becomes `{}` instead of `null`.
  if (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    value = unwrapPrimitive(value);
  }

  switch (typeof value) {
    case 'boolean':
    case 'string':
      return value;

    case 'number':
      // Same as `JSON.stringify()`, `NaN` and `Infinity` become `null`, `-0` becomes `0`.
      return Number.isFinite(value) ? value || 0 : null;

    case 'bigint':
      throw new TypeError('Cannot clone BigInt as JSON');

    case 'object':
      return value === null ? null : cloneObject(value, ancestors, toJSON);

    default:
      // `undefined`, function, and symbol.
      return undefined;
  }
}

/**
 * Clones an array or object into a frozen copy, every element or property is read once.
 *
 * @param toJSONValue Value of the "toJSON" property already read to avoid reading it again, or `NOT_READ`.
 */
function cloneObject(value: object, ancestors: Set<object>, toJSONValue: unknown): JSONValue {
  if (ancestors.has(value)) {
    throw new TypeError('Cannot clone circular structure as JSON');
  }

  ancestors.add(value);

  try {
    if (Array.isArray(value)) {
      const { length } = value as readonly unknown[];
      const result: JSONValue[] = [];

      // Same as `JSON.stringify()`, holes and unserializable elements become `null`.
      for (let index = 0; index < length; index++) {
        result.push(cloneProperty(String(index), (value as readonly unknown[])[index], ancestors) ?? null);
      }

      return Object.freeze(result);
    }

    const entries: [string, JSONValue][] = [];

    // Same as `JSON.stringify()`, only own enumerable string keys are cloned.
    for (const key of Object.keys(value)) {
      if (!DANGEROUS_KEYS.has(key)) {
        const propertyValue = cloneProperty(
          key,
          key === 'toJSON' && toJSONValue !== NOT_READ
            ? toJSONValue
            : (value as Readonly<Record<string, unknown>>)[key],
          ancestors
        );

        typeof propertyValue === 'undefined' || entries.push([key, propertyValue]);
      }
    }

    // Defines instead of assigns, setters on `Object.prototype` are never called.
    const result: Record<string, JSONValue> = Object.fromEntries(entries);

    return Object.freeze(result);
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Clones the value into a frozen JSON value, similar to `JSON.parse(JSON.stringify(value))`, but every property is read
 * at most once (getters are called at most once).
 *
 * - `toJSON()` is called with the key, same as `JSON.stringify()`
 * - primitive wrapper objects are unwrapped, e.g. `new Number(1)` becomes `1`, `Number` and `String` objects are
 *   coerced, same as `JSON.stringify()`
 * - `NaN` and `Infinity` become `null`, `-0` becomes `0`
 * - only own enumerable string keys are cloned, properties with unserializable values (e.g. `undefined`, function, or
 *   symbol) are skipped
 * - holes and unserializable elements of arrays become `null`
 * - dangerous property names (`__proto__`, `constructor`, and `prototype`) are skipped
 * - primitive wrapper objects with `Object.prototype` (via `Object.setPrototypeOf()`) are cloned as plain objects, unlike
 *   `JSON.stringify()`, to avoid probing internal slots of every plain object
 *
 * Throws `TypeError` if the value is not serializable (e.g. `undefined`, function, or symbol), contains BigInt, or is
 * circular.
 */
function toJSONValue(value: unknown): JSONValue {
  const result = cloneProperty('', value, new Set());

  if (typeof result === 'undefined') {
    throw new TypeError('Value must be JSON-serializable');
  }

  return result;
}

export { toJSONValue };
