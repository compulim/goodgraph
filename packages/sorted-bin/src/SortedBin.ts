import binarySearch from './binarySearch.ts';
import createReadonlyArrayView from './createReadonlyArrayView.ts';

type Bin<T> = {
  /** Object for checking version. A new object is returned after the content of this bin has changed. */
  get key(): object;

  /** Returns a live, read-only array of sorted values in this bin. */
  values(): readonly T[];
};

type SortedBinInit = {
  /**
   * Maximum number of values in a bin, must be a positive integer. Defaults to 2,000.
   *
   * When a bin has more values than this number, it will be split into 2 bins of similar size.
   */
  readonly maxQuorum?: number | undefined;
};

type BinState<T> = {
  readonly array: T[];
  readonly bin: Bin<T>;
  key: object;
};

const DEFAULT_MAX_QUORUM = 2_000;

function createKey(): object {
  return Object.freeze({});
}

function createBinState<T>(): BinState<T> {
  const array: T[] = [];
  const view = createReadonlyArrayView(array);

  const state: BinState<T> = {
    array,
    bin: Object.freeze({
      get key() {
        return state.key;
      },
      values: () => view
    }),
    key: createKey()
  };

  return state;
}

class SortedBin<T> {
  constructor(compareFn: (x: T, y: T) => number, init?: SortedBinInit | undefined) {
    if (typeof compareFn !== 'function') {
      throw new TypeError('"compareFn" must be a function');
    }

    const maxQuorum = init?.maxQuorum ?? DEFAULT_MAX_QUORUM;

    if (!Number.isSafeInteger(maxQuorum) || maxQuorum < 1) {
      throw new RangeError('"maxQuorum" must be a positive integer');
    }

    this.#compareFn = compareFn;
    this.#maxQuorum = maxQuorum;
    this.#binsView = createReadonlyArrayView(this.#bins);
  }

  /** Bins exposed to userland, must be kept in sync with `#binStates`. */
  readonly #bins: Bin<T>[] = [];
  readonly #binStates: BinState<T>[] = [];
  readonly #binsView: readonly Bin<T>[];
  readonly #compareFn: (x: T, y: T) => number;
  #key: object = createKey();
  readonly #maxQuorum: number;

  /** Object for checking version. A new object is returned after any value is added or deleted. */
  get key(): object {
    return this.#key;
  }

  /** Adds the value to its sorted position. Values which compare equal are kept in the order they were added. */
  add(value: T): void {
    const binStates = this.#binStates;

    if (!binStates.length) {
      const binState = createBinState<T>();

      binState.array.push(value);
      binStates.push(binState);
      this.#bins.push(binState.bin);
      this.#key = createKey();

      return;
    }

    // Find the first bin which its last value is greater than the value. If not found, append to the last bin.
    const binIndex = Math.min(
      binarySearch(binStates.length, index => this.#compareLast(value, index) < 0),
      binStates.length - 1
    );

    const binState = binStates[binIndex] as BinState<T>;
    const { array } = binState;
    const index = binarySearch(array.length, index => this.#compareFn(value, array[index] as T) < 0);

    array.splice(index, 0, value);
    binState.key = createKey();

    array.length > this.#maxQuorum && this.#split(binIndex);

    this.#key = createKey();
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
      const binState = binStates[binIndex] as BinState<T>;
      const { array } = binState;

      for (
        let index = binarySearch(array.length, index => compareFn(value, array[index] as T) <= 0);
        index < array.length;
        index++
      ) {
        const current = array[index] as T;

        if (Object.is(current, value)) {
          array.splice(index, 1);
          binState.key = createKey();

          if (!array.length) {
            binStates.splice(binIndex, 1);
            this.#bins.splice(binIndex, 1);
          }

          this.#key = createKey();

          return true;
        } else if (compareFn(value, current) !== 0) {
          return false;
        }
      }
    }

    return false;
  }

  /** Returns a live, read-only array of bins. */
  values(): readonly Bin<T>[] {
    return this.#binsView;
  }

  #compareLast(value: T, binIndex: number): number {
    const { array } = this.#binStates[binIndex] as BinState<T>;

    return this.#compareFn(value, array[array.length - 1] as T);
  }

  /** Splits the overflowing bin into 2 bins of similar size, the first bin takes the extra value if any. */
  #split(binIndex: number): void {
    const binState = this.#binStates[binIndex] as BinState<T>;
    const nextBinState = createBinState<T>();

    for (const value of binState.array.splice(Math.ceil(binState.array.length / 2))) {
      nextBinState.array.push(value);
    }

    this.#binStates.splice(binIndex + 1, 0, nextBinState);
    this.#bins.splice(binIndex + 1, 0, nextBinState.bin);
  }
}

Object.freeze(SortedBin.prototype);

export { SortedBin, type Bin, type SortedBinInit };
