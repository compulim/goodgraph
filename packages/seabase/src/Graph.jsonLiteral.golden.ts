/// <reference types="node" />

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import * as NodeTest from 'node:test';
import { mock } from 'node:test';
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

type GraphWithMessage = ReturnType<typeof createGraphWithMessage>;

/** Creates permutations of `given` which add the value to the graph. */
function withValues(
  permutations: readonly (readonly [string, () => unknown])[]
): (readonly [string, (precondition: GraphWithMessage) => GraphWithMessage & { readonly value: unknown }])[] {
  return permutations.map(([message, createValue]) => [
    message,
    precondition => ({ ...precondition, value: createValue() })
  ]);
}

function getMessage(graph: Graph): {
  complexValue: JSONLiteralArray;
  primitiveValue: JSONLiteralArray;
  [key: string]: unknown;
} {
  return graph.queryByIdentifier('_:message-1') as unknown as ReturnType<typeof getMessage>;
}

scenario(
  'Simple: JSON literals',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('JSON literals are written', ({ controller, graph }) => {
        const message = getMessage(graph);
        let complexValueInsideEdit: object | undefined;
        let primitiveValueInsideEdit: object | undefined;

        controller.edit(() => {
          message.complexValue = [
            (complexValueInsideEdit = { '@type': '@json', '@value': { one: 1, two: 2, three: 3 } })
          ] as JSONLiteralArray;

          message.primitiveValue = [
            (primitiveValueInsideEdit = { '@type': '@json', '@value': true })
          ] as JSONLiteralArray;
        });

        return { complexValueInsideEdit, message, primitiveValueInsideEdit };
      })
      .then('should have the complex value', (_, { message }) =>
        assert.deepEqual(message.complexValue[0]!['@value'], { one: 1, two: 2, three: 3 })
      )
      .and('should have the primitive value', (_, { message }) =>
        assert.equal(message.primitiveValue[0]!['@value'], true)
      )
      .and('should be cloned', (_, { complexValueInsideEdit, message, primitiveValueInsideEdit }) => {
        assert.notEqual(message.complexValue[0], complexValueInsideEdit);
        assert.notEqual(message.primitiveValue[0], primitiveValueInsideEdit);
      })
      .and('should be frozen', (_, { message }) => {
        assert.equal(Object.isFrozen(message.complexValue[0]), true);
        assert.equal(Object.isFrozen(message.complexValue[0]!['@value']), true);
      })
      .and('should only have "@type" and "@value"', (_, { message }) =>
        assert.deepStrictEqual(Object.keys(message.complexValue[0]!), ['@type', '@value'])
      )
      .and('should serialize as JSON-LD', (_, { message }) =>
        assert.equal(JSON.stringify(message.complexValue), '[{"@type":"@json","@value":{"one":1,"two":2,"three":3}}]')
      );
  },
  NodeTest
);

scenario(
  'Mixing JSON literal with other custom property value types',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal is written with other values', ({ controller, graph }) => {
        controller.edit(({ insertNode }) => {
          insertNode('_:person-1')['@type'] = new Set(['Person']);

          getMessage(graph)['mixed'] = [
            'John Doe',
            1,
            true,
            { '@id': '_:person-1' },
            { '@type': '@json', '@value': [1, 'a', null] }
          ];
        });

        return getMessage(graph)['mixed'];
      })
      .then('should have all values', (_, mixed) =>
        assert.deepEqual(mixed, [
          'John Doe',
          1,
          true,
          { '@id': '_:person-1' },
          { '@type': '@json', '@value': [1, 'a', null] }
        ])
      );
  },
  NodeTest
);

scenario(
  'JSON literal "@value" looking like a node reference is not a node reference',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with "@id" of a non-existent node is written', ({ controller, graph }) =>
        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': { '@id': '_:person-1' } }];
        })
      )
      .then('should have the value', ({ graph }) =>
        assert.deepEqual(getMessage(graph).complexValue, [{ '@type': '@json', '@value': { '@id': '_:person-1' } }])
      );
  },
  NodeTest
);

