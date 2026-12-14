import { type NodeIdentifier } from './schema/NodeIdentifier.ts';
import { type NodeReference } from './schema/NodeReference.ts';

/**
 * Node reference copied and owned by the node, it is frozen and never changes.
 *
 * Internal use only, userland sees it as `NodeReference`. Ownership is branded by a private field, which cannot be
 * faked by userland (e.g. by `Object.setPrototypeOf()` or `Proxy`).
 */
class OwnedNodeReference implements NodeReference {
  #owned = true;

  readonly '@id': NodeIdentifier;

  constructor(atId: NodeIdentifier) {
    this['@id'] = atId;

    Object.freeze(this);
  }

  /** Returns `true` if the value is created by `OwnedNodeReference`. */
  static isOwned(value: unknown): value is OwnedNodeReference {
    return typeof value === 'object' && value !== null && #owned in value;
  }
}

export { OwnedNodeReference };
