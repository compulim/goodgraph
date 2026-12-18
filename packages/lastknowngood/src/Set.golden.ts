import { scenario } from '@testduet/given-when-then';
import assert from 'assert';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkpoint, restore } from './checkpoint.ts';
import { OrderedSet, UnorderedSet } from './Set.ts';

scenario(
  'Golden stories of UnorderedSet',
  bdd => {
    bdd
      .given('an empty set', () => new UnorderedSet<number>())
      .when('1 and 2 are added without checkpoint', set => {
        set.add(1);
        set.add(2);
      })
      .then('should read 1 and 2', set => {
        expect(set.has(1)).toBe(true);
        expect(set.has(2)).toBe(true);
        expect(Array.from(set)).toEqual([1, 2]);
      })
      .when('checkpoint() is called', set => checkpoint(set))
      .then('should read 1 and 2', set => {
        expect(set.has(1)).toBe(true);
        expect(set.has(2)).toBe(true);
        expect(set.has(3)).toBe(false);
        expect(Array.from(set)).toEqual([1, 2]);
      })
      .when('restore() is called without changes', set => restore(set))
      .then('should read 1 and 2', set => {
        expect(set.has(1)).toBe(true);
        expect(set.has(2)).toBe(true);
        expect(set.has(3)).toBe(false);
        expect(Array.from(set)).toEqual([1, 2]);
      })
      .when('1 is deleted', set => set.delete(1))
      .then('should read 1 only', set => {
        expect(set.has(1)).toBe(false);
        expect(set.has(2)).toBe(true);
        expect(set.has(3)).toBe(false);
        expect(Array.from(set)).toEqual([2]);
      })
      .when('3 is added', set => set.add(3))
      .then('should read 1 and 3', set => {
        expect(set.has(1)).toBe(false);
        expect(set.has(2)).toBe(true);
        expect(set.has(3)).toBe(true);
        expect(Array.from(set)).toEqual([2, 3]);
      })
      .when('restore() is called', set => restore(set))
      .then('should revert back to the last checkpoint', set => {
        expect(set.has(1)).toBe(true);
        expect(set.has(2)).toBe(true);
        expect(set.has(3)).toBe(false);
        expect(Array.from(set)).toEqual([2, 1]); // We ignore order, [2, 1] is good.
      })
      .when('add(4) is called', set => set.add(4))
      .then('should append 4', set => {
        expect(set.has(1)).toBe(true);
        expect(set.has(2)).toBe(true);
        expect(set.has(3)).toBe(false);
        expect(set.has(4)).toBe(true);
        assert.deepEqual(Array.from(set), [2, 1, 4]); // We ignore order, [2, 1, 4] is good.
      });

    bdd
      .given('a set of 1 after checkpoint', () => {
        const set = new UnorderedSet<number>();

        set.add(1);
        checkpoint(set);

        return set;
      })
      .when('2 is added, checkpoint, 3 is added, then restore() is called', set => {
        set.add(2);
        checkpoint(set);
        set.add(3);
        restore(set);
      })
      .then('should only keep the last checkpoint', set => {
        expect(set.has(1)).toBe(true);
        expect(set.has(2)).toBe(true);
        expect(set.has(3)).toBe(false);
      })
      .when('restore() is called again', set => restore(set))
      .then('should be no-op', set => {
        expect(set.has(1)).toBe(true);
        expect(set.has(2)).toBe(true);
        expect(set.has(3)).toBe(false);
      });
  },
  { afterEach, beforeEach, describe, it }
);

scenario(
  'Golden stories of OrderedSet',
  bdd => {
    bdd
      .given('a set of 1, 2, 3 after checkpoint', () => {
        const set = new OrderedSet([1, 2, 3]);

        checkpoint(set);

        return set;
      })
      .when('1 is deleted, then re-added, 4 is added', set => {
        set.delete(1);
        set.add(1);
        set.add(4);
      })
      .then('should iterate as a native set', set => expect(Array.from(set)).toEqual([2, 3, 1, 4]))
      .when('restore() is called', set => restore(set))
      .then('should restore the iteration order', set => expect(Array.from(set)).toEqual([1, 2, 3]))
      .and('should be an instance of Set', set => expect(set).toBeInstanceOf(Set));
  },
  { afterEach, beforeEach, describe, it }
);
