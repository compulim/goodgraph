import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { getKey } from './getKey.ts';
import { SortedBin } from './SortedBin.ts';

function toArrays<T>(sortedBin: SortedBin<T>): T[][] {
  return sortedBin.values().map(bin => Array.from(bin));
}

/** Adds the value and returns the keys before the value is added. */
function addAndSnapshotKeys<T>(sortedBin: SortedBin<T>, value: T): { binKeys: readonly object[]; key: object } {
  const snapshot = { binKeys: sortedBin.values().map(bin => getKey(bin)), key: sortedBin.key };

  sortedBin.add(value);

  return snapshot;
}

function createSortedBinOf30(): SortedBin<number> {
  const sortedBin = new SortedBin<number>((x, y) => x - y, { maxQuorum: 12 });

  // Builds 3 bins of 10 values: [0...9], [10...19], [20...29].
  for (const value of [
    // 13 values in a single bin, overflow and split into [0...5, 9] and [10...14, 19].
    ...[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 19],
    // Fill up [0...9].
    ...[6, 7, 8],
    // 13 values in the second bin, overflow and split into [10...15, 19] and [20...25].
    ...[15, 20, 21, 22, 23, 24, 25],
    // Fill up [10...19] and [20...29].
    ...[16, 17, 18, 26, 27, 28, 29]
  ]) {
    sortedBin.add(value);
  }

  return sortedBin;
}

scenario(
  'Golden stories of SortedBin from DESIGN.md',
  bdd => {
    bdd
      .given('a sorted bin of 0...29 with max quorum of 12', createSortedBinOf30)
      .when('it is read', () => {})
      .then('should have 3 bins of 10 values', sortedBin =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          [10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
          [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        ])
      )
      .and('flat() should return flattened', sortedBin => {
        assert.deepEqual(
          sortedBin.values().flat(),
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        );
      })
      .and('Array.prototype.flat() should return flattened', sortedBin => {
        assert.deepEqual(
          Array.prototype.flat.call(sortedBin.values()),
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        );
      });

    bdd
      .given('a sorted bin of 0...29 with max quorum of 12', createSortedBinOf30)
      .when('14.5 is added', sortedBin => addAndSnapshotKeys(sortedBin, 14.5))
      .then('should have 11 values in the second bin', sortedBin =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          [10, 11, 12, 13, 14, 14.5, 15, 16, 17, 18, 19],
          [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        ])
      )
      .and('should change the key', (sortedBin, { key }) => assert.notEqual(sortedBin.key, key))
      .and('should change the key of the parent, same as the key', (sortedBin, { key }) =>
        assert.notEqual(getKey(sortedBin.values()), key)
      )
      .and('should only change the key of the second bin', (sortedBin, { binKeys }) =>
        assert.deepEqual(
          sortedBin.values().map((bin, index) => getKey(bin) === binKeys[index]),
          [true, false, true]
        )
      )
      .when('15.5 is added', sortedBin => addAndSnapshotKeys(sortedBin, 15.5))
      .then('should have 12 values in the second bin', sortedBin =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          [10, 11, 12, 13, 14, 14.5, 15, 15.5, 16, 17, 18, 19],
          [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        ])
      )
      .and('should change the key', (sortedBin, { key }) => assert.notEqual(sortedBin.key, key))
      .and('should change the key of the parent, same as the key', (sortedBin, { key }) =>
        assert.notEqual(getKey(sortedBin.values()), key)
      )
      .and('should only change the key of the second bin', (sortedBin, { binKeys }) =>
        assert.deepEqual(
          sortedBin.values().map((bin, index) => getKey(bin) === binKeys[index]),
          [true, false, true]
        )
      )
      .when('10.5 is added', sortedBin => addAndSnapshotKeys(sortedBin, 10.5))
      .then('should split the second bin into 2 bins of similar size', sortedBin =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          [10, 10.5, 11, 12, 13, 14, 14.5],
          [15, 15.5, 16, 17, 18, 19],
          [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        ])
      )
      .and('should change the key', (sortedBin, { key }) => assert.notEqual(sortedBin.key, key))
      .and('should only keep the keys of the first and the last bins', (sortedBin, { binKeys }) =>
        assert.deepEqual(
          sortedBin.values().map(bin => binKeys.includes(getKey(bin))),
          [true, false, false, true]
        )
      )
      .and('should keep the keys of the first and the last bins at their positions', (sortedBin, { binKeys }) => {
        assert.equal(getKey(sortedBin.values()[0] ?? []), binKeys[0]);
        assert.equal(getKey(sortedBin.values()[3] ?? []), binKeys[2]);
      });

    bdd
      .given('a sorted bin of 0...9 with max quorum of 9', () => {
        const sortedBin = new SortedBin<number>((x, y) => x - y, { maxQuorum: 9 });

        for (let value = 0; value < 10; value++) {
          sortedBin.add(value);
        }

        return sortedBin;
      })
      .when('it is read', () => {})
      .then('should have 2 bins of 5 values', sortedBin =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4],
          [5, 6, 7, 8, 9]
        ])
      )
      .when('5...9 are deleted', sortedBin => [5, 6, 7, 8, 9].map(value => sortedBin.delete(value)))
      .then('should return true', (_, outcome) => assert.deepEqual(outcome, [true, true, true, true, true]))
      .and('should remove the empty bin', sortedBin => assert.deepEqual(toArrays(sortedBin), [[0, 1, 2, 3, 4]]));
  },
  { afterEach, beforeEach, describe, it }
);
