import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { LastKnownGoodArray } from './Array.ts';
import { checkpoint, restore } from './checkpoint.ts';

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

/** Describes elements and holes of the array. */
function describeArray(array: readonly unknown[]): string {
  return JSON.stringify({ keys: Object.keys(array), length: array.length, values: Object.values(array) });
}

/** Runs random operations on the array and a native array side-by-side, returns mismatches. */
function fuzz(seed: number): string[] {
  const random = createRandom(seed);
  const array = new LastKnownGoodArray<number>(1, 2, 3);
  const mismatches: string[] = [];
  let native = [1, 2, 3];
  let snapshot = native.slice();

  // Each operation receives the same pre-generated random arguments for both arrays.
  const operations: readonly ((array: number[], a: number, b: number, c: number) => unknown)[] = [
    (array, a) => array.push(a),
    array => array.pop(),
    array => array.shift(),
    (array, a) => array.unshift(a),
    (array, a, b, c) => array.splice(b % 8, c % 3, a),
    array => array.reverse(),
    array => array.sort((x, y) => x - y),
    (array, a, b, c) => array.fill(a, b % 4, c % 8),
    (array, _, b, c) => array.copyWithin(b % 4, c % 4),
    (array, a, b) => (array[b % 12] = a),
    (array, _, b) => delete array[b % 8],
    (array, _, b) => (array.length = b % 10)
  ];

  for (let step = 0; step < 2_000; step++) {
    const operation = random(operations.length + 3);
    let label: string;

    if (operation < operations.length) {
      const run = operations[operation] as (array: number[], a: number, b: number, c: number) => unknown;
      const args = [random(100), random(100), random(100)] as const;
      const result = run(array, ...args);
      const nativeResult = run(native, ...args);

      label = `operation #${operation}(${args.join(', ')})`;

      JSON.stringify(result === array ? native : result) !== JSON.stringify(nativeResult) &&
        mismatches.push(`${step}: return value of ${label}`);
    } else if (operation < operations.length + 2) {
      label = 'checkpoint()';
      checkpoint(array);
      snapshot = native.slice();
    } else {
      label = 'restore()';
      restore(array);
      native = snapshot.slice();
    }

    describeArray(array) !== describeArray(native) &&
      mismatches.push(`${step}: after ${label}, got ${describeArray(array)}, expected ${describeArray(native)}`);
  }

  return mismatches;
}

