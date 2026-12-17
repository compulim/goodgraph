import { SortedBin } from '@compulim/sorted-bin';
import { Symbol as UndoableSymbol, UndoableUnorderedMap } from '@compulim/undoability';
import { boolean, literal, object, optional, parse, type InferInput } from 'valibot';
import assertAtIdNotUsed from './assertion/immediate/assertAtIdNotUsed.ts';
import assertAtTypeNotEmpty from './assertion/postEdit/assertAtTypeNotEmpty.ts';
import assertNotSelfReferenced from './assertion/postEdit/assertNotSelfReferenced.ts';
import assertPartExists from './assertion/postEdit/assertPartExists.ts';
import { type Node } from './Node.ts';
import {
  addPart as nodeAddPart,
  commit as nodeCommit,
  deletePart as nodeDeletePart,
  forEachReference as nodeForEachReference,
  housekeep as nodeHousekeep,
  NodeImpl,
  isDeleted as nodeIsDeleted,
  markDeleted as nodeMarkDeleted,
  type LinkPropertyKey,
  type NodeOwner,
  type PartPropertyKey
} from './NodeImpl.ts';
import { EMPTY_ARRAY, EMPTY_SET } from './noOp.ts';
import { nodeIdentifierSchema, type NodeIdentifier } from './schema/NodeIdentifier.ts';
import allIdenitifers from './schema/private/allIdentifiers.ts';

type GraphTransaction = {
  /**
   * Deletes the node with either "@id" or "identifier" matching the passing argument, effective immediately.
   *
   * Parts referencing the node are removed from other nodes (auto-inverse). Any property access on the deleted node
   * instance will throw, unless the `edit()` failed.
   *
   * @returns `true` if the node is deleted, otherwise, `false` if not found.
   */
  deleteNode(identifier: NodeIdentifier): boolean;
  /**
   * Inserts a new node with the "@id", effective immediately, throws if "@id" is already used by another node.
   *
   * The node is empty, "@type" must be filled before `edit()` ends.
   */
  insertNode(atId: NodeIdentifier): Node;
};

type GraphController = {
  /**
   * Edits the graph. Inside the transactor, all nodes of the graph are writable, regardless where they are queried.
   *
   * - Invalid values are thrown immediately when written (fail-fast), nothing is written
   * - When the transactor returns, nodes are housekept (e.g. sparse arrays compacted) and the whole graph is asserted
   * - If the transactor throws or assertions fail, the whole graph is restored to the last known good state
   * - Node instances could be carried across `edit()`, nodes are locked outside of `edit()`
   *
   * @returns "@id" and "identifier" of nodes affected by the edit, including removed ones.
   */
  edit(transactor: (transaction: GraphTransaction) => void): ReadonlySet<NodeIdentifier>;
  /** Same as `Graph.getSortedPartIdentifiers()`, overrides of subclasses are not called. */
  getSortedPartIdentifiers(
    identifier: NodeIdentifier,
    init?: GetSortedPartsInit | undefined
  ): readonly (readonly NodeIdentifier[])[];
  /** Same as `Graph.queryByIdentifier()`, overrides of subclasses are not called. */
  queryByIdentifier(identifier: NodeIdentifier): Node | undefined;
};

type GraphUnderlyingSource = {
  start(controller: GraphController): void;
};

/** Element of the sorted list of children, immutable, it is replaced when "temporal" of the child is changed. */
type SortedPart = {
  readonly '@id': NodeIdentifier;
  /** Tie-breaker of children with same "temporal", so the order is restored exactly on rollback. */
  readonly sequence: number;
  /** "temporal" of the child as number, `0` if absent or invalid. */
  readonly temporalNumber: number;
};

/**
 * Children of a node ("hasPart"), sorted by their "temporal" property.
 *
 * Both ascending and descending lists are kept, so both orders are live views and CPU cheap, at the cost of 2x memory.
 */
