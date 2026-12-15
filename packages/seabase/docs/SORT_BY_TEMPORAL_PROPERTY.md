# Sort by "temporal" property

Children node identifiers can be retrieved as a sorted list of a specified parent node.

`graph.getSortedPartIdentifiers()` gets a list of children sorted by their `temporal` value. The `temporal` is a timestamp value formatted as ISO date time string. Since its value is a timestamp, node is comparable across all nodes in the graph.

## Technical design

In general, children are sorted by insertion sort.

Every (parent) node contains a private member of sorted children list (backed by the `sorted-bin` package). The newly added/removed child nodes are inserted to and removed from the internal list on post-`edit()`.

When the child node is being edited, it need to be removed from the internal list (with previous `temporal` value), and then re-added to the list with a new `temporal` value.

The element in the list is probably looks like:

```
{
  "@id": "_:message-1",
  "temporalNumber": 1796083200000 // 2026-12-01T00:00:00.000Z
}
```

The `graph.getSortedPartIdentifiers()` is more-or-less return of the `SortedBin.values()`, which is a 2D array, but only contains the `@id`. Use the mapper function in `sorted-bin` package.

```ts
const sortedBin = new SortedBin<
  {
    readonly '@id': NodeIdentifier;
    readonly temporalNumber: number;
  },
  NodeIdentifier
>(
  (x, y) => x.temporalNumber - y.temporalNumber,
  {
    mapper(value) {
      return value['@id'];
    }
  }
);

sortedBin.add({
  '@id': '_:message-1',
  temporalNumber: 1796083200000 // 2026-12-01T00:00:00.000Z
});

sortedBin.add({
  '@id': '_:message-2',
  temporalNumber: 1796169600000 // 2026-12-02T00:00:00.000Z
});
```

When returning result from `graph.getSortedPartIdentifiers()`, it should return `NodeIdentifier[][]` (sorted bin).

```ts
assert.deepEqual(graph.getSortedPartIdentifiers().flat(), ['_:message-1', '_:message-2']);
```

## Simple

```ts
graph.edit(({ insertNode }) => {
  const conversation = insertNode('_:conversation');

  conversation['@type'] = new Set(['Conversation']);

  const message1 = insertNode('_:message-1');

  message1['@type'] = new Set(['Message']);
  message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

  const message2 = insertNode('_:message-2');

  message2['@type'] = new Set(['Message']);
  message2.temporal = new Date('2026-12-02T00:00:00.000Z').toISOString();

  // Intentionally add the second message before the first message.
  conversation.hasPart = new Set(['_:message-2', '_:message-1']);
});

// "ascending" is optional, default to true.
// "by" is required and must be "temporal", other values are not supported.
const partIds = graph.getSortedPartIdentifiers('_:conversation-1', { ascending: true, by: 'temporal' });

// First message has timestamp of 2026-12-01.
// Second message has timestamp of 2026-12-02.
assert.deepEqual(partIds.flat(), ['_:message-1', '_:message-2']);
```

## Children with multiple parents

A node can be children of multiple parent nodes.

```ts
graph.edit(({ insertNode }) => {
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

  conversation1.hasPart = new Set(['_:message-2', '_:message-1']);
  conversation2.hasPart = new Set(['_:message-3', '_:message-2']);
});

assert.deepEqual(
  graph.getSortedPartIdentifiers('_:conversation-1', { ascending: true, by: 'temporal' }).flat(),
  ['_:message-1', '_:message-2']
);

assert.deepEqual(
  graph.getSortedPartIdentifiers('_:conversation-2', { ascending: true, by: 'temporal' }).flat(),
  ['_:message-2', '_:message-3']
);
```
