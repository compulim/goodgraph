/// <reference types="node" />

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import * as NodeTest from 'node:test';
import { Graph, type GraphController } from './Graph.ts';
import { type NodeIdentifier } from './schema/NodeIdentifier.ts';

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

scenario(
  'a parent node with 2 children',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children', precondition => {
        precondition.controller.edit(({ insertNode }) => {
          const conversation = insertNode('_:conversation');

          conversation['@type'] = new Set(['Conversation']);

          const message1 = insertNode('_:message-1');

          message1['@type'] = new Set(['Message']);
          message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

          const message2 = insertNode('_:message-2');

          message2['@type'] = new Set(['Message']);
          message2.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();

          // Intentionally add second message before the first one.
          conversation.hasPart = new Set(['_:message-2', '_:message-1']);
        });

        return precondition;
      })
      .when('getSortedPartIdentifiers() is called', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:conversation', { ascending: true, by: 'temporal' })
      )
      .then('should return children node indentifier in sorted order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2'])
      );
  },
  NodeTest
);

scenario(
  '2 parent nodes with 2 children',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with 2 parent nodes with 2 children', precondition => {
        precondition.controller.edit(({ insertNode }) => {
          const conversation1 = insertNode('_:conversation-1');

          conversation1['@type'] = new Set(['Conversation']);

          const conversation2 = insertNode('_:conversation-2');

          conversation2['@type'] = new Set(['Conversation']);

          const message1 = insertNode('_:message-1');

          message1['@type'] = new Set(['Message']);
          message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

          const message2 = insertNode('_:message-2');

          message2['@type'] = new Set(['Message']);
          message2.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();

          const message3 = insertNode('_:message-3');

          message3['@type'] = new Set(['Message']);
          message3.temporal = new Date('2026-12-03T00:00:00.000Z').toISOString();

          // Intentionally add second message before the first one.
          conversation1.hasPart = new Set(['_:message-2', '_:message-1']);
          conversation2.hasPart = new Set(['_:message-3', '_:message-2']);
        });

        return precondition;
      })
      .when('getSortedPartIdentifiers() is called on first parent', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:conversation-1', { ascending: true, by: 'temporal' })
      )
      .then('should return children node indentifier in sorted order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2'])
      )
      .when('getSortedPartIdentifiers() is called on second parent', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:conversation-2', { ascending: true, by: 'temporal' })
      )
      .then('should return children node indentifier in sorted order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-2', '_:message-3'])
      );
  },
  NodeTest
);

/** Populates "_:conversation" with "_:message-1" (2026-12-01) and "_:message-2" (2026-12-02). */
function populateConversation(controller: GraphController): void {
  controller.edit(({ insertNode }) => {
    const conversation = insertNode('_:conversation');

    conversation['@type'] = new Set(['Conversation']);

    const message1 = insertNode('_:message-1');

    message1['@type'] = new Set(['Message']);
    message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

    const message2 = insertNode('_:message-2');

    message2['@type'] = new Set(['Message']);
    message2.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();

    conversation.hasPart = new Set(['_:message-1', '_:message-2']);
  });
}

scenario(
  'children added via "isPartOf" inside the same edit()',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .when(
        'children are added via "isPartOf" and getSortedPartIdentifiers() is called inside edit()',
        ({ controller, graph }) => {
          let partIds: readonly NodeIdentifier[] | undefined;

          controller.edit(({ insertNode }) => {
            const conversation = insertNode('_:conversation');

            conversation['@type'] = new Set(['Conversation']);

            const message1 = insertNode('_:message-1');

            message1['@type'] = new Set(['Message']);
            message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

            const message2 = insertNode('_:message-2');

            message2['@type'] = new Set(['Message']);
            message2.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();

            // Intentionally add the second message before the first message.
            message2.isPartOf = new Set(['_:conversation']);
            message1.isPartOf = new Set(['_:conversation']);

            partIds = graph.getSortedPartIdentifiers('_:conversation', { ascending: true, by: 'temporal' }).flat();
          });

          return partIds;
        }
      )
      .then('should return children node identifier in sorted order', (_, partIds) =>
        assert.deepEqual(partIds, ['_:message-1', '_:message-2'])
      )
      .when('getSortedPartIdentifiers() is called after edit()', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:conversation')
      )
      .then('should return children node identifier in sorted order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2'])
      );
  },
  NodeTest
);