type SortedParts = {
  readonly ascending: SortedBin<SortedPart, NodeIdentifier>;
  readonly descending: SortedBin<SortedPart, NodeIdentifier>;
  /** Maps "@id" of the child to the element in the sorted list, so it can be deleted. */
  readonly parts: Map<NodeIdentifier, SortedPart>;
};

/** Change made to the sorted list of children, reverted in reverse order on rollback. */
type SortedPartsJournalEntry = {
  readonly added: boolean;
  readonly part: SortedPart;
  readonly sortedParts: SortedParts;
};

type GraphEntry = {
  readonly node: NodeImpl;
  /**
   * Children ("hasPart") sorted by their "temporal" property, lazily created.
   *
   * It is updated immediately when "hasPart" of the node, or "temporal" of its children is changed.
   */
  sortedParts?: SortedParts | undefined;
};

/** A part referenced before the referenced node exists, the referenced node could be inserted later in the same transaction. */
type PendingLink = {
  readonly key: PartPropertyKey;
  readonly ownerAtId: NodeIdentifier;
};

type TransactionState = {
  readonly affectedNodeIdentifiers: Set<NodeIdentifier>;
  /**
   * Auto-inverse of these parts are linked when the referenced node is inserted, keyed by "@id" of the referenced node.
   * Parts still referencing a non-existent node when the transaction ends fail the transaction.
   *
   * Links of the same referenced node are keyed by JSON of `[key, ownerAtId]`, so a part referenced multiple times is linked once.
   */
  readonly allPendingLinks: Map<NodeIdentifier, Map<string, PendingLink>>;
  /** "@id" of nodes deleted during this transaction, they could be inserted again in the same transaction. */
  readonly deletedAtIds: Set<NodeIdentifier>;
  /**
   * Identifiers ("@id" or "identifier") touched during this transaction, mapped to "@id" of nodes currently holding them.
   *
   * Holders are ordered by time of claim, a node holds its "@id" if the holder is the identifier itself.
   * The alias map is not modified until the transaction ends, conflicts (multiple holders) are thrown when it ends.
   */
  readonly dirtyIdentifiers: Map<NodeIdentifier, Set<NodeIdentifier>>;
  /**
   * Nodes modified during this transaction, including nodes modified by auto-inverse and deleted nodes.
   *
   * They are housekept and asserted when the transactor returns, then checkpointed on success or restored on failure.
   */
  readonly dirtyNodes: Set<NodeImpl>;
  /**
   * Set when the transactor returns, the graph is considered outside of `edit()` while it is being finalized.
   *
   * Userland code could still run while finalizing, e.g. `toJSON()` and getters called when cloning JSON literals, writes
   * from them throw and fail the transaction.
   */
  ended: boolean;
  /** Changes made to sorted lists of children during this transaction, reverted in reverse order on rollback. */
  readonly sortedPartsJournal: SortedPartsJournalEntry[];
};

const PART_KEYS = Object.freeze(['hasPart', 'isPartOf'] as const);

const INVERSE_PART_KEYS = Object.freeze({ [PART_KEYS[0]]: PART_KEYS[1], [PART_KEYS[1]]: PART_KEYS[0] } as const);

type GraphChangeEventInit = {
  readonly affectedNodeIdentifiers: ReadonlySet<NodeIdentifier>;
};

class GraphChangeEvent extends Event {
  constructor(_type: 'change', eventInitDict: GraphChangeEventInit) {
    super('change');

    this.#affectedNodeIdentifiers = eventInitDict.affectedNodeIdentifiers;
  }

  #affectedNodeIdentifiers: ReadonlySet<NodeIdentifier>;

  get affectedNodeIdentifiers(): ReadonlySet<NodeIdentifier> {
    return this.#affectedNodeIdentifiers;
  }
}

class Graph extends EventTarget {
  constructor(graphSource: GraphUnderlyingSource) {
    super();

    // Nodes call the owner on every write and on changes to "hasPart", "identifier", and "isPartOf".
    this.#nodeOwner = {
      beforeWrite: node => {
        this.#assertEditing().dirtyNodes.add(node);
      },
      onAdd: (node, key, value) => this.#onLinkChange(node, key, value, true),
      onDelete: (node, key, value) => this.#onLinkChange(node, key, value, false),
      onTemporalChange: node => this.#onTemporalChange(node)
    };

