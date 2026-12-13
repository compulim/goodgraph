import { createUndoableArray, Symbol as UndoableSymbol, type UndoableArray } from '@compulim/undoability';
import { is } from 'valibot';
import { forEachArrayElement, toIndex } from './forEachArrayElement.ts';
import { nodeIdentifierSchema, type NodeIdentifier } from './schema/NodeIdentifier.ts';
import { type NodeReference } from './schema/NodeReference.ts';
import { toCustomPropertyElement, toFrozenNodeReference } from './toCustomPropertyElement.ts';

type CustomPropertyValue = boolean | number | string | NodeReference;

type CustomPropertyArray = {
  /** Internal undoable array, writes are not validated, node references could be unfrozen until `freeze()`. */
  readonly array: UndoableArray<CustomPropertyValue>;
  /** Saves all changes made to the array, node references thawed before become outdated. */
  readonly checkpoint: () => void;
  /** Removes holes and `undefined` from the array, writes go through the internal undoable array. */
  readonly compact: () => void;
  /** Exposed to userland, element types are validated immediately and atomically, holes and `undefined` are allowed. */
  readonly exposed: CustomPropertyValue[];
  /**
   * Validates node references again and replaces unfrozen ones by frozen copies, writes go through the internal undoable
   * array. Throws if any node reference became invalid after written.
   */
  readonly freeze: () => void;
  /** Discards all changes made to the array, node references thawed before become outdated. */
  readonly restore: () => void;
};

type CustomPropertyArrayState = {
  readonly array: UndoableArray<CustomPropertyValue>;
  /** "@id" of the node owning the custom property. */
  readonly atId: NodeIdentifier;
  /** Increased on checkpoint or restore, node references thawed in previous generations are outdated. */
  generation: number;
  readonly isEditing: () => boolean;
  readonly key: string;
  /** Set when a write may have added holes or `undefined`, only flagged arrays are scanned by `compact()`. */
  mayHaveHoles: boolean;
  /** Set when a write may have added unfrozen node references, only flagged arrays are scanned by `freeze()`. */
  mayHaveUnfrozen: boolean;
  readonly onWrite: () => void;
  /** Maps frozen node references to their thawed counterparts, lazily created, cleared on checkpoint or restore. */
  thawed: Map<NodeReference, NodeReference> | undefined;
};

type Mutator = (this: unknown, ...args: unknown[]) => unknown;

/** Node references copied and frozen by `freeze()`, they could be shared by multiple arrays as they never change. */
const FROZEN = new WeakSet<object>();

/** Reads the state of the exposed array, only available when read directly from the exposed array (not inherited). */
const STATE = Symbol('state');

function isUnfrozenNodeReference(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !FROZEN.has(value);
}

function createElementError(key: string): TypeError {
  return new TypeError(`Element of "${key}" must be a boolean, number, string, or node reference`);
}

/**
 * Validates the element and returns the element to be written, node reference is written as-is and copied by
 * `freeze()` when `edit()` ends, until then, the node reference is live and could be shared.
 *
 * `undefined` is allowed and returned as-is, it may become a hole and should flag the array.
 */
function toElement(state: CustomPropertyArrayState, value: unknown): CustomPropertyValue | undefined {
  if (typeof value === 'undefined') {
    return undefined;
  }

  const { atId, key } = state;
  const element = toCustomPropertyElement(atId, key, value, () => createElementError(key));

  // Set even if the write is rejected later, `freeze()` will scan an extra array at most.
  isUnfrozenNodeReference(element) && (state.mayHaveUnfrozen = true);

  return element;
}

/**
 * Returns a writable counterpart of the frozen node reference, writing "@id" to it replaces the frozen node reference
 * in the array (copy-on-write), it becomes unfrozen and is copied and frozen again by `freeze()` when `edit()` ends.
 *
 * Writes are validated immediately, the thawed node reference only works until the next checkpoint or restore.
 */
function thaw(state: CustomPropertyArrayState, frozen: NodeReference): NodeReference {
  const thawedMap = (state.thawed ??= new Map());
  const existing = thawedMap.get(frozen);

  if (existing) {
    return existing;
  }

  const { array, atId, generation, key } = state;
  const createShapeError = () => new TypeError(`Node reference in "${key}" must only have "@id"`);

  const thawed: NodeReference = new Proxy<{ '@id': NodeIdentifier }>(
    { '@id': frozen['@id'] },
    {
      defineProperty() {
        throw createShapeError();
      },
      deleteProperty() {
        throw createShapeError();
      },
      preventExtensions() {
        throw createShapeError();
      },
      set(target, property, value) {
        if (state.generation !== generation) {
          throw new Error(`Node reference in "${key}" is outdated, read it from the node again`);
        }

        state.onWrite();

        if (property !== '@id') {
          throw createShapeError();
        } else if (!is(nodeIdentifierSchema, value)) {
          throw new TypeError(`"@id" of node reference in "${key}" must be a node identifier`);
        } else if (value === atId) {
          throw new Error(`"${key}" property must not reference "@id" of this node`);
        }

        target['@id'] = value;

        // Copy-on-write, the frozen node reference could be shared by other arrays, only this array is modified.
        forEachArrayElement(array, (element, index) => {
          element === frozen && (array[index] = thawed);
        });

        state.mayHaveUnfrozen = true;

        return true;
      },
      setPrototypeOf() {
        throw createShapeError();
      }
    }
  );

  thawedMap.set(frozen, thawed);

  return thawed;
}

