import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkpoint, restore } from './checkpoint.ts';
import { OrderedMap, UnorderedMap } from './Map.ts';

scenario(
  'Golden stories of UnorderedMap',
  bdd => {
    bdd
      .given('a map of a = 1, b = 2 after checkpoint', () => {
        const map = new UnorderedMap<string, number>();

        map.set('a', 1);
        map.set('b', 2);
        checkpoint(map);

        return map;
      })
      .when('a is updated, b is deleted, and c is added', map => {
        map.set('a', 10);
        map.delete('b');
        map.set('c', 3);
      })
      .then('should read the changes', map =>
        expect(Array.from(map)).toEqual([
          ['a', 10],
          ['c', 3]
        ])
      )
      .when('restore() is called', map => restore(map))
      .then('should revert back to the last checkpoint', map =>
        expect(Array.from(map).sort()).toEqual([
          ['a', 1],
          ['b', 2]
        ])
      );
  },
  { afterEach, beforeEach, describe, it }
);

scenario(
  'Golden stories of OrderedMap',
  bdd => {
    bdd
      .given(
        'a map of a = 1, b = 2, c = 3',
        () =>
          new OrderedMap([
            ['a', 1],
            ['b', 2],
            ['c', 3]
          ])
      )
      .when('a is deleted, then restore() is called', map => {
        map.delete('a');
        restore(map);
      })
      .then('should restore the iteration order', map =>
        expect(Array.from(map)).toEqual([
          ['a', 1],
          ['b', 2],
          ['c', 3]
        ])
      );
  },
  { afterEach, beforeEach, describe, it }
);