    graphSource.start({
      edit: transactor => this.#edit(transactor),
      // Private helpers are used, `start()` is called before subclasses are initialized and their overrides could fail.
      getSortedPartIdentifiers: (identifier, init) => this.#getSortedPartIdentifiers(identifier, init),
      queryByIdentifier: identifier => this.#queryByIdentifier(identifier)
    });
  }

  /** Maps "identifier" (alias) to "@id". */
  #identifierAliasMap = new UndoableUnorderedMap<NodeIdentifier, NodeIdentifier>();
  /**
   * Maps "@id" of a node to the number of nodes referencing it via node reference (blank node) of custom properties.
   *
   * Deleting a node which is still referenced fails the transaction, it is cheap to check without scanning other nodes.
   */
  #incomingReferenceCounts = new UndoableUnorderedMap<NodeIdentifier, number>();
  /** Next tie-breaker of sorted lists of children, increasing only, it is not restored on rollback. */
  #nextSortedPartSequence = 0;
  #nodeOwner: NodeOwner;
  /**
   * Maps "@id" of a node to "@id" of nodes it references via node reference (blank node) of custom properties.
   *
   * Values are never modified in-place, they are replaced, so they are restored with the map on rollback.
   */
  #outgoingReferences = new UndoableUnorderedMap<NodeIdentifier, ReadonlySet<NodeIdentifier>>();
  /** Maps "@id" to graph entry. */
  #store = new UndoableUnorderedMap<NodeIdentifier, GraphEntry>();
  /** State of the current `edit()`, `undefined` if not editing. */
  #transaction: TransactionState | undefined;

  #assertEditing(): TransactionState {
    const transaction = this.#transaction;

    if (!transaction || transaction.ended) {
      throw new Error('Node can only be modified inside edit()');
    }

    return transaction;
  }

  #edit(transactor: (transaction: GraphTransaction) => void): ReadonlySet<NodeIdentifier> {
    if (this.#transaction) {
      throw new Error('edit() cannot be called inside another edit()');
    }

    const state: TransactionState = {
      affectedNodeIdentifiers: new Set(),
      allPendingLinks: new Map(),
      deletedAtIds: new Set(),
      dirtyIdentifiers: new Map(),
      dirtyNodes: new Set(),
      ended: false,
      sortedPartsJournal: []
    };

    // The transaction object could be leaked out of the transactor, it must not work after the transactor returned.
    const assertActive = (): void => {
      if (this.#transaction !== state || state.ended) {
        throw new Error('Transaction has already ended');
      }
    };

    this.#transaction = state;

    // Errors thrown by setters, insertNode() and deleteNode() do not revert changes, userland could catch and fix them.
    // When the transactor returns, the whole graph is asserted, it must be consistent after a successful edit().
    // If anything throws, the whole graph is restored, userland cannot stop it, they need to rerun the whole edit().
    try {
      transactor({
        deleteNode: identifier => {
          assertActive();

          return this.#deleteNode(state, identifier);
        },
        insertNode: atId => {
          assertActive();

          return this.#insertNode(state, atId);
        }
      });

      state.ended = true;
      this.#finalizeTransaction(state);
    } catch (error) {
      for (const node of state.dirtyNodes) {
        nodeCommit(node, UndoableSymbol.restore);
      }

      const { sortedPartsJournal } = state;

      for (let index = sortedPartsJournal.length - 1; index >= 0; index--) {
        const { added, part, sortedParts } = sortedPartsJournal[index] as SortedPartsJournalEntry;

        added ? deleteSortedPart(sortedParts, part) : addSortedPart(sortedParts, part);
      }

      this.#identifierAliasMap[UndoableSymbol.restore]();
      this.#incomingReferenceCounts[UndoableSymbol.restore]();
      this.#outgoingReferences[UndoableSymbol.restore]();
      this.#store[UndoableSymbol.restore]();

      throw error;
    } finally {
      this.#transaction = undefined;
    }

    // Transactor returned and assertions passed, checkpoint all affected nodes and data structure.
    for (const node of state.dirtyNodes) {
      nodeCommit(node, UndoableSymbol.checkpoint);
    }

    this.#identifierAliasMap[UndoableSymbol.checkpoint]();
    this.#incomingReferenceCounts[UndoableSymbol.checkpoint]();
    this.#outgoingReferences[UndoableSymbol.checkpoint]();
    this.#store[UndoableSymbol.checkpoint]();

    const { affectedNodeIdentifiers } = state;

    this.dispatchEvent(new GraphChangeEvent('change', { affectedNodeIdentifiers }));

    return Object.freeze(affectedNodeIdentifiers);
  }

  #deleteNode(state: TransactionState, identifier: NodeIdentifier): boolean {
    identifier = parse(nodeIdentifierSchema, identifier);

    const entry = this.#queryEntryByIdentifier(identifier);

    if (!entry) {
      return false;
    }

    const { node } = entry;
    const atId = node['@id'];

    this.#markAffected(state, node);

    if (node.identifier) {
      for (const alias of node.identifier) {
        this.#touchIdentifier(state, alias).delete(atId);
      }
    }

    this.#touchIdentifier(state, atId).delete(atId);

    // Auto-inverse: parents no longer have this node as a child, and children no longer have this node as a parent.
    // The deleted node itself is not modified, it is restored as-is on rollback.
    for (const partKey of PART_KEYS) {
      const partIds = node[partKey];

      if (partIds) {
        for (const partId of partIds) {
          this.#unlinkPart(state, atId, partKey, partId);
        }
      }
    }

    this.#store.delete(atId);

    // Deletion is restored on rollback.
    state.deletedAtIds.add(atId);
    state.dirtyNodes.add(node);
    nodeMarkDeleted(node);

    return true;
  }

  #insertNode(state: TransactionState, atId: NodeIdentifier): Node {
    atId = parse(nodeIdentifierSchema, atId);

    // "@id" is permanent, using a "@id" of another node is never temporal, fail fast.
    assertAtIdNotUsed(atId, this.#store);

    const node = new NodeImpl(atId, this.#nodeOwner);

    // Claims after existing holders, if any, it conflicts with them.
    this.#touchIdentifier(state, atId).add(atId);

    // New node is restored as deleted on rollback.
    state.dirtyNodes.add(node);
    this.#store.set(atId, { node });
    this.#resolvePendingLinks(state, atId);

    return node;
  }

  /** Called by node when an identifier is added to or removed from its "hasPart", "identifier", or "isPartOf". */
  #onLinkChange(node: NodeImpl, key: LinkPropertyKey, value: NodeIdentifier, added: boolean): void {
    const state = this.#assertEditing();
    const atId = node['@id'];

    if (key === 'identifier') {
      state.affectedNodeIdentifiers.add(value);
      const holderAtIds = this.#touchIdentifier(state, value);

      added ? holderAtIds.add(atId) : holderAtIds.delete(atId);
    } else {
      // Auto-inverse: if this node added/removed a child, the child should add/remove this node as a parent, and vice versa.
      added ? this.#linkPart(state, atId, key, value) : this.#unlinkPart(state, atId, key, value);

      // Same as #linkPart()/#unlinkPart(): links are updated first, then the sorted list.
      key === 'hasPart' && this.#updateSortedPart(state, this.#store.get(atId), value, added);
    }
  }

  /** Called by node when its "temporal" is changed, moves the node in sorted lists of children of all of its parents. */
  #onTemporalChange(node: NodeImpl): void {
    const state = this.#assertEditing();
    const atId = node['@id'];
    const temporalNumber = toTemporalNumber(node.temporal);

    // Parents not inserted yet are skipped, the node is added to their sorted list when they are inserted.
    for (const parentAtId of node.isPartOf ?? EMPTY_SET) {
      const entry = this.#store.get(parentAtId);

      if (entry && entry.sortedParts?.parts.get(atId)?.temporalNumber !== temporalNumber) {
        this.#updateSortedPart(state, entry, atId, false);
        this.#updateSortedPart(state, entry, atId, true);
      }
    }
  }

  /** "@id" of the child was added to or removed from "hasPart" of the parent, updates the sorted list of the parent. */
  #updateSortedPart(
    state: TransactionState,
    entry: GraphEntry | undefined,
    partId: NodeIdentifier,
    added: boolean
  ): void {
    if (!entry) {
      throw new Error(`Sorted parts are inconsistent: parent of "${partId}" does not exist`);
    }

    const sortedParts = (entry.sortedParts ??= createSortedParts());
    let part = sortedParts.parts.get(partId);

    if (added) {
      if (part) {
        throw new Error(`Sorted parts are inconsistent: "${partId}" is already a part of "${entry.node['@id']}"`);
      }

      // Child could be inserted later in the same transaction, it has no "temporal" when inserted.
      part = Object.freeze({
        '@id': partId,
        sequence: this.#nextSortedPartSequence++,
        temporalNumber: toTemporalNumber(this.#store.get(partId)?.node.temporal)
      });

      addSortedPart(sortedParts, part);
    } else if (!part || !deleteSortedPart(sortedParts, part)) {
      throw new Error(`Sorted parts are inconsistent: "${partId}" is not a part of "${entry.node['@id']}"`);
    }

    state.sortedPartsJournal.push({ added, part, sortedParts });
  }

  /** When the transactor returns: housekeeps and asserts modified nodes, and asserts all parts and references exist. */
  #finalizeTransaction(state: TransactionState): void {
    const aliasMap = this.#identifierAliasMap;
    const nodes = this.#store;

    for (const node of state.dirtyNodes) {
      if (!nodeIsDeleted(node)) {
        nodeHousekeep(node);
        this.#markAffected(state, node);
      }
    }

    for (const node of state.dirtyNodes) {
      nodeIsDeleted(node) || this.#assertNodeIntegrity(node);
    }

    // Both "@id" and "identifier" (aliases) must be unique across the whole graph.
    for (const [identifier, holderAtIds] of state.dirtyIdentifiers) {
      const holderAtId = getSingleHolder(holderAtIds, identifier);

      // Delete from `aliasMap` is because "holderAtIds === identifier" means "this identifier is not an alias but @id, we don't keep @id in `aliasMap`".
      holderAtId && holderAtId !== identifier ? aliasMap.set(identifier, holderAtId) : aliasMap.delete(identifier);
    }

    // References to existing nodes are always linked, only pending links could reference non-existent nodes.
    // Skip parts no longer referenced, e.g. removed by userland, or the owner node is deleted.
    for (const [partId, pendingLinks] of state.allPendingLinks) {
      for (const { key, ownerAtId } of pendingLinks.values()) {
        nodes.get(ownerAtId)?.node[key]?.has(partId) && assertPartExists(ownerAtId, key, partId, nodes, aliasMap);
      }
    }

    this.#updateReferences(state);
  }

  /**
   * Updates the reference index with node references (blank node) of modified nodes, then asserts referenced nodes exist.
   *
   * Only modified nodes are scanned. Unmodified nodes could only reference a missing node if it is deleted, which is
   * checked via the reference count of deleted nodes, without scanning their referrers.
   */
  #updateReferences(state: TransactionState): void {
    const aliasMap = this.#identifierAliasMap;
    const nodes = this.#store;

    // Deleted nodes no longer reference other nodes. A node could be deleted and inserted again with the same "@id",
    // references of the deleted node are removed first, then references of the inserted node are added.
    for (const atId of state.deletedAtIds) {
      this.#setOutgoingReferences(atId, EMPTY_SET);
    }

    for (const node of state.dirtyNodes) {
      if (!nodeIsDeleted(node)) {
        const ownerAtId = node['@id'];
        let referencedAtIds: Set<NodeIdentifier> | undefined;

        nodeForEachReference(node, (key, referencedAtId) => {
          assertPartExists(ownerAtId, key, referencedAtId, nodes, aliasMap);

          (referencedAtIds ??= new Set()).add(referencedAtId);
        });

        this.#setOutgoingReferences(ownerAtId, referencedAtIds ?? EMPTY_SET);
      }
    }

    // Unlike auto-inverse of parts, references to deleted nodes are not removed, userland must remove them manually.
    for (const atId of state.deletedAtIds) {
      if (!nodes.has(atId) && this.#incomingReferenceCounts.has(atId)) {
        this.#throwReferencedNodeNotExist(atId);
      }
    }
  }

  /** Replaces "@id" of nodes referenced by the node, and updates reference counts of referenced nodes. */
  #setOutgoingReferences(ownerAtId: NodeIdentifier, referencedAtIds: ReadonlySet<NodeIdentifier>): void {
    const counts = this.#incomingReferenceCounts;
    const outgoingReferences = this.#outgoingReferences;
    const previousAtIds = outgoingReferences.get(ownerAtId) ?? EMPTY_SET;

    if (!previousAtIds.size && !referencedAtIds.size) {
      return;
    }

    for (const atId of previousAtIds) {
      if (!referencedAtIds.has(atId)) {
        const count = counts.get(atId)! - 1;

        count ? counts.set(atId, count) : counts.delete(atId);
      }
    }

    for (const atId of referencedAtIds) {
      previousAtIds.has(atId) || counts.set(atId, (counts.get(atId) ?? 0) + 1);
    }

    referencedAtIds.size ? outgoingReferences.set(ownerAtId, referencedAtIds) : outgoingReferences.delete(ownerAtId);
  }

  /** Throws with the node referencing the non-existent node, scans the reference index, only called on failure. */
  #throwReferencedNodeNotExist(atId: NodeIdentifier): never {
    for (const [ownerAtId, referencedAtIds] of this.#outgoingReferences) {
      if (referencedAtIds.has(atId)) {
        const owner = this.#store.get(ownerAtId)?.node;

        owner &&
          nodeForEachReference(owner, (key, referencedAtId) => {
            referencedAtId === atId && assertPartExists(ownerAtId, key, atId, this.#store, this.#identifierAliasMap);
          });
      }
    }

    throw new Error(`Node "${atId}" does not exist but is still referenced`);
  }

  /**
   * Post-edit: throws if the node is invalid. Conflicts with other nodes are asserted separately.
   *
   * Immediate (fail-fast) assertions are not re-run, every write is validated when written. Custom properties are not
   * asserted.
   */
  #assertNodeIntegrity(node: NodeImpl): void {
    assertAtTypeNotEmpty(node);
    assertNotSelfReferenced(node);
  }

  /** Returns current holders of the identifier, seeded with the node holding it when first touched in this transaction. */
  #touchIdentifier(state: TransactionState, identifier: NodeIdentifier): Set<NodeIdentifier> {
    let holderAtIds = state.dirtyIdentifiers.get(identifier);

    if (!holderAtIds) {
      // Untouched identifiers are consistent, they are held by at most one node, either as "@id" or alias.
      const holderAtId = this.#store.has(identifier) ? identifier : this.#identifierAliasMap.get(identifier);

      holderAtIds = new Set(holderAtId ? [holderAtId] : []);
      state.dirtyIdentifiers.set(identifier, holderAtIds);
    }

    return holderAtIds;
  }

  /** "@id" was added to the part set of the owner node, add owner "@id" to the inverse part set of the referenced node. */
  #linkPart(state: TransactionState, ownerAtId: NodeIdentifier, key: PartPropertyKey, partId: NodeIdentifier): void {
    const partEntry = this.#store.get(partId);

    if (!partEntry) {
      // Node could be inserted later in the same transaction, link it when inserted, otherwise, it fails when the transaction ends.
      const pendingLinks = state.allPendingLinks.get(partId) ?? new Map<string, PendingLink>();
      const pendingLinkKey = JSON.stringify([key, ownerAtId]);

      pendingLinks.size || state.allPendingLinks.set(partId, pendingLinks);
      pendingLinks.has(pendingLinkKey) || pendingLinks.set(pendingLinkKey, { key, ownerAtId });
    } else if (nodeAddPart(partEntry.node, INVERSE_PART_KEYS[key], ownerAtId)) {
      state.dirtyNodes.add(partEntry.node);
      key === 'isPartOf' && this.#updateSortedPart(state, partEntry, ownerAtId, true);
    }
  }

  /** The node is inserted, links parts referencing it before it was inserted, unless the part was removed afterward. */
  #resolvePendingLinks(state: TransactionState, atId: NodeIdentifier): void {
    const pendingLinks = state.allPendingLinks.get(atId);

    if (pendingLinks) {
      state.allPendingLinks.delete(atId);

      for (const { key, ownerAtId } of pendingLinks.values()) {
        this.#store.get(ownerAtId)?.node[key]?.has(atId) && this.#linkPart(state, ownerAtId, key, atId);
      }
    }
  }

  /** "@id" was removed from the part set of the owner node, remove owner "@id" from the inverse part set of the referenced node. */
  #unlinkPart(state: TransactionState, ownerAtId: NodeIdentifier, key: PartPropertyKey, partId: NodeIdentifier): void {
    const partEntry = this.#store.get(partId);

    if (partEntry && nodeDeletePart(partEntry.node, INVERSE_PART_KEYS[key], ownerAtId)) {
      state.dirtyNodes.add(partEntry.node);
      key === 'isPartOf' && this.#updateSortedPart(state, partEntry, ownerAtId, false);
    }
  }

  /** Marks "@id" and "identifier" of the node as affected. */
  #markAffected(state: TransactionState, node: NodeImpl): void {
    const { affectedNodeIdentifiers } = state;

    for (const identifier of allIdenitifers(node)) {
      affectedNodeIdentifiers.add(identifier);
    }
  }

  #queryEntryByIdentifier(identifier: NodeIdentifier): GraphEntry | undefined {
    // Touched inside edit(): holders are exact, including "@id", throw if ambiguous.
    const holderAtIds = this.#transaction?.dirtyIdentifiers.get(identifier);

    if (holderAtIds) {
      const holderAtId = getSingleHolder(holderAtIds, identifier);

      return holderAtId && this.#store.get(holderAtId);
    }

    const atId = this.#store.has(identifier) ? identifier : this.#identifierAliasMap.get(identifier);

    return atId && this.#store.get(atId);
  }

  /**
   * Query the node with either "@id" or "identifier" (alias) matching the passing argument.
   *
   * Inside `edit()`, changes made so far are visible (dirty read), and the node is writable. Throws if the identifier is
   * held by multiple nodes, either as "identifier" or as "@id" of one node and "identifier" of another.
   *
   * @param identifier
   * @returns The node with either "@id" or "identifier" matching the passing argument, otherwise, `undefined` if not found.
   */
  queryByIdentifier(identifier: NodeIdentifier): Node | undefined {
    return this.#queryByIdentifier(identifier);
  }

  #queryByIdentifier(identifier: NodeIdentifier): Node | undefined {
    identifier = parse(nodeIdentifierSchema, identifier);

    return this.#queryEntryByIdentifier(identifier)?.node;
  }

  /**
   * Gets "@id" of children ("hasPart") of the node, sorted by their "temporal" property, as a sorted bin (2D array).
   *
   * - "temporal" is compared as timestamp, absent or invalid "temporal" is assumed `0`
   * - Children with same "temporal" are ordered by the time they became a child or their "temporal" was last changed to
   *   a different timestamp, changing "temporal" to the same timestamp (e.g. absent to `0`) does not change the order
   * - Inside `edit()`, changes made so far are visible (dirty read)
   *
   * The result is a live, read-only view, it reflects subsequent changes, use `getKey()` of `@compulim/sorted-bin` to
   * check if it is changed.
   *
   * @param identifier "@id" or "identifier" of the parent node
   * @param init `by` must be `"temporal"`, `ascending` defaults to `true`
   * @returns "@id" of children in sorted order, use `flat()` to get a 1D array. Empty and not live if the node is not found.
   */
  getSortedPartIdentifiers(
    identifier: NodeIdentifier,
    init?: GetSortedPartsInit | undefined
  ): readonly (readonly NodeIdentifier[])[] {
    return this.#getSortedPartIdentifiers(identifier, init);
  }

  #getSortedPartIdentifiers(
    identifier: NodeIdentifier,
    init?: GetSortedPartsInit | undefined
  ): readonly (readonly NodeIdentifier[])[] {
    identifier = parse(nodeIdentifierSchema, identifier);

    const { ascending } = parse(getSortedPartsInitSchema, init ?? DEFAULT_GET_SORTED_PARTS_INIT);
    const entry = this.#queryEntryByIdentifier(identifier);

    if (!entry) {
      return EMPTY_ARRAY;
    }

    // Creates the sorted lists for a parent without children, so the result is live when children are added later.
    const sortedParts = (entry.sortedParts ??= createSortedParts());

    return (ascending ? sortedParts.ascending : sortedParts.descending).values();
  }
}

