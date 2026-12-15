import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { getKey } from './getKey.ts';
import { SortedBin, type SortedBinInit } from './SortedBin.ts';

const facility = { afterEach, beforeEach, describe, it };

type Item = { readonly id: string; readonly order: number };

const compareNumber = (x: number, y: number): number => x - y;
const compareItem = (x: Item, y: Item): number => x.order - y.order;

function flatten<T>(sortedBin: SortedBin<T>): T[] {
  return sortedBin.values().flat();
}

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }

  return undefined;
}

scenario(
  'SortedBin with default max quorum',
  bdd => {
    bdd
      .given('an empty sorted bin', () => new SortedBin<number>(compareNumber))
      .when('it is read', () => {})
      .then('should have no bins', sortedBin => expect(sortedBin.values()).toEqual([]))
      .and('should have a key', sortedBin => expect(typeof sortedBin.key).toBe('object'))
      .and('should return the same array on every call', sortedBin =>
        expect(sortedBin.values()).toBe(sortedBin.values())
      )
      .and('should return an array', sortedBin => expect(Array.isArray(sortedBin.values())).toBe(true))
      .when('values are added out of order', sortedBin => {
        sortedBin.add(3);
        sortedBin.add(1);
        sortedBin.add(2);
      })
      .then('should be sorted', sortedBin => expect(flatten(sortedBin)).toEqual([1, 2, 3]))
      .and('should have a single bin', sortedBin => expect(sortedBin.values()).toHaveLength(1));

    bdd
      .given('a sorted bin with values', () => {
        const sortedBin = new SortedBin<number>(compareNumber);

        sortedBin.add(1);
        sortedBin.add(2);

        return { bins: sortedBin.values(), key: sortedBin.key, sortedBin };
      })
      .when('a value is added', ({ sortedBin }) => sortedBin.add(3))
      .then('should change the key', ({ key, sortedBin }) => expect(sortedBin.key).not.toBe(key))
      .and('should change the key of the previously returned array', ({ bins, key }) =>
        expect(getKey(bins)).not.toBe(key)
      )
      .and('should have the same key from getKey() and the key property', ({ bins, sortedBin }) =>
        expect(getKey(bins)).toBe(sortedBin.key)
      )
      .and('should reflect the change on the previously returned array', ({ bins }) =>
        expect(Array.from(bins[0] ?? [])).toEqual([1, 2, 3])
      );

    bdd
      .given('a plain array', () => [1, 2, 3])
      .when('getKey() is called', array => catchError(() => getKey(array)))
      .then('should throw TypeError', (_, outcome) => expect(outcome).toBeInstanceOf(TypeError));

    bdd
      .given('a sorted bin with values', () => {
        const sortedBin = new SortedBin<number>(compareNumber);

        sortedBin.add(1);
        sortedBin.add(2);

        return { binKey: getKey(sortedBin.values()[0] ?? []), key: sortedBin.key, sortedBin };
      })
      .when('a value not in the sorted bin is deleted', ({ sortedBin }) => sortedBin.delete(3))
      .then('should return false', (_, outcome) => expect(outcome).toBe(false))
      .and('should not change the key', ({ key, sortedBin }) => expect(sortedBin.key).toBe(key))
      .and('should not change the key of the bin', ({ binKey, sortedBin }) =>
        expect(getKey(sortedBin.values()[0] ?? [])).toBe(binKey)
      )
      .when('a value in the sorted bin is deleted', ({ sortedBin }) => sortedBin.delete(1))
      .then('should return true', (_, outcome) => expect(outcome).toBe(true))
      .and('should change the key', ({ key, sortedBin }) => expect(sortedBin.key).not.toBe(key))
      .and('should change the key of the bin', ({ binKey, sortedBin }) =>
        expect(getKey(sortedBin.values()[0] ?? [])).not.toBe(binKey)
      )
      .and('should remove the value', ({ sortedBin }) => expect(flatten(sortedBin)).toEqual([2]))
      .when('the last value is deleted', ({ sortedBin }) => sortedBin.delete(2))
      .then('should remove the bin', ({ sortedBin }) => expect(sortedBin.values()).toEqual([]));

    bdd
      .given('an empty sorted bin', () => new SortedBin<number>(compareNumber))
      .when('deleting a value', sortedBin => sortedBin.delete(1))
      .then('should return false', (_, outcome) => expect(outcome).toBe(false));
  },
  facility
);

