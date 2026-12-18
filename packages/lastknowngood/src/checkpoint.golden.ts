import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { checkpoint, restore, type CheckpointTarget } from './checkpoint.ts';

scenario(
  'Golden stories of checkpoint() and restore()',
  bdd => {
    bdd
      .given('a native Map', () => new Map() as unknown as CheckpointTarget)
      .when('it is read', () => {})
      .then('checkpoint() should throw TypeError', map => assert.throws(() => checkpoint(map), TypeError))
      .and('restore() should throw TypeError', map => assert.throws(() => restore(map), TypeError));
  },
  { afterEach, beforeEach, describe, it }
);
