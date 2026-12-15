import binarySearch from './binarySearch.ts';
import createReadonlyArrayView from './createReadonlyArrayView.ts';

/**
 * A live, read-only array of sorted values in a bin.
 *
 * Use `getKey()` to retrieve the object for checking version, a new object is returned after the content has changed.
 */
type Bin<T> = readonly T[];

type SortedBinInit = {
  /**
   * Maximum number of values in a bin, must be a positive integer. Defaults to 2,000.
   *
   * When a bin has more values than this number, it will be split into 2 bins of similar size.
   */
  readonly maxQuorum?: number | undefined;
};

type BinState<T, U> = {
  /** Values in sorted order. */
  readonly array: T[];
  key: object;
  /** Mapped values, in the same order as `array`. Same instance as `array` if there is no mapper. */
  readonly mappedArray: U[];
  readonly view: Bin<U>;
};

const DEFAULT_MAX_QUORUM = 2_000;

function createKey(): object {
  return Object.freeze({});
}

function createBinState<T, U>(hasMapper: boolean): BinState<T, U> {
  const array: T[] = [];
  const mappedArray: U[] = hasMapper ? [] : (array as unknown[] as U[]);

  const state: BinState<T, U> = {
    array,
    key: createKey(),
    mappedArray,
    view: createReadonlyArrayView(mappedArray, () => state.key)
  };

  return state;
}

class SortedBinImpl<T, U = T> {
  constructor(
    compareFn: (x: T, y: T) => number,
    init?:
      | (SortedBinInit & {
          /**
           * Maps the value into the value returned by `values()`.
           *
           * The mapper is called exactly once when the value is added. It is not called on `delete()` or `values()`.
           */
          readonly mapper?: ((value: T) => U) | undefined;
        })
      | undefined
  ) {
    if (typeof compareFn !== 'function') {
      throw new TypeError('"compareFn" must be a function');
    }

    const mapper = init?.mapper;

    if (typeof mapper !== 'undefined' && typeof mapper !== 'function') {
      throw new TypeError('"mapper" must be a function');
    }

    const maxQuorum = init?.maxQuorum ?? DEFAULT_MAX_QUORUM;

    if (!Number.isSafeInteger(maxQuorum) || maxQuorum < 1) {
      throw new RangeError('"maxQuorum" must be a positive integer');
    }

    this.#compareFn = compareFn;
    this.#mapper = mapper;
    this.#maxQuorum = maxQuorum;
    this.#binsView = createReadonlyArrayView(this.#bins, () => this.#key);
  }

  /** Bins exposed to userland, must be kept in sync with `#binStates`. */
  readonly #bins: Bin<U>[] = [];
  readonly #binStates: BinState<T, U>[] = [];
  readonly #binsView: readonly Bin<U>[];
  readonly #compareFn: (x: T, y: T) => number;
  #key: object = createKey();
  readonly #mapper: ((value: T) => U) | undefined;
  readonly #maxQuorum: number;

  /**
   * Object for checking version. A new object is returned after any value is added or deleted.
   *
   * Same as `getKey(sortedBin.values())`.
   */
  get key(): object {
    return this.#key;
  }