scenario(
  'Non-JSON serializable: graceful fallback',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with non-serializable values is written', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [
            {
              '@type': '@json',
              '@value': {
                array: [1, undefined, () => {}, Symbol('x'), NaN, Infinity, -0], // eslint-disable-line no-sparse-arrays
                // eslint-disable-next-line no-sparse-arrays
                sparse: [1, , 3],
                fn: function () {},
                symbol: Symbol('x'),
                undefined: undefined,
                value: 'Hello, World!'
              }
            }
          ];
        });

        return getMessage(graph).complexValue[0]!['@value'];
      })
      .then('should behave like JSON.parse(JSON.stringify())', (_, value) =>
        assert.deepStrictEqual(value, {
          array: [1, null, null, null, null, null, 0],
          sparse: [1, null, 3],
          value: 'Hello, World!'
        })
      );
  },
  NodeTest
);

scenario(
  'Non-JSON serializable: graceful fallback to empty object',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with a function property is written', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': { fn: function () {} } }];
        });

        return getMessage(graph).complexValue[0]!['@value'];
      })
      .then('should be an empty object', (_, value) => assert.deepEqual(value, {}));
  },
  NodeTest
);

scenario(
  'Non-JSON serializable: non-graceful',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .and.oneOf(
        withValues([
          ['"@value" is a function', () => function () {}],
          ['"@value" is undefined', () => undefined],
          ['"@value" is a symbol', () => Symbol('x')],
          ['"@value" has a BigInt', () => ({ value: BigInt(1) })],
          [
            '"@value" is circular',
            () => {
              const value: Record<string, unknown> = {};

              value['self'] = value;

              return value;
            }
          ],
          [
            '"@value" has a circular array',
            () => {
              const value: unknown[] = [];

              value.push([value]);

              return value;
            }
          ],
          ['"@value" has toJSON() returning undefined', () => ({ toJSON: () => undefined })]
        ])
      )
      .when('the JSON literal is written', ({ controller, graph, value }) => {
        let assigned = false;

        const error = captureError(() =>
          controller.edit(() => {
            getMessage(graph).complexValue = [{ '@type': '@json', '@value': value }];

            // Only set when the assignment did not throw.
            assigned = true;
          })
        );

        return { assigned, error };
      })
      .then('should not throw on assignment', (_, { assigned }) => assert.equal(assigned, true))
      .and('should throw when edit() ends', (_, { error }) => assert.ok(error instanceof TypeError))
      .and('should roll back', ({ graph }) => assert.equal('complexValue' in getMessage(graph), false));
  },
  NodeTest
);

scenario(
  'Shared objects which are not circular',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal sharing the same object is written', ({ controller, graph }) => {
        const shared = { value: 1 };

        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': { one: shared, two: [shared, shared] } }];
        });

        return { shared, value: getMessage(graph).complexValue[0]!['@value'] };
      })
      .then('should clone each occurrence', (_, { value }) =>
        assert.deepStrictEqual(value, { one: { value: 1 }, two: [{ value: 1 }, { value: 1 }] })
      )
      .and('should not reference the shared object', (_, { shared, value }) => {
        assert.notEqual(value.one, shared);
        assert.notEqual(value.two[0], shared);
        assert.notEqual(value.two[1], shared);
      })
      .and('should not share references between occurrences', (_, { value }) => {
        assert.notEqual(value.one, value.two[0]);
        assert.notEqual(value.one, value.two[1]);
        assert.notEqual(value.two[0], value.two[1]);
      });
  },
  NodeTest
);

scenario(
  'Class object',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with a class instance is written', ({ controller, graph }) => {
        class SomeClass {
          value = 1;

          get computed() {
            return 2;
          }
        }

        controller.edit(() => {
          getMessage(graph).complexValue = [
            { '@type': '@json', '@value': new SomeClass() },
            { '@type': '@json', '@value': new (class {})() },
            { '@type': '@json', '@value': new Map([['a', 1]]) }
          ];
        });

        return getMessage(graph).complexValue;
      })
      .then('should clone own enumerable properties only', (_, complexValue) =>
        assert.deepStrictEqual(
          complexValue.map(literal => literal['@value']),
          [{ value: 1 }, {}, {}]
        )
      )
      .and('should be plain objects', (_, complexValue) =>
        assert.equal(Object.getPrototypeOf(complexValue[0]!['@value']), Object.prototype)
      );
  },
  NodeTest
);