scenario(
  'SortedBin with values compared equal',
  bdd => {
    const a: Item = { id: 'a', order: 1 };
    const b: Item = { id: 'b', order: 1 };
    const c: Item = { id: 'c', order: 1 };
    const d: Item = { id: 'd', order: 0 };
    const e: Item = { id: 'e', order: 2 };

    bdd
      .given('a sorted bin with max quorum of 2', () => new SortedBin<Item>(compareItem, { maxQuorum: 2 }))
      .when('values are added', sortedBin => {
        sortedBin.add(e);
        sortedBin.add(a);
        sortedBin.add(b);
        sortedBin.add(d);
        sortedBin.add(c);
      })
      .then('should keep values compared equal in the order they were added', sortedBin =>
        expect(flatten(sortedBin).map(({ id }) => id)).toEqual(['d', 'a', 'b', 'c', 'e'])
      )
      .and('should be chunked into bins', sortedBin =>
        expect(sortedBin.values().map(bin => bin.map(({ id }) => id))).toEqual([['d', 'a'], ['b'], ['c', 'e']])
      )
      .when('deleting a value which compare equal but not the same', sortedBin =>
        sortedBin.delete({ id: 'x', order: 1 })
      )
      .then('should return false', (_, outcome) => expect(outcome).toBe(false))
      .and('should not delete anything', sortedBin => expect(flatten(sortedBin)).toHaveLength(5))
      .when('deleting a value in the next bin among values compared equal', sortedBin => sortedBin.delete(c))
      .then('should return true', (_, outcome) => expect(outcome).toBe(true))
      .and('should delete the value', sortedBin =>
        expect(flatten(sortedBin).map(({ id }) => id)).toEqual(['d', 'a', 'b', 'e'])
      )
      .when('deleting the same value again', sortedBin => sortedBin.delete(c))
      .then('should return false', (_, outcome) => expect(outcome).toBe(false));
  },
  facility
);

scenario(
  'Read-only arrays',
  bdd => {
    bdd
      .given('a sorted bin with values', () => {
        const sortedBin = new SortedBin<number>(compareNumber);

        sortedBin.add(1);
        sortedBin.add(2);

        return sortedBin;
      })
      .when('it is read', () => {})
      .then('modifying bins should throw', sortedBin => {
        const bins = sortedBin.values() as unknown as unknown[];

        expect(() => bins.push(1)).toThrow(TypeError);
        expect(() => bins.pop()).toThrow(TypeError);
        expect(() => (bins[0] = 1)).toThrow(TypeError);
        expect(() => (bins.length = 0)).toThrow(TypeError);
        expect(() => delete bins[0]).toThrow(TypeError);
        expect(() => Object.freeze(bins)).toThrow(TypeError);
        expect(() => Object.setPrototypeOf(bins, null)).toThrow(TypeError);
      })
      .and('modifying values of a bin should throw', sortedBin => {
        const values = sortedBin.values()[0] as unknown as number[];

        expect(() => values.push(3)).toThrow(TypeError);
        expect(() => values.sort((x, y) => y - x)).toThrow(TypeError);
        expect(() => values.reverse()).toThrow(TypeError);
        expect(() => values.splice(0, 1)).toThrow(TypeError);
        expect(() => (values[0] = 0)).toThrow(TypeError);
        expect(() => Object.defineProperty(values, 0, { value: 0 })).toThrow(TypeError);
      })
      .and('should not be modified', sortedBin => {
        expect(sortedBin.values()).toHaveLength(1);
        expect(flatten(sortedBin)).toEqual([1, 2]);
      })
      .and('should support non-mutating array methods', sortedBin => {
        const values = sortedBin.values()[0];

        expect(values?.map(value => value * 10)).toEqual([10, 20]);
        expect(values?.indexOf(2)).toBe(1);
        expect(values?.slice()).toEqual([1, 2]);
        expect([...(values ?? [])]).toEqual([1, 2]);
      });
  },
  facility
);

