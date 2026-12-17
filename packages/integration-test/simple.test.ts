import { scenario } from '@testduet/given-when-then';
import assert from 'assert';
import * as NodeTest from 'node:test';
import { Graph } from 'goodgraph';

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