/** Returns the only holder of the identifier, throws if held by multiple nodes. */
function getSingleHolder(
  holderAtIds: ReadonlySet<NodeIdentifier>,
  identifier: NodeIdentifier
): NodeIdentifier | undefined {
  if (holderAtIds.size > 1) {
    // A node cannot hold its own "@id" as "identifier", if "@id" is a holder, all others are holding it as "identifier".
    if (holderAtIds.has(identifier)) {
      throw new Error(
        `"@id" of "${identifier}" is used by other nodes as "identifier": ${[...holderAtIds].filter(atId => atId !== identifier).join(', ')}`
      );
    }

    throw new Error(`"identifier" of "${identifier}" is used by multiple nodes: ${[...holderAtIds].join(', ')}`);
  }

  const [holderAtId] = holderAtIds;

  return holderAtId;
}

const getSortedPartsInitSchema = object({
  ascending: optional(boolean(), true),
  by: literal('temporal')
});

type GetSortedPartsInit = InferInput<typeof getSortedPartsInitSchema>;

const DEFAULT_GET_SORTED_PARTS_INIT: GetSortedPartsInit = Object.freeze({ by: 'temporal' });

function compareSortedPartAscending(x: SortedPart, y: SortedPart): number {
  return x.temporalNumber - y.temporalNumber || x.sequence - y.sequence;
}

