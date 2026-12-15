import { measureRetained, printHeader, runRetainedMemory, runScenarios, type Scenario } from './helper.benchmark.ts';
import { SortedBin } from './SortedBin.ts';

// Run with "npm run benchmark", environment variables:
// - BENCHMARK_DURATION_MS: duration of each measurement, defaults to 150.
// - BENCHMARK_SIZES: comma-separated number of values, defaults to "10,100,1000,10000".

type Implementation = {
  readonly name: string;
  create(): unknown;
  /** Returns the container to use afterward, the identity may change. */
  add(container: unknown, value: number): unknown;
  /** Returns the container to use afterward, the identity may change. */
  delete(container: unknown, value: number): unknown;
  /** Iterates all values in order, returns their sum. */
  sum(container: unknown): number;
};

const compare = (x: number, y: number): number => x - y;

/** Returns the first index which its value is greater than the value. */
function upperBound(array: readonly number[], value: number): number {
  let low = 0;
  let high = array.length;

  while (low < high) {
    const middle = (low + high) >>> 1;

    if (compare(value, array[middle] as number) < 0) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  return low;
}

function sumArray(array: readonly number[]): number {
  let sum = 0;

  for (const value of array) {
    sum += value;
  }

  return sum;
}

const implementations: readonly Implementation[] = [
  {
    name: 'SortedBin',
    create: () => new SortedBin<number>(compare),
    add: (container, value) => ((container as SortedBin<number>).add(value), container),
    delete: (container, value) => ((container as SortedBin<number>).delete(value), container),
    sum: container => {
      let sum = 0;

      for (const bin of (container as SortedBin<number>).values()) {
        sum += sumArray(bin.values());
      }

      return sum;
    }
  },
  {
    // Baseline: a mutable sorted array, cannot use identity for equality check.
    name: 'Mutable array',
    create: () => [],
    add: (container, value) => {
      const array = container as number[];

      array.splice(upperBound(array, value), 0, value);

      return array;
    },
    delete: (container, value) => {
      const array = container as number[];
      const index = upperBound(array, value) - 1;

      array[index] === value && array.splice(index, 1);

      return array;
    },
    sum: container => sumArray(container as number[])
  },
  {
    // Baseline: a sorted array with copy-on-write, the identity of the array changes on every change.
    name: 'Immutable array',
    create: () => Object.freeze([]),
    add: (container, value) => {
      const array = container as readonly number[];

      return Object.freeze(array.toSpliced(upperBound(array, value), 0, value));
    },
    delete: (container, value) => {
      const array = container as readonly number[];
      const index = upperBound(array, value) - 1;

      return array[index] === value ? Object.freeze(array.toSpliced(index, 1)) : array;
    },
    sum: container => sumArray(container as readonly number[])
  }
];

/** Deterministic pseudo-random numbers in `[0, size * 10)`, values could repeat. */
function createRandomValues(
  size: number,
  { count = size, seed = 1 }: { count?: number; seed?: number } = {}
): number[] {
  return Array.from({ length: count }, () => (seed = (seed * 16807) % 2147483647) % (size * 10));
}

function createFilled(implementation: Implementation, values: readonly number[]): unknown {
  let container = implementation.create();

  for (const value of values) {
    container = implementation.add(container, value);
  }

  return container;
}

/** Number of operations before resetting, keeps N within 10% of the size. */
function getMaxBatchSize(size: number): number {
  return Math.max(1, Math.min(1024, Math.floor(size / 10)));
}

const scenarios: readonly Scenario<Implementation>[] = [
  {
    name: 'Add N values in random order',
    setup: (implementation, size) => {
      const values = createRandomValues(size);

      return { op: () => createFilled(implementation, values) };
    }
  },
  {
    name: 'Add N values in ascending order',
    setup: (implementation, size) => {
      const values = Array.from({ length: size }, (_, index) => index);

      return { op: () => createFilled(implementation, values) };
    }
  },
  {
    name: 'Add 1 value at random position (N values)',
    setup: (implementation, size) => {
      let container = createFilled(implementation, createRandomValues(size));
      const maxBatchSize = getMaxBatchSize(size);
      // Same range as the initial values, so values are added at random positions rather than near the start or the end.
      const values = createRandomValues(size, { count: 1024, seed: 7 });
      const added: number[] = [];
      let index = 0;

      return {
        maxBatchSize,
        op: () => {
          const value = values[index++ & 1023] as number;

          container = implementation.add(container, value);
          added.push(value);
        },
        // Deletes values added in the batch to keep N steady.
        reset: () => {
          for (const value of added.splice(0)) {
            container = implementation.delete(container, value);
          }
        }
      };
    }
  },
  {
    name: 'Delete 1 value at random position (N values)',
    setup: (implementation, size) => {
      const values = createRandomValues(size);
      let container = createFilled(implementation, values);
      const maxBatchSize = getMaxBatchSize(size);
      const deleted: number[] = [];
      let index = 0;

      return {
        maxBatchSize,
        op: () => {
          const value = values[index++ % size] as number;

          container = implementation.delete(container, value);
          deleted.push(value);
        },
        // Adds back values deleted in the batch to keep N steady.
        reset: () => {
          for (const value of deleted.splice(0)) {
            container = implementation.add(container, value);
          }
        }
      };
    }
  },
  {
    name: 'Iterate all values in order (N values)',
    setup: (implementation, size) => {
      const container = createFilled(implementation, createRandomValues(size));

      return { op: () => implementation.sum(container) };
    }
  }
];

printHeader('Baselines: a mutable sorted array, and a sorted array with copy-on-write. Both use binary search.');
runScenarios(implementations, scenarios);
runRetainedMemory(implementations, (implementation, size, count) => {
  const values = createRandomValues(size);

  return { retained: measureRetained(count, () => createFilled(implementation, values)) };
});