scenario(
  'Array behaves as native array',
  bdd => {
    bdd
      .given('an array of 1, 2, 3', () => new LastKnownGoodArray(1, 2, 3))
      .when('it is read', () => {})
      .then('should be a genuine array', array => {
        expect(Array.isArray(array)).toBe(true);
        expect(array).toBeInstanceOf(Array);
        expect(array).toBeInstanceOf(LastKnownGoodArray);
        expect(Object.prototype.toString.call(array)).toBe('[object Array]');
      })
      .and('should read elements', array => {
        expect(array.length).toBe(3);
        expect(array[1]).toBe(2);
        expect([...array]).toEqual([1, 2, 3]);
        expect(Object.keys(array)).toEqual(['0', '1', '2']);
        expect(JSON.stringify(array)).toBe('[1,2,3]');
      })
      .and('methods creating new arrays should return native arrays', array => {
        expect(array.map(value => value * 2).constructor).toBe(Array);
        expect(array.filter(Boolean).constructor).toBe(Array);
        expect(array.slice().constructor).toBe(Array);
        expect(array.concat([4]).constructor).toBe(Array);
      });

    bdd
      .given('nothing', () => {})
      .when('it is read', () => {})
      .then('constructor should have the same signature as Array', () => {
        expect(new LastKnownGoodArray().length).toBe(0);
        expect(new LastKnownGoodArray(3).length).toBe(3);
        expect(0 in new LastKnownGoodArray(3)).toBe(false);
        expect([...new LastKnownGoodArray('a')]).toEqual(['a']);
        expect([...new LastKnownGoodArray(1, 2)]).toEqual([1, 2]);
        expect(() => new LastKnownGoodArray(-1)).toThrow(RangeError);
      });

    bdd
      .given('arrays created by from() and of()', () => ({
        fromArray: LastKnownGoodArray.from([1, 2]),
        mappedArray: LastKnownGoodArray.from([1, 2], value => value * 10),
        ofArray: LastKnownGoodArray.of(3, 4)
      }))
      .when('they are modified, then restore() is called', ({ fromArray, mappedArray, ofArray }) => {
        for (const array of [fromArray, mappedArray, ofArray]) {
          array.push(99);
          array[0] = 0;
          restore(array);
        }
      })
      .then('should restore to created elements', ({ fromArray, mappedArray, ofArray }) => {
        expect(fromArray).toBeInstanceOf(LastKnownGoodArray);
        expect([...fromArray]).toEqual([1, 2]);
        expect([...mappedArray]).toEqual([10, 20]);
        expect([...ofArray]).toEqual([3, 4]);
      });

    bdd
      .given('a subclass', () => class SubArray<T> extends LastKnownGoodArray<T> {})
      .when('from() and of() are called on the subclass and on a non-subclass', SubArray => ({
        fromArray: SubArray.from(new Set([1, 2])),
        nonSubclassArray: Reflect.apply(LastKnownGoodArray.from, Array, [[1, 2]]) as unknown,
        ofArray: SubArray.of(3, 4)
      }))
      .then('should create instances of the subclass', (SubArray, { fromArray, ofArray }) => {
        expect(fromArray).toBeInstanceOf(SubArray);
        expect([...fromArray]).toEqual([1, 2]);
        expect(ofArray).toBeInstanceOf(SubArray);
        expect([...ofArray]).toEqual([3, 4]);
      })
      .and('should create native array for non-subclass', (_, { nonSubclassArray }) => {
        expect(nonSubclassArray).not.toBeInstanceOf(LastKnownGoodArray);
        expect(nonSubclassArray).toEqual([1, 2]);
      });

    bdd
      .given('an array of 1, 2, 3', () => new LastKnownGoodArray(1, 2, 3))
      .when('restore() is called without checkpoint after changes', array => {
        array.push(4);
        array[0] = 0;
        restore(array);
      })
      .then('should restore to elements passed to the constructor', array => expect([...array]).toEqual([1, 2, 3]));

    bdd
      .given('a large sparse array after checkpoint', () => {
        const array = new LastKnownGoodArray<number>();

        array[0] = 1;
        array[1_000_000] = 2;
        checkpoint(array);

        return array;
      })
      .when('it is truncated, then restore() is called', array => {
        array.length = 0;
        restore(array);
      })
      .then('should restore the elements and holes', array => {
        expect(array.length).toBe(1_000_001);
        expect(Object.keys(array)).toEqual(['0', '1000000']);
      });

    bdd
      .given('an array of 1, 2, 3', () => new LastKnownGoodArray(1, 2, 3))
      .when('it is read', () => {})
      .then('setting non-index property should throw', array =>
        expect(() => Object.assign(array, { value: 1 })).toThrow(TypeError)
      )
      .and('defining accessor should throw', array =>
        expect(() => Object.defineProperty(array, 0, { get: () => 1 })).toThrow(TypeError)
      )
      .and('defining non-writable element should throw', array =>
        expect(() => Object.defineProperty(array, 0, { value: 1, writable: false })).toThrow(TypeError)
      )
      .and('Object.freeze() should throw', array => expect(() => Object.freeze(array)).toThrow(TypeError))
      .and('Object.setPrototypeOf() should throw', array =>
        expect(() => Object.setPrototypeOf(array, null)).toThrow(TypeError)
      )
      .and('making length non-writable should throw', array =>
        expect(() => Object.defineProperty(array, 'length', { writable: false })).toThrow(TypeError)
      );

    bdd
      .given('an array of 1, 2, 3', () => new LastKnownGoodArray(1, 2, 3))
      .when('elements are defined via Object.defineProperty() and length, then restore() is called', array => {
        Object.defineProperty(array, 1, { value: 20 });
        Object.defineProperty(array, 'length', { value: 1 });
        restore(array);
      })
      .then('should restore elements', array => expect([...array]).toEqual([1, 2, 3]));

    bdd
      .given('an object inheriting from an array', () => {
        const array = new LastKnownGoodArray(1, 2, 3);

        return { array, child: Object.create(array) as number[] };
      })
      .when('an element is set on the child', ({ child }) => {
        child[0] = 10;
      })
      .then('should not modify the array', ({ array }) => expect([...array]).toEqual([1, 2, 3]));

    bdd
      .given('an array of 1, 2', () => new LastKnownGoodArray(1, 2))
      .when.oneOf([
        ['2,000 random operations with seed 1', () => fuzz(1)],
        ['2,000 random operations with seed 2', () => fuzz(2)],
        ['2,000 random operations with seed 3', () => fuzz(3)]
      ])
      .then('should behave the same as native array', (_, mismatches) => expect(mismatches).toEqual([]));
  },
  facility
);
