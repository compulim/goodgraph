# `@compulim/sorted-bin`

A high performance sorted list for UI needs. See [`DESIGN.md`](./DESIGN.md) for details.

## How to use

```ts
import { getKey, SortedBin } from '@compulim/sorted-bin';

const sortedBin = new SortedBin<number>((x, y) => x - y, { maxQuorum: 2_000 });

sortedBin.add(2);
sortedBin.add(1);
sortedBin.delete(2); // true

const bins = sortedBin.values(); // Live, read-only array of bins, each bin is a live, read-only array of values.

bins[0]; // [1]
bins.flat(); // [1]
getKey(bins[0]); // A new object is returned after the bin has changed.
getKey(bins); // A new object is returned after any value is added or deleted, same as `sortedBin.key`.
sortedBin.key; // A new object is returned after any value is added or deleted.
```

### Mapper

```ts
type Entry = { id: string; order: number };

const sortedBin = new SortedBin<Entry, string>((x, y) => x.order - y.order, { mapper: ({ id }) => id });
const entry = { id: 'a', order: 1 };

sortedBin.add(entry); // Mapper is called once here.
sortedBin.values().flat(); // ['a']
sortedBin.delete(entry); // Requires the original value, mapper is not called.
```

## Notes

- `maxQuorum` defaults to 2,000
- `mapper` is optional, it is called once on `add()`, never on `delete()` or `values()`; it is required when the mapped type `U` is specified, i.e. `new SortedBin<T, U>()`
- When a bin has more than `maxQuorum` values, it is split into 2 bins of similar size locally, other bins are not touched
- Values compared equal are kept in the order they were added
- `delete()` uses `Object.is()` and only searches values compared equal to the value, do not mutate the sort key of an added value; delete it, mutate, then add it back
- Arrays returned by `values()` are live views; modifying them throws `TypeError`
- Arrays returned by `values()` work with every function of `Array.prototype` the same as a frozen array, e.g. `flat()`; however, they are not frozen and cannot be frozen

## Benchmark

Run `npm run benchmark -w packages/sorted-bin` from the repository root. Set `BENCHMARK_DURATION_MS` and `BENCHMARK_SIZES` (comma-separated) environment variables to customize.
