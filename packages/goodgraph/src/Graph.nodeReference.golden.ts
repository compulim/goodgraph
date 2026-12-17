/// <reference types="node" />

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import * as NodeTest from 'node:test';
import { Graph, type GraphController } from './Graph.ts';

function createGraph(): { readonly graph: Graph; readonly controller: GraphController } {
  let controller: GraphController | undefined;
  const graph = new Graph({
    start(c: GraphController) {
      controller = c;
    }
  });

  if (!controller) {
    throw new Error('start() must be called when graph is constructed');
  }

  return { controller, graph };
}

function captureError(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }

  return undefined;
}

/** A graph with "_:message-1" referencing "_:person-1" via "sender". */
function createGraphWithReference(): { readonly graph: Graph; readonly controller: GraphController } {
  const { controller, graph } = createGraph();

  controller.edit(({ insertNode }) => {
    const person = insertNode('_:person-1');

    person['@type'] = new Set(['Person']);

    const message = insertNode('_:message-1');

    message['@type'] = new Set(['Message']);
    message['sender'] = [{ '@id': '_:person-1' }];
  });

  return { controller, graph };
}

scenario(
  'Simple: node reference to an existing node',
  bdd => {
    bdd
      .given('a graph', createGraph)
      .when('a message referencing a person is inserted', ({ controller }) =>
        controller.edit(({ insertNode }) => {
          const person = insertNode('_:person-1');

          person['@type'] = new Set(['Person']);

          const message = insertNode('_:message-1');

          message['@type'] = new Set(['Message']);
          message['sender'] = [{ '@id': '_:person-1' }];
        })
      )
      .then('message should reference the person', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-1' }])
      );
  },
  NodeTest
);

scenario(
  'Cross reference: nodes referencing each other',
  bdd => {
    bdd
      .given('a graph', createGraph)
      .when('a person and a message referencing each other are inserted', ({ controller }) =>
        controller.edit(({ insertNode }) => {
          const person = insertNode('_:person-1');

          person['@type'] = new Set(['Person']);
          // Referencing a node which is inserted later in the same edit().
          person['subjectOf'] = [{ '@id': '_:message-1' }];

          const message = insertNode('_:message-1');

          message['@type'] = new Set(['Message']);
          message['sender'] = [{ '@id': '_:person-1' }];
        })
      )
      .then('message should reference the person', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-1' }])
      )
      .and('person should reference the message', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:person-1')!['subjectOf'], [{ '@id': '_:message-1' }])
      );
  },
  NodeTest
);

scenario(
  'Non-existent node: referencing a node which does not exist',
  bdd => {
    bdd
      .given('a graph', createGraph)
      .when('a message referencing a non-existent person is inserted', ({ controller }) =>
        captureError(() =>
          controller.edit(({ insertNode }) => {
            const message = insertNode('_:message-1');

            message['@type'] = new Set(['Message']);
            message['sender'] = [{ '@id': '_:person-1' }];
          })
        )
      )
      .then('edit() should throw', (_, editError) =>
        assert.throws(
          () => {
            throw editError;
          },
          { message: 'Node "_:person-1" referenced by "sender" of node "_:message-1" does not exist' }
        )
      )
      .and('should not have the message', ({ graph }) =>
        assert.equal(graph.queryByIdentifier('_:message-1'), undefined)
      );
  },
  NodeTest
);

scenario(
  'Non-existent node: referencing a node by "identifier" instead of "@id"',
  bdd => {
    bdd
      .given('a graph', createGraph)
      .when('a message referencing a person by "identifier" is inserted', ({ controller }) =>
        captureError(() =>
          controller.edit(({ insertNode }) => {
            const person = insertNode('_:person-1');

            person['@type'] = new Set(['Person']);
            person.identifier = new Set(['urn:com-example:person-1']);

            const message = insertNode('_:message-1');

            message['@type'] = new Set(['Message']);
            message['sender'] = [{ '@id': 'urn:com-example:person-1' }];
          })
        )
      )
      .then('edit() should throw', (_, editError) =>
        assert.throws(
          () => {
            throw editError;
          },
          {
            message:
              '"sender" of node "_:message-1" must reference "@id" instead of "identifier" of "urn:com-example:person-1"'
          }
        )
      );
  },
  NodeTest
);

