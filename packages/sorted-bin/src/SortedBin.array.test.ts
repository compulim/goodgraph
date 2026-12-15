import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { getKey } from './getKey.ts';
import { SortedBin } from './SortedBin.ts';

const facility = { afterEach, beforeEach, describe, it };

type Operation = (array: unknown[]) => unknown;
type Outcome = { readonly errorType: unknown } | { readonly result: unknown };

const compareNumber = (x: number, y: number): number => x - y;

/** Values in the order they are added, which will be sorted and chunked into bins of `[[1, 2], [2, 3, 4], [5, 6]]`. */
const VALUES: readonly number[] = Object.freeze([6, 2, 4, 1, 3, 5, 2]);
const EXPECTED_BINS: readonly (readonly number[])[] = Object.freeze([
  Object.freeze([1, 2]),
  Object.freeze([2, 3, 4]),
  Object.freeze([5, 6])
]);

function createSortedBin(): SortedBin<number> {
  const sortedBin = new SortedBin<number>(compareNumber, { maxQuorum: 3 });

  for (const value of VALUES) {
    sortedBin.add(value);
  }

  return sortedBin;
}

/** Runs the operation, returns the result, or the type of error thrown. */
function run(operation: Operation, array: readonly unknown[]): Outcome {
  try {
    return { result: operation(array as unknown[]) };
  } catch (error) {
    return { errorType: (error as object).constructor };
  }
}

/** Asserts the array is the same as the expected array, including length and own keys (i.e. no holes). */
function expectSameAsArray(actual: readonly unknown[], expected: readonly unknown[]): void {
  expect(Array.isArray(actual)).toBe(true);
  expect(actual).toHaveLength(expected.length);
  expect(Reflect.ownKeys(actual)).toEqual(Reflect.ownKeys(expected));
  expect([...actual]).toEqual([...expected]);
}

/**
 * Operations covering every function of `Array.prototype`. Operations which modify the array are expected to throw,
 * the same as a frozen array.
 *
 * Name of operations must start with the name of the function, followed by `(`, e.g. `at(1)`.
 */
const ARRAY_PROTOTYPE_OPERATIONS: readonly (readonly [string, Operation])[] = Object.freeze([
  ['at(1)', array => array.at(1)],
  ['at(-1)', array => array.at(-1)],
  ['concat()', array => array.concat()],
  ['concat([9], 10)', array => array.concat([9], 10)],
  ['copyWithin(0, 1)', array => array.copyWithin(0, 1)],
  ['copyWithin(0, 0, 0)', array => array.copyWithin(0, 0, 0)],
  ['entries()', array => [...array.entries()]],
  ['every()', array => array.every(value => value)],
  ['every() with array argument', array => array.every((value, index, array) => array[index] === value)],
  ['fill(0)', array => array.fill(0)],
  ['fill(0, 1, 1)', array => array.fill(0, 1, 1)],
  ['filter()', array => array.filter((_, index) => index % 2)],
  ['find()', array => array.find((_, index) => index === 1)],
  ['findIndex()', array => array.findIndex((_, index) => index === 1)],
  ['findLast()', array => array.findLast((_, index) => index === 1)],
  ['findLastIndex()', array => array.findLastIndex((_, index) => index === 1)],
  ['flat()', array => array.flat()],
  ['flat(Infinity)', array => array.flat(Infinity)],
  ['flatMap()', array => array.flatMap(value => value)],
  [
    'forEach()',
    array => {
      const values: unknown[] = [];

      array.forEach((value, index) => values.push([index, value]));

      return values;
    }
  ],
  ['includes(2)', array => array.includes(2)],
  ['includes(99)', array => array.includes(99)],
  ['indexOf(2)', array => array.indexOf(2)],
  ['indexOf(array[1])', array => array.indexOf(array[1])],
  ['join()', array => array.join()],
  ['join("|")', array => array.join('|')],
  ['keys()', array => [...array.keys()]],
  ['lastIndexOf(2)', array => array.lastIndexOf(2)],
  ['lastIndexOf(array[1])', array => array.lastIndexOf(array[1])],
  ['map()', array => array.map((value, index) => [index, value])],
  ['pop()', array => array.pop()],
  ['push(9)', array => array.push(9)],
  ['push()', array => array.push()],
  ['reduce()', array => array.reduce((previous: unknown[], value) => [...previous, value], [])],
  ['reduceRight()', array => array.reduceRight((previous: unknown[], value) => [...previous, value], [])],
  ['reverse()', array => array.reverse()],
  ['shift()', array => array.shift()],
  ['slice()', array => array.slice()],
  ['slice(1, -1)', array => array.slice(1, -1)],
  ['some()', array => array.some((_, index) => index === 2)],
  ['sort()', array => array.sort()],
  ['sort() with comparator', array => array.sort(() => -1)],
  ['splice(0, 0)', array => array.splice(0, 0)],
  ['splice(1, 1)', array => array.splice(1, 1)],
  ['splice(1, 0, 9)', array => array.splice(1, 0, 9)],
  ['toLocaleString()', array => array.toLocaleString()],
  ['toReversed()', array => array.toReversed()],
  ['toSorted()', array => array.toSorted()],
  ['toSorted() with comparator', array => array.toSorted(() => -1)],
  ['toSpliced(1, 1, 9)', array => array.toSpliced(1, 1, 9)],
  ['toString()', array => array.toString()],
  ['unshift(9)', array => array.unshift(9)],
  ['unshift()', array => array.unshift()],
  ['values()', array => [...array.values()]],
  ['with(1, 9)', array => array.with(1, 9)],
  ['[Symbol.iterator]()', array => [...array[Symbol.iterator]()]]
]);

