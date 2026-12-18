import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkpoint, restore } from './checkpoint.ts';
import { OrderedSet, UnorderedSet } from './Set.ts';

const facility = { afterEach, beforeEach, describe, it };

/** Seeded pseudo-random number generator (mulberry32), returns an integer in [0, max). */
function createRandom(seed: number): (max: number) => number {
  return max => {
    seed = (seed + 0x6d2b79f5) | 0;

    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);

    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

    return Math.floor((((value ^ (value >>> 14)) >>> 0) / 4294967296) * max);
  };
}

/** Runs random operations on the set and a native set side-by-side, returns mismatches. */
function fuzz(ordered: boolean, seed: number): string[] {
  const random = createRandom(seed);
  const set = ordered ? new OrderedSet([0, 1, 2, 3]) : new UnorderedSet([0, 1, 2, 3]);
  const mismatches: string[] = [];
  let native = new Set([0, 1, 2, 3]);
  let snapshot = new Set(native);

  for (let step = 0; step < 2_000; step++) {
    const value = random(12);
    const operation = random(100);
    let label: string;

    if (operation < 40) {
      label = `add(${value})`;
      expect(set.add(value)).toBe(set);
      native.add(value);
    } else if (operation < 75) {
      label = `delete(${value})`;
      set.delete(value) !== native.delete(value) && mismatches.push(`${step}: return value of ${label}`);
    } else if (operation < 77) {
      label = 'clear()';
      set.clear();
      native.clear();
    } else if (operation < 88) {
      label = 'checkpoint()';
      checkpoint(set);
      snapshot = new Set(native);
    } else {
      label = 'restore()';
      restore(set);

      if (!ordered) {
        // Unordered: same values, then continue with the order of the restored set.
        [...set].sort().join() !== [...snapshot].sort().join() &&
          mismatches.push(`${step}: values after ${label}, got ${[...set]}, expected ${[...snapshot]}`);
        snapshot = new Set(set);
      }

      native = new Set(snapshot);
    }

    set.size !== native.size && mismatches.push(`${step}: size after ${label}`);
    [...set].join() !== [...native].join() &&
      mismatches.push(`${step}: iteration after ${label}, got ${[...set]}, expected ${[...native]}`);
  }

  return mismatches;
}

for (const [name, SetClass] of [
  ['OrderedSet', OrderedSet],
  ['UnorderedSet', UnorderedSet]
] as const) {
  scenario(
    `${name} behaves as native Set`,
    bdd => {
      bdd
        .given('a set of 1, 2, 3', () => new SetClass([1, 2, 3]))
        .when('it is read', () => {})
        .then('should be a genuine Set', set => {
          expect(set).toBeInstanceOf(Set);
          expect(set).toBeInstanceOf(UnorderedSet);
          expect(Object.prototype.toString.call(set)).toBe('[object Set]');
        })
        .and('Set.prototype methods should read the values', set => {
          expect(Set.prototype.has.call(set, 2)).toBe(true);
          expect(Array.from(Set.prototype.values.call(set))).toEqual([1, 2, 3]);
          expect(Reflect.get(Set.prototype, 'size', set)).toBe(3);
        })
        .and('should iterate via all iterators', set => {
          expect([...set]).toEqual([1, 2, 3]);
          expect([...set.keys()]).toEqual([1, 2, 3]);
          expect([...set.values()]).toEqual([1, 2, 3]);
          expect([...set.entries()]).toEqual([
            [1, 1],
            [2, 2],
            [3, 3]
          ]);
        })
        .and('forEach() should pass value, value, set, and thisArg', set => {
          const calls: unknown[] = [];
          const thisArg = {};

          set.forEach(function (this: unknown, value, value2, target) {
            calls.push([value, value2, target === set, this === thisArg]);
          }, thisArg);

          expect(calls).toEqual([
            [1, 1, true, true],
            [2, 2, true, true],
            [3, 3, true, true]
          ]);
        })
        .and('set methods should work', set => {
          const native = new Set([1, 2, 3]);

          for (const other of [new Set([4]), new Set([3, 2]), new Set([3, 2, 1, 0]), new Set([3, 4])]) {
            expect([...set.union(other)]).toEqual([...native.union(other)]);
            expect([...set.intersection(other)]).toEqual([...native.intersection(other)]);
            expect([...set.difference(other)]).toEqual([...native.difference(other)]);
            expect([...set.symmetricDifference(other)]).toEqual([...native.symmetricDifference(other)]);
          }

          expect(set.isSubsetOf(new Set([1, 2, 3, 4]))).toBe(true);
          expect(new Set([1]).isSubsetOf(set)).toBe(true);
        });

      bdd
        .given('a set of -0 and NaN', () => new SetClass([-0, NaN]))
        .when('-0 and NaN are deleted, then restored', set => {
          set.delete(0);
          set.delete(NaN);
          restore(set);
        })
        .then('should have +0 and NaN', set => {
          expect(Object.is([...set][0], 0) || Object.is([...set][1], 0)).toBe(true);
          expect(set.has(NaN)).toBe(true);
          expect(set.size).toBe(2);
        });

      bdd
        .given('a set of 1, 2, 3', () => new SetClass([1, 2, 3]))
        .when('restore() is called without checkpoint after changes', set => {
          set.add(4);
          set.delete(1);
          restore(set);
        })
        .then('should restore to values passed to the constructor', set => expect([...set].sort()).toEqual([1, 2, 3]));

      bdd
        .given('a set of 1, 2, 3', () => new SetClass([1, 2, 3]))
        .when('clear() is called, then restore()', set => {
          set.clear();
          set.add(9);
          restore(set);
        })
        .then('should restore all values', set => expect([...set].sort()).toEqual([1, 2, 3]));

      bdd
        .given('a set of 1, 2, 3', () => new SetClass([1, 2, 3]))
        .when('1 is deleted and re-added, then checkpoint() and restore()', set => {
          set.delete(1);
          set.add(1);
          checkpoint(set);
          restore(set);
        })
        .then('should keep the order at checkpoint', set => expect([...set]).toEqual([2, 3, 1]));

      bdd
        .given('nothing', () => {})
        .when('it is read', () => {})
        .then('constructor should throw on non-iterable as native', () => {
          expect(() => new Set(1 as unknown as number[])).toThrow(TypeError);
          expect(() => new SetClass(1 as unknown as number[])).toThrow(TypeError);
        })
        .and('constructor should accept null and undefined', () => {
          expect(new SetClass(null).size).toBe(0);
          expect(new SetClass(undefined).size).toBe(0);
        })
        .and('operations should be exposed via global symbols', () => {
          expect(typeof Reflect.get(SetClass.prototype, Symbol.for('@compulim/lastknowngood/checkpoint'))).toBe(
            'function'
          );
          expect(typeof Reflect.get(SetClass.prototype, Symbol.for('@compulim/lastknowngood/restore'))).toBe(
            'function'
          );
        })
        .and('operations called on other objects should throw TypeError', () => {
          const operation = Reflect.get(SetClass.prototype, Symbol.for('@compulim/lastknowngood/checkpoint'));

          expect(() => operation.call(new Set())).toThrow(TypeError);
        });

      bdd
        .given('a set of 1, 2', () => new SetClass([1, 2]))
        .when.oneOf([
          ['2,000 random operations with seed 1', () => fuzz(SetClass === OrderedSet, 1)],
          ['2,000 random operations with seed 2', () => fuzz(SetClass === OrderedSet, 2)],
          ['2,000 random operations with seed 3', () => fuzz(SetClass === OrderedSet, 3)]
        ])
        .then('should behave the same as native Set', (_, mismatches) => expect(mismatches).toEqual([]));
    },
    facility
  );
}