scenario(
  'Mixing of custom property value type is allowed',
  bdd => {
    bdd
      .given('a graph', createGraph)
      .when('a message with mixed value types is inserted', ({ controller }) =>
        controller.edit(({ insertNode }) => {
          const person = insertNode('_:person-1');

          person['@type'] = new Set(['Person']);

          const message = insertNode('_:message-1');

          message['@type'] = new Set(['Message']);
          message['sender'] = [{ '@id': '_:person-1' }, 'John Doe', 1, true];
        })
      )
      .then('should keep all values', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [
          { '@id': '_:person-1' },
          'John Doe',
          1,
          true
        ])
      );
  },
  NodeTest
);

scenario(
  'Node reference written via array methods',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('another person is referenced via push()', ({ controller, graph }) =>
        controller.edit(({ insertNode }) => {
          insertNode('_:person-2')['@type'] = new Set(['Person']);

          (graph.queryByIdentifier('_:message-1')!['sender'] as unknown[]).push({ '@id': '_:person-2' });
        })
      )
      .then('should reference both persons', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [
          { '@id': '_:person-1' },
          { '@id': '_:person-2' }
        ])
      )
      .when('a non-existent node is referenced via index', ({ controller, graph }) =>
        captureError(() =>
          controller.edit(() => {
            (graph.queryByIdentifier('_:message-1')!['sender'] as unknown[])[0] = { '@id': '_:person-3' };
          })
        )
      )
      .then('edit() should throw', (_, editError) =>
        assert.throws(
          () => {
            throw editError;
          },
          { message: 'Node "_:person-3" referenced by "sender" of node "_:message-1" does not exist' }
        )
      )
      .and('should restore the reference', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [
          { '@id': '_:person-1' },
          { '@id': '_:person-2' }
        ])
      );
  },
  NodeTest
);

scenario(
  'Node reference should be copied',
  bdd => {
    bdd
      .given('a graph', createGraph)
      .when('a node reference is written and modified afterward', ({ controller }) => {
        const reference = { '@id': '_:person-1' };

        controller.edit(({ insertNode }) => {
          insertNode('_:person-1')['@type'] = new Set(['Person']);
          insertNode('_:person-2')['@type'] = new Set(['Person']);

          const message = insertNode('_:message-1');

          message['@type'] = new Set(['Message']);
          message['sender'] = [reference];

          reference['@id'] = '_:person-2';
        });

        // After edit(), the node reference is copied, modifying the original object has no effect.
        reference['@id'] = '_:person-1';

        return reference;
      })
      .then('should reflect modifications made inside edit()', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-2' }])
      )
      .and('should copy the node reference', ({ graph }, reference) =>
        assert.notEqual((graph.queryByIdentifier('_:message-1')!['sender'] as unknown[])[0], reference)
      )
      .and('the reference should be frozen', ({ graph }) =>
        assert.equal(Object.isFrozen((graph.queryByIdentifier('_:message-1')!['sender'] as unknown[])[0]), true)
      );
  },
  NodeTest
);

/** A graph with "_:person-1", "_:person-2", "_:message-1", and "_:message-2". */
function createGraphWithTwoMessages(): { readonly graph: Graph; readonly controller: GraphController } {
  const { controller, graph } = createGraph();

  controller.edit(({ insertNode }) => {
    insertNode('_:person-1')['@type'] = new Set(['Person']);
    insertNode('_:person-2')['@type'] = new Set(['Person']);
    insertNode('_:message-1')['@type'] = new Set(['Message']);
    insertNode('_:message-2')['@type'] = new Set(['Message']);
  });

  return { controller, graph };
}

