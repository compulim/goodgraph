import { type JSONValue } from './schema/JSONLiteral.ts';

/** Property names which are not cloned, they could be used for prototype pollution. */
const DANGEROUS_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** Returns the primitive value of a primitive wrapper object (e.g. `new Number(1)`), or the object itself. */
function unwrapPrimitive(value: object): unknown {
  // Same as `JSON.stringify()`, checks internal slots, prototype or `Symbol.toStringTag` cannot be faked.
  const valueOfs: readonly ((this: unknown) => unknown)[] = [
    Number.prototype.valueOf,
    String.prototype.valueOf,
    Boolean.prototype.valueOf
  ];

  for (const valueOf of valueOfs) {
    try {
      return valueOf.call(value);
    } catch {
      // Not this type of wrapper object.
    }
  }

  try {
    BigInt.prototype.valueOf.call(value);
  } catch {
    return value;
  }

  throw new TypeError('Cannot clone BigInt as JSON');
}

/**
 * Clones the value of the property into a frozen JSON value, returns `undefined` if the value is not serializable
 * (e.g. `undefined`, function, or symbol), so the caller can skip it (object) or replace it by `null` (array).
 *
 * @param ancestors Objects being cloned up the tree, to detect circular structure.
 */
function cloneProperty(key: string, value: unknown, ancestors: Set<object>): JSONValue | undefined {
  let toJSON: unknown;

  if ((typeof value === 'object' && value !== null) || typeof value === 'bigint') {
    // Same as `JSON.stringify()`, `toJSON()` is read once and called with the key.
    toJSON = (value as { readonly toJSON?: unknown }).toJSON;

    typeof toJSON === 'function' && (value = toJSON.call(value, key));
  }

  // Probing internal slots throws for non-wrapper objects and is slow, plain arrays and objects are never wrappers.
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
      return value === null ? null : cloneObject(value, ancestors, typeof toJSON === 'function' ? undefined : toJSON);

    default:
      // `undefined`, function, and symbol.
      return undefined;
  }
}

/**
 * Clones an array or object into a frozen copy, every element or property is read once.
 *
 * @param toJSONValue Value of the "toJSON" property already read, to avoid reading it again.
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
          key === 'toJSON' ? toJSONValue : (value as Readonly<Record<string, unknown>>)[key],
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
 * - primitive wrapper objects are unwrapped, e.g. `new Number(1)` becomes `1`
 * - `NaN` and `Infinity` become `null`, `-0` becomes `0`
 * - only own enumerable string keys are cloned, properties with unserializable values (e.g. `undefined`, function, or
 *   symbol) are skipped
 * - holes and unserializable elements of arrays become `null`
 * - dangerous property names (`__proto__`, `constructor`, and `prototype`) are skipped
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
