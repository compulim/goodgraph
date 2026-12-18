import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkpoint, restore, type CheckpointTarget } from './checkpoint.ts';

scenario(
  'Golden stories of checkpoint() and restore()',
  bdd => {
    bdd
      .given('a native Map', () => new Map() as unknown as CheckpointTarget)
      .when('it is read', () => {})
      .then('checkpoint() should throw TypeError', map => expect(() => checkpoint(map)).toThrow(TypeError))
      .and('restore() should throw TypeError', map => expect(() => restore(map)).toThrow(TypeError));
  },
  { afterEach, beforeEach, describe, it }
);
