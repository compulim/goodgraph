import { type JSONLiteral, type JSONValue } from './schema/JSONLiteral.ts';

/**
 * JSON literal copied and owned by the node, it is frozen and never changes, its value must be cloned and frozen.
 *
 * Internal use only, userland sees it as `JSONLiteral`. Ownership is branded by a private field, which cannot be faked
 * by userland (e.g. by `Object.setPrototypeOf()` or `Proxy`).
 */
class OwnedJSONLiteral implements JSONLiteral {
  #owned = true;

  readonly '@type' = '@json';
  readonly '@value': JSONValue;

  constructor(value: JSONValue) {
    this['@value'] = value;

    Object.freeze(this);
  }

  /** Returns `true` if the value is created by `OwnedJSONLiteral`. */
  static isOwned(value: unknown): value is OwnedJSONLiteral {
    return typeof value === 'object' && value !== null && #owned in value;
  }
}

export { OwnedJSONLiteral };
