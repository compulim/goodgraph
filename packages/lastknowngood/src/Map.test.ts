import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkpoint, restore } from './checkpoint.ts';
import { OrderedMap, UnorderedMap } from './Map.ts';

const facility = { afterEach, beforeEach, describe, it };

type Entry = [string, number];

const ABC: readonly Entry[] = [
  ['a', 1],
  ['b', 2],
  ['c', 3]
];

/** Seeded pseudo-random number generator (mulberry32), returns an integer in [0, max). */
function createRandom(seed: number): (max: number) => number {
  return max => {
    seed = (seed + 0x6d2b79f5) | 0;

    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);

    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

    return Math.floor((((value ^ (value >>> 14)) >>> 0) / 4294967296) * max);
  };
}

function stringify(map: Map<number, number>): string {
  return JSON.stringify([...map]);
}

/** Runs random operations on the map and a native map side-by-side, returns mismatches. */
function fuzz(ordered: boolean, seed: number): string[] {
  const random = createRandom(seed);
  const initial: [number, number][] = [
    [0, 0],
    [1, 1],
    [2, 2]
  ];
  const map = ordered ? new OrderedMap(initial) : new UnorderedMap(initial);
  const mismatches: string[] = [];
  let native = new Map(initial);
  let snapshot = new Map(native);

  for (let step = 0; step < 2_000; step++) {
    const key = random(12);
    const value = random(3);
    const operation = random(100);
    let label: string;

    if (operation < 45) {
      label = `set(${key}, ${value})`;
      expect(map.set(key, value)).toBe(map);
      native.set(key, value);
    } else if (operation < 75) {
      label = `delete(${key})`;
      map.delete(key) !== native.delete(key) && mismatches.push(`${step}: return value of ${label}`);
    } else if (operation < 77) {
      label = 'clear()';
      map.clear();
      native.clear();
    } else if (operation < 88) {
      label = 'checkpoint()';
      checkpoint(map);
      snapshot = new Map(native);
    } else {
      label = 'restore()';
      restore(map);

      if (!ordered) {
        // Unordered: same entries, then continue with the order of the restored map.
        JSON.stringify([...map].sort()) !== JSON.stringify([...snapshot].sort()) &&
          mismatches.push(`${step}: entries after ${label}, got ${stringify(map)}, expected ${stringify(snapshot)}`);
        snapshot = new Map(map);
      }

      native = new Map(snapshot);
    }

    map.size !== native.size && mismatches.push(`${step}: size after ${label}`);
    map.get(key) !== native.get(key) && mismatches.push(`${step}: get(${key}) after ${label}`);
    stringify(map) !== stringify(native) &&
      mismatches.push(`${step}: iteration after ${label}, got ${stringify(map)}, expected ${stringify(native)}`);
  }

  return mismatches;
}