scenario(
  'toJSON()',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with toJSON() is written', ({ controller, graph }) => {
        class SomeClass {
          toJSON() {
            return 'Hello, World!';
          }
        }

        const toJSON = mock.fn((key: string) => ({ key }));

        controller.edit(() => {
          getMessage(graph).complexValue = [
            { '@type': '@json', '@value': new SomeClass() },
            { '@type': '@json', '@value': { nested: { toJSON }, array: [{ toJSON }] } },
            { '@type': '@json', '@value': new Date('2000-01-02T03:04:05.678Z') }
          ];
        });

        return { complexValue: getMessage(graph).complexValue, toJSON };
      })
      .then('should use the result of toJSON()', (_, { complexValue }) =>
        assert.deepStrictEqual(
          complexValue.map(literal => literal['@value']),
          ['Hello, World!', { nested: { key: 'nested' }, array: [{ key: '0' }] }, '2000-01-02T03:04:05.678Z']
        )
      )
      .and('should call toJSON() once per occurrence', (_, { toJSON }) => assert.equal(toJSON.mock.callCount(), 2));
  },
  NodeTest
);

scenario(
  'Modify before edit() end',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal is written and modified in the same edit()', ({ controller, graph }) => {
        const message = getMessage(graph);

        controller.edit(() => {
          message.complexValue = [{ '@type': '@json', '@value': { one: 1, two: 2, three: 3 } }];

          message.complexValue = [{ '@type': '@json', '@value': { ...message.complexValue[0]!['@value'], ten: 10 } }];
        });

        return {
          message,
          prevCommittedComplexValue: message.complexValue[0]!,
          prevCommittedPropertyValue: message.complexValue
        };
      })
      .then('should have the modified value', (_, { message }) =>
        assert.deepEqual(message.complexValue[0]!['@value'], { one: 1, two: 2, three: 3, ten: 10 })
      )
      .when('the JSON literal is modified and replaced in another edit()', ({ controller }, state) => {
        let error: unknown;

        controller.edit(() => {
          error = captureError(() => {
            state.message.complexValue[0]!['@value'] = {};
          });

          state.message.complexValue[0] = { '@type': '@json', '@value': null };
        });

        return { ...state, error };
      })
      .then('modifying the frozen JSON literal should throw TypeError', (_, { error }) =>
        assert.ok(error instanceof TypeError)
      )
      .and('should be replaced', (_, { message }) => assert.equal(message.complexValue[0]!['@value'], null))
      .and('should keep the property array', (_, { message, prevCommittedPropertyValue }) =>
        assert.equal(message.complexValue, prevCommittedPropertyValue)
      )
      .and('should have a new JSON literal', (_, { message, prevCommittedComplexValue }) =>
        assert.notEqual(message.complexValue[0], prevCommittedComplexValue)
      );
  },
  NodeTest
);

scenario(
  'JSON literal is live inside edit()',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('the JSON literal is modified after written inside edit()', ({ controller, graph }) => {
        const literal = { '@type': '@json', '@value': { value: 1 } as Record<string, number> };
        let readInsideEdit: unknown;

        controller.edit(() => {
          getMessage(graph).complexValue = [literal] as JSONLiteralArray;

          literal['@value']['value'] = 2;

          readInsideEdit = getMessage(graph).complexValue[0];
        });

        // Modifying after edit() has no effect.
        literal['@value']['value'] = 3;

        return { literal, readInsideEdit };
      })
      .then('should be the same object inside edit()', (_, { literal, readInsideEdit }) =>
        assert.equal(readInsideEdit, literal)
      )
      .and('should clone the modified value when edit() ends', ({ graph }, { literal }) => {
        assert.deepEqual(getMessage(graph).complexValue[0]!['@value'], { value: 2 });
        assert.deepEqual(literal['@value'], { value: 3 }); // Modified after edit().
      });
  },
  NodeTest
);

