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
// graph, e.g. the array being cloned. The graph is considered outside of `edit()` when it ends, writes should throw and
// the whole `edit()` should be rolled back, so no caller-owned object is committed.
scenario(
  'Writing to the graph from toJSON() when edit() ends',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when.oneOf<{
        readonly error: unknown;
        readonly expectedMessage: string;
        readonly innerError: unknown;
        readonly leaked: { value: number };
      }>([
        [
          'toJSON() replaces an element already cloned',
          ({ controller, graph }) => {
            const leaked = { value: 1 };
            let innerError: unknown;
            const error = captureError(() =>
              controller.edit(() => {
                getMessage(graph).complexValue = [
                  { '@type': '@json', '@value': 'first' },
                  {
                    '@type': '@json',
                    '@value': {
                      toJSON() {
                        // Index 0 is already cloned when this is called.
                        innerError = captureError(() => {
                          getMessage(graph).complexValue[0] = { '@type': '@json', '@value': leaked };
                        });

                        // Rethrow, so edit() fails as if the error is not caught by userland.
                        if (innerError) {
                          throw innerError;
                        }

                        return 'second';
                      }
                    }
                  }
                ];
              })
            );

            return { error, expectedMessage: 'Node can only be modified inside edit()', innerError, leaked };
          }
        ],
        [
          'toJSON() appends an element beyond the length being cloned',
          ({ controller, graph }) => {
            const leaked = { value: 1 };
            let innerError: unknown;
            const error = captureError(() =>
              controller.edit(() => {
                getMessage(graph).complexValue = [
                  {
                    '@type': '@json',
                    '@value': {
                      toJSON() {
                        // Length of 1 is captured before this is called.
                        innerError = captureError(() => {
                          getMessage(graph).complexValue.push({ '@type': '@json', '@value': leaked });
                        });

                        // Rethrow, so edit() fails as if the error is not caught by userland.
                        if (innerError) {
                          throw innerError;
                        }

                        return 'first';
                      }
                    }
                  }
                ];
              })
            );

            return { error, expectedMessage: 'Node can only be modified inside edit()', innerError, leaked };
          }
        ],
        [
          'toJSON() modifies another property',
          ({ controller, graph }) => {
            const leaked = { value: 1 };
            let innerError: unknown;
            const error = captureError(() =>
              controller.edit(() => {
                getMessage(graph).complexValue = [
                  {
                    '@type': '@json',
                    '@value': {
                      toJSON() {
                        innerError = captureError(() => {
                          getMessage(graph)['otherValue'] = [{ '@type': '@json', '@value': leaked }];
                        });

                        // Rethrow, so edit() fails as if the error is not caught by userland.
                        if (innerError) {
                          throw innerError;
                        }

                        return 'first';
                      }
                    }
                  }
                ];
              })
            );

            return { error, expectedMessage: 'Node can only be modified inside edit()', innerError, leaked };
          }
        ],
        [
          'toJSON() inserts a node',
          ({ controller, graph }) => {
            const leaked = { value: 1 };
            let innerError: unknown;
            const error = captureError(() =>
              controller.edit(({ insertNode }) => {
                getMessage(graph).complexValue = [
                  {
                    '@type': '@json',
                    '@value': {
                      toJSON() {
                        innerError = captureError(() => {
                          insertNode('_:message-2');
                        });

                        // Rethrow, so edit() fails as if the error is not caught by userland.
                        if (innerError) {
                          throw innerError;
                        }

                        return 'first';
                      }
                    }
                  }
                ];
              })
            );

            return { error, expectedMessage: 'Transaction has already ended', innerError, leaked };
          }
        ]
      ])
      .then('should throw immediately when writing to the graph', (_, { expectedMessage, innerError }) =>
        assert.equal((innerError as Error | undefined)?.message, expectedMessage)
      )
      .and('should throw the same error from edit()', (_, { error, innerError }) => assert.equal(error, innerError))
      .and('should roll back the edit()', ({ graph }) => {
        assert.equal(getMessage(graph).complexValue, undefined);
        assert.equal(getMessage(graph)['otherValue'], undefined);
        assert.equal(graph.queryByIdentifier('_:message-2'), undefined);
      })
      .and('should not commit the caller-owned object', ({ graph }, { leaked }) => {
        for (const jsonLiteral of getMessage(graph).complexValue ?? []) {
          assert.notEqual(jsonLiteral['@value'], leaked);
        }
      });
  },
  NodeTest
);

