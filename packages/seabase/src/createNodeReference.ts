import { is } from 'valibot';
import { nodeIdentifierSchema, type NodeIdentifier } from './schema/NodeIdentifier.ts';
import { type NodeReference } from './schema/NodeReference.ts';

type NodeReferenceHandle = {
  /** Saves the current "@id", called when the node is checkpointed. */
  readonly checkpoint: () => void;
  /** Exposed to userland, "@id" could be modified in-place and is validated immediately. */
  readonly exposed: NodeReference;
  /** Restores "@id" to the last checkpoint or the initial value, called when the node is restored. */
  readonly restore: () => void;
};

type NodeReferenceInit = {
  /** "@id" of the node owning the custom property. */
  readonly atId: NodeIdentifier;
  /** Key of the custom property. */
  readonly key: string;
  /** Called before every write, it should throw if the node is not writable, and mark the reference as modified. */
  readonly onWrite: (handle: NodeReferenceHandle) => void;
};

/**
 * Creates a node reference (blank node) of a custom property, e.g. `{ "@id": "_:person-1" }`.
 *
 * The exposed object is not frozen, "@id" could be modified in-place, writes are validated immediately:
 *
 * - "@id" must be a node identifier and must not be "@id" of the node owning the custom property
 * - other properties cannot be added, "@id" cannot be deleted
 *
 * Modifications are saved or discarded via `checkpoint()` or `restore()` of the returned handle.
 *
 * @param referencedAtId "@id" of the referenced node, must be validated.
 */
function createNodeReference(referencedAtId: NodeIdentifier, init: NodeReferenceInit): NodeReferenceHandle {
  const { atId, key, onWrite } = init;
  const target: { '@id': NodeIdentifier } = { '@id': referencedAtId };
  let checkpointed = referencedAtId;

  const createUnsupportedError = () => new TypeError(`Node reference in "${key}" must only have "@id"`);

  const exposed: NodeReference = new Proxy(target, {
    defineProperty() {
      throw createUnsupportedError();
    },
    deleteProperty() {
      throw createUnsupportedError();
    },
    preventExtensions() {
      throw new TypeError(`Cannot prevent extensions on a node reference in "${key}"`);
    },
    set(_, property, value, receiver) {
      if (receiver !== exposed) {
        // Objects inheriting from the exposed reference (e.g. Object.create(exposed)) do not modify the reference.
        return Reflect.set(target, property, value, receiver);
      }

      if (property !== '@id') {
        throw createUnsupportedError();
      }

      onWrite(handle);

      if (!is(nodeIdentifierSchema, value)) {
        throw new TypeError(`"@id" of node reference in "${key}" must be a node identifier`);
      } else if (value === atId) {
        // "@id" is permanent, referencing the node itself is never temporal, fail fast.
        throw new Error(`"${key}" property must not reference "@id" of this node`);
      }

      target['@id'] = value;

      return true;
    },
    setPrototypeOf() {
      throw new TypeError(`Cannot set prototype on a node reference in "${key}"`);
    }
  });

  const handle: NodeReferenceHandle = {
    checkpoint: () => {
      checkpointed = target['@id'];
    },
    exposed,
    restore: () => {
      target['@id'] = checkpointed;
    }
  };

  return handle;
}

export { createNodeReference, type NodeReferenceHandle };