scenario(
  'Getter are called at most once',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with getters is written', ({ controller, graph }) => {
        const getter = mock.fn(() => 'Hello, World!');
        const hiddenGetter = mock.fn(() => 'Hidden');
        const someObject = {};

        Object.defineProperty(someObject, 'value', { enumerable: true, get: getter });
        // Same as JSON.stringify(), non-enumerable properties are skipped.
        Object.defineProperty(someObject, 'hidden', { get: hiddenGetter });

        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': someObject }];
        });

        return { getter, hiddenGetter };
      })
      .then('should call the getter once', (_, { getter }) => assert.equal(getter.mock.callCount(), 1))
      .and('should not call getter of non-enumerable property', (_, { hiddenGetter }) =>
        assert.equal(hiddenGetter.mock.callCount(), 0)
      )
      .and('should have the value', ({ graph }) =>
        assert.deepEqual(getMessage(graph).complexValue, [{ '@type': '@json', '@value': { value: 'Hello, World!' } }])
      );
  },
  NodeTest
);

scenario(
  'Getter returning a different value on every call',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with getter returning an incrementing number is written', ({ controller, graph }) => {
        let count = 0;
        const someObject = {
          get value() {
            return ++count;
          }
        };

        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': someObject }];
        });

        return count;
      })
      .then('should call the getter once', (_, count) => assert.equal(count, 1))
      .and('should have the value', ({ graph }) =>
        assert.deepEqual(getMessage(graph).complexValue[0]!['@value'], { value: 1 })
      );
  },
  NodeTest
);

scenario(
  'Full clone on every modification',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal is written', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': { one: { value: 1 }, two: { value: 2 } } }];
        });

        return getMessage(graph).complexValue[0]!['@value'];
      })
      .then('should have the value', (_, prevValue) =>
        assert.deepEqual(prevValue, { one: { value: 1 }, two: { value: 2 } })
      )
      .when('the JSON literal is replaced by spreading the previous value', ({ controller, graph }, prevValue) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': { ...prevValue, three: { value: 3 } } }];
        });

        return { prevValue, value: getMessage(graph).complexValue[0]!['@value'] };
      })
      .then('should clone everything down the tree', (_, { prevValue, value }) => {
        assert.notEqual(prevValue.one, value.one);
        assert.notEqual(prevValue.two, value.two);
      })
      .and('should have the value', (_, { value }) =>
        assert.deepEqual(value, { one: { value: 1 }, two: { value: 2 }, three: { value: 3 } })
      );
  },
  NodeTest
);

scenario(
  'Dangerous property names are excluded',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with dangerous property names is written', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [
            {
              '@type': '@json',
              '@value': JSON.parse('{"__proto__":{"polluted":true},"constructor":1,"prototype":2,"value":3}')
            }
          ];
        });

        return getMessage(graph).complexValue[0]!['@value'];
      })
      .then('should only have safe properties', (_, value) => assert.deepStrictEqual(Object.keys(value), ['value']))
      .and('should not pollute the prototype', (_, value) => {
        assert.equal(Object.getPrototypeOf(value), Object.prototype);
        assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
      });
  },
  NodeTest
);

scenario(
  'Throw on invalid JSON literal',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .and.oneOf(
        withValues([
          ['having extra property', () => ({ '@type': '@json', '@value': true, extra: 1 })],
          ['having "@id"', () => ({ '@id': '_:message-1', '@type': '@json', '@value': true })],
          ['missing "@value"', () => ({ '@type': '@json' })],
          ['having a symbol property', () => ({ '@type': '@json', '@value': true, [Symbol('x')]: 1 })],
          [
            'having "@value" as a getter',
            () => ({
              '@type': '@json',
              get '@value'() {
                return true;
              }
            })
          ]
        ])
      )
      .when('the JSON literal is written', ({ controller, graph, value }) => {
        let error: unknown;

        controller.edit(() => {
          error = captureError(() => (getMessage(graph)['complexValue'] = [value] as JSONLiteralArray));
        });

        return error;
      })
      .then('should throw immediately', (_, error) =>
        assert.throws(
          () => {
            throw error;
          },
          { message: 'JSON literal in "complexValue" must only have "@type" and "@value" as data properties' }
        )
      )
      .and('should not write the value', ({ graph }) => assert.equal('complexValue' in getMessage(graph), false));
  },
  NodeTest
);

