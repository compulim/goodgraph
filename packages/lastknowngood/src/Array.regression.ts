/// <reference types="node" />

// Regression tests: created in response to review comments or bugs found in self-review.
// Scenarios passed with `NodeTestTodo` are known bugs which are not fixed yet, they are reported but do not fail the run.

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { LastKnownGoodArray } from './Array.ts';
import { hasChanges, isLocked, lock } from './checkpoint.ts';

const NodeTest = { afterEach, beforeEach, describe, it };
const NodeTestTodo = { afterEach, beforeEach, describe: describe.todo, it };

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
  NodeTestTodo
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
  NodeTestTodo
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
  NodeTestTodo
);
