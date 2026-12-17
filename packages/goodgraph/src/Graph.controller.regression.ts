/// <reference types="node" />

// Regression tests: created in response to review comments or bugs found in self-review.

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import * as NodeTest from 'node:test';
import { Graph, type GraphController } from './Graph.ts';
import { type Node } from './Node.ts';
import { type NodeIdentifier } from './schema/NodeIdentifier.ts';

/** Subclassing is not supported, the controller must skip these overrides and call the original `Graph`. */
class OverriddenGraph extends Graph {
  override getSortedPartIdentifiers(): readonly (readonly NodeIdentifier[])[] {
    return [];
  }

  override queryByIdentifier(): Node | undefined {
    return undefined;
  }
}

scenario(
  'controller reads of a subclassed graph',
  bdd => {
    bdd
      .given('a subclassed graph with overridden read methods, and a controller', () => {
        let controller: GraphController | undefined;
        const graph = new OverriddenGraph({
          start(c: GraphController) {
            controller = c;
          }
        });

        if (!controller) {
          throw new Error('start() must be called when graph is constructed');
        }

        return { controller, graph };
      })
      .and('populated with a parent node with a child', precondition => {
        precondition.controller.edit(({ insertNode }) => {
          insertNode('_:conversation')['@type'] = new Set(['Conversation']);

          const message = insertNode('_:message-1');

          message['@type'] = new Set(['Message']);
          message.isPartOf = new Set(['_:conversation']);
        });

        return precondition;
      })
      .when('reading via the controller', ({ controller }) => ({
        node: controller.queryByIdentifier('_:message-1'),
        sortedPartIdentifiers: controller.getSortedPartIdentifiers('_:conversation').flat()
      }))
      .then('queryByIdentifier() should skip the override', (_, { node }) => assert.equal(node?.['@id'], '_:message-1'))
      .and('getSortedPartIdentifiers() should skip the override', (_, { sortedPartIdentifiers }) =>
        assert.deepStrictEqual(sortedPartIdentifiers, ['_:message-1'])
      );
  },
  NodeTest
);
