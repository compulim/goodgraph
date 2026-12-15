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

/** Binary search, returns the first index in `[0, length)` which the predicate is truthy, otherwise, `length`. */
function search(length: number, predicate: (index: number) => boolean): number {
  let low = 0;
  let high = length;

  while (low < high) {
    const middle = (low + high) >>> 1;

    if (predicate(middle)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  return low;
}

class SortedBin<T> {
  constructor(comparer: (x: T, y: T) => number, init?: SortedBinInit | undefined) {
    if (typeof comparer !== 'function') {
      throw new TypeError('"comparer" must be a function');
    }

    const maxQuorum = init?.maxQuorum ?? DEFAULT_MAX_QUORUM;

    if (!Number.isSafeInteger(maxQuorum) || maxQuorum < 1) {
      throw new RangeError('"maxQuorum" must be a positive integer');
    }

    this.#comparer = comparer;
    this.#maxQuorum = maxQuorum;
    this.#binsView = createReadonlyArrayView(this.#bins);
  }

  /** Bins exposed to userland, must be kept in sync with `#binStates`. */
  readonly #bins: Bin<T>[] = [];
  readonly #binStates: BinState<T>[] = [];
  readonly #binsView: readonly Bin<T>[];
  readonly #comparer: (x: T, y: T) => number;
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
      search(binStates.length, index => this.#compareLast(value, index) < 0),
      binStates.length - 1
    );

    const binState = binStates[binIndex] as BinState<T>;
    const { array } = binState;
    const index = search(array.length, index => this.#comparer(value, array[index] as T) < 0);

    array.splice(index, 0, value);
    binState.key = createKey();

    array.length > this.#maxQuorum && this.#split(binIndex);

    this.#key = createKey();
  }

  /**
   * Deletes the value, returns `true` if the value was found and deleted, otherwise, `false`.
   *
   * Values are compared by `Object.is()`. Only values compared equal to the value by the comparer are searched.
   */
  delete(value: T): boolean {
    const binStates = this.#binStates;
    const comparer = this.#comparer;

    // Find the first bin which its last value is equal to or greater than the value.
    for (
      let binIndex = search(binStates.length, index => this.#compareLast(value, index) <= 0);
      binIndex < binStates.length;
      binIndex++
    ) {
      const binState = binStates[binIndex] as BinState<T>;
      const { array } = binState;

      for (
        let index = search(array.length, index => comparer(value, array[index] as T) <= 0);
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
        } else if (comparer(value, current) !== 0) {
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

    return this.#comparer(value, array[array.length - 1] as T);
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