scenario(
  'compareFn throwing',
  bdd => {
    bdd
      .given('a sorted bin which compareFn throws on 999', () => {
        const sortedBin = new SortedBin<number>((x, y) => {
          if (x === 999 || y === 999) {
            throw new Error('Artificial');
          }

          return x - y;
        });

        sortedBin.add(1);
        sortedBin.add(2);

        return { key: sortedBin.key, sortedBin };
      })
      .when('999 is added', ({ sortedBin }) => catchError(() => sortedBin.add(999)))
      .then('should throw', (_, outcome) => expect(outcome).toEqual(new Error('Artificial')))
      .and('should not change the key', ({ key, sortedBin }) => expect(sortedBin.key).toBe(key))
      .and('should not change the values', ({ sortedBin }) => expect(flatten(sortedBin)).toEqual([1, 2]));
  },
  facility
);

scenario(
  'Constructor validation',
  bdd => {
    bdd
      .given('nothing', () => ({}))
      .when('constructed with invalid arguments', () => [
        catchError(() => new SortedBin(undefined as unknown as () => number)),
        catchError(() => new SortedBin(compareNumber, { maxQuorum: 0 })),
        catchError(() => new SortedBin(compareNumber, { maxQuorum: 1.5 }))
      ])
      .then('should throw', (_, outcome) => {
        expect(outcome[0]).toBeInstanceOf(TypeError);
        expect(outcome[1]).toBeInstanceOf(RangeError);
        expect(outcome[2]).toBeInstanceOf(RangeError);
      })
      .when('constructed with max quorum of 1', () => catchError(() => new SortedBin(compareNumber, { maxQuorum: 1 })))
      .then('should not throw', (_, outcome) => expect(outcome).toBeUndefined());
  },
  facility
);

scenario(
  'Randomized operations',
  bdd => {
    bdd
      .given('a sorted bin with max quorum of 8', () => {
        let seed = 1;
        const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

        return {
          random,
          reference: [] as Item[],
          sortedBin: new SortedBin<Item>(compareItem, { maxQuorum: 8 })
        };
      })
      .when('values are randomly added and deleted', ({ random, reference, sortedBin }) => {
        const keys = new Set<object>();
        let numKeyUnchanged = 0;
        let numBinChangedWithoutKeyChange = 0;

        for (let index = 0; index < 2_000; index++) {
          const key = sortedBin.key;
          const binKeys = sortedBin.values().map(bin => getKey(bin));

          if (reference.length && random() < 0.4) {
            const [item] = reference.splice(Math.floor(random() * reference.length), 1) as [Item];

            expect(sortedBin.delete(item)).toBe(true);
          } else {
            const item = { id: `${index}`, order: Math.floor(random() * 50) };

            // Stable: inserts after all values compared equal.
            const position = reference.findIndex(value => compareItem(item, value) < 0);

            reference.splice(position === -1 ? reference.length : position, 0, item);
            sortedBin.add(item);
          }

          const nextBinKeys = sortedBin.values().map(bin => getKey(bin));
          const isBinChanged =
            nextBinKeys.length !== binKeys.length || nextBinKeys.some((binKey, index) => binKey !== binKeys[index]);

          sortedBin.key === key && numKeyUnchanged++;
          isBinChanged && sortedBin.key === key && numBinChangedWithoutKeyChange++;
          keys.add(sortedBin.key);

          expect(flatten(sortedBin)).toEqual(reference);

          for (const bin of sortedBin.values()) {
            expect(bin.length).toBeGreaterThan(0);
            expect(bin.length).toBeLessThanOrEqual(8);
          }
        }

        return { keys, numBinChangedWithoutKeyChange, numKeyUnchanged };
      })
      .then('should change key on every operation', (_, { keys, numKeyUnchanged }) => {
        expect(numKeyUnchanged).toBe(0);
        expect(keys.size).toBe(2_000);
      })
      .and('should change key whenever any bin is changed', (_, { numBinChangedWithoutKeyChange }) =>
        expect(numBinChangedWithoutKeyChange).toBe(0)
      );
  },
  facility
);

