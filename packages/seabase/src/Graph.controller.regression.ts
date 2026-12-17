/// <reference types="node" />

// Regression tests: created in response to review comments or bugs found in self-review.

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import * as NodeTest from 'node:test';
import { Graph, type GraphController, type GraphUnderlyingSource } from './Graph.ts';
import { type Node } from './Node.ts';
import { type NodeIdentifier } from './schema/NodeIdentifier.ts';

/** A subclass with overrides depending on its own private fields, which are not initialized while `start()` is called. */
class CachedGraph extends Graph {
  constructor(graphSource: GraphUnderlyingSource) {
    super(graphSource);
  }

  #cache = new Map<NodeIdentifier, Node | undefined>();

  override getSortedPartIdentifiers(
    ...args: Parameters<Graph['getSortedPartIdentifiers']>
  ): ReturnType<Graph['getSortedPartIdentifiers']> {
    this.#cache.clear();

    return super.getSortedPartIdentifiers(...args);
  }

  override queryByIdentifier(identifier: NodeIdentifier): Node | undefined {
    if (!this.#cache.has(identifier)) {
      this.#cache.set(identifier, super.queryByIdentifier(identifier));
    }

    return this.#cache.get(identifier);
  }
}

scenario(
  'controller reads during start() of a subclass with overrides',
  bdd => {
    bdd
      .given('a graph source which reads via controller during start()', () => {
        const result: {
          controller?: GraphController | undefined;
          node?: Node | undefined;
          sortedPartIdentifiers?: readonly NodeIdentifier[] | undefined;
        } = {};

        const graphSource: GraphUnderlyingSource = {
          start(controller) {
            controller.edit(({ insertNode }) => {
              const conversation = insertNode('_:conversation');

              conversation['@type'] = new Set(['Conversation']);

              const message = insertNode('_:message-1');

              message['@type'] = new Set(['Message']);
              message.isPartOf = new Set(['_:conversation']);
            });

            result.controller = controller;
            result.node = controller.queryByIdentifier('_:message-1');
            result.sortedPartIdentifiers = controller.getSortedPartIdentifiers('_:conversation').flat();
          }
        };

        return { graphSource, result };
      })
      .when('the subclass is constructed', ({ graphSource }) => new CachedGraph(graphSource))
      .then('should read the node during start()', ({ result }) => assert.equal(result.node?.['@id'], '_:message-1'))
      .and('should read sorted part identifiers during start()', ({ result }) =>
        assert.deepStrictEqual(result.sortedPartIdentifiers, ['_:message-1'])
      )
      .and('should return the same node as the graph after start()', ({ result }, graph) =>
        assert.strictEqual(result.controller?.queryByIdentifier('_:message-1'), graph.queryByIdentifier('_:message-1'))
      );
  },
  NodeTest
);
