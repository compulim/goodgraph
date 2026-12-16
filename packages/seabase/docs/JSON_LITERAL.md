# Saving JSON literals

Today, custom property values support 4 different value types:

- boolean
- number
- string
- blank node reference

Tomorrow, we also support JSON literals, an object that is serializable to/from JSON. The content will be stored using JSON-LD `@json` property:

```ts
controller.edit(() => {
  const message = graph.queryByIdentifier('_:message-1')!;

  message.primitiveValue = [{
    '@type': 'json',
    '@json': true
    // No extra properties are allowed.
  }];

  message.complexValue = [{
    '@type': 'json',
    '@json': { one: 1, two: 2, three: 3 }
  }];
});
```

The rule is:

- `@type` must be `json`
- Content of `@json` must be JSON-serializable
  - boolean, number, string, array, object, null
  - `toJSON()` is supported
  - No functions, `Date`, etc.
  - Not recursive
  - tl;dr behaves exactly same as or very similar to `JSON.parse(JSON.stringify(value))`
    - Object: property with `undefined`/`function` value will be removed from the object
    - Array: `undefined`/`function` value will become `null`
    - Array: hole in sparse array will become `null`
- No properties other than `@type` and `@json`

We will clone/freeze when `edit()` ends. However, during the same `edit()`, the JSON literal is not clone/freeze.

# Golden stories

## Simple

```ts
const message = graph.queryByIdentifier('_:message-1')!;

let complexValueInsideEdit;
let primitiveValueInsideEdit;

controller.edit(() => {
  message.complexValue = [(copmlexValueInsideEdit = {
    '@type': 'json',
    '@json': { one: 1, two: 2, three: 3 }
  })];

  message.primitiveValue = [(primitiveValueInsideEdit = {
    '@type': 'json',
    '@json': true
    // No extra properties are allowed.
  })];
});

assert.deepEqual(message.complexValue[0]!.['@json'], { one: 1, two: 2, three: 3 });
assert.equal(message.primitiveValue[0]!.['@json'], true);

// Cloned/frozen, post-edit(), they become different object.
assert.notEqual(complexValueInsideEdit, message.complexValue);
assert.notEqual(primitiveValueInsideEdit, message.primitiveValue);
```

## Non-JSON serializable

### Graceful fallback to `undefined`/`void`

```ts
const message = graph.queryByIdentifier('_:message-1')!;

controller.edit(() => {
  message.complexValue = [{
    '@type': 'json',
    '@json': { fn: function () {} }
  }];
});

assert.deepEqual(message.complexValue[0]!.['@json'], {}); // Same as JSON.parse(JSON.stringify())
```

### Non-graceful

```ts
const message = graph.queryByIdentifier('_:message-1')!;

try {
  controller.edit(() => {
    message.complexValue = [{
      '@type': 'json',
      '@json': function () {}
    }];
  });
} catch {
  // Throw, because JSON.parse(JSON.stringify(function () {})) would also throw.
}
```

### Class object

```ts
class SomeClass {}

const message = graph.queryByIdentifier('_:message-1')!;

controller.edit(() => {
  message.complexValue = [{
    '@type': 'json',
    '@json': new SomeClass()
  }];
});

assert.deepEqual(message.complexValue[0]!.['@json'], {}); // Same as JSON.parse(JSON.stringify(new SomeClass()))
```

### `toJSON()`

```ts
class SomeClass {
  toJSON() {
    return 'Hello, World!';
  }
}

const message = graph.queryByIdentifier('_:message-1')!;

controller.edit(() => {
  message.complexValue = [{
    '@type': 'json',
    '@json': new SomeClass()
  }];
});

assert.deepEqual(message.complexValue[0]!.['@json'], 'Hello, World!'); // Same as JSON.parse(JSON.stringify(new SomeClass()))
```

## Modify before `edit()` end

```ts
const message = graph.queryByIdentifier('_:message-1')!;

controller.edit(() => {
  message.complexValue = [{
    '@type': 'json',
    '@json': { one: 1, two: 2, three: 3 }
  }];

  message.complexValue = [{
    '@type': 'json',
    '@json': { ...message.complexValue[0]!.['@json'], ten: 10 }
  }];
});

const prevCommittedPropertyValue = message.complexValue;
const prevCommittedComplexValue = message.complexValue[0]!;

assert.deepEqual(message.complexValue[0]!.['@json'], { one: 1, two: 2, three: 3, ten: 10 });

controller.edit(() => {
  try {
    message.complexValue[0]!.['@json'] = {};
  } catch {
    // Will throw TypeError, the whole JSON-LD object under `complexValue` is frozen
  }

  message.complexValue[0] = {
    '@type': 'json',
    '@json': null
  }; // This is okay.
});

assert.deepEqual(message.complexValue[0]!.['@json'], null);

assert.equal(message.complexValue, prevCommittedPropertyValue);
assert.notEqual(message.complexValue[0], prevCommittedComplexValue);
```