scenario(
  'children added via "isPartOf" before the parent is inserted',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .when('children are added via "isPartOf" before the parent is inserted', ({ controller, graph }) => {
        let resultInsideEdit: readonly (readonly NodeIdentifier[])[];

        controller.edit(({ insertNode }) => {
          const message1 = insertNode('_:message-1');

          message1['@type'] = new Set(['Message']);
          message1.isPartOf = new Set(['_:conversation']);
          message1.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();

          const message2 = insertNode('_:message-2');

          message2['@type'] = new Set(['Message']);
          message2.isPartOf = new Set(['_:conversation']);
          message2.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

          insertNode('_:conversation')['@type'] = new Set(['Conversation']);

          resultInsideEdit = graph.getSortedPartIdentifiers('_:conversation');
        });

        return resultInsideEdit!;
      })
      .then('should return children node identifier in sorted order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-2', '_:message-1'])
      );
  },
  NodeTest
);

scenario(
  'children added via "hasPart" before children are inserted',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .when('children are added via "hasPart" before children are inserted', ({ controller, graph }) => {
        let resultInsideEdit: readonly (readonly NodeIdentifier[])[];

        controller.edit(({ insertNode }) => {
          const conversation = insertNode('_:conversation');

          conversation['@type'] = new Set(['Conversation']);
          conversation.hasPart = new Set(['_:message-1', '_:message-2']);

          const message1 = insertNode('_:message-1');

          message1['@type'] = new Set(['Message']);
          message1.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();

          const message2 = insertNode('_:message-2');

          message2['@type'] = new Set(['Message']);
          message2.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

          resultInsideEdit = graph.getSortedPartIdentifiers('_:conversation');
        });

        return resultInsideEdit!;
      })
      .then('should return children node identifier in sorted order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-2', '_:message-1'])
      );
  },
  NodeTest
);

scenario(
  'modifying "temporal" value',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children', precondition => {
        populateConversation(precondition.controller);

        return precondition;
      })
      .when('"temporal" of the first child is modified to be the latest', ({ controller, graph }) => {
        controller.edit(() => {
          graph.queryByIdentifier('_:message-1')!.temporal = new Date('2026-12-03T00:00:00.000Z').toISOString();
        });

        return graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should return the first child last', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-2', '_:message-1'])
      )
      .when('"temporal" of the first child is removed', ({ controller, graph }) => {
        controller.edit(() => {
          graph.queryByIdentifier('_:message-1')!.temporal = undefined;
        });

        return graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should return the first child first', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2'])
      );
  },
  NodeTest
);

scenario(
  'removing from parent',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children', precondition => {
        populateConversation(precondition.controller);

        return precondition;
      })
      .when('"isPartOf" of the first child is removed', ({ controller, graph }) => {
        controller.edit(() => {
          graph.queryByIdentifier('_:message-1')!.isPartOf = undefined;
        });

        return graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should return the second child only', (_, outcome) => assert.deepEqual(outcome.flat(), ['_:message-2']))
      .when('the first child is added back via "hasPart"', ({ controller, graph }) => {
        controller.edit(() => {
          graph.queryByIdentifier('_:conversation')!.hasPart?.add('_:message-1');
        });

        return graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should return both children in sorted order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2'])
      )
      .when('the second child is deleted', ({ controller, graph }) => {
        controller.edit(({ deleteNode }) => {
          deleteNode('_:message-2');
        });

        return graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should return the first child only', (_, outcome) => assert.deepEqual(outcome.flat(), ['_:message-1']));
  },
  NodeTest
);

scenario(
  'child without valid "temporal" is assumed 0',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .when('a parent node with a child without "temporal" is added', ({ controller, graph }) => {
        controller.edit(({ insertNode }) => {
          const conversation = insertNode('_:conversation');

          conversation['@type'] = new Set(['Conversation']);

          const message1 = insertNode('_:message-1');

          message1['@type'] = new Set(['Message']);
          message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

          // "_:message-2" has no "temporal" value.
          insertNode('_:message-2')['@type'] = new Set(['Message']);

          conversation.hasPart = new Set(['_:message-1', '_:message-2']);
        });

        return graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should return the child without "temporal" first', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-2', '_:message-1'])
      );
  },
  NodeTest
);

scenario(
  'failed edit() should roll back',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children', precondition => {
        populateConversation(precondition.controller);

        return precondition;
      })
      .when(
        '"temporal" of the first child is modified to be the latest inside a failing edit()',
        ({ controller, graph }) => {
          let partIdsInsideEdit: readonly NodeIdentifier[] | undefined;
          let error: unknown;

          try {
            controller.edit(({ deleteNode, insertNode }) => {
              graph.queryByIdentifier('_:message-1')!.temporal = new Date('2026-12-03T00:00:00.000Z').toISOString();

              const message3 = insertNode('_:message-3');

              message3['@type'] = new Set(['Message']);
              message3.isPartOf = new Set(['_:conversation']);

              deleteNode('_:message-2');

              partIdsInsideEdit = graph.getSortedPartIdentifiers('_:conversation').flat();

              throw new Error('Artificial');
            });
          } catch (caught) {
            error = caught;
          }

          return { error, partIdsInsideEdit };
        }
      )
      .then('should throw', (_, { error }) => assert.equal((error as Error | undefined)?.message, 'Artificial'))
      .and('should return modified sorted order inside edit()', (_, { partIdsInsideEdit }) =>
        assert.deepEqual(partIdsInsideEdit, ['_:message-3', '_:message-1'])
      )
      .when('getSortedPartIdentifiers() is called after edit()', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:conversation')
      )
      .then('should return the original sorted order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2'])
      );
  },
  NodeTest
);

