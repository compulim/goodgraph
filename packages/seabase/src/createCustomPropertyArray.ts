import { createUndoableArray, Symbol as UndoableSymbol, type UndoableArray } from '@compulim/undoability';
import { forEachArrayElement, toIndex } from './forEachArrayElement.ts';
import { OwnedNodeReference } from './OwnedNodeReference.ts';
import { type NodeIdentifier } from './schema/NodeIdentifier.ts';
import { type NodeReference } from './schema/NodeReference.ts';
import { toCustomPropertyElement, toOwnedNodeReference } from './toCustomPropertyElement.ts';

type CustomPropertyValue = boolean | number | string | NodeReference;

type CustomPropertyArray = {
  /** Internal undoable array, writes are not validated, node references could be unfrozen until `ownNodeReference()`. */
  readonly array: UndoableArray<CustomPropertyValue>;
  /** Saves all changes made to the array. */
  readonly checkpoint: () => void;
  /** Removes holes and `undefined` from the array, writes go through the internal undoable array. */
  readonly compact: () => void;
  /** Exposed to userland, element types are validated immediately and atomically, holes and `undefined` are allowed. */
  readonly exposed: CustomPropertyValue[];
  /**
   * Validates node references again and replaces unfrozen ones by frozen copies, writes go through the internal undoable
   * array. Throws if any node reference became invalid after written.
   */
  readonly ownNodeReference: () => void;
  /** Discards all changes made to the array. */
  readonly restore: () => void;
};

type CustomPropertyArrayState = {
  readonly array: UndoableArray<CustomPropertyValue>;
  /** "@id" of the node owning the custom property. */
  readonly atId: NodeIdentifier;
  readonly key: string;
  /** Set when a write may have added holes or `undefined`, only flagged arrays are scanned by `compact()`. */
  mayHaveHoles: boolean;
  /** Set when a write may have added node references not yet owned (copied), only flagged arrays are scanned by `ownNodeReference()`. */
  mayHaveUnownedNodeReference: boolean;
  readonly onWrite: () => void;
};

type Mutator = (this: unknown, ...args: unknown[]) => unknown;

/** Reads the state of the exposed array, only available when read directly from the exposed array (not inherited). */
const STATE = Symbol('state');

function isUnownedNodeReference(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !OwnedNodeReference.isOwned(value);
}

function createElementError(key: string): TypeError {
  return new TypeError(`Element of "${key}" must be a boolean, number, string, or node reference`);
}

/**
 * Validates the element and returns the element to be written, node reference is written as-is and copied by
 * `ownNodeReference()` when `edit()` ends, until then, the node reference is live and could be shared.
 *
 * `undefined` is allowed and returned as-is, it may become a hole and should flag the array.
 */
function toElement(state: CustomPropertyArrayState, value: unknown): CustomPropertyValue | undefined {
  if (typeof value === 'undefined') {
    return undefined;
  }

  const { atId, key } = state;
  const element = toCustomPropertyElement(atId, key, value, () => createElementError(key));

  // Set even if the write is rejected later, `ownNodeReference()` will scan an extra array at most.
  isUnownedNodeReference(element) && (state.mayHaveUnownedNodeReference = true);

  return element;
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
 * - node references are written as-is, they are live and could be shared until `edit()` ends, then `ownNodeReference()` validates
 *   them again and replaces them by frozen copies
 * - frozen node references cannot be modified, they should be replaced instead, e.g. `array[0] = { "@id": "_:x" }`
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
  onWrite: () => void
): CustomPropertyArray {
  const array = createUndoableArray<CustomPropertyValue>(values);
  const state: CustomPropertyArrayState = {
    array,
    atId,
    key,
    mayHaveHoles: false,
    mayHaveUnownedNodeReference: values.some(isUnownedNodeReference),
    onWrite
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

      return MUTATORS.get(property) ?? Reflect.get(target, property, receiver);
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

  const ownNodeReference = (): void => {
    if (!state.mayHaveUnownedNodeReference) {
      return;
    }

    state.mayHaveUnownedNodeReference = false;

    forEachArrayElement(array, (value, index) => {
      if (isUnownedNodeReference(value)) {
        array[index] = toOwnedNodeReference(atId, key, value as object, () => createElementError(key));
      }
    });
  };

  const checkpoint = (): void => {
    array[UndoableSymbol.checkpoint]();
  };

  const restore = (): void => {
    array[UndoableSymbol.restore]();
    // Arrays are compacted and frozen when checkpointed.
    state.mayHaveHoles = false;
    state.mayHaveUnownedNodeReference = false;
  };

  return { array, checkpoint, compact, exposed, ownNodeReference, restore };
}

export { createCustomPropertyArray, type CustomPropertyArray, type CustomPropertyValue };
