import { is, safeParse } from 'valibot';
import { nodeIdentifierSchema, type NodeIdentifier } from './schema/NodeIdentifier.ts';
import { nodeReferenceSchema, type NodeReference } from './schema/NodeReference.ts';

/** Undo state of a node reference, saved or discarded by its owner. */
type OwnedNodeReference = {
  /** Saves "@id" and ownership, called when the owner is checkpointed. */
  readonly checkpoint: () => void;
  /** Restores "@id" and ownership to the last checkpoint, called when the owner is restored. */
  readonly restore: () => void;
};

type NodeReferenceOwner = {
  /** "@id" of the node owning the node reference. */
  readonly atId: NodeIdentifier;
  /** Returns `true` if the node is deleted, node references owned by a deleted node could be owned by another node. */
  readonly isDeleted: () => boolean;
  /**
   * Called before ownership is taken and before every write to "@id", it should throw if the owner is not writable,
   * and mark the node reference as modified, so it is saved or discarded with the owner.
   */
  readonly onWrite: (reference: OwnedNodeReference) => void;
};

type NodeReferenceState = OwnedNodeReference & {
  checkpointed: unknown;
  checkpointedOwner: NodeReferenceOwner | undefined;
  /** Validated when owned, unvalidated after ownership is released by rollback. */
  current: unknown;
  /** Key of the custom property when ownership is taken, used in error messages. */
  key: string;
  owner: NodeReferenceOwner | undefined;
};

/** Node references ever owned, ownership released by rollback is kept as `owner` is `undefined`. */
const STATES = new WeakMap<object, NodeReferenceState>();

/**
 * Validates a node reference (blank node) to be owned by the node, e.g. `{ "@id": "_:person-1" }`, and returns it.
 *
 * The object passed in is owned instead of copied, so "@id" could be modified in-place later.
 *
 * - must not have any other properties and must not reference the node itself
 * - must be extensible with a configurable "@id" data property, e.g. not frozen or sealed
 * - must not be owned by another node, could be shared within the same node, or owned after the other node is deleted
 *
 * Validation does not take ownership, call `ownNodeReference()` after all elements are validated, so writes are atomic.
 *
 * @param createError Creates the error to throw when the value is not a node reference.
 */
function assertOwnableNodeReference(
  owner: NodeReferenceOwner,
  key: string,
  value: object,
  createError: () => Error
): NodeReference {
  const state = STATES.get(value);

  if (state?.owner === owner) {
    // Owned by this node, "@id" was validated on every write.
    return value as NodeReference;
  } else if (state?.owner && !state.owner.isDeleted()) {
    throw new TypeError(`Node reference in "${key}" is owned by another node, use a new node reference instead`);
  }

  const result = safeParse(nodeReferenceSchema, value);

  if (!result.success) {
    throw createError();
  } else if (result.output['@id'] === owner.atId) {
    // "@id" is permanent, referencing the node itself is never temporal, fail fast.
    throw new Error(`"${key}" property must not reference "@id" of this node`);
  }

  if (!state) {
    const descriptor = Object.getOwnPropertyDescriptor(value, '@id');

    if (
      !Object.isExtensible(value) ||
      !descriptor?.configurable ||
      !('value' in descriptor) ||
      descriptor.value !== result.output['@id']
    ) {
      throw new TypeError(`Node reference in "${key}" must be extensible and "@id" must be configurable`);
    }
  }

  return value as NodeReference;
}

/** Creates the state of a node reference, which is not owned yet, without side effects. */
function createState(key: string, atId: NodeIdentifier): NodeReferenceState {
  const state: NodeReferenceState = {
    checkpoint: () => {
      state.checkpointed = state.current;
      state.checkpointedOwner = state.owner;
    },
    checkpointed: atId,
    checkpointedOwner: undefined,
    current: atId,
    key,
    owner: undefined,
    restore: () => {
      state.current = state.checkpointed;
      state.owner = state.checkpointedOwner;
    }
  };

  return state;
}

/** Replaces "@id" with an accessor backed by the state and seals the object. */
function installAccessor(value: NodeReference, state: NodeReferenceState): void {
  Object.defineProperty(value, '@id', {
    configurable: false,
    enumerable: true,
    get: () => state.current,
    set: (atId: unknown) => {
      const { key, owner } = state;

      if (!owner) {
        // Ownership is released by rollback, behaves as a plain property, validated when owned again.
        state.checkpointed = state.current = atId;

        return;
      }

      owner.onWrite(state);

      if (!is(nodeIdentifierSchema, atId)) {
        throw new TypeError(`"@id" of node reference in "${key}" must be a node identifier`);
      } else if (atId === owner.atId) {
        // "@id" is permanent, referencing the node itself is never temporal, fail fast.
        throw new Error(`"${key}" property must not reference "@id" of this node`);
      }

      state.current = atId;
    }
  });

  Object.preventExtensions(value);
}

/**
 * Takes ownership of a node reference validated by `assertOwnableNodeReference()`, no-op if already owned by the node.
 *
 * "@id" becomes an accessor and the object is sealed, writes to "@id" are validated immediately:
 *
 * - must be written inside `edit()`, checked by `owner.onWrite()`
 * - must be a node identifier and must not be "@id" of the owner
 *
 * Ownership taken and modifications are saved or discarded with the owner, i.e. rolled back when `edit()` fails.
 * After ownership is released by rollback, "@id" behaves as a plain property and the object could be owned again.
 * Node references owned by a deleted node could be owned by another node, writes to "@id" throw until then.
 */
function ownNodeReference(owner: NodeReferenceOwner, key: string, value: NodeReference): void {
  const existingState = STATES.get(value);

  if (existingState?.owner === owner) {
    return;
  }

  const state = existingState ?? createState(key, value['@id']);

  // Throws if not writable, nothing is changed yet.
  owner.onWrite(state);

  if (!existingState) {
    installAccessor(value, state);
    STATES.set(value, state);
  }

  // Checkpointed "@id" and owner are kept, taking ownership is rolled back with the new owner.
  state.key = key;
  state.owner = owner;
}

/** Returns "@id" of an owned node reference, read from its state instead of the object. */
function getNodeReferenceAtId(value: NodeReference): NodeIdentifier {
  return (STATES.get(value)?.current as NodeIdentifier | undefined) ?? value['@id'];
}

export {
  assertOwnableNodeReference,
  getNodeReferenceAtId,
  ownNodeReference,
  type NodeReferenceOwner,
  type OwnedNodeReference
};
