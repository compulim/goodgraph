# `@compulim/sorted-bin`

A high performance sorted list for UI needs. See [`DESIGN.md`](./DESIGN.md) for details.

## How to use

```ts
import { SortedBin } from '@compulim/sorted-bin';

const sortedBin = new SortedBin<number>((x, y) => x - y, { maxQuorum: 2_000 });

sortedBin.add(2);
sortedBin.add(1);
sortedBin.delete(2); // true

const bins = sortedBin.values(); // Live, read-only array of bins.

bins[0].values(); // [1], live, read-only array of values.
bins[0].key; // A new object is returned after the bin has changed.
sortedBin.key; // A new object is returned after any value is added or deleted.
```

## Notes

- `maxQuorum` defaults to 2,000
- When a bin has more than `maxQuorum` values, it is split into 2 bins of similar size locally, other bins are not touched
- Values compared equal are kept in the order they were added
- `delete()` uses `Object.is()` and only searches values compared equal to the value, do not mutate the sort key of an added value; delete it, mutate, then add it back
- Arrays returned by `values()` are live views; modifying them throws `TypeError`

## Benchmark

Run `npm run benchmark -w packages/sorted-bin` from the repository root. Set `BENCHMARK_DURATION_MS` and `BENCHMARK_SIZES` (comma-separated) environment variables to customize.