scenario(
  'failed edit() should roll back order of children with same "temporal"',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 3 children without "temporal"', precondition => {
        precondition.controller.edit(({ insertNode }) => {
          const conversation = insertNode('_:conversation');

          conversation['@type'] = new Set(['Conversation']);

          for (const atId of ['_:message-1', '_:message-2', '_:message-3'] as const) {
            insertNode(atId)['@type'] = new Set(['Message']);
          }

          conversation.hasPart = new Set(['_:message-1', '_:message-2', '_:message-3']);
        });

        return precondition;
      })
      .when('the first child is removed and added back inside a failing edit()', ({ controller, graph }) => {
        try {
          controller.edit(() => {
            const conversation = graph.queryByIdentifier('_:conversation')!;

            conversation.hasPart?.delete('_:message-1');
            conversation.hasPart?.add('_:message-1');

            throw new Error('Artificial');
          });
        } catch {
          // Intentionally ignored.
        }

        return graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should return the original order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2', '_:message-3'])
      );
  },
  NodeTest
);

scenario(
  'descending order',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children', precondition => {
        populateConversation(precondition.controller);

        return precondition;
      })
      .when('getSortedPartIdentifiers() is called with "ascending" of false', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:conversation', { ascending: false, by: 'temporal' })
      )
      .then('should return children node identifier in reversed order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-2', '_:message-1'])
      )
      .when(
        'a child with same "temporal" is added and "temporal" of the first child is modified',
        ({ controller, graph }) => {
          const descending = graph.getSortedPartIdentifiers('_:conversation', { ascending: false, by: 'temporal' });

          controller.edit(({ insertNode }) => {
            const message3 = insertNode('_:message-3');

            message3['@type'] = new Set(['Message']);
            message3.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();
            message3.isPartOf = new Set(['_:conversation']);

            graph.queryByIdentifier('_:message-1')!.temporal = new Date('2026-12-03T00:00:00.000Z').toISOString();
          });

          return {
            ascending: graph.getSortedPartIdentifiers('_:conversation').flat(),
            descending,
            descendingAfterEdit: graph.getSortedPartIdentifiers('_:conversation', { ascending: false, by: 'temporal' })
          };
        }
      )
      .then('should return children in ascending order', (_, { ascending }) =>
        assert.deepEqual(ascending, ['_:message-2', '_:message-3', '_:message-1'])
      )
      .and('should return children in exact reverse of ascending order', (_, { descendingAfterEdit }) =>
        assert.deepEqual(descendingAfterEdit.flat(), ['_:message-1', '_:message-3', '_:message-2'])
      )
      .and('should return a live view', (_, { descending, descendingAfterEdit }) =>
        assert.equal(descending, descendingAfterEdit)
      )
      .when('"temporal" of the first child is modified inside a failing edit()', ({ controller, graph }) => {
        try {
          controller.edit(() => {
            graph.queryByIdentifier('_:message-1')!.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

            throw new Error('Artificial');
          });
        } catch {
          // Intentionally ignored.
        }

        return graph.getSortedPartIdentifiers('_:conversation', { ascending: false, by: 'temporal' });
      })
      .then('should return the original descending order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-3', '_:message-2'])
      );
  },
  NodeTest
);