  /** Adds the value to its sorted position. Values which compare equal are kept in the order they were added. */
  add(value: T): void {
    const binStates = this.#binStates;
    const mapper = this.#mapper;
    // Calls the mapper first, so the sorted bin is not modified if the mapper throws.
    const mappedValue = mapper ? mapper(value) : (value as unknown as U);

    if (!binStates.length) {
      const binState = createBinState<T, U>(!!mapper);

      binState.array.push(value);
      mapper && binState.mappedArray.push(mappedValue);
      binStates.push(binState);
      this.#bins.push(binState.view);
      this.#rotateKey(binState);

      return;
    }

    // Find the first bin which its last value is greater than the value. If not found, append to the last bin.
    const binIndex = Math.min(
      binarySearch(binStates.length, index => this.#compareLast(value, index) < 0),
      binStates.length - 1
    );

    const binState = binStates[binIndex] as BinState<T, U>;
    const { array } = binState;
    const index = binarySearch(array.length, index => this.#compareFn(value, array[index] as T) < 0);

    array.splice(index, 0, value);
    mapper && binState.mappedArray.splice(index, 0, mappedValue);

    array.length > this.#maxQuorum && this.#split(binIndex);

    this.#rotateKey(binState);
  }

  /**
   * Deletes the value, returns `true` if the value was found and deleted, otherwise, `false`.
   *
   * Values are compared by `Object.is()`. Only values compared equal to the value by `compareFn` are searched.
   */
  delete(value: T): boolean {
    const binStates = this.#binStates;
    const compareFn = this.#compareFn;

    // Find the first bin which its last value is equal to or greater than the value.
    for (
      let binIndex = binarySearch(binStates.length, index => this.#compareLast(value, index) <= 0);
      binIndex < binStates.length;
      binIndex++
    ) {
      const binState = binStates[binIndex] as BinState<T, U>;
      const { array, mappedArray } = binState;

      for (
        let index = binarySearch(array.length, index => compareFn(value, array[index] as T) <= 0);
        index < array.length;
        index++
      ) {
        const current = array[index] as T;

        if (Object.is(current, value)) {
          array.splice(index, 1);
          mappedArray !== (array as unknown[]) && mappedArray.splice(index, 1);

          if (!array.length) {
            binStates.splice(binIndex, 1);
            this.#bins.splice(binIndex, 1);
          }

          this.#rotateKey(binState);

          return true;
        } else if (compareFn(value, current) !== 0) {
          return false;
        }
      }
    }

    return false;
  }

  /**
   * Returns a live, read-only array of bins, each bin is a live, read-only array of sorted values.
   *
   * Use `getKey()` on the returned array or any of its bins to retrieve the object for checking version.
   */
  values(): readonly Bin<U>[] {
    return this.#binsView;
  }

  #compareLast(value: T, binIndex: number): number {
    const { array } = this.#binStates[binIndex] as BinState<T, U>;

    return this.#compareFn(value, array[array.length - 1] as T);
  }

  /** Rotates the key of the changed bin, and the key of its parent, i.e. this sorted bin. */
  #rotateKey(binState: BinState<T, U>): void {
    binState.key = createKey();
    this.#key = createKey();
  }

  /** Splits the overflowing bin into 2 bins of similar size, the first bin takes the extra value if any. */
  #split(binIndex: number): void {
    const binState = this.#binStates[binIndex] as BinState<T, U>;
    const nextBinState = createBinState<T, U>(!!this.#mapper);
    const start = Math.ceil(binState.array.length / 2);

    for (const value of binState.array.splice(start)) {
      nextBinState.array.push(value);
    }

    if (this.#mapper) {
      for (const mappedValue of binState.mappedArray.splice(start)) {
        nextBinState.mappedArray.push(mappedValue);
      }
    }

    this.#binStates.splice(binIndex + 1, 0, nextBinState);
    this.#bins.splice(binIndex + 1, 0, nextBinState.view);
  }
}

Object.freeze(SortedBinImpl.prototype);

// Constructor overloads cannot change class type parameters, the constructor type is used to make sure a mapper is
// required when `U` is specified. It is an inline type literal so it can be named in declaration files of consumers.
const SortedBin: {
  /** Creates a sorted bin without mapper, `values()` returns the added values. */
  new <T>(
    compareFn: (x: T, y: T) => number,
    init?: (SortedBinInit & { readonly mapper?: undefined }) | undefined
  ): SortedBin<T>;

  /** Creates a sorted bin with mapper, `values()` returns the mapped values. */
  new <T, U>(
    compareFn: (x: T, y: T) => number,
    init: SortedBinInit & { readonly mapper: (value: T) => U }
  ): SortedBin<T, U>;

  readonly prototype: SortedBin<unknown, unknown>;
} = SortedBinImpl;
type SortedBin<T, U = T> = SortedBinImpl<T, U>;

export { SortedBin, type SortedBinInit };