scenario(
  'OrderedSet keeps iteration order',
  bdd => {
    bdd
      .given('an ordered set of 1 to 5 after checkpoint', () => {
        const set = new OrderedSet([1, 2, 3, 4, 5]);

        checkpoint(set);

        return set;
      })
      .when('2 and 4 are deleted, 6 is added, then restore() is called', set => {
        set.delete(2);
        set.delete(4);
        set.add(6);
        restore(set);
      })
      .then('should iterate in checkpointed order', set => expect([...set]).toEqual([1, 2, 3, 4, 5]))
      .and('union() should be in checkpointed order', set =>
        expect([...set.union(new Set([0]))]).toEqual([1, 2, 3, 4, 5, 0])
      )
      .and('forEach() should be in checkpointed order', set => {
        const values: number[] = [];

        set.forEach(value => values.push(value));

        expect(values).toEqual([1, 2, 3, 4, 5]);
      });

    bdd
      .given('an ordered set of 1 to 5 after checkpoint', () => {
        const set = new OrderedSet([1, 2, 3, 4, 5]);

        checkpoint(set);

        return set;
      })
      .when('2 is deleted, restored, then changed before iteration', set => {
        set.delete(2);
        restore(set);
        set.delete(3);
        set.add(6);
        set.delete(1);
        set.add(1);
      })
      .then('should iterate as if the order was restored immediately', set =>
        expect([...set]).toEqual([2, 4, 5, 6, 1])
      );

    bdd
      .given('an ordered set of 1 to 5 after checkpoint', () => {
        const set = new OrderedSet([1, 2, 3, 4, 5]);

        checkpoint(set);

        return set;
      })
      .when('2 is deleted, restored, 6 is added, then checkpoint() and restore() before iteration', set => {
        set.delete(2);
        restore(set);
        set.add(6);
        checkpoint(set);
        set.delete(1);
        restore(set);
      })
      .then('should iterate in checkpointed order', set => expect([...set]).toEqual([1, 2, 3, 4, 5, 6]));

    bdd
      .given('a subclass of OrderedSet', () => {
        class MySet<T> extends OrderedSet<T> {}

        return new MySet([1, 2, 3]);
      })
      .when('1 is deleted, then restore() is called', set => {
        set.delete(1);
        restore(set);
      })
      .then('should keep iteration order', set => expect([...set]).toEqual([1, 2, 3]));
  },
  facility
);

scenario(
  'UnorderedSet does not keep iteration order on restore',
  bdd => {
    bdd
      .given('an unordered set of 1, 2, 3', () => new UnorderedSet([1, 2, 3]))
      .when('1 is deleted, then restore() is called', set => {
        set.delete(1);
        restore(set);
      })
      .then('should restore 1 to the end', set => expect([...set]).toEqual([2, 3, 1]))
      .and('should not be an OrderedSet', set => expect(set).not.toBeInstanceOf(OrderedSet));
  },
  facility
);
