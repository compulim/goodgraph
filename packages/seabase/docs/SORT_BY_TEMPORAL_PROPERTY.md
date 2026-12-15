# Sort by "temporal" property

Children node identifiers can be retrieved as a sorted list of a specified parent node.

`graph.getSortedPartIdentifiers()` gets a list of children sorted by their `temporal` value. The `temporal` is a timestamp value formatted as ISO date time string. Since its value is a timestamp, node is comparable across all nodes in the graph.

## Technical design

Children are sorted by insertion sort.

Every (parent) node contains a private member of sorted children list (a.k.a. internal list). On post-`edit()`:

- When a child node is removed from `hasPart`, the child node is removed from the sorted list
- When a child node is added to `hasPart`, the child node is insert-sorted into the list
- When a child node is removed-then-added, or added-then-removed in same `edit()` session, they are not processed

The list probably looks like:

```
[
  {
    "atId": "_:message-1",
    "temporalNumber": 1796083200000 // 2026-12-01T00:00:00Z
  },
  {
    "atId": "_:message-2",
    "temporalNumber": 1796169600000 // 2026-12-02T00:00:00Z
  }
]
```

### Return value

`graph.getSortedPartIdentifiers()` return a 2D array. The first level contains a bucket of entries. The second level contains a limited number of entries.

```
[
  [0th...999th],
  [1000th...1999th],
  [2000th...2999th]
]
```

#### Quorum and rebalancing

The quorum (1000) is configurable and it is not a strict value. There is another configurable "max quorum" number.

Let's say, the quorum is 10 and max quorum is 12. The following is their temporal number.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
]
```

When a node with temporal number 14.5 is added.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14, 14.5, 15, 16, 17, 18, 19], // 11 elements is good.
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
]
```

When a node with temporal number 15.5 are added.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14, 14.5, 15, 15.5, 16, 17, 18, 19], // 12 elements is good, at max.
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
]
```

When a node with temporal number 10.5 is added.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 10.5, 11, 12, 13, 14, 14.5, 15, 15.5, 16, 17, 18, 19], // 13 element is more than "max quourum", rebalancing is needed
  [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
]
```

After rebalance.

```
[
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [10, 10.5, 11, 12, 13, 14, 14.5, 15, 15.5, 16], // 10 elements after rebalance
  [17, 18, 19, 20, 21, 22, 23, 24, 25, 26], // 10 elements after rebalance
  [27, 28, 29]
]
```

Minimum quorum is 0. That means, if a second level array is emptied, it will be removed from the first level.

```
[
  [0, 1, 2, 3, 4], // 5 elements is okay
  [], // Will need to be "rebalanced" and removed
]
```

After rebalance.

```
[
  [0, 1, 2, 3, 4]
]
```

#### Equality check

Userland use equality check to see if the array has changed or not. While freezing an array is nice, cloning an array is expensive.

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