/**
 * Creates a mutator which validates the arguments, which will become new elements, before running the native method.
 *
 * Arguments between `start` (inclusive) and `end` (exclusive, capped by number of arguments if `Infinity`) are new
 * elements, they are replaced by validated elements, e.g. node reference is copied. Missing arguments are treated as
 * `undefined`, e.g. `fill()` fills with `undefined`, which flags the array.
 *
 * The native method runs on the internal undoable array, transient states (e.g. holes during `splice()`) are not
 * observable, and the method never throws halfway through, so the call is atomic.
 */
function createMutator(native: Mutator, start: number, end: number): Mutator {
  const mutator = function (this: unknown, ...args: unknown[]): unknown {
    const state = (this as { readonly [STATE]?: CustomPropertyArrayState | undefined } | null | undefined)?.[STATE];

    if (!state) {
      // Not called on an exposed array, e.g. `Array.prototype.push.call(other, ...)`, behaves natively.
      return Reflect.apply(native, this, args);
    }

    const { array, onWrite } = state;
    let mayHaveHoles = false;

    onWrite();

    for (let index = start, { length } = args, stop = end === Infinity ? length : end; index < stop; index++) {
      const element = toElement(state, args[index]);

      // Arguments are copied by rest parameters, replacing them does not affect userland.
      typeof element === 'undefined' ? (mayHaveHoles = true) : (args[index] = element);
    }

    // Set only after all arguments are validated, the call is rejected atomically.
    mayHaveHoles && (state.mayHaveHoles = true);

    const result = Reflect.apply(native, array, args);

    // Methods returning the receiver (e.g. `reverse()`) return the exposed array, the internal array is never leaked.
    return result === array ? this : result;
  };

  Object.defineProperties(mutator, {
    length: { value: native.length },
    name: { value: native.name }
  });

  return mutator;
}

const { copyWithin, fill, pop, push, reverse, shift, sort, splice, unshift } = Array.prototype as unknown as Record<
  string,
  Mutator
>;

/** Methods which modify the array in-place, other methods (e.g. `map()`) return new plain arrays. */
const MUTATORS: ReadonlyMap<PropertyKey, Mutator> = new Map([
  ['copyWithin', createMutator(copyWithin!, 0, 0)],
  ['fill', createMutator(fill!, 0, 1)],
  ['pop', createMutator(pop!, 0, 0)],
  ['push', createMutator(push!, 0, Infinity)],
  ['reverse', createMutator(reverse!, 0, 0)],
  ['shift', createMutator(shift!, 0, 0)],
  // Sorting is done on a copy and written back after all comparisons, a throwing comparator leaves the array unchanged.
  ['sort', createMutator(sort!, 0, 0)],
  ['splice', createMutator(splice!, 2, Infinity)],
  ['unshift', createMutator(unshift!, 0, Infinity)]
]);

/**
 * Creates an array of a custom property, which is an undoable array wrapped by a proxy exposed to userland.
 *
 * Every write to the exposed array calls `onWrite()` first, which should throw if the array is not writable.
 *
 * Element types are validated immediately, invalid writes are rejected atomically:
 *
 * - elements must be `boolean`, `number` (except `NaN`), `string`, or node reference (blank node), e.g.
 *   `{ "@id": "_:person-1" }`, node reference must not reference the node itself
 * - node references are written as-is, they are live and could be shared until `edit()` ends, then `freeze()` validates
 *   them again and replaces them by frozen copies
 * - when read inside `edit()` (`isEditing()` returns `true`), frozen node references are thawed, writing "@id" to them
 *   is validated immediately and only affects this array (copy-on-write)
 * - mutating methods (e.g. `push()`, `splice()`) validate all new elements before modifying the array
 *
 * Holes and `undefined` are allowed temporarily, e.g. `delete array[0]`, `array[10] = 'x'`, or `array.length = 10`.
 * Writes which may add them flag the array, `compact()` removes them from flagged arrays and shifts the indices.
 *
 * Initial values must be validated and without holes or `undefined`, e.g. copied by `toCustomPropertyValues()`.
 */
