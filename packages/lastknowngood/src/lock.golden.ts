import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { LastKnownGoodArray } from './Array.ts';
import { checkpoint, lock, restore, unlock } from './checkpoint.ts';
import { UnorderedMap } from './Map.ts';
import { UnorderedSet } from './Set.ts';

scenario(
  'Golden stories of lock() and unlock()',
  bdd => {
    bdd
      .given('a set of 1', () => new UnorderedSet([1]))
      .when('lock() is called', set => lock(set))
      .then('add() should throw', set => assert.throws(() => set.add(2), TypeError))
      .and('checkpoint() should throw', set => assert.throws(() => checkpoint(set), TypeError))
      .and('restore() should throw', set => assert.throws(() => restore(set), TypeError))
      .and('should read 1', set => assert.deepEqual(Array.from(set), [1]))
      .when('unlock() is called, then 2 is added', set => {
        unlock(set);
        set.add(2);
      })
      .then('should read 1 and 2', set => assert.deepEqual(Array.from(set), [1, 2]))
      .and('lock() should throw because of unchecked changes', set => assert.throws(() => lock(set), TypeError))
      .when('checkpoint() is called, then lock() is called', set => {
        checkpoint(set);
        lock(set);
      })
      .then('add() should throw', set => assert.throws(() => set.add(3), TypeError))
      .and('should read 1 and 2', set => assert.deepEqual(Array.from(set), [1, 2]));

    bdd
      .given('a set of 1', () => new UnorderedSet([1]))
      .when('2 is added, then restore() is called, then lock() is called', set => {
        set.add(2);
        restore(set);
        lock(set);
      })
      .then('should read 1', set => assert.deepEqual(Array.from(set), [1]))
      .and('add() should throw', set => assert.throws(() => set.add(2), TypeError));

    bdd
      .given('a set of 1', () => new UnorderedSet([1]))
      .when('lock() is called twice', set => {
        lock(set);
        lock(set);
      })
      .then('add() should throw', set => assert.throws(() => set.add(2), TypeError))
      .when('unlock() is called twice', set => {
        unlock(set);
        unlock(set);
      })
      .then('add() should not throw', set => assert.doesNotThrow(() => set.add(2)));
  },
  { afterEach, beforeEach, describe, it }
);

scenario(
  'Golden stories of calls which could change a locked object',
  bdd => {
    bdd
      .given('a locked map of a = 1', () => {
        const map = new UnorderedMap([['a', 1]]);

        lock(map);

        return map;
      })
      .when('it is read', () => {})
      .then('set() of the same value should throw', map => assert.throws(() => map.set('a', 1), TypeError))
      .and('set() of a different value should throw', map => assert.throws(() => map.set('a', 2), TypeError))
      .and('delete() of a missing key should throw', map => assert.throws(() => map.delete('b'), TypeError))
      .and('should read a = 1', map => assert.deepEqual(Array.from(map), [['a', 1]]));

    bdd
      .given('a locked set of 1', () => {
        const set = new UnorderedSet([1]);

        lock(set);

        return set;
      })
      .when('it is read', () => {})
      .then('add() of an existing value should throw', set => assert.throws(() => set.add(1), TypeError))
      .and('delete() of a missing value should throw', set => assert.throws(() => set.delete(2), TypeError))
      .and('should read 1', set => assert.deepEqual(Array.from(set), [1]));

    bdd
      .given('a locked array of 1', () => {
        const array = LastKnownGoodArray.of(1);

        lock(array);

        return array;
      })
      .when('it is read', () => {})
      .then('assigning the same value should throw', array =>
        assert.throws(() => {
          array[0] = 1;
        }, TypeError)
      )
      .and('push() of nothing should throw', array => assert.throws(() => array.push(), TypeError))
      .and('unshift() of nothing should throw', array => assert.throws(() => array.unshift(), TypeError))
      .and('splice() of nothing should throw', array => assert.throws(() => array.splice(0, 0), TypeError))
      .and('sort() should throw', array => assert.throws(() => array.sort(), TypeError))
      .and('reverse() should throw', array => assert.throws(() => array.reverse(), TypeError))
      .and('fill() of an empty range should throw', array => assert.throws(() => array.fill(2, 1), TypeError))
      .and('copyWithin() of an empty range should throw', array =>
        assert.throws(() => array.copyWithin(0, 1), TypeError)
      )
      .and('should read 1', array => assert.deepEqual(Array.from(array), [1]));

    bdd
      .given('a locked empty array', () => {
        const array = new LastKnownGoodArray();

        lock(array);

        return array;
      })
      .when('it is read', () => {})
      .then('pop() should throw', array => assert.throws(() => array.pop(), TypeError))
      .and('shift() should throw', array => assert.throws(() => array.shift(), TypeError))
      .and('should be empty', array => assert.equal(array.length, 0));
  },
  { afterEach, beforeEach, describe, it }
);