scenario(
  'Node reference should be copied on write after edit()',
  bdd => {
    bdd
      .given('a graph with 2 persons and 2 messages', createGraphWithTwoMessages)
      .when('a node reference is shared by 2 messages and modified inside edit()', ({ controller, graph }) => {
        controller.edit(() => {
          const references = [{ '@id': '_:person-1' }];

          graph.queryByIdentifier('_:message-1')!['sender'] = references;
          graph.queryByIdentifier('_:message-2')!['sender'] = references;

          references[0]!['@id'] = '_:person-2';
        });
      })
      .then('should affect both messages', ({ graph }) => {
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-2' }]);
        assert.deepEqual(graph.queryByIdentifier('_:message-2')!['sender'], [{ '@id': '_:person-2' }]);
      })
      .and('should copy the node reference for each message', ({ graph }) =>
        assert.notEqual(
          (graph.queryByIdentifier('_:message-1')!['sender'] as unknown[])[0],
          (graph.queryByIdentifier('_:message-2')!['sender'] as unknown[])[0]
        )
      )
      .and('should freeze the node references', ({ graph }) => {
        assert.equal(Object.isFrozen((graph.queryByIdentifier('_:message-1')!['sender'] as unknown[])[0]), true);
        assert.equal(Object.isFrozen((graph.queryByIdentifier('_:message-2')!['sender'] as unknown[])[0]), true);
      })
      .when('"@id" of the node reference of a message is modified inside another edit()', ({ controller, graph }) =>
        captureError(() =>
          controller.edit(() => {
            (graph.queryByIdentifier('_:message-1')!['sender'] as { '@id': string }[])[0]!['@id'] = '_:person-1';
          })
        )
      )
      .then('should throw', (_, error) => assert.ok(error instanceof TypeError))
      .and('should not affect any messages', ({ graph }) => {
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-2' }]);
        assert.deepEqual(graph.queryByIdentifier('_:message-2')!['sender'], [{ '@id': '_:person-2' }]);
      })
      .when('the node reference of a message is replaced inside another edit()', ({ controller, graph }) => {
        controller.edit(() => {
          (graph.queryByIdentifier('_:message-1')!['sender'] as { '@id': string }[])[0] = { '@id': '_:person-1' };
        });
      })
      .then('should affect the message', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-1' }])
      )
      .and('should not affect another message', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-2')!['sender'], [{ '@id': '_:person-2' }])
      )
      .and('should freeze the node reference', ({ graph }) =>
        assert.equal(Object.isFrozen((graph.queryByIdentifier('_:message-1')!['sender'] as unknown[])[0]), true)
      )
      .when('the person no longer referenced is deleted', ({ controller, graph }) => {
        controller.edit(({ deleteNode }) => {
          graph.queryByIdentifier('_:message-2')!['sender'] = undefined;
          deleteNode('_:person-2');
        });
      })
      .then('should delete the person', ({ graph }) => assert.equal(graph.queryByIdentifier('_:person-2'), undefined));
  },
  NodeTest
);

scenario(
  'Node reference read inside edit() without modification',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('the node reference is read inside edit()', ({ controller, graph }) => {
        let isFrozenInsideEdit: boolean | undefined;

        const affectedNodeIdentifiers = controller.edit(() => {
          isFrozenInsideEdit = Object.isFrozen((graph.queryByIdentifier('_:message-1')!['sender'] as unknown[])[0]);
        });

        return { affectedNodeIdentifiers, isFrozenInsideEdit };
      })
      .then('should not affect any nodes', (_, { affectedNodeIdentifiers }) =>
        assert.deepEqual(Array.from(affectedNodeIdentifiers), [])
      )
      .and('the reference should be frozen inside edit()', (_, { isFrozenInsideEdit }) =>
        assert.equal(isFrozenInsideEdit, true)
      );
  },
  NodeTest
);

scenario(
  'Node reference written in a previous edit() is frozen',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('modifications are made to the node reference inside and outside edit()', ({ controller, graph }) => {
        const errors: unknown[] = [];
        const getReference = () => (graph.queryByIdentifier('_:message-1')!['sender'] as Record<string, unknown>[])[0]!;

        errors.push(captureError(() => (getReference()['@id'] = '_:person-2')));

        controller.edit(({ insertNode }) => {
          insertNode('_:person-2')['@type'] = new Set(['Person']);

          errors.push(captureError(() => (getReference()['@id'] = '_:person-2')));
          errors.push(captureError(() => (getReference()['@type'] = 'Person')));
          errors.push(captureError(() => delete getReference()['@id']));
        });

        return errors;
      })
      .then('should throw on every write', (_, [outsideEditError, atIdError, atTypeError, deleteError]) => {
        assert.throws(
          () => {
            throw outsideEditError;
          },
          { message: "Cannot assign to read only property '@id' of object '#<OwnedNodeReference>'", name: 'TypeError' }
        );
        assert.throws(
          () => {
            throw atIdError;
          },
          { message: "Cannot assign to read only property '@id' of object '#<OwnedNodeReference>'", name: 'TypeError' }
        );
        assert.throws(
          () => {
            throw atTypeError;
          },
          { message: 'Cannot add property @type, object is not extensible', name: 'TypeError' }
        );
        assert.throws(
          () => {
            throw deleteError;
          },
          { message: "Cannot delete property '@id' of #<OwnedNodeReference>", name: 'TypeError' }
        );
      })
      .and('should not modify the node reference', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-1' }])
      );
  },
  NodeTest
);

