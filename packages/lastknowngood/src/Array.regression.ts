/// <reference types="node" />

// Regression tests: created in response to review comments or bugs found in self-review.

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { LastKnownGoodArray } from './Array.ts';
import { checkpoint, hasChanges, isLocked, lock, restore, unlock } from './checkpoint.ts';

const NodeTest = { afterEach, beforeEach, describe, it };

/** Calls the function and returns the error thrown, or `undefined` if it did not throw. */
function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }

  return undefined;
}

scenario(
  'lock() during length coercion must not allow truncation',
  bdd => {
    bdd
      .given('an array with [1]', () => LastKnownGoodArray.of(1))
      .when('length is set to an object which locks the array during coercion', array =>
        catchError(() =>
          Reflect.set(array, 'length', {
            valueOf() {
              lock(array);

              return 0;
            }
          })
        )
      )
      .then('should throw', (_, error) => assert.ok(error instanceof TypeError))
      .and('should be locked', array => assert.equal(isLocked(array), true))
      .and('should have values [1]', array => assert.deepEqual([...array], [1]));
  },
  NodeTest
);

scenario(
  'changes reverted manually are still changes',
  bdd => {
    bdd
      .given('an empty array', () => new LastKnownGoodArray<number>())
      .when('push(1) then pop() is called', array => {
        array.push(1);
        array.pop();
      })
      .then('should have changes', array => assert.equal(hasChanges(array), true))
      .when('lock() is called', array => catchError(() => lock(array)))
      .then('should throw', (_, error) => assert.ok(error instanceof TypeError))
      .and('should not be locked', array => assert.equal(isLocked(array), false));
  },
  NodeTest
);

scenario(
  'from() must validate the mapper like Array.from()',
  bdd => {
    bdd
      .given('a mapper of null', () => null)
      .when('from([1], null) is called', mapper =>
        catchError(() => LastKnownGoodArray.from([1], mapper as unknown as (value: number, index: number) => number))
      )
      .then('should throw', (_, error) => assert.ok(error instanceof TypeError));
  },
  NodeTest
);

scenario(
  'of() must construct the subclass with the item count like Array.of()',
  bdd => {
    bdd
      .given('a subclass which requires the length argument', () => {
        class SubArray<T> extends LastKnownGoodArray<T> {
          constructor(length: number) {
            if (typeof length !== 'number') {
              throw new TypeError('length must be a number.');
            }

            super(length);
          }
        }

        return SubArray;
      })
      .when('SubArray.of(1, 2) is called', SubArray => {
        let array: unknown[] | undefined;
        const error = catchError(() => (array = SubArray.of(1, 2)));

        return { array, error };
      })
      .then('should not throw', (_, { error }) => assert.equal(error, undefined))
      .and('should have values [1, 2]', (_, { array }) => assert.deepEqual(array && [...array], [1, 2]));
  },
  NodeTest
);

scenario(
  'from() and of() must define elements instead of invoking inherited setters',
  bdd => {
    bdd
      .given('a subclass with a setter on index 0', () => {
        class SubArray extends LastKnownGoodArray<number> {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          set 0(_: number) {}
        }

        return SubArray;
      })
      .when.oneOf([
        ['SubArray.from([42]) is called', SubArray => SubArray.from([42])],
        ['SubArray.of(42) is called', SubArray => SubArray.of(42)]
      ])
      .then('should have own element 42 at index 0', (_, array) => {
        assert.equal(Object.hasOwn(array, 0), true);
        assert.equal(array[0], 42);
      });
  },
  NodeTest
);

scenario(
  'from() must construct the subclass before consuming the source like Array.from()',
  bdd => {
    bdd
      .given('a subclass which throws on construction, and a mapper which counts calls', () => {
        class SubArray extends LastKnownGoodArray<number> {
          constructor() {
            throw new Error('Cannot construct.');

            // eslint-disable-next-line no-unreachable
            super();
          }
        }

        const mapperCalls: number[] = [];

        return { mapper: (value: number) => mapperCalls.push(value), mapperCalls, SubArray };
      })
      .when('SubArray.from([1], mapper) is called', ({ mapper, SubArray }) =>
        catchError(() => SubArray.from([1], mapper))
      )
      .then('should throw', (_, error) => assert.ok(error instanceof Error))
      .and('should not call the mapper', ({ mapperCalls }) => assert.deepEqual(mapperCalls, []));
  },
  NodeTest
);

