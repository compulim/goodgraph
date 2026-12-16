# Get parts sorted by "temporal" property

Children node identifiers can be retrieved as a sorted list, given its parent node identifier.

`graph.getSortedPartIdentifiers()` gets a list of children sorted by their `temporal` value. The `temporal` is a timestamp value formatted as ISO date time string. Since it is a timestamp, node is comparable across all nodes in the graph.

## Technical design

In general, children are sorted by insertion sort by the `sorted-bin` package.

Every (parent) node contains a private member of sorted children list (`SortedBin` object). The newly added/removed child nodes are inserted to and removed from the internal list immediately, as `hasPart`/`isPartOf` are auto-inversed immediately.

When the child node is being edited, it need to be removed from the internal list (with previous `temporal` value), and then re-added to the list with a new `temporal` value. The delete must return `true`, otherwise, there is an inconsistency. If the new `temporal` is the same timestamp as before (e.g. absent and Unix epoch are both `0`), the child is kept in place.

The element in the list looks like:

```jsonc
{
  "@id": "_:message-1", // Mapped to output
  "sequence": 0, // Tie-breaker of children with same `temporal`, so the order is restored exactly on rollback
  "temporalNumber": 1796083200000 // 2026-12-01T00:00:00.000Z, number is easier for sorting
}
```

Changes made to the internal lists during `edit()` are journaled. If `edit()` failed, they are reverted in reverse order.

The `graph.getSortedPartIdentifiers()` is more-or-less return of the `SortedBin.values()`, which is a 2D array, but only contains the `@id`. Use the mapper function in `sorted-bin` package.

To make descending order CPU cheap, every (parent) node keeps a second sorted list in descending order (exact reverse of the ascending list, including children with same `temporal`), at the cost of 2x memory. Both lists are updated together. `graph.getSortedPartIdentifiers()` returns `SortedBin.values()` of the list matching `ascending`, so both orders are live, read-only views.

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
assert.deepEqual(graph.getSortedPartIdentifiers('_:conversation').flat(), ['_:message-1', '_:message-2']);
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

  // Intentionally add the second message before the first message and using "isPartOf"
  message2.isPartOf = new Set(['_:conversation']);
  message1.isPartOf = new Set(['_:conversation']);

  // Since `hasPart` and `isPartOf` is auto-inversed immediately, the sorted result can be retrieved immediately inside same `edit()`.

  // "ascending" is optional, default to true.
  // "by" is required and must be "temporal", other values are not supported.
  const partIds = graph.getSortedPartIdentifiers('_:conversation', { ascending: true, by: 'temporal' });

  // First message has timestamp of 2026-12-01.
  // Second message has timestamp of 2026-12-02.
  assert.deepEqual(partIds.flat(), ['_:message-1', '_:message-2']);
});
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

## Modifying `temporal` value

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

  conversation.hasPart = new Set(['_:message-1', '_:message-2']);
});

graph.edit(() => {
  graph.queryByIdentifier('_:message-1')!.temporal = new Date('2026-12-03T00:00:00.000Z').toISOString();
});

assert.deepEqual(graph.getSortedPartIdentifiers('_:conversation').flat(), ['_:message-2', '_:message-1']);
```

## Removing from parent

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

  conversation.hasPart = new Set(['_:message-1', '_:message-2']);
});

graph.edit(() => {
  graph.queryByIdentifier('_:message-1')!.isPartOf = undefined;
});

assert.deepEqual(graph.getSortedPartIdentifiers('_:conversation').flat(), ['_:message-2']);
```

## Child without valid `temporal` is assumed 0

`temporal` value of non-ISO date string is treated as 0 in `temporalNumber`. At the very least, number of elements in `hasPart` must match number of elements in the result of `getSortedPartIdentifiers()`.

```ts
graph.edit(({ insertNode }) => {
  const conversation = insertNode('_:conversation');

  conversation['@type'] = new Set(['Conversation']);

  const message1 = insertNode('_:message-1');

  message1['@type'] = new Set(['Message']);
  message1.temporal = new Date('2026-12-01T00:00:00.000Z').toISOString();

  const message2 = insertNode('_:message-2');

  message2['@type'] = new Set(['Message']);
  // message2 has no "temporal" value.

  conversation.hasPart = new Set(['_:message-1', '_:message-2']);
});

assert.deepEqual(graph.getSortedPartIdentifiers('_:conversation').flat(), ['_:message-2', '_:message-1']);
```

## Failed `edit()` should roll back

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

  conversation.hasPart = new Set(['_:message-1', '_:message-2']);
});

graph.edit(() => {
  graph.queryByIdentifier('_:message-1')!.temporal = new Date('2026-12-03T00:00:00.000Z').toISOString();

  // _:message-1 is being moved to the end of the list.
  assert.deepEqual(graph.getSortedPartIdentifiers('_:conversation').flat(), ['_:message-2', '_:message-1']);

  throw new Error('Artificial');
});

// Sorted result should be rolled back as `message1.temporal` is being rolled back after `edit()` failed.
assert.deepEqual(graph.getSortedPartIdentifiers('_:conversation').flat(), ['_:message-1', '_:message-2']);
```