function modifyAfterWritten(
  controller: GraphController,
  graph: Graph,
  atId: string,
  message: string
): { readonly editError: unknown; readonly message: string } {
  const editError = captureError(() =>
    controller.edit(() => {
      const reference = { '@id': '_:person-1' };

      graph.queryByIdentifier('_:message-1')!['receiver'] = [reference];

      reference['@id'] = atId;
    })
  );

  return { editError, message };
}

scenario(
  'Node reference modified to invalid value after written inside edit()',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when.oneOf([
        [
          'the node reference is modified to a non-node identifier after written',
          ({ controller, graph }) =>
            modifyAfterWritten(
              controller,
              graph,
              'person-2',
              'Element of "receiver" must be a boolean, number, string, node reference, or JSON literal'
            )
        ],
        [
          'the node reference is modified to reference itself after written',
          ({ controller, graph }) =>
            modifyAfterWritten(
              controller,
              graph,
              '_:message-1',
              '"receiver" property must not reference "@id" of this node'
            )
        ]
      ])
      .then('edit() should throw', (_, { editError, message }) =>
        assert.throws(
          () => {
            throw editError;
          },
          { message }
        )
      )
      .and('should not have the property', ({ graph }) =>
        assert.equal('receiver' in graph.queryByIdentifier('_:message-1')!, false)
      );
  },
  NodeTest
);

scenario(
  'Removing node reference will not auto-delete on another side',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('the person is deleted', ({ controller }) =>
        captureError(() =>
          controller.edit(({ deleteNode }) => {
            deleteNode('_:person-1');
          })
        )
      )
      .then('edit() should throw', (_, editError) =>
        assert.throws(
          () => {
            throw editError;
          },
          { message: 'Node "_:person-1" referenced by "sender" of node "_:message-1" does not exist' }
        )
      )
      .and('should keep the person', ({ graph }) =>
        assert.equal(graph.queryByIdentifier('_:person-1')?.['@id'], '_:person-1')
      )
      .and('should keep the reference', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-1' }])
      );
  },
  NodeTest
);

scenario(
  'Deleting both the referencing and referenced nodes',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('both nodes are deleted', ({ controller }) =>
        controller.edit(({ deleteNode }) => {
          deleteNode('_:person-1');
          deleteNode('_:message-1');
        })
      )
      .then('should delete both nodes', ({ graph }) => {
        assert.equal(graph.queryByIdentifier('_:message-1'), undefined);
        assert.equal(graph.queryByIdentifier('_:person-1'), undefined);
      })
      .when('the person is inserted again and deleted without the message', ({ controller }) => {
        controller.edit(({ insertNode }) => {
          insertNode('_:person-1')['@type'] = new Set(['Person']);
        });

        controller.edit(({ deleteNode }) => {
          deleteNode('_:person-1');
        });
      })
      .then('should not be referenced by the deleted message', ({ graph }) =>
        assert.equal(graph.queryByIdentifier('_:person-1'), undefined)
      );
  },
  NodeTest
);

scenario(
  'Deleting and inserting the referenced node in the same edit()',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('the person is deleted and inserted again', ({ controller }) =>
        controller.edit(({ deleteNode, insertNode }) => {
          deleteNode('_:person-1');
          insertNode('_:person-1')['@type'] = new Set(['Person']);
        })
      )
      .then('message should continue to reference a person', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': '_:person-1' }])
      );
  },
  NodeTest
);

scenario(
  'Manual fix is required for edit() to succeed',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('the person is deleted and the reference is removed', ({ controller, graph }) =>
        controller.edit(({ deleteNode }) => {
          deleteNode('_:person-1');

          graph.queryByIdentifier('_:message-1')!['sender'] = undefined;
        })
      )
      .then('should delete the person', ({ graph }) => assert.equal(graph.queryByIdentifier('_:person-1'), undefined))
      .and('should remove the reference', ({ graph }) =>
        assert.equal('sender' in graph.queryByIdentifier('_:message-1')!, false)
      );
  },
  NodeTest
);

