import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkpoint, lock, restore, unlock } from './checkpoint.ts';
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