scenario(
  'from() must read Symbol.iterator once like Array.from()',
  bdd => {
    bdd
      .given('an iterable which throws on the second read of Symbol.iterator', () => {
        let reads = 0;

        return {
          get [Symbol.iterator]() {
            if (reads++) {
              throw new Error('Symbol.iterator must be read once.');
            }

            return function* () {
              yield 1;
              yield 2;
            };
          }
        } as Iterable<number>;
      })
      .when('from() is called', iterable => {
        let array: unknown[] | undefined;
        const error = catchError(() => (array = LastKnownGoodArray.from(iterable)));

        return { array, error };
      })
      .then('should not throw', (_, { error }) => assert.equal(error, undefined))
      .and('should have values [1, 2]', (_, { array }) => assert.deepEqual(array && [...array], [1, 2]));
  },
  NodeTest
);

scenario(
  'from() and of() called on an unrelated constructor must construct with the length like native',
  bdd => {
    bdd
      .given('an unrelated constructor which records its arguments', () => {
        const constructorArgs: unknown[][] = [];

        function Result(this: unknown, ...args: unknown[]) {
          constructorArgs.push(args);
        }

        return { constructorArgs, Result };
      })
      .when.oneOf([
        ['of(1, 2) is called on it', ({ Result }) => void Reflect.apply(LastKnownGoodArray.of, Result, [1, 2])],
        [
          'from() is called on it with an array-like of length 2',
          ({ Result }) => void Reflect.apply(LastKnownGoodArray.from, Result, [{ 0: 1, 1: 2, length: 2 }])
        ]
      ])
      .then('should construct once with 2', ({ constructorArgs }) => assert.deepEqual(constructorArgs, [[2]]));
  },
  NodeTest
);

scenario(
  'from() and of() must not construct twice when the subclass constructor returns another object',
  bdd => {
    bdd
      .given('a subclass whose constructor returns a native array and counts calls', () => {
        const counter = { calls: 0 };

        class SubArray extends LastKnownGoodArray<number> {
          constructor() {
            super();
            counter.calls++;

            // eslint-disable-next-line no-constructor-return
            return [] as unknown as SubArray;
          }
        }

        return { counter, SubArray };
      })
      .when.oneOf([
        ['SubArray.of(1) is called', ({ SubArray }) => void SubArray.of(1)],
        ['SubArray.from([1]) is called', ({ SubArray }) => void SubArray.from([1])]
      ])
      .then('should construct once', ({ counter }) => assert.equal(counter.calls, 1));
  },
  NodeTest
);

scenario(
  'from() must write each mapped element before mapping the next like Array.from()',
  bdd => {
    bdd
      .given('a subclass which exposes its instance during construction', () => {
        const exposed: { destination?: LastKnownGoodArray<number> | undefined } = {};

        class SubArray extends LastKnownGoodArray<number> {
          constructor() {
            super();

            exposed.destination = this;
          }
        }

        return { exposed, SubArray };
      })
      .and.oneOf([
        [
          'an iterable source of 1, 2',
          precondition => ({ ...precondition, source: [1, 2] as Iterable<number> | ArrayLike<number> })
        ],
        [
          'an array-like source of 1, 2',
          precondition => ({
            ...precondition,
            source: { 0: 1, 1: 2, length: 2 } as Iterable<number> | ArrayLike<number>
          })
        ]
      ])
      .when('from() is called with a mapper which reads the destination', ({ exposed, source, SubArray }) => [
        ...SubArray.from(source, (value: number, index: number) => (index ? exposed.destination?.[0] : value))
      ])
      .then('should have values [1, 1]', (_, values) => assert.deepEqual(values, [1, 1]));
  },
  NodeTest
);

/** Creates a subclass which exposes its instance during construction. */
function createExposingSubArray() {
  const exposed: { destination?: LastKnownGoodArray<number> | undefined } = {};

  class SubArray extends LastKnownGoodArray<number> {
    constructor() {
      super();

      exposed.destination = this;
    }
  }

  return { exposed, SubArray };
}