scenario(
  'parent without children or not exist',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children', precondition => {
        populateConversation(precondition.controller);

        return precondition;
      })
      .when('getSortedPartIdentifiers() is called on a node without children', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:message-1')
      )
      .then('should return empty array', (_, outcome) => assert.deepEqual(outcome.flat(), []))
      .when('getSortedPartIdentifiers() is called on a node which does not exist', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:not-exist')
      )
      .then('should return empty array', (_, outcome) => assert.deepEqual(outcome.flat(), []))
      .when('getSortedPartIdentifiers() is called with unsupported "by"', ({ graph }) => {
        try {
          graph.getSortedPartIdentifiers('_:conversation', { by: 'name' as 'temporal' });
        } catch (error) {
          return error;
        }

        return undefined;
      })
      .then('should throw', (_, error) => assert.ok(error instanceof Error));
  },
  NodeTest
);

scenario(
  'setting "temporal" property with same numeric value',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children with Unix epoch', precondition => {
        precondition.controller.edit(({ insertNode }) => {
          const conversation = insertNode('_:conversation');

          conversation['@type'] = new Set(['Conversation']);

          const message1 = insertNode('_:message-1');

          message1['@type'] = new Set(['Message']);
          message1.temporal = new Date(0).toISOString(); // Unix epoch.

          const message2 = insertNode('_:message-2');

          message2['@type'] = new Set(['Message']);
          message2.temporal = new Date(0).toISOString(); // Same time.

          conversation.hasPart = new Set(['_:message-1', '_:message-2']);
        });

        return precondition;
      })
      .when('the "temporal" property of the first node is removed', precondition => {
        precondition.controller.edit(() => {
          precondition.graph.queryByIdentifier('_:message-1')!.temporal = undefined; // Removed, treat as 0.
        });

        return precondition.graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should kept same order', (_, outcome) => assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2']));

    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children', precondition => {
        populateConversation(precondition.controller);

        return precondition;
      })
      .when('the "temporal" property of the second node is removed', precondition => {
        precondition.controller.edit(() => {
          precondition.graph.queryByIdentifier('_:message-2')!.temporal = undefined; // Removed, treat as 0.
        });

        return precondition.graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should kept same order', (_, outcome) => assert.deepEqual(outcome.flat(), ['_:message-1', '_:message-2']));
  },
  NodeTest
);

scenario(
  'result should be live including empty',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node only', precondition => {
        precondition.controller.edit(({ insertNode }) => {
          const conversation = insertNode('_:conversation');

          conversation['@type'] = new Set(['Conversation']);
        });

        return precondition;
      })
      .when('got the sorted part identifiers', precondition => {
        return precondition.graph.getSortedPartIdentifiers('_:conversation');
      })
      .then('should return empty', (_, outcome) => {
        assert.deepEqual(outcome.flat(), []);
      })
      .when('a child node is added', (precondition, prevOutcome) => {
        precondition.controller.edit(({ insertNode }) => {
          const message = insertNode('_:message-1');

          message['@type'] = new Set(['Message']);
          message.isPartOf = new Set(['_:conversation']);
        });

        return { outcome: precondition.graph.getSortedPartIdentifiers('_:conversation'), prevOutcome };
      })
      .then('current outcome should return a node', (_, outcome) =>
        assert.deepEqual(outcome.outcome.flat(), ['_:message-1'])
      )
      .and('previous outcome should return a node', (_, outcome) =>
        assert.deepEqual(outcome.prevOutcome.flat(), ['_:message-1'])
      )
      .and('both current outcome and previous outcome are the same', (_, outcome) =>
        assert.equal(outcome.outcome, outcome.prevOutcome)
      );
  },
  NodeTest
);