for (const [name, MapClass] of [
  ['OrderedMap', OrderedMap],
  ['UnorderedMap', UnorderedMap]
] as const) {
  scenario(
    `${name} behaves as native Map`,
    bdd => {
      bdd
        .given('a map of a, b, c', () => new MapClass(ABC))
        .when('it is read', () => {})
        .then('should be a genuine Map', map => {
          expect(map).toBeInstanceOf(Map);
          expect(map).toBeInstanceOf(UnorderedMap);
          expect(Object.prototype.toString.call(map)).toBe('[object Map]');
        })
        .and('Map.prototype methods should read the entries', map => {
          expect(Map.prototype.get.call(map, 'b')).toBe(2);
          expect(Array.from(Map.prototype.keys.call(map))).toEqual(['a', 'b', 'c']);
          expect(Reflect.get(Map.prototype, 'size', map)).toBe(3);
        })
        .and('should iterate via all iterators', map => {
          expect([...map]).toEqual(ABC);
          expect([...map.entries()]).toEqual(ABC);
          expect([...map.keys()]).toEqual(['a', 'b', 'c']);
          expect([...map.values()]).toEqual([1, 2, 3]);
        })
        .and('forEach() should pass value, key, map, and thisArg', map => {
          const calls: unknown[] = [];
          const thisArg = {};

          map.forEach(function (this: unknown, value, key, target) {
            calls.push([value, key, target === map, this === thisArg]);
          }, thisArg);

          expect(calls).toEqual([
            [1, 'a', true, true],
            [2, 'b', true, true],
            [3, 'c', true, true]
          ]);
        });

      bdd
        .given('a map of a, b, c', () => new MapClass(ABC))
        .when('a is updated to the same value, then b is updated and set back', map => {
          map.set('a', 1);
          map.set('b', 20);
          map.set('b', 2);
          restore(map);
        })
        .then('should keep the entries and order', map => expect([...map]).toEqual(ABC));

      bdd
        .given('a map of a, b, c', () => new MapClass(ABC))
        .when('restore() is called without checkpoint after changes', map => {
          map.set('d', 4);
          map.set('a', 10);
          map.delete('b');
          restore(map);
        })
        .then('should restore to entries passed to the constructor', map => expect([...map].sort()).toEqual(ABC));

      bdd
        .given('a map of a, b, c', () => new MapClass(ABC))
        .when('clear() is called, then restore()', map => {
          map.clear();
          map.set('z', 26);
          restore(map);
        })
        .then('should restore all entries', map => expect([...map].sort()).toEqual(ABC));

      bdd
        .given('a map with undefined value', () => new MapClass<string, undefined | number>([['a', undefined]]))
        .when('the value is updated, then restore() is called', map => {
          map.set('a', 1);
          restore(map);
        })
        .then('should have the key with undefined value', map => {
          expect(map.has('a')).toBe(true);
          expect(map.get('a')).toBeUndefined();
        });

      bdd
        .given('a map with key -0', () => new MapClass([[-0, 'zero']]))
        .when('key 0 is deleted, then restore() is called', map => {
          map.delete(0);
          restore(map);
        })
        .then('should have key +0', map => expect(Object.is([...map.keys()][0], 0)).toBe(true));

      bdd
        .given('nothing', () => {})
        .when('it is read', () => {})
        .then('constructor should throw on non-entry as native', () => {
          expect(() => new Map([1] as unknown as Entry[])).toThrow(TypeError);
          expect(() => new MapClass([1] as unknown as Entry[])).toThrow(TypeError);
        })
        .and('constructor should accept null and undefined', () => {
          expect(new MapClass(null).size).toBe(0);
          expect(new MapClass(undefined).size).toBe(0);
        })
        .and('getOrInsert() should only exist if supported by the platform', () =>
          expect('getOrInsert' in MapClass.prototype).toBe('getOrInsert' in Map.prototype)
        );

      bdd
        .given('a map of a, b, c', () => new MapClass(ABC))
        .when.oneOf([
          ['2,000 random operations with seed 1', () => fuzz(MapClass === OrderedMap, 1)],
          ['2,000 random operations with seed 2', () => fuzz(MapClass === OrderedMap, 2)],
          ['2,000 random operations with seed 3', () => fuzz(MapClass === OrderedMap, 3)]
        ])
        .then('should behave the same as native Map', (_, mismatches) => expect(mismatches).toEqual([]));
    },
    facility
  );
}

scenario(
  'OrderedMap keeps iteration order',
  bdd => {
    bdd
      .given('an ordered map of a, b, c after checkpoint', () => {
        const map = new OrderedMap(ABC);

        checkpoint(map);

        return map;
      })
      .when('a is deleted and re-set, d is set, b is updated, then restore() is called', map => {
        map.delete('a');
        map.set('a', 10);
        map.set('d', 4);
        map.set('b', 20);
        restore(map);
      })
      .then('should iterate in checkpointed order', map => {
        expect([...map]).toEqual(ABC);
        expect([...map.keys()]).toEqual(['a', 'b', 'c']);
        expect([...map.values()]).toEqual([1, 2, 3]);
        expect([...map.entries()]).toEqual(ABC);
      });
  },
  facility
);

scenario(
  'UnorderedMap does not keep iteration order on restore',
  bdd => {
    bdd
      .given('an unordered map of a, b, c', () => new UnorderedMap(ABC))
      .when('a is deleted, then restore() is called', map => {
        map.delete('a');
        restore(map);
      })
      .then('should restore a to the end', map =>
        expect([...map]).toEqual([
          ['b', 2],
          ['c', 3],
          ['a', 1]
        ])
      )
      .and('should not be an OrderedMap', map => expect(map).not.toBeInstanceOf(OrderedMap));
  },
  facility
);