/** Exact reverse of ascending order, including children with same "temporal". */
function compareSortedPartDescending(x: SortedPart, y: SortedPart): number {
  return compareSortedPartAscending(y, x);
}

function mapSortedPart(part: SortedPart): NodeIdentifier {
  return part['@id'];
}

function createSortedParts(): SortedParts {
  return {
    ascending: new SortedBin(compareSortedPartAscending, { mapper: mapSortedPart }),
    descending: new SortedBin(compareSortedPartDescending, { mapper: mapSortedPart }),
    parts: new Map()
  };
}

function addSortedPart({ ascending, descending, parts }: SortedParts, part: SortedPart): void {
  ascending.add(part);
  descending.add(part);
  parts.set(part['@id'], part);
}

/** Returns `true` if the part was found and deleted. */
function deleteSortedPart({ ascending, descending, parts }: SortedParts, part: SortedPart): boolean {
  return ascending.delete(part) && descending.delete(part) && parts.delete(part['@id']);
}

/** Converts "temporal" into number for sorting, absent or invalid "temporal" is `0`. */
function toTemporalNumber(temporal: string | undefined): number {
  const temporalNumber = temporal ? Date.parse(temporal) : 0;

  return Number.isNaN(temporalNumber) ? 0 : temporalNumber;
}

export { Graph, type GraphController, type GraphTransaction, type GraphUnderlyingSource };