scenario(
  'result should be live in descending order including empty',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node only', precondition => {
        precondition.controller.edit(({ insertNode }) => {
          insertNode('_:conversation')['@type'] = new Set(['Conversation']);
        });

        return precondition;
      })
      .when('got the sorted part identifiers in descending order', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:conversation', { ascending: false, by: 'temporal' })
      )
      .then('should return empty', (_, outcome) => assert.deepEqual(outcome.flat(), []))
      .when('2 child nodes are added', ({ controller }, prevOutcome) => {
        controller.edit(({ insertNode }) => {
          const message1 = insertNode('_:message-1');

          message1['@type'] = new Set(['Message']);
          message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();
          message1.isPartOf = new Set(['_:conversation']);

          const message2 = insertNode('_:message-2');

          message2['@type'] = new Set(['Message']);
          message2.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();
          message2.isPartOf = new Set(['_:conversation']);
        });

        return prevOutcome;
      })
      .then('previous outcome should return children in descending order', (_, outcome) =>
        assert.deepEqual(outcome.flat(), ['_:message-2', '_:message-1'])
      );
  },
  NodeTest
);

scenario(
  'result should be live after the last child is removed',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node with 2 children', precondition => {
        populateConversation(precondition.controller);

        return precondition;
      })
      .when('got the sorted part identifiers', ({ graph }) => ({
        ascending: graph.getSortedPartIdentifiers('_:conversation'),
        descending: graph.getSortedPartIdentifiers('_:conversation', { ascending: false, by: 'temporal' })
      }))
      .then('should return 2 children', (_, { ascending, descending }) => {
        assert.deepEqual(ascending.flat(), ['_:message-1', '_:message-2']);
        assert.deepEqual(descending.flat(), ['_:message-2', '_:message-1']);
      })
      .when('all children are removed', ({ controller, graph }, prevOutcome) => {
        controller.edit(() => {
          graph.queryByIdentifier('_:conversation')!.hasPart = undefined;
        });

        return prevOutcome;
      })
      .then('previous outcome should return empty', (_, { ascending, descending }) => {
        assert.deepEqual(ascending.flat(), []);
        assert.deepEqual(descending.flat(), []);
      })
      .when('a child is added back', ({ controller, graph }, prevOutcome) => {
        controller.edit(() => {
          graph.queryByIdentifier('_:message-1')!.isPartOf = new Set(['_:conversation']);
        });

        return prevOutcome;
      })
      .then('previous outcome should return the child', (_, { ascending, descending }) => {
        assert.deepEqual(ascending.flat(), ['_:message-1']);
        assert.deepEqual(descending.flat(), ['_:message-1']);
      });
  },
  NodeTest
);

scenario(
  'result read inside a failing edit() should be live after rollback',
  bdd => {
    bdd
      .given('a graph and a controller', () => createGraph())
      .and('populated with a parent node only', precondition => {
        precondition.controller.edit(({ insertNode }) => {
          insertNode('_:conversation')['@type'] = new Set(['Conversation']);
        });

        return precondition;
      })
      .when(
        'a child is added and the sorted part identifiers are read inside a failing edit()',
        ({ controller, graph }) => {
          let outcome: readonly (readonly string[])[] | undefined;
          let outcomeInsideEdit: readonly string[] | undefined;

          try {
            controller.edit(({ insertNode }) => {
              const message = insertNode('_:message-1');

              message['@type'] = new Set(['Message']);
              message.isPartOf = new Set(['_:conversation']);

              outcome = graph.getSortedPartIdentifiers('_:conversation');
              outcomeInsideEdit = outcome.flat();

              throw new Error('Artificial');
            });
          } catch {
            // Intentionally ignored.
          }

          return { outcome: outcome!, outcomeInsideEdit: outcomeInsideEdit! };
        }
      )
      .then('should return the child inside edit()', (_, { outcomeInsideEdit }) =>
        assert.deepEqual(outcomeInsideEdit, ['_:message-1'])
      )
      .and('should return empty after rollback', (_, { outcome }) => assert.deepEqual(outcome.flat(), []))
      .when('a child is added', ({ controller }, prevOutcome) => {
        controller.edit(({ insertNode }) => {
          const message = insertNode('_:message-2');

          message['@type'] = new Set(['Message']);
          message.isPartOf = new Set(['_:conversation']);
        });

        return prevOutcome;
      })
      .then('should return the child', (_, { outcome }) => assert.deepEqual(outcome.flat(), ['_:message-2']));
  },
  NodeTest
);
