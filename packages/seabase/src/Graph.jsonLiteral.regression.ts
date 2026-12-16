/// <reference types="node" />

// Regression tests: created in response to review comments or bugs found in self-review.

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import * as NodeTest from 'node:test';
import { Graph, type GraphController } from './Graph.ts';

type JSONLiteralArray = { '@type': '@json'; '@value': any }[]; // eslint-disable-line @typescript-eslint/no-explicit-any

function captureError(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }

  return undefined;
}

/** A graph with "_:message-1". */
function createGraphWithMessage(): { readonly graph: Graph; readonly controller: GraphController } {
  let controller: GraphController | undefined;
  const graph = new Graph({
    start(c: GraphController) {
      controller = c;
    }
  });

  if (!controller) {
    throw new Error('start() must be called when graph is constructed');
  }

  controller.edit(({ insertNode }) => {
    insertNode('_:message-1')['@type'] = new Set(['Message']);
  });

  return { controller, graph };
}

function getMessage(graph: Graph): { complexValue: JSONLiteralArray; [key: string]: unknown } {
  return graph.queryByIdentifier('_:message-1') as unknown as ReturnType<typeof getMessage>;
}

// Same as `JSON.stringify()`, `Number` and `String` objects are coerced, overridden `valueOf()` and `toString()` are used.
scenario(
  'JSON literal with primitive wrapper objects with overridden valueOf() and toString()',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with primitive wrapper objects is assigned', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [
            {
              '@type': '@json',
              '@value': [
                // eslint-disable-next-line no-new-wrappers
                Object.assign(new Number(1), { valueOf: () => 2 }),
                // eslint-disable-next-line no-new-wrappers
                Object.assign(new String('a'), { toString: () => 'b' }),
                // eslint-disable-next-line no-new-wrappers
                Object.assign(new Boolean(false), { valueOf: () => true })
              ]
            }
          ];
        });
      })
      .then('should have the coerced values', ({ graph }) =>
        // Same as JSON.parse(JSON.stringify(value)), Boolean objects use the internal slot.
        assert.deepStrictEqual(getMessage(graph).complexValue[0]!['@value'], [2, 'b', false])
      );
  },
  NodeTest
);

// Diverges from `JSON.stringify()`, documented in docs/JSON_LITERAL.md, probing every plain object is too costly.
scenario(
  'JSON literal with primitive wrapper objects with Object.prototype',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with re-prototyped primitive wrapper objects is assigned', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [
            {
              '@type': '@json',
              '@value': [
                // eslint-disable-next-line no-new-wrappers
                Object.setPrototypeOf(new Number(1), Object.prototype),
                // eslint-disable-next-line no-new-wrappers
                Object.setPrototypeOf(new Boolean(true), Object.prototype),
                Object.setPrototypeOf(Object(BigInt(1)), Object.prototype)
              ]
            }
          ];
        });
      })
      .then('should clone as plain objects', ({ graph }) =>
        assert.deepStrictEqual(getMessage(graph).complexValue[0]!['@value'], [{}, {}, {}])
      );
  },
  NodeTest
);

// When `toJSON()` returns a different object, its "toJSON" property is a normal property and should be kept.
scenario(
  'JSON literal with toJSON() returning an object with "toJSON" property',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal is assigned', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [
            { '@type': '@json', '@value': { toJSON: () => ({ nested: 'kept', toJSON: 42 }) } }
          ];
        });
      })
      .then('should keep the "toJSON" property', ({ graph }) =>
        assert.deepStrictEqual(getMessage(graph).complexValue[0]!['@value'], { nested: 'kept', toJSON: 42 })
      );
  },
  NodeTest
);

// When `edit()` ends, JSON literals are cloned one by one, `toJSON()` and getters of a later element could write to the
// array being cloned. Regardless of the fix (reject the write or clone again), no caller-owned object should be committed.
scenario(
  'Writing JSON literals from toJSON() when edit() ends',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when.oneOf<{ readonly error: unknown; readonly leaked: { value: number } }>([
        [
          'toJSON() replaces an element already cloned',
          ({ controller, graph }) => {
            const leaked = { value: 1 };
            const error = captureError(() =>
              controller.edit(() => {
                getMessage(graph).complexValue = [
                  { '@type': '@json', '@value': 'first' },
                  {
                    '@type': '@json',
                    '@value': {
                      toJSON() {
                        // Index 0 is already cloned when this is called.
                        getMessage(graph).complexValue[0] = { '@type': '@json', '@value': leaked };

                        return 'second';
                      }
                    }
                  }
                ];
              })
            );

            return { error, leaked };
          }
        ],
        [
          'toJSON() appends an element beyond the length being cloned',
          ({ controller, graph }) => {
            const leaked = { value: 1 };
            const error = captureError(() =>
              controller.edit(() => {
                getMessage(graph).complexValue = [
                  {
                    '@type': '@json',
                    '@value': {
                      toJSON() {
                        // Length of 1 is captured before this is called.
                        getMessage(graph).complexValue.push({ '@type': '@json', '@value': leaked });

                        return 'first';
                      }
                    }
                  }
                ];
              })
            );

            return { error, leaked };
          }
        ]
      ])
      .then('should not commit the caller-owned object', ({ graph }, { leaked }) => {
        for (const jsonLiteral of getMessage(graph).complexValue ?? []) {
          assert.notEqual(jsonLiteral['@value'], leaked);
        }
      })
      .and('should commit frozen JSON literals only', ({ graph }) => {
        for (const jsonLiteral of getMessage(graph).complexValue ?? []) {
          assert.equal(Object.isFrozen(jsonLiteral), true);
          assert.equal(Object.isFrozen(jsonLiteral['@value']), true);
        }
      });
  },
  NodeTest
);
