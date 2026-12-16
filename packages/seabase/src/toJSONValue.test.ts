import { scenario } from '@testduet/given-when-then';
import { expect } from 'expect';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { toJSONValue } from './toJSONValue.ts';

const facility = { afterEach, beforeEach, describe, it };

function isDeepFrozen(value: unknown): boolean {
  return (
    typeof value !== 'object' || value === null || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen))
  );
}

scenario(
  'toJSONValue() with JSON-serializable values',
  bdd => {
    bdd
      .given('a value', () => {})

      .when.oneOf<{ readonly value: unknown }>([
        ['a boolean', () => ({ value: true })],
        ['a number', () => ({ value: 1 })],
        ['a string', () => ({ value: 'a' })],
        ['null', () => ({ value: null })],
        ['NaN, Infinity, and -0', () => ({ value: [NaN, Infinity, -Infinity, -0] })],
        // eslint-disable-next-line no-new-wrappers
        ['primitive wrapper objects', () => ({ value: [new Number(1), new String('a'), new Boolean(false)] })],
        [
          'objects with other prototypes',
          () => ({
            value: [
              Object.assign(Object.create(null), { one: 1 }),
              new (class Two {
                two = 2;
              })()
            ]
          })
        ],
        // eslint-disable-next-line no-sparse-arrays
        ['an array with holes and unserializable elements', () => ({ value: [1, , undefined, () => {}, Symbol('x')] })],
        [
          'an object with unserializable properties',
          () => ({ value: { fn: () => {}, symbol: Symbol('x'), undefined, value: 1, [Symbol('key')]: 1 } })
        ],
        ['a nested object', () => ({ value: { array: [{ one: 1 }, [2]], object: { three: { four: 4 } } } })],
        ['a date', () => ({ value: new Date('2000-01-02T03:04:05.678Z') })],
        ['a Map and a Set', () => ({ value: [new Map([['a', 1]]), new Set([1])] })],
        ['an object with toJSON() returning an object', () => ({ value: { toJSON: () => ({ value: [1] }) } })],
        ['an object with non-function toJSON', () => ({ value: { toJSON: 1 } })],
        [
          'an object with toJSON() returning an object with "toJSON" property',
          () => ({ value: { toJSON: () => ({ nested: 'kept', toJSON: 42 }) } })
        ],
        [
          'primitive wrapper objects with overridden valueOf() and toString()',
          () => ({
            value: [
              // eslint-disable-next-line no-new-wrappers
              Object.assign(new Number(1), { valueOf: () => 2 }),
              // eslint-disable-next-line no-new-wrappers
              Object.assign(new String('a'), { toString: () => 'b' }),
              // eslint-disable-next-line no-new-wrappers
              Object.assign(new Boolean(false), { valueOf: () => true })
            ]
          })
        ],
        [
          'primitive wrapper objects with Object.prototype',
          () => ({
            value: [
              // eslint-disable-next-line no-new-wrappers
              Object.setPrototypeOf(new Number(1), Object.prototype),
              // eslint-disable-next-line no-new-wrappers
              Object.setPrototypeOf(new String('a'), Object.prototype),
              // eslint-disable-next-line no-new-wrappers
              Object.setPrototypeOf(new Boolean(true), Object.prototype)
            ]
          })
        ]
      ])

      .then('should behave like JSON.parse(JSON.stringify())', (_, { value }) =>
        expect(toJSONValue(value)).toStrictEqual(JSON.parse(JSON.stringify(value)))
      )
      .and('should be deeply frozen', (_, { value }) => expect(isDeepFrozen(toJSONValue(value))).toBe(true));
  },
  facility
);

scenario(
  'toJSONValue() with dangerous property names',
  bdd => {
    bdd
      .given('an object with dangerous property names', () =>
        JSON.parse('{"__proto__":{"polluted":true},"constructor":1,"prototype":2,"value":3}')
      )
      .when('cloned', value => toJSONValue(value))
      .then('should skip dangerous property names', (_, result) => expect(Object.keys(result!)).toEqual(['value']))
      .and('should be a plain object', (_, result) => expect(Object.getPrototypeOf(result)).toBe(Object.prototype));
  },
  facility
);

scenario(
  'toJSONValue() with setters on Object.prototype',
  bdd => {
    bdd
      .given(
        'a setter on Object.prototype',
        () => {
          const setter = mock.fn();

          Object.defineProperty(Object.prototype, 'polluting', { configurable: true, set: setter });

          return setter;
        },
        () => {
          delete (Object.prototype as Record<string, unknown>)['polluting'];
        }
      )
      .when('an object with the same property name is cloned', () => toJSONValue({ polluting: 1 }))
      .then('should not call the setter', setter => expect(setter.mock.callCount()).toBe(0))
      .and('should have the property', (_, result) =>
        expect(Object.getOwnPropertyDescriptor(result, 'polluting')).toEqual({
          configurable: false,
          enumerable: true,
          value: 1,
          writable: false
        })
      );
  },
  facility
);

scenario(
  'toJSONValue() reads every property at most once',
  bdd => {
    bdd
      .given('an object with getters', () => {
        const toJSONGetter = mock.fn(() => 'not a function');
        const valueGetter = mock.fn(() => 1);
        const value = {};

        Object.defineProperty(value, 'toJSON', { enumerable: true, get: toJSONGetter });
        Object.defineProperty(value, 'value', { enumerable: true, get: valueGetter });

        return { toJSONGetter, value, valueGetter };
      })
      .when('cloned', ({ value }) => toJSONValue(value))
      .then('should read "toJSON" once', ({ toJSONGetter }) => expect(toJSONGetter.mock.callCount()).toBe(1))
      .and('should read "value" once', ({ valueGetter }) => expect(valueGetter.mock.callCount()).toBe(1))
      .and('should have the values', (_, result) => expect(result).toEqual({ toJSON: 'not a function', value: 1 }));
  },
  facility
);

scenario(
  'toJSONValue() with non-JSON-serializable values',
  bdd => {
    bdd
      .given('a value', () => {})

      .when.oneOf<{ readonly message: string; readonly value: unknown }>([
        ['undefined', () => ({ message: 'Value must be JSON-serializable', value: undefined })],
        ['a function', () => ({ message: 'Value must be JSON-serializable', value: () => {} })],
        ['a symbol', () => ({ message: 'Value must be JSON-serializable', value: Symbol('x') })],
        ['a BigInt', () => ({ message: 'Cannot clone BigInt as JSON', value: { value: BigInt(1) } })],
        ['a BigInt object', () => ({ message: 'Cannot clone BigInt as JSON', value: [Object(BigInt(1))] })],
        [
          'a BigInt object with Object.prototype',
          () => ({
            message: 'Cannot clone BigInt as JSON',
            value: [Object.setPrototypeOf(Object(BigInt(1)), Object.prototype)]
          })
        ],
        [
          'a circular object',
          () => {
            const value: Record<string, unknown> = {};

            value['nested'] = { value };

            return { message: 'Cannot clone circular structure as JSON', value };
          }
        ]
      ])

      .then('should throw TypeError', (_, { message, value }) =>
        expect(() => toJSONValue(value)).toThrow(new TypeError(message))
      );
  },
  facility
);
