import { scenario } from '@testduet/given-when-then';
import assert from 'assert';
import * as NodeTest from 'node:test';
import { Graph } from './Graph.ts';

scenario(
  'Insert a node',
  bdd => {
    bdd
      .given('a prepopulated graph', () => {
        const graph = new Graph({
          start(controller) {
            controller.edit(({ insertNode }) => {
              const person = insertNode('_:person-1');

              person['@type'] = new Set(['Person']);
              person['name'] = ['William Shakespeare'];
              person['rawJSON'] = [{ '@type': '@json', '@value': { name: 'William Shakespeare' } }];
            });
          }
        });

        return graph;
      })
      .when('the nodes are queried', graph => graph.queryByIdentifier('_:person-1'))
      .then('author should match', (_, outcome) => {
        assert.partialDeepStrictEqual(outcome, {
          '@id': '_:person-1',
          '@type': new Set(['Person']),
          name: ['William Shakespeare'],
          rawJSON: [{ '@type': '@json', '@value': { name: 'William Shakespeare' } }]
        });
      });
  },
  NodeTest
);

scenario(
  'Simple relationship',
  bdd => {
    bdd
      .given('a prepopulated graph', () => {
        const graph = new Graph({
          start(controller) {
            controller.edit(({ insertNode }) => {
              const play = insertNode('_:play-1');

              assert.ok(controller.queryByIdentifier('_:play-1')); // Dirty read: after insert, node can be accessed immediately, however, content is not fully validated.

              play['@type'] = new Set(['Play']);
              play['name'] = ['Hamlet'];

              const person = insertNode('_:person-1');

              person['@type'] = new Set(['Person']);
              person['name'] = ['William Shakespeare'];

              play['author'] = [{ '@id': '_:person-1' }];
            });
          }
        });

        return graph;
      })
      .when('the nodes are queried', graph => ({
        author: graph.queryByIdentifier('_:person-1'),
        play: graph.queryByIdentifier('_:play-1')
      }))
      .then('author should match', (_, { author }) => {
        assert.partialDeepStrictEqual(author, {
          '@id': '_:person-1',
          '@type': new Set(['Person']),
          name: ['William Shakespeare']
        });
      })
      .and('play should match', (_, { play }) => {
        assert.partialDeepStrictEqual(play, {
          '@id': '_:play-1',
          '@type': new Set(['Play']),
          author: [{ '@id': '_:person-1' }],
          name: ['Hamlet']
        });
      });
  },
  NodeTest
);

scenario(
  'Parent-child relationship',
  bdd => {
    bdd
      .given('a prepopulated graph', () => {
        const graph = new Graph({
          start(controller) {
            controller.edit(({ insertNode }) => {
              const conversation = insertNode('_:conversation-1');

              conversation['@type'] = new Set(['Conversation']);
              conversation['name'] = ['Elsinore. A platform before the castle.'];

              const message1 = insertNode('_:message-1');

              message1['@type'] = new Set(['Message']);
              message1['text'] = ["Who's there?"];
              message1.isPartOf = new Set(['_:conversation-1']);

              assert.partialDeepStrictEqual(conversation.hasPart, new Set(['_:message-1']));

              const message2 = insertNode('_:message-2');

              message2['@type'] = new Set(['Message']);
              message2['text'] = ['Nay, answer me: stand, and unfold yourself.'];
              message2.isPartOf = new Set(['_:conversation-1']);

              assert.partialDeepStrictEqual(conversation.hasPart, new Set(['_:message-1', '_:message-2']));
            });
          }
        });

        return graph;
      })
      .when('the nodes are queried', graph => ({
        conversation: graph.queryByIdentifier('_:conversation-1')
      }))
      .then('conversation should match', (_, { conversation }) => {
        assert.partialDeepStrictEqual(conversation, {
          '@id': '_:conversation-1',
          '@type': new Set(['Conversation']),
          hasPart: new Set(['_:message-1', '_:message-2']),
          name: ['Elsinore. A platform before the castle.']
        });
      });
  },
  NodeTest
);

scenario(
  'Sorted children',
  bdd => {
    bdd
      .given(
        'a prepopulated graph',
        () =>
          new Graph({
            start(controller) {
              controller.edit(({ insertNode }) => {
                const message2 = insertNode('_:message-2');

                message2['@type'] = new Set(['Message']);
                message2['text'] = ['Nay, answer me: stand, and unfold yourself.'];

                const message1 = insertNode('_:message-1');

                message1['@type'] = new Set(['Message']);
                message1['text'] = ["Who's there?"];

                message2.isPartOf = new Set(['_:conversation-1']);
                message1.isPartOf = new Set(['_:conversation-1']);

                const conversation = insertNode('_:conversation-1'); // Inserted after `isPartOf`, is fixed immediately.

                conversation['@type'] = new Set(['Conversation']);
                conversation['name'] = ['Elsinore. A platform before the castle.'];

                assert.deepEqual(controller.getSortedPartIdentifiers('_:conversation-1'), [
                  ['_:message-2', '_:message-1']
                ]); // Message 2 is inserted before message 1.

                message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();
                message2.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();
              });
            }
          })
      )
      .when('the nodes are queried', graph => graph.getSortedPartIdentifiers('_:conversation-1'))
      .then('order should match', (_, outcome) => assert.deepEqual(outcome, [['_:message-1', '_:message-2']]));
  },
  NodeTest
);
