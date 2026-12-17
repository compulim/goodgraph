import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { OwnedJSONLiteral } from './OwnedJSONLiteral.ts';

const facility = { afterEach, beforeEach, describe, it };

scenario(
  'OwnedJSONLiteral',
  bdd => {
    bdd
      .given('an owned JSON literal', () => new OwnedJSONLiteral(Object.freeze({ one: 1 })))
      .when('inspected', literal => literal)
      .then('should only have "@type" and "@value"', literal =>
        expect(Reflect.ownKeys(literal)).toEqual(['@type', '@value'])
      )
      .and('should have "@type" of "@json"', literal => expect(literal['@type']).toBe('@json'))
      .and('should have "@value"', literal => expect(literal['@value']).toEqual({ one: 1 }))
      .and('should be frozen', literal => expect(Object.isFrozen(literal)).toBe(true))
      .and('should be owned', literal => expect(OwnedJSONLiteral.isOwned(literal)).toBe(true))
      .and('should serialize as a plain object', literal =>
        expect(JSON.stringify(literal)).toBe('{"@type":"@json","@value":{"one":1}}')
      )
      .and('a proxy of it should not be owned', literal =>
        expect(OwnedJSONLiteral.isOwned(new Proxy(literal, {}))).toBe(false)
      );
  },
  facility
);

scenario(
  'OwnedJSONLiteral.isOwned() with other values',
  bdd => {
    bdd
      .given('values not created by OwnedJSONLiteral', () => [
        undefined,
        null,
        '@json',
        { '@type': '@json', '@value': 1 },
        Object.setPrototypeOf({ '@type': '@json', '@value': 1 }, OwnedJSONLiteral.prototype)
      ])
      .when('isOwned() is called', values => values.map(value => OwnedJSONLiteral.isOwned(value)))
      .then('should return false for all', (_, results) => expect(results).toEqual(results.map(() => false)));
  },
  facility
);
