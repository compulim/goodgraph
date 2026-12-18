/** Original methods of `Map` or `Set`, they modify the internal slot of the store, bypassing the overrides. */
type NativeOperations<K, V> = {
  clear(store: object): void;
  delete(store: object, key: K): void;
  forEach(store: object, callback: (value: V, key: K) => void): void;
  get(store: object, key: K): V;
  has(store: object, key: K): boolean;
  set(store: object, key: K, value: V): void;
};

type Journal<K, V> = {
  /**
   * Keys which were inserted (not updated) since the last checkpoint or restore, in insertion order.
   *
   * Only available if iteration order is kept on restore.
   */
  readonly appended: Set<K> | undefined;
  /** Iteration order of the store is different from `order` and must be fixed before the next iteration. */
  needsReorder: boolean;
  readonly operations: NativeOperations<K, V>;
  /** Keys at the last checkpoint in iteration order, only available if iteration order is kept on restore. */
  readonly order: Set<K> | undefined;
  /** Values at the last checkpoint of keys which were changed since then, `ABSENT` marks a key which did not exist. */
  readonly original: Map<K, V | typeof ABSENT>;
  /** The `Map` or `Set`, entries are stored in its internal slot. */
  readonly store: object;
};

/** Marks a key which did not exist at the last checkpoint. */
const ABSENT = Symbol('ABSENT');

/** Creates a journal of the store, existing entries of the store become the checkpointed entries. */
function createJournal<K, V>(store: object, operations: NativeOperations<K, V>, ordered: boolean): Journal<K, V> {
  let order: Set<K> | undefined;

  if (ordered) {
    const keys = (order = new Set());

    operations.forEach(store, (_, key) => keys.add(key));
  }

  return {
    appended: ordered ? new Set() : undefined,
    needsReorder: false,
    operations,
    order,
    original: new Map(),
    store
  };
}

/** Saves the checkpointed value of the key, only on its first change since the last checkpoint or restore. */
function save<K, V>({ original }: Journal<K, V>, key: K, value: V | typeof ABSENT): void {
  original.has(key) || original.set(key, value);
}

/** Inserts or updates the key, an existing key keeps its position. */
function write<K, V>(journal: Journal<K, V>, key: K, value: V): void {
  const { appended, operations, store } = journal;

  if (operations.has(store, key)) {
    const current = operations.get(store, key);

    if (Object.is(current, value)) {
      return;
    }

    save(journal, key, current);
  } else {
    save(journal, key, ABSENT);
    appended?.add(key);
  }

  operations.set(store, key, value);
}

/** Returns `true` if the key existed and has been removed, otherwise, `false`. */
function remove<K, V>(journal: Journal<K, V>, key: K): boolean {
  const { appended, operations, store } = journal;

  if (!operations.has(store, key)) {
    return false;
  }

  save(journal, key, operations.get(store, key));
  operations.delete(store, key);
  appended?.delete(key);

  return true;
}

/** Removes all keys, O(n). */
function removeAll<K, V>(journal: Journal<K, V>): void {
  const { appended, operations, store } = journal;

  operations.forEach(store, (value, key) => save(journal, key, value));
  operations.clear(store);
  appended?.clear();
}

/** Saves all changes, O(changes). */
function checkpointJournal<K, V>({ appended, operations, order, original, store }: Journal<K, V>): void {
  if (!original.size) {
    return;
  }

  if (order && appended) {
    for (const key of original.keys()) {
      operations.has(store, key) || order.delete(key);
    }

    // Inserted keys are enumerated last, in insertion order.
    for (const key of appended) {
      order.delete(key);
      order.add(key);
    }

    appended.clear();
  }

  original.clear();
}

/**
 * Discards all changes, O(changes).
 *
 * Checkpointed keys which were removed are restored to the end. If iteration order is kept, it is fixed lazily on the
 * next iteration, which is O(n) by itself.
 */
function restoreJournal<K, V>(journal: Journal<K, V>): void {
  const { appended, operations, original, store } = journal;

  if (!original.size) {
    return;
  }

  for (const [key, value] of original) {
    if (value === ABSENT) {
      operations.delete(store, key);
    } else {
      // Removed or re-inserted checkpointed keys are out of order.
      appended && (appended.has(key) || !operations.has(store, key)) && (journal.needsReorder = true);
      operations.set(store, key, value);
    }
  }

  appended?.clear();
  original.clear();
}

/** Fixes the iteration order of the store if needed, must be called before iterating the store, O(n). */
function reorder<K, V>(journal: Journal<K, V>): void {
  if (!journal.needsReorder) {
    return;
  }

  const { appended, operations, order, store } = journal;

  journal.needsReorder = false;

  if (!appended || !order) {
    return;
  }

  const move = (key: K): void => {
    const value = operations.get(store, key);

    operations.delete(store, key);
    operations.set(store, key, value);
  };

  // Re-inserting every key in the expected order: checkpointed keys which still exist, then inserted keys.
  for (const key of order) {
    operations.has(store, key) && !appended.has(key) && move(key);
  }

  for (const key of appended) {
    move(key);
  }
}

export {
  checkpointJournal,
  createJournal,
  remove,
  removeAll,
  reorder,
  restoreJournal,
  write,
  type Journal,
  type NativeOperations
};