scenario(
  'SortedBin with mapper',
  bdd => {
    bdd
      .given('a sorted bin with a mapper and max quorum of 2', () => {
        const items: Item[] = [
          { id: 'a', order: 1 },
          { id: 'b', order: 2 },
          { id: 'c', order: 3 },
          { id: 'd', order: 2 }
        ];

        return {
          items,
          sortedBin: new SortedBin<Item, string>(compareItem, { mapper: ({ id }) => id, maxQuorum: 2 })
        };
      })
      .when('items are added', ({ items, sortedBin }) => {
        for (const item of items) {
          sortedBin.add(item);
        }
      })
      .then('should split bins with mapped values', ({ sortedBin }) =>
        expect(sortedBin.values()).toEqual([
          ['a', 'b'],
          ['d', 'c']
        ])
      )
      .when('an item is deleted', ({ items, sortedBin }) => sortedBin.delete(items[1] as Item))
      .then('should return true', (_, outcome) => expect(outcome).toBe(true))
      .and('should delete the mapped value', ({ sortedBin }) => expect(sortedBin.values()).toEqual([['a'], ['d', 'c']]))
      .when('a mapped value is deleted', ({ sortedBin }) => (sortedBin as unknown as SortedBin<unknown>).delete('a'))
      .then('should return false', (_, outcome) => expect(outcome).toBe(false));

    bdd
      .given('a sorted bin with a throwing mapper', () => {
        const sortedBin = new SortedBin<number, number>(compareNumber, {
          mapper: () => {
            throw new Error('Artificial');
          }
        });

        return { key: sortedBin.key, sortedBin };
      })
      .when('a value is added', ({ sortedBin }) => catchError(() => sortedBin.add(1)))
      .then('should throw', (_, error) => expect(error).toEqual(new Error('Artificial')))
      .and('should not add the value', ({ sortedBin }) => expect(sortedBin.values()).toEqual([]))
      .and('should not change the key', ({ key, sortedBin }) => expect(sortedBin.key).toBe(key));

    bdd
      .given('a mapper which is not a function', () => 1)
      .when('a sorted bin is constructed', mapper =>
        catchError(
          () =>
            new SortedBin<number, number>(compareNumber, {
              mapper
            } as unknown as SortedBinInit & { mapper: (value: number) => number })
        )
      )
      .then('should throw TypeError', (_, error) => expect(error).toBeInstanceOf(TypeError));
  },
  facility
);

scenario(
  'SortedBin typings',
  bdd => {
    bdd
      .given('a non-generic init without mapper', (): SortedBinInit => ({ maxQuorum: 2 }))
      .when('a sorted bin is constructed without mapper', init => new SortedBin<number>(compareNumber, init))
      .then('should have values of the same type', (_, sortedBin) => {
        const values: readonly (readonly number[])[] = sortedBin.values();

        expect(values).toEqual([]);
      });

    bdd
      .given(
        'a mapper',
        () =>
          (item: Item): string =>
            item.id
      )
      .when(
        'a sorted bin is constructed with mapper without type arguments',
        mapper => new SortedBin(compareItem, { mapper })
      )
      .then('should infer the mapped type', (_, sortedBin) => {
        const values: readonly (readonly string[])[] = sortedBin.values();

        expect(values).toEqual([]);
      });

    bdd
      .given('an init with mapper in a variable', () => ({ maxQuorum: 2, mapper: (item: Item): string => item.id }))
      .when('a sorted bin is constructed with the variable', init => {
        const sortedBin = new SortedBin(compareItem, init);

        sortedBin.add({ id: 'a', order: 1 });

        return sortedBin;
      })
      .then('should infer the mapped type', (_, sortedBin) => {
        const values: readonly (readonly string[])[] = sortedBin.values();

        expect(values).toEqual([['a']]);
      });

    bdd
      .given('nothing', () => {})
      .when('a sorted bin is constructed with incorrect typings', () => [
        // @ts-expect-error: mapper is required when the mapped type is specified.
        new SortedBin<number, string>(compareNumber),
        // @ts-expect-error: mapper is not allowed when the mapped type is not specified.
        new SortedBin<number>(compareNumber, { mapper: (value: number) => value })
      ])
      .then('should construct', (_, sortedBins) => expect(sortedBins).toHaveLength(2));
  },
  facility
);
