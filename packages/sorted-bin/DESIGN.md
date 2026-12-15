# `@compulim/sorted-bin`

A high performance sorted list for UI needs.

## API

```
type SortedBinInit = { maxQuorum?: number };
type SortedBinInitWithMapper<T, U> = SortedBinInit & { mapper: (value: T) => U };

class SortedBin<T, U = T> {
  // Without mapper, `values()` returns `T`.
  constructor<T>(compareFn: (x: T, y: T) => number, init?: SortedBinInit): SortedBin<T>;

  // With mapper, `values()` returns `U`. Mapper is required when `U` is specified.
  constructor<T, U>(compareFn: (x: T, y: T) => number, init: SortedBinInitWithMapper<T, U>): SortedBin<T, U>;

  add(value: T): void; // Insertion sort.
  delete(value: T): boolean;

  get key(): object; // Object for checking version (more or less equality check).

  values(): readonly (readonly U[])[]; // Bins, each bin is an array of mapped values.
}

function getKey(array: readonly unknown[]): object; // Object for checking version of bins or a bin.
```

### Based on insertion sort

When `sortedBin.add(value)` is called, the object is immediately added to the internal sorted list. Sort is done on `add()`. It should do binary search to quickly find right place to add.

Same as `add()`, when an element is removed by `remove()`, it is removed from the list immediately.

### Mapper

The optional `mapper` maps the added value into the value returned by `values()`, e.g. sort by `{ "@id", temporalNumber }` but only expose `@id`.

The mapper is called exactly once when the value is added. It is not called on `delete()` nor `values()`. Mapped values are stored alongside the values. `delete()` takes the original value, not the mapped value.

### Getting the sorted values

`sortedBins.bins()` return a "2D array"-like object. The first level contains a bin of entries (of type `Bin`). The second level contains a limited number of entries. Conceptually, we have 3,000 items and each bin has about 1,000 items.

```
[
  [0th...999th],
  [1000th...1999th],
  [2000th...2999th]
]
```

Bins are not aligned to fixed index ranges. After adding, deleting and rebalancing, a bin could have any number of entries between 1 and "max quorum".

### Max quorum and rebalancing

The "max quorum" (defaults to 2,000) is configurable. It is the maximum number of elements in a bin.

Let's say, the max quorum is 12. The following is what conceptually stored.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
]
```

When a node with temporal number 14.5 is added.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14, 14.5, 15, 16, 17, 18, 19], // 11 elements is good.
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
]
```

When a node with temporal number 15.5 are added.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14, 14.5, 15, 15.5, 16, 17, 18, 19], // 12 elements is good, at max.
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
]
```

When a node with temporal number 10.5 is added.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 10.5, 11, 12, 13, 14, 14.5, 15, 15.5, 16, 17, 18, 19], // 13 element is more than "max quourum", rebalancing is needed
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
]
```

After rebalance, the overflowing array is split into 2 arrays of similar size, the first array takes the extra element if any. Other arrays are not touched, so rebalancing is local and their `key` objects are kept.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], // Not touched
  [10, 10.5, 11, 12, 13, 14, 14.5], // 7 elements after rebalance
  [15, 15.5, 16, 17, 18, 19], // 6 elements after rebalance
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29] // Not touched
]
```

There is no minimum quorum. That means, if a second level array is emptied, it will be removed from the first level.

```
[
  [0, 1, 2, 3, 4], // 5 elements is okay
  [], // Will need to be "rebalanced" and removed
]
```

After rebalance.

```
[
  [0, 1, 2, 3, 4]
]
```

### Equality check

We love frozen object and immutability due to their easiness to do contentful equality check. However, cloning an array for editing is expensive. We are doing something similar but artificially.

To check if an array is changed or not, we use a `key` object, which return an object (could be a serial number, doesn't care).

Userland is not allowed to modify the array (throw like frozen). However, when an new element is added, our code can set the internal state. After the internal state is changed, `key` object will be updated to a new value so equality check can be used to detect if the array has changed.

Both 1st level and 2nd level array use this mechanism. The `key` object is retrieved by `getKey(array)`.

Arrays are exposed as `Proxy` of the internal arrays, so they work with every function of `Array.prototype`, e.g. `sortedBin.values().flat()`.
