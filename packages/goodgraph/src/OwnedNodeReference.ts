import { is } from 'valibot';
import { nodeIdentifierSchema, type NodeIdentifier } from './schema/NodeIdentifier.ts';
import { type NodeReference } from './schema/NodeReference.ts';

/**
 * Node reference copied and owned by the node, it is frozen and never changes.
 *
 * Internal use only, userland sees it as `NodeReference`. Ownership is branded by a private field, which cannot be
 * faked by userland (e.g. by `Object.setPrototypeOf()` or `Proxy`).
 *
 * The constructor is reachable by userland via `constructor` of an instance, it validates "@id", so a branded instance
 * always holds a valid node identifier.
 */
class OwnedNodeReference implements NodeReference {
  #owned = true;

  readonly '@id': NodeIdentifier;

  /** Throws if "@id" is not a valid node identifier. */
  constructor(atId: NodeIdentifier) {
    if (!is(nodeIdentifierSchema, atId)) {
      throw new TypeError('"@id" of node reference must be a node identifier');
    }

    this['@id'] = atId;

    Object.freeze(this);
  }

  /** Returns `true` if the value is created by `OwnedNodeReference`. */
  static isOwned(value: unknown): value is OwnedNodeReference {
    return typeof value === 'object' && value !== null && #owned in value;
  }
}

export { OwnedNodeReference };
