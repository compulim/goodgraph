# `goodgraph`

An in-memory graph database built on JSON Linked Data and focus heavily on performance and usability.

## Decisions

- CAP theorem: prioritize Consistent and Availability over Partitioning
- Directed graph: no self-referencing and no missing nodes
- Transaction: synchronous, dirty read, in-place algorithm, temporal inconsistency, auto rollback
- Identifier: single persistent unique identifier (`@id`), multiple ephemeral unique alias (`identifier`)
- Flattened: nodes are always referenced by `@id`
- Sorting: grouped by parent, sorted by a single `temporal` value, insertion sort, return as immutable 2D array
- Immutability: all nodes and most properties are locked via `Proxy` and LKG is journaled, no `Object.freeze()`
- Stability: stable instance after insert and before delete
- Symmetric edge: `hasPart`/`isPartOf` is automatically inversed at earliest opportunity, multi-parent and cyclic is allowed
- Fail-fast: validate as soon as possible while allowing temporal inconsistency
- Plural values: most values are plural and ordered

## How to use?

```ts
import { Graph } from 'goodgraph';
```

### Insert a node

> A person named "William Shakespeare".

```ts
const graph = new Graph({
  start(controller) {
    controller.edit(({ insertNode }) => {
      const person = insertNode('_:person-1');

      person['@type'] = new Set(['Person']);
      person['name'] = ['William Shakespeare'];
      person['rawJSON'] = [{ '@type': '@json', '@value': { name: 'William Shakespeare' } }]; // JSON literal: @value is cloned and frozen after edit() ended.
    });
  }
});

const author = graph.queryByIdentifier('_:person-1');

assert.partialDeepStrictEqual(author, {
  '@id': '_:person-1',
  '@type': new Set(['Person']),
  name: ['William Shakespeare'],
  rawJSON: [{ '@type': '@json', '@value': { name: 'William Shakespeare' } }]
});
```

### Simple relationship

> A book named "Hamlet" is written by a person named "William Shakespeare".

Relationship can be expressed in any custom property as a blank node (node with "@id" property only).

```ts
const graph = new Graph({
  start(controller) {
    controller.edit(({ insertNode }) => {
      const play = insertNode('_:play-1'); // All ID must be https://, urn:, or starts with _: (blank node identifier).

      assert.ok(controller.queryByIdentifier('_:play-1')); // Dirty read: after insert, node can be accessed immediately, however, content is not fully validated.

      play['@type'] = new Set(['Play']); // All nodes must have at least one type.
      play['name'] = ['Hamlet']; // All custom property values must be container in an array.

      const person = insertNode('_:person-1');

      person['@type'] = new Set(['Person']);
      person['name'] = ['William Shakespeare'];

      play['author'] = [{ '@id': '_:person-1' }];
    });
  }
});

const author = graph.queryByIdentifier('_:person-1');

assert.partialDeepStrictEqual(author, {
  '@id': '_:person-1',
  '@type': new Set(['Person']),
  name: ['William Shakespeare']
});

const play = graph.queryByIdentifier('_:play-1');

assert.partialDeepStrictEqual(play, {
  '@id': '_:play-1',
  '@type': new Set(['Play']),
  author: [{ '@id': '_:person-1' }],
  name: ['Hamlet']
});
```

### Parent-child relationship

> A conversation consists of 2 messages.

Parent-child relationship can be expressed by `isPartOf` (child POV) and `hasPart` (parent POV).

For ergonomics, when `isPartOf` is set, the counterpart `hasPart` will be set automatically. And vice versa for `hasPart`. This is called auto-inverse.

Auto-inverse also applies to delete. When a node is deleted, the relationship on other side will be deleted immediately.

A node does not need to exist at the time when the relationship is defined. However, it must exist before end of `edit()`. When the node with pending relationship is inserted, auto-inverse will run immediately to add pending relationships.

