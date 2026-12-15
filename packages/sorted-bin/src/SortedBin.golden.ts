import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { SortedBin } from './SortedBin.ts';

function toArrays<T>(sortedBin: SortedBin<T>): T[][] {
  return sortedBin.values().map(bin => Array.from(bin.values()));
}

function createSortedBinOf30(): SortedBin<number> {
  const sortedBin = new SortedBin<number>((x, y) => x - y, { maxQuorum: 12, quorum: 10 });

  for (let value = 0; value < 30; value++) {
    sortedBin.add(value);
  }

  return sortedBin;
}

scenario(
  'Golden stories of SortedBin from DESIGN.md',
  bdd => {
    bdd
      .given('a sorted bin of 0...29 with quorum of 10 and max quorum of 12', createSortedBinOf30)
      .when('it is read', () => {})
      .then('should have 3 bins of 10 values', sortedBin =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          [10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
          [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        ])
      );

    bdd
      .given('a sorted bin of 0...29 with quorum of 10 and max quorum of 12', () => {
        const sortedBin = createSortedBinOf30();

        return { binKeys: sortedBin.values().map(bin => bin.key), sortedBin };
      })
      .when('14.5 is added', ({ sortedBin }) => sortedBin.add(14.5))
      .then('should have 11 values in the second bin', ({ sortedBin }) =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          [10, 11, 12, 13, 14, 14.5, 15, 16, 17, 18, 19],
          [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        ])
      )
      .and('should only change the key of the second bin', ({ binKeys, sortedBin }) =>
        assert.deepEqual(
          sortedBin.values().map((bin, index) => bin.key === binKeys[index]),
          [true, false, true]
        )
      )
      .when('15.5 is added', ({ sortedBin }) => sortedBin.add(15.5))
      .then('should have 12 values in the second bin', ({ sortedBin }) =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          [10, 11, 12, 13, 14, 14.5, 15, 15.5, 16, 17, 18, 19],
          [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        ])
      )
      .when('10.5 is added', ({ sortedBin }) => sortedBin.add(10.5))
      .then('should split the second bin into 2', ({ sortedBin }) =>
        assert.deepEqual(toArrays(sortedBin), [
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          [10, 10.5, 11, 12, 13, 14, 14.5, 15, 15.5, 16],
          [17, 18, 19],
          [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        ])
      )
      .and('should keep the keys of other bins', ({ binKeys, sortedBin }) => {
        assert.equal(sortedBin.values()[0]?.key, binKeys[0]);
        assert.equal(sortedBin.values()[3]?.key, binKeys[2]);
      });

    bdd
      .given('a sorted bin of 0...4 and 5', () => {
        const sortedBin = new SortedBin<number>((x, y) => x - y, { maxQuorum: 5, quorum: 5 });

        for (let value = 0; value < 6; value++) {
          sortedBin.add(value);
        }

        return sortedBin;
      })
      .when('it is read', () => {})
      .then('should have 2 bins', sortedBin => assert.deepEqual(toArrays(sortedBin), [[0, 1, 2, 3, 4], [5]]))
      .when('5 is deleted', sortedBin => sortedBin.delete(5))
      .then('should return true', (_, outcome) => assert.equal(outcome, true))
      .and('should remove the empty bin', sortedBin => assert.deepEqual(toArrays(sortedBin), [[0, 1, 2, 3, 4]]));
  },
  { afterEach, beforeEach, describe, it }
);