scenario(
  'Throw on non-blank node',
  bdd => {
    bdd
      .given('a graph', createGraph)
      .when('invalid node references are written', ({ controller }) => {
        const errors: unknown[] = [];
        let sender: unknown;

        controller.edit(({ insertNode }) => {
          insertNode('_:person-1')['@type'] = new Set(['Person']);

          const message = insertNode('_:message-1');

          message['@type'] = new Set(['Message']);

          for (const value of [
            { '@id': '_:person-1', '@type': 'Person' },
            { '@id': '_:person-1', name: ['John Doe'] },
            { '@id': '_:person-1', hasPart: [] },
            { identifier: new Set(['_:person-1']) },
            { '@id': 'person-1' },
            null
          ]) {
            errors.push(captureError(() => (message['sender'] = [value])));
          }

          message['sender'] = [];

          errors.push(
            captureError(() => (message['sender'] as unknown[]).push({ '@id': '_:person-1', '@type': 'Person' }))
          );

          sender = message['sender'];
        });

        return { errors, sender };
      })
      .then('should throw on every assignment', (_, { errors }) => {
        assert.equal(errors.length, 7);

        for (const error of errors.slice(0, -1)) {
          assert.throws(
            () => {
              throw error;
            },
            {
              message: 'Value of "sender" must be an array of boolean, number, string, node reference, or JSON literal'
            }
          );
        }

        assert.throws(
          () => {
            throw errors.at(-1);
          },
          { message: 'Element of "sender" must be a boolean, number, string, node reference, or JSON literal' }
        );
      })
      .and('should not push the value', (_, { sender }) => assert.equal((sender as unknown[]).length, 0));
  },
  NodeTest
);

scenario(
  'Throw on self-reference',
  bdd => {
    bdd
      .given('a graph', createGraph)
      .when('a node references itself', ({ controller }) => {
        const errors: unknown[] = [];
        let hasChildren: boolean | undefined;

        controller.edit(({ insertNode }) => {
          const person = insertNode('_:person-1');

          person['@type'] = new Set(['Person']);

          errors.push(captureError(() => (person['children'] = [{ '@id': '_:person-1' }])));

          hasChildren = 'children' in person;

          person['children'] = [];

          errors.push(captureError(() => (person['children'] as unknown[]).push({ '@id': '_:person-1' })));
        });

        return { errors, hasChildren };
      })
      .then('should throw on every write', (_, { errors }) => {
        assert.equal(errors.length, 2);

        for (const error of errors) {
          assert.throws(
            () => {
              throw error;
            },
            { message: '"children" property must not reference "@id" of this node' }
          );
        }
      })
      .and('should not assign the value', (_, { hasChildren }) => assert.equal(hasChildren, false))
      .and('should inserted the person node', ({ graph }) => assert(graph.queryByIdentifier('_:person-1')));
  },
  NodeTest
);

scenario(
  'Self-reference by "identifier" of this node',
  bdd => {
    bdd
      .given('a graph with a message', () => {
        const { controller, graph } = createGraph();

        controller.edit(({ insertNode }) => {
          insertNode('_:message-1')['@type'] = new Set(['Message']);
        });

        return { controller, graph };
      })
      .when('the message references itself by its "identifier"', ({ controller, graph }) => {
        let writeError: unknown;

        const editError = captureError(() =>
          controller.edit(() => {
            const message = graph.queryByIdentifier('_:message-1')!;

            message.identifier = new Set(['urn:com-example:message:1']);

            writeError = captureError(() => (message['sender'] = [{ '@id': 'urn:com-example:message:1' }]));
          })
        );

        return { editError, writeError };
      })
      .then('should not throw immediately', (_, { writeError }) => assert.equal(writeError, undefined))
      .and('edit() should throw', (_, { editError }) =>
        assert.throws(
          () => {
            throw editError;
          },
          {
            message:
              '"sender" of node "_:message-1" must reference "@id" instead of "identifier" of "urn:com-example:message:1"'
          }
        )
      )
      .and('should not modify the message', ({ graph }) => {
        const message = graph.queryByIdentifier('_:message-1')!;

        assert.equal(message.identifier, undefined);
        assert.equal('sender' in message, false);
      });
  },
  NodeTest
);