/** Other operations which take an array, e.g. generic functions and syntax. */
const OTHER_OPERATIONS: readonly (readonly [string, Operation])[] = Object.freeze([
  ['Array.from()', array => Array.from(array)],
  ['Array.isArray()', array => Array.isArray(array)],
  ['Array.prototype.flat.call()', array => Array.prototype.flat.call(array)],
  ['Array.prototype.includes.call()', array => Array.prototype.includes.call(array, 2)],
  ['[].concat()', array => ([] as unknown[]).concat(array)],
  ['JSON.stringify()', array => JSON.stringify(array)],
  ['Object.entries()', array => Object.entries(array)],
  ['Object.keys()', array => Object.keys(array)],
  ['Reflect.ownKeys()', array => Reflect.ownKeys(array)],
  ['spread', array => [...array]],
  [
    'destructure',
    array => {
      const [first, ...rest] = array;

      return { first, rest };
    }
  ],
  [
    'for...in',
    array => {
      const keys: string[] = [];

      for (const key in array) {
        keys.push(key);
      }

      return keys;
    }
  ],
  ['length', array => array.length],
  ['setting an element', array => (array[0] = 9)],
  ['setting an element at length', array => (array[array.length] = 9)],
  ['setting "length"', array => (array.length = 0)],
  ['deleting an element', array => delete array[0]],
  ['defining an element', array => Object.defineProperty(array, 0, { value: 9 })],
  ['Object.assign()', array => Object.assign(array, [9])],
  ['Object.setPrototypeOf()', array => Object.setPrototypeOf(array, null)]
]);

scenario(
  'Operations on arrays returned by SortedBin',
  bdd => {
    bdd
      .given('a sorted bin', createSortedBin)
      .when('it is read', () => {})
      .then('should have bins of [[1, 2], [2, 3, 4], [5, 6]]', sortedBin =>
        expect(sortedBin.values()).toEqual(EXPECTED_BINS)
      )
      .and('should cover every function of Array.prototype', () => {
        const names = [
          ...Object.getOwnPropertyNames(Array.prototype)
            .filter(name => name !== 'constructor' && typeof Reflect.get(Array.prototype, name) === 'function')
            .map(name => `${name}(`),
          '[Symbol.iterator]('
        ];

        expect(names.filter(name => !ARRAY_PROTOTYPE_OPERATIONS.some(([key]) => key.startsWith(name)))).toEqual([]);
      })
      .and('should support Array.prototype.flat()', sortedBin =>
        expect(Array.prototype.flat.call(sortedBin.values())).toEqual([1, 2, 2, 3, 4, 5, 6])
      )
      .and('should support values().flat()', sortedBin =>
        expect(sortedBin.values().flat()).toEqual([1, 2, 2, 3, 4, 5, 6])
      );

    for (const [level, getArray, expected] of [
      ['bins', (sortedBin: SortedBin<number>) => sortedBin.values(), EXPECTED_BINS],
      ['a bin', (sortedBin: SortedBin<number>) => sortedBin.values()[1] ?? [], EXPECTED_BINS[1] ?? []]
    ] as const) {
      bdd
        .given(`${level} of a sorted bin`, () => {
          const sortedBin = createSortedBin();
          const array: readonly unknown[] = getArray(sortedBin);

          return { array, key: getKey(array), sortedBin, sortedBinKey: sortedBin.key };
        })

        .when.oneOf(
          [...ARRAY_PROTOTYPE_OPERATIONS, ...OTHER_OPERATIONS].map(([name, operation]) => [
            name,
            ({ array }) => ({ actual: run(operation, array), expected: run(operation, expected) })
          ])
        )

        .then('should behave the same as a frozen array', (_, { actual, expected }) => expect(actual).toEqual(expected))
        .and('should not modify the array', ({ array }) => expectSameAsArray(array, expected))
        .and('should not modify the sorted bin', ({ sortedBin }) => expect(sortedBin.values()).toEqual(EXPECTED_BINS))
        .and('should not change the key', ({ array, key }) => expect(getKey(array)).toBe(key))
        .and('should not change the key of the sorted bin', ({ sortedBin, sortedBinKey }) =>
          expect(sortedBin.key).toBe(sortedBinKey)
        );
    }
  },
  facility
);
