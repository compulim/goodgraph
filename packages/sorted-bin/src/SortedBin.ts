import createReadonlyArrayView from './createReadonlyArrayView.ts';

type Bin<T> = {
  /** Object for checking version. A new object is returned after the content of this bin has changed. */
  get key(): object;

  /** Returns a live, read-only array of sorted values in this bin. */
  values(): readonly T[];
};

type SortedBinInit = {
  /**
   * Maximum number of values in a bin before rebalancing is needed, must be equal to or greater than `quorum`.
   *
   * Defaults to twice of `quorum`.
   */
  readonly maxQuorum?: number | undefined;

  /** Number of values in a bin after rebalancing, must be a positive integer. Defaults to 1,000. */
  readonly quorum?: number | undefined;
};

type BinState<T> = {
  readonly array: T[];
  readonly bin: Bin<T>;
  key: object;
};

const DEFAULT_QUORUM = 1_000;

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

/** Replaces content of the array in-place, returns `true` if the content has changed, otherwise, `false`. */
function replaceArray<T>(array: T[], nextValues: readonly T[]): boolean {
  if (array.length === nextValues.length && array.every((value, index) => Object.is(value, nextValues[index]))) {
    return false;
  }

  array.length = nextValues.length;

  for (let index = 0; index < nextValues.length; index++) {
    array[index] = nextValues[index] as T;
  }

  return true;
}

function assertQuorum(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`"${name}" must be a positive integer`);
  }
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

    const quorum = init?.quorum ?? DEFAULT_QUORUM;

    assertQuorum('quorum', quorum);

    const maxQuorum = init?.maxQuorum ?? quorum * 2;

    assertQuorum('maxQuorum', maxQuorum);

    if (maxQuorum < quorum) {
      throw new RangeError('"maxQuorum" must be equal to or greater than "quorum"');
    }

    this.#comparer = comparer;
    this.#maxQuorum = maxQuorum;
    this.#quorum = quorum;
    this.#binsView = createReadonlyArrayView(this.#bins);
  }

  /** Bins exposed to userland, must be kept in sync with `#binStates`. */
  readonly #bins: Bin<T>[] = [];
  readonly #binStates: BinState<T>[] = [];
  readonly #binsView: readonly Bin<T>[];
  readonly #comparer: (x: T, y: T) => number;
  #key: object = createKey();
  readonly #maxQuorum: number;
  readonly #quorum: number;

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

    array.length > this.#maxQuorum && this.#rebalanceFrom(binIndex);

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

  /** Re-chunks values in the bin and all bins after it into bins of `quorum` size. */
  #rebalanceFrom(binIndex: number): void {
    const binStates = this.#binStates;
    const quorum = this.#quorum;
    const values: T[] = [];

    for (let index = binIndex; index < binStates.length; index++) {
      for (const value of (binStates[index] as BinState<T>).array) {
        values.push(value);
      }
    }

    const nextNumBins = binIndex + Math.ceil(values.length / quorum);

    for (let index = binIndex; index < nextNumBins; index++) {
      let binState = binStates[index];

      if (!binState) {
        binState = createBinState();
        binStates.push(binState);
        this.#bins.push(binState.bin);
      }

      const offset = (index - binIndex) * quorum;

      if (replaceArray(binState.array, values.slice(offset, offset + quorum))) {
        binState.key = createKey();
      }
    }

    binStates.splice(nextNumBins);
    this.#bins.splice(nextNumBins);
  }
}

Object.freeze(SortedBin.prototype);

export { SortedBin, type Bin, type SortedBinInit };