scenario(
  'Referencing "identifier" which becomes "@id" of another node in the same edit()',
  bdd => {
    bdd
      .given('a graph with a message', () => {
        const { controller, graph } = createGraph();

        controller.edit(({ insertNode }) => {
          insertNode('_:message-1')['@type'] = new Set(['Message']);
        });

        return { controller, graph };
      })
      .when(
        'the message references its "identifier", which is then moved to "@id" of a new message',
        ({ controller, graph }) =>
          controller.edit(({ insertNode }) => {
            const message1 = graph.queryByIdentifier('_:message-1')!;

            message1.identifier = new Set(['urn:com-example:message:1']);
            message1['sender'] = [{ '@id': 'urn:com-example:message:1' }];

            insertNode('urn:com-example:message:1')['@type'] = new Set(['Message']);

            message1.identifier = undefined;
          })
      )
      .then('should affect both messages', (_, affectedNodeIdentifiers) =>
        assert.deepEqual(Array.from(affectedNodeIdentifiers).sort(), ['_:message-1', 'urn:com-example:message:1'])
      )
      .and('should reference the new message', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('_:message-1')!['sender'], [{ '@id': 'urn:com-example:message:1' }])
      )
      .and('should not have "identifier"', ({ graph }) =>
        assert.equal(graph.queryByIdentifier('_:message-1')!.identifier, undefined)
      )
      .and('should have the new message', ({ graph }) =>
        assert.deepEqual(graph.queryByIdentifier('urn:com-example:message:1')!['@type'], new Set(['Message']))
      )
      .when('deleting the new message while still referenced', ({ controller }) =>
        captureError(() => controller.edit(({ deleteNode }) => deleteNode('urn:com-example:message:1')))
      )
      .then('edit() should throw', (_, editError) =>
        assert.throws(
          () => {
            throw editError;
          },
          { message: 'Node "urn:com-example:message:1" referenced by "sender" of node "_:message-1" does not exist' }
        )
      );
  },
  NodeTest
);

scenario(
  'Throw on node reference with getter "@id"',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('node references with getter "@id" are written', ({ controller, graph }) => {
        const errors: unknown[] = [];

        controller.edit(() => {
          const message = graph.queryByIdentifier('_:message-1')!;

          errors.push(
            captureError(
              () =>
                (message['receiver'] = [
                  {
                    get '@id'() {
                      return '_:person-1';
                    }
                  }
                ])
            )
          );

          errors.push(
            captureError(() =>
              (message['sender'] as unknown[]).push({
                get '@id'() {
                  return '_:person-1';
                }
              })
            )
          );
        });

        return errors;
      })
      .then('should throw on every write', (_, [assignError, pushError]) => {
        assert.throws(
          () => {
            throw assignError;
          },
          {
            message: 'Value of "receiver" must be an array of boolean, number, string, node reference, or JSON literal'
          }
        );
        assert.throws(
          () => {
            throw pushError;
          },
          { message: 'Element of "sender" must be a boolean, number, string, node reference, or JSON literal' }
        );
      })
      .and('should not modify the message', ({ graph }) => {
        const message = graph.queryByIdentifier('_:message-1')!;

        assert.equal('receiver' in message, false);
        assert.deepEqual(message['sender'], [{ '@id': '_:person-1' }]);
      });
  },
  NodeTest
);

scenario(
  'Node reference with "@id" redefined as getter after written inside edit()',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('"@id" of the node reference is redefined as a getter after written', ({ controller, graph }) =>
        captureError(() =>
          controller.edit(() => {
            const reference = { '@id': '_:person-1' };

            graph.queryByIdentifier('_:message-1')!['receiver'] = [reference];

            Object.defineProperty(reference, '@id', { enumerable: true, get: () => '_:person-1' });
          })
        )
      )
      .then('edit() should throw', (_, editError) =>
        assert.throws(
          () => {
            throw editError;
          },
          { message: 'Element of "receiver" must be a boolean, number, string, node reference, or JSON literal' }
        )
      )
      .and('should not have the property', ({ graph }) =>
        assert.equal('receiver' in graph.queryByIdentifier('_:message-1')!, false)
      );
  },
  NodeTest
);

scenario(
  'Node reference frozen by userland should still be copied',
  bdd => {
    bdd
      .given('a graph with a message referencing a person', createGraphWithReference)
      .when('a node reference frozen by userland is written', ({ controller, graph }) => {
        const reference = Object.freeze({ '@id': '_:person-1' });

        controller.edit(() => {
          graph.queryByIdentifier('_:message-1')!['receiver'] = [reference];
        });

        return reference;
      })
      .then('should copy the node reference', ({ graph }, reference) => {
        const [element] = graph.queryByIdentifier('_:message-1')!['receiver'] as unknown[];

        assert.notEqual(element, reference);
        assert.deepEqual(element, { '@id': '_:person-1' });
        assert.equal(Object.isFrozen(element), true);
      });
  },
  NodeTest
);
