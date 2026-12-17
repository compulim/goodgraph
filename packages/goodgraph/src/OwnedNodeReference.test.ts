import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { OwnedNodeReference } from './OwnedNodeReference.ts';

const facility = { afterEach, beforeEach, describe, it };

scenario(
  'OwnedNodeReference',
  bdd => {
    bdd
      .given('an owned node reference', () => new OwnedNodeReference('_:person-1'))
      .when('inspected', reference => reference)
      .then('should only have "@id"', reference => expect(Reflect.ownKeys(reference)).toEqual(['@id']))
      .and('should have "@id"', reference => expect(reference['@id']).toBe('_:person-1'))
      .and('should be frozen', reference => expect(Object.isFrozen(reference)).toBe(true))
      .and('should be owned', reference => expect(OwnedNodeReference.isOwned(reference)).toBe(true))
      .and('should serialize as a plain object', reference =>
        expect(JSON.stringify(reference)).toBe('{"@id":"_:person-1"}')
      )
      .and('a proxy of it should not be owned', reference =>
        expect(OwnedNodeReference.isOwned(new Proxy(reference, {}))).toBe(false)
      );
  },
  facility
);

scenario(
  'OwnedNodeReference.isOwned() with other values',
  bdd => {
    bdd
      .given('values not created by OwnedNodeReference', () => [
        undefined,
        null,
        '_:person-1',
        { '@id': '_:person-1' },
        Object.freeze({ '@id': '_:person-1' }),
        Object.setPrototypeOf({ '@id': '_:person-1' }, OwnedNodeReference.prototype)
      ])
      .when('isOwned() is called', values => values.map(value => OwnedNodeReference.isOwned(value)))
      .then('should return false for all', (_, results) => expect(results).toEqual(results.map(() => false)));
  },
  facility
);