// A committed JSON literal exposes its constructor, which could be used to construct a branded JSON literal with an
// unfrozen value. Ownership is trusted by the brand, the forged JSON literal is not cloned, and the caller-owned object
// could be modified outside of `edit()`.
scenario(
  'Forging an owned JSON literal via the constructor of a committed JSON literal',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .and('a JSON literal is committed', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': { value: 1 } }];
        });

        return { controller, graph };
      })
      .when('a forged JSON literal is assigned and its caller-owned object is modified', ({ controller, graph }) => {
        const raw = { value: 1 };
        const { constructor } = getMessage(graph).complexValue[0] as object;
        const forged = Reflect.construct(constructor, [raw]);

        controller.edit(() => {
          getMessage(graph).complexValue = [forged];
        });

        raw.value = 2;

        return { raw };
      })
      .then('should not commit the caller-owned object', ({ graph }, { raw }) =>
        assert.notEqual(getMessage(graph).complexValue[0]?.['@value'], raw)
      )
      .and('should not change the committed value', ({ graph }) =>
        assert.deepEqual(getMessage(graph).complexValue[0]?.['@value'], { value: 1 })
      )
      .and('should commit a frozen value', ({ graph }) =>
        assert.equal(Object.isFrozen(getMessage(graph).complexValue[0]?.['@value']), true)
      );
  },
  NodeTest
);

// Same as `JSON.stringify()`, when `toJSON()` returns the original object, its enumerable "toJSON" getter is read twice:
// once as the hook, once as a property of the returned object (the function is then dropped).
scenario(
  'JSON literal with enumerable "toJSON" getter returning the original object',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with "toJSON" getter is assigned', ({ controller, graph }) => {
        function createValue(): { readonly getReads: () => number; readonly value: object } {
          let reads = 0;
          const value = {
            x: 1,
            get toJSON() {
              reads++;

              return () => value;
            }
          };

          return { getReads: () => reads, value };
        }

        const native = createValue();
        const nativeJSON = JSON.parse(JSON.stringify(native.value));
        const { getReads, value } = createValue();

        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': value }];
        });

        return { nativeJSON, nativeReads: native.getReads(), reads: getReads() };
      })
      .then('should read the "toJSON" getter twice, same as JSON.stringify()', (_, { nativeReads, reads }) => {
        assert.equal(nativeReads, 2);
        assert.equal(reads, nativeReads);
      })
      .and('should clone as JSON.stringify()', ({ graph }, { nativeJSON }) =>
        assert.deepEqual(getMessage(graph).complexValue[0]?.['@value'], nativeJSON)
      );
  },
  NodeTest
);

// Same as JSON literal, a committed node reference exposes its constructor, which could be used to construct a branded
// node reference with an invalid "@id", it should never be committed.
scenario(
  'Forging an owned node reference via the constructor of a committed node reference',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .and('a node reference is committed', ({ controller, graph }) => {
        controller.edit(({ insertNode }) => {
          insertNode('_:person-1')['@type'] = new Set(['Person']);
          getMessage(graph)['author'] = [{ '@id': '_:person-1' }];
        });

        return { controller, graph };
      })
      .and.oneOf<{ readonly controller: GraphController; readonly forgedAtId: unknown; readonly graph: Graph }>([
        ['an object as "@id"', context => ({ ...context, forgedAtId: {} })],
        ['a number as "@id"', context => ({ ...context, forgedAtId: 1 })],
        ['an invalid identifier as "@id"', context => ({ ...context, forgedAtId: 'person-1' })]
      ])
      .when('a forged node reference is assigned', ({ controller, forgedAtId, graph }) => {
        const { constructor } = (getMessage(graph)['author'] as object[])[0] as object;

        return captureError(() => {
          const forged = Reflect.construct(constructor, [forgedAtId]);

          controller.edit(() => {
            getMessage(graph)['author'] = [forged];
          });
        });
      })
      .then('should throw', (_, error) => assert.ok(error instanceof TypeError))
      .and('should keep the committed node reference', ({ graph }) =>
        assert.deepEqual(getMessage(graph)['author'], [{ '@id': '_:person-1' }])
      );
  },
  NodeTest
);