scenario(
  'Throw on "@type" other than "@json"',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('a JSON literal with "@type" of "json" is written', ({ controller, graph }) => {
        let error: unknown;

        controller.edit(() => {
          error = captureError(
            () =>
              (getMessage(graph)['complexValue'] = [{ '@type': 'json', '@value': true }] as unknown as JSONLiteralArray)
          );
        });

        return error;
      })
      .then('should throw immediately', (_, error) =>
        assert.throws(
          () => {
            throw error;
          },
          {
            message:
              'Value of "complexValue" must be an array of boolean, number, string, node reference, or JSON literal'
          }
        )
      );
  },
  NodeTest
);

scenario(
  'JSON literal modified to invalid value after written inside edit()',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('the JSON literal has an extra property added after written', ({ controller, graph }) =>
        captureError(() =>
          controller.edit(() => {
            const literal: Record<string, unknown> = { '@type': '@json', '@value': true };

            getMessage(graph)['complexValue'] = [literal] as JSONLiteralArray;

            literal['extra'] = 1;
          })
        )
      )
      .then('should throw when edit() ends', (_, error) =>
        assert.throws(
          () => {
            throw error;
          },
          { message: 'JSON literal in "complexValue" must only have "@type" and "@value" as data properties' }
        )
      )
      .and('should roll back', ({ graph }) => assert.equal('complexValue' in getMessage(graph), false));
  },
  NodeTest
);

scenario(
  'JSON literal written via array methods',
  bdd => {
    bdd
      .given('a graph with a message', createGraphWithMessage)
      .when('JSON literals are pushed', ({ controller, graph }) => {
        controller.edit(() => {
          getMessage(graph).complexValue = [];
          getMessage(graph).complexValue.push({ '@type': '@json', '@value': { value: 1 } });
          getMessage(graph).complexValue.splice(0, 0, { '@type': '@json', '@value': [0] });
        });

        return getMessage(graph).complexValue;
      })
      .then('should have the values', (_, complexValue) =>
        assert.deepEqual(complexValue, [
          { '@type': '@json', '@value': [0] },
          { '@type': '@json', '@value': { value: 1 } }
        ])
      )
      .and('should be frozen', (_, complexValue) => {
        assert.equal(Object.isFrozen(complexValue[0]), true);
        assert.equal(Object.isFrozen(complexValue[0]!['@value']), true);
        assert.equal(Object.isFrozen(complexValue[1]!['@value']), true);
      });
  },
  NodeTest
);

scenario(
  'Rollback on failed edit()',
  bdd => {
    bdd
      .given('a graph with a message having a JSON literal', () => {
        const { controller, graph } = createGraphWithMessage();

        controller.edit(() => {
          getMessage(graph).complexValue = [{ '@type': '@json', '@value': { value: 1 } }];
        });

        return { controller, graph, prevValue: getMessage(graph).complexValue[0] };
      })
      .when('the JSON literal is replaced in a failed edit()', ({ controller, graph }) =>
        captureError(() =>
          controller.edit(() => {
            getMessage(graph).complexValue[0] = { '@type': '@json', '@value': { value: 2 } };

            throw new Error('Artificial');
          })
        )
      )
      .then('should throw', (_, error) => assert.equal((error as Error).message, 'Artificial'))
      .and('should keep the previous JSON literal', ({ graph, prevValue }) => {
        assert.equal(getMessage(graph).complexValue[0], prevValue);
        assert.deepEqual(getMessage(graph).complexValue[0]!['@value'], { value: 1 });
      });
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