scenario(
  'checkpoint operations must throw during initialization by from()',
  bdd => {
    bdd
      .given('a subclass which exposes its instance during construction', createExposingSubArray)
      .when.oneOf<{ error: unknown; values: unknown[] | undefined }>(
        (
          [
            ['checkpoint', checkpoint],
            ['hasChanges', hasChanges],
            ['isLocked', isLocked],
            ['lock', lock],
            ['restore', restore],
            ['unlock', unlock]
          ] as const
        ).map(([name, operation]) => [
          `from() is called with a mapper which calls ${name}() on the destination`,
          ({ exposed, SubArray }) => {
            const error = catchError(() =>
              SubArray.from([1], (value: number) => {
                exposed.destination && operation(exposed.destination);

                return value;
              })
            );

            return { error, values: exposed.destination && [...exposed.destination] };
          }
        ])
      )
      .then('should throw TypeError', (_, { error }) => assert.ok(error instanceof TypeError))
      .and('the destination should have no values', (_, { values }) => assert.deepEqual(values, []));
  },
  NodeTest
);

scenario(
  'an object not fully initialized by from() must not be a valid checkpoint target',
  bdd => {
    bdd
      .given('a subclass which exposes its instance during construction', createExposingSubArray)
      .when('from() is called with a mapper which throws on the second element', ({ exposed, SubArray }) => {
        catchError(() =>
          SubArray.from([1, 2], (value: number, index: number) => {
            if (index) {
              throw new Error('Mapper failed.');
            }

            return value;
          })
        );

        return exposed.destination;
      })
      .then('checkpoint() should throw TypeError', (_, destination) =>
        assert.throws(() => destination && checkpoint(destination), TypeError)
      )
      .and('hasChanges() should throw TypeError', (_, destination) =>
        assert.throws(() => destination && hasChanges(destination), TypeError)
      )
      .and('isLocked() should throw TypeError', (_, destination) =>
        assert.throws(() => destination && isLocked(destination), TypeError)
      )
      .and('lock() should throw TypeError', (_, destination) =>
        assert.throws(() => destination && lock(destination), TypeError)
      )
      .and('restore() should throw TypeError', (_, destination) =>
        assert.throws(() => destination && restore(destination), TypeError)
      )
      .and('unlock() should throw TypeError', (_, destination) =>
        assert.throws(() => destination && unlock(destination), TypeError)
      );
  },
  NodeTest
);

scenario(
  'from() must not close the iterator when reading the yielded value throws like Array.from()',
  bdd => {
    bdd
      .given('an iterable whose result value getter throws and which counts return() calls', () => {
        const counter = { closed: 0 };

        const iterable: Iterable<number> = {
          [Symbol.iterator]: () => ({
            next: () =>
              ({
                done: false,
                get value(): number {
                  throw new Error('Cannot read value.');
                }
              }) as IteratorResult<number>,
            return() {
              counter.closed++;

              return { done: true, value: undefined };
            }
          })
        };

        return { counter, iterable };
      })
      .when('from() is called', ({ iterable }) => catchError(() => LastKnownGoodArray.from(iterable)))
      .then('should throw the error from the value getter', (_, error) =>
        assert.equal((error as Error | undefined)?.message, 'Cannot read value.')
      )
      .and('should not close the iterator', ({ counter }) => assert.equal(counter.closed, 0));
  },
  NodeTest
);

scenario(
  'from() and of() must throw when the subclass constructor locks the instance',
  bdd => {
    bdd
      .given('a subclass which locks and exposes its instance during construction', () => {
        const exposed: { destination?: LastKnownGoodArray<number> | undefined } = {};

        class LockedSubArray extends LastKnownGoodArray<number> {
          constructor() {
            super();

            lock(this);
            exposed.destination = this;
          }
        }

        return { exposed, LockedSubArray };
      })
      .when.oneOf<{ error: unknown; values: unknown[] | undefined }>([
        [
          'from() is called with an iterable',
          ({ exposed, LockedSubArray }) => {
            const error = catchError(() => LockedSubArray.from([1, 2, 3]));

            return { error, values: exposed.destination && [...exposed.destination] };
          }
        ],
        [
          'from() is called with an array-like',
          ({ exposed, LockedSubArray }) => {
            const error = catchError(() => LockedSubArray.from({ 0: 1, 1: 2, 2: 3, length: 3 }));

            return { error, values: exposed.destination && [...exposed.destination] };
          }
        ],
        [
          'of() is called',
          ({ exposed, LockedSubArray }) => {
            const error = catchError(() => LockedSubArray.of(1, 2, 3));

            return { error, values: exposed.destination && [...exposed.destination] };
          }
        ]
      ])
      .then('should throw TypeError', (_, { error }) => assert.ok(error instanceof TypeError))
      .and('the locked instance should have no values', (_, { values }) => assert.deepEqual(values, []));
  },
  NodeTest
);