```ts
const graph = new Graph({
  start(controller) {
    controller.edit(({ insertNode }) => {
      const conversation = insertNode('_:conversation-1');

      conversation['@type'] = new Set(['Conversation']);
      conversation['name'] = ['Elsinore. A platform before the castle.'];

      const message1 = insertNode('_:message-1');

      message1['@type'] = new Set(['Message']);
      message1['text'] = ["Who\'s there?"];
      message1.isPartOf = new Set(['_:conversation-1']);

      assert.partialDeepStrictEqual(conversation.hasPart, new Set(['_:message-1'])); // As soon as the child is added via "isPartOf", the parent will link to the child via "hasPart". And vice versa.

      const message2 = insertNode('_:message-2');

      message2['@type'] = new Set(['Message']);
      message2['text'] = ['Nay, answer me: stand, and unfold yourself.'];
      message2.isPartOf = new Set(['_:conversation-1']);

      assert.partialDeepStrictEqual(conversation.hasPart, new Set(['_:message-1', '_:message-2'])); // Auto-inverse for "isPartOf" and "hasPart".
    });
  }
});

const conversation = graph.queryByIdentifier('_:conversation-1');

assert.partialDeepStrictEqual(conversation, {
  '@id': '_:conversation-1',
  '@type': new Set(['Conversation']),
  hasPart: new Set(['_:message-1', '_:message-2']),
  name: ['Elsinore. A platform before the castle.']
});
```

### Sorted children

> A conversation consists of 2 messages.

```ts
const graph = new Graph({
  start(controller) {
    controller.edit(({ insertNode }) => {
      const message2 = insertNode('_:message-2');

      message2['@type'] = new Set(['Message']);
      message2['text'] = ['Nay, answer me: stand, and unfold yourself.'];

      const message1 = insertNode('_:message-1');

      message1['@type'] = new Set(['Message']);
      message1['text'] = ["Who\'s there?"];

      message2.isPartOf = new Set(['_:conversation-1']);
      message1.isPartOf = new Set(['_:conversation-1']);

      const conversation = insertNode('_:conversation-1'); // Inserted after `isPartOf`, is fixed immediately.

      conversation['@type'] = new Set(['Conversation']);
      conversation['name'] = ['Elsinore. A platform before the castle.'];

      assert.deepEqual(controller.getSortedPartIdentifiers('_:conversation-1'), [['_:message-2', '_:message-1']]); // Message 2 is inserted before message 1.

      message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();
      message2.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();

      assert.deepEqual(controller.getSortedPartIdentifiers('_:conversation-1'), [['_:message-1', '_:message-2']]); // Sorted when `temporal` change.
    });
  }
});
```

## Behaviors

### How transaction works?

1. Nodes are unlocked for edit at the start of transaction, some values may be frozen and need to be replaced as a whole
2. Validation failure will cause all edits in the transaction to be rolled back
3. Validated immediately
   - `@id` must be persistent and unique across other nodes' `@id` property
   - `identifier` must not equal to `@id`
   - `@type`, `hasPart`, `identifier`, `isPartOf` must be `Set`
   - All node identifiers must be https://, urn:, or starts with _: (blank node identifier)
   - All custom property values must be an array containing values in one of the following types:
      - boolean, number, string
      - Node reference (as blank node)
      - JSON literal
   - All node references must not point to oneself
   - `temporal` must be date time in ISO format and not a duration
4. Insertion sort is run immediately after adding/removing child nodes or modifying `temporal` property
5. Validated at the end of transaction
   - `@id` and `identifier` must be unique
   - `@type` must have at least 1 value
   - Referenced nodes in `hasPart` and `isPartOf` must exist (against `@id`)
   - Referenced nodes in custom property must exist (against `@id`)
   - JSON literals must be JSON serializable
6. Cloned at the end of transaction to own the input
   - Node references (blank nodes)
   - JSON literals
7. Everything is locked from editing at the end of the tranaction

## Contributions

Like us? [Star](https://github.com/compulim/goodgraph/stargazers) us.

Want to make it better? [File](https://github.com/compulim/goodgraph/issues) us an issue.

Don't like something you see? [Submit](https://github.com/compulim/goodgraph/pulls) a pull request.
