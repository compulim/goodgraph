/// <reference types="node" />

import { scenario } from '@testduet/given-when-then';
import assert from 'node:assert';
import * as NodeTest from 'node:test';
import { Graph, type GraphController } from './Graph.ts';
import { type Node } from './Node.ts';

type Conversation = Node & { '@type': ReadonlySet<'Conversation'> };
type Message = Node & { '@type': ReadonlySet<'Message'> };

function assertConversation(conversation: Node): asserts conversation is Conversation {
  assert(conversation['@type'].has('Conversation'));
}

function assertMessage(message: Node): asserts message is Message {
  assert(message['@type'].has('Message'));
}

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
        assert.deepEqual(Array.from(outcome), ['_:message-1', '_:message-2'])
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
        assert.deepEqual(Array.from(outcome), ['_:message-1', '_:message-2'])
      )
      .when('getSortedPartIdentifiers() is called on first parent', ({ graph }) =>
        graph.getSortedPartIdentifiers('_:conversation-2', { ascending: true, by: 'temporal' })
      )
      .then('should return children node indentifier in sorted order', (_, outcome) =>
        assert.deepEqual(Array.from(outcome), ['_:message-2', '_:message-3'])
      );
  },
  NodeTest
);