function createCustomPropertyArray(
  atId: NodeIdentifier,
  key: string,
  values: readonly CustomPropertyValue[],
  onWrite: () => void,
  isEditing: () => boolean
): CustomPropertyArray {
  const array = createUndoableArray<CustomPropertyValue>(values);
  const state: CustomPropertyArrayState = {
    array,
    atId,
    generation: 0,
    isEditing,
    key,
    mayHaveHoles: false,
    mayHaveUnfrozen: values.some(isUnfrozenNodeReference),
    onWrite,
    thawed: undefined
  };

  // 2 layers of traps: this proxy validates, the undoable array saves changes, then they are applied to the array.
  const exposed: CustomPropertyValue[] = new Proxy(array, {
    defineProperty(target, property, descriptor) {
      onWrite();

      if (property === 'length') {
        // Invalid lengths are rejected by the array natively, e.g. RangeError on -1.
        'value' in descriptor && +descriptor.value > target.length && (state.mayHaveHoles = true);
      } else {
        const index = toIndex(property);

        if (index !== -1) {
          if ('get' in descriptor || 'set' in descriptor) {
            throw new TypeError(`Element of "${key}" must be a data property`);
          }

          const { length } = target;

          if ('value' in descriptor || index >= length) {
            // Defining a new element without value is the same as setting it to `undefined`.
            const element = toElement(state, descriptor.value);

            typeof element === 'undefined' && (state.mayHaveHoles = true);
            'value' in descriptor && (descriptor = { ...descriptor, value: element });
          }

          index > length && (state.mayHaveHoles = true);
        }
      }

      // Other properties are rejected by the undoable array.
      return Reflect.defineProperty(target, property, descriptor);
    },
    deleteProperty(target, property) {
      onWrite();

      const index = toIndex(property);

      index !== -1 && index < target.length && (state.mayHaveHoles = true);

      return Reflect.deleteProperty(target, property);
    },
    get(target, property, receiver) {
      if (property === STATE) {
        return receiver === exposed ? state : undefined;
      }

      const value = MUTATORS.get(property) ?? Reflect.get(target, property, receiver);

      // Frozen node references are only stored in elements, other properties (e.g. methods) are never frozen.
      return typeof value === 'object' && value !== null && FROZEN.has(value) && isEditing()
        ? thaw(state, value as NodeReference)
        : value;
    },
    preventExtensions() {
      throw new TypeError('Cannot prevent extensions on a property of a node');
    },
    set(target, property, value, receiver) {
      if (receiver !== exposed) {
        // Objects inheriting from the exposed array (e.g. Object.create(exposed)) do not modify the array.
        return Reflect.set(target, property, value, receiver);
      }

      onWrite();

      if (property === 'length') {
        // Invalid lengths are rejected by the array natively, e.g. RangeError on -1.
        +value > target.length && (state.mayHaveHoles = true);
      } else {
        const index = toIndex(property);

        if (index !== -1) {
          value = toElement(state, value);

          (typeof value === 'undefined' || index > target.length) && (state.mayHaveHoles = true);
        }
      }

      // Other properties are rejected by the undoable array.
      return Reflect.set(target, property, value);
    },
    setPrototypeOf() {
      throw new TypeError('Cannot set prototype on a property of a node');
    }
  });

  const compact = (): void => {
    if (!state.mayHaveHoles) {
      return;
    }

    state.mayHaveHoles = false;

    let nextIndex = 0;

    // Elements are moved forward in-place, never beyond the current index, writes are journaled by the undoable array.
    forEachArrayElement(array, (value, index) => {
      if (typeof value !== 'undefined') {
        index === nextIndex || (array[nextIndex] = value);
        nextIndex++;
      }
    });

    nextIndex === array.length || (array.length = nextIndex);
  };

  const freeze = (): void => {
    if (!state.mayHaveUnfrozen) {
      return;
    }

    state.mayHaveUnfrozen = false;

    forEachArrayElement(array, (value, index) => {
      if (isUnfrozenNodeReference(value)) {
        const frozen = toFrozenNodeReference(atId, key, value as object, () => createElementError(key));

        FROZEN.add(frozen);
        array[index] = frozen;
      }
    });
  };

  /** Node references thawed before are outdated, they are no longer in sync with the array. */
  const resetThawed = (): void => {
    state.generation++;
    state.thawed?.clear();
  };

  const checkpoint = (): void => {
    array[UndoableSymbol.checkpoint]();
    resetThawed();
  };

  const restore = (): void => {
    array[UndoableSymbol.restore]();
    // Arrays are compacted and frozen when checkpointed.
    state.mayHaveHoles = false;
    state.mayHaveUnfrozen = false;
    resetThawed();
  };

  return { array, checkpoint, compact, exposed, freeze, restore };
}

export { createCustomPropertyArray, type CustomPropertyArray, type CustomPropertyValue };
