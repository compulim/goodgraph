# Saving JSON literals

Today, custom property values support 4 different value types:

- boolean
- number
- string
- blank node reference

Tomorrow, we also support [JSON literals](https://www.w3.org/TR/json-ld11/#json-literals), an object that is serializable to/from JSON. The content will be stored using JSON-LD `@value` property:

```ts
controller.edit(() => {
  const message = graph.queryByIdentifier('_:message-1')!;

  message.primitiveValue = [
    {
      '@type': '@json',
      '@value': true
      // No extra properties are allowed.
    }
  ];

  message.complexValue = [
    {
      '@type': '@json',
      '@value': { one: 1, two: 2, three: 3 }
    }
  ];
});
```

The rule is:

- `@type` must be `@json`
- Content of `@value` must be JSON-serializable
  - boolean, number, string, array, object, null
  - `toJSON()` is supported (e.g. `Date`)
  - No functions, `BigInt`, etc.
  - Not circular
  - tl;dr behaves exactly same as or very similar to `JSON.parse(JSON.stringify(value))`
    - Object: property with `undefined`/`function` value will be removed from the object
    - Array: `undefined`/`function` value will become `null`
    - Array: hole in sparse array will become `null`
    - `undefined`/`function` object will be thrown, as-if `JSON.parse(JSON.stringify(undefined))`
  - tl;dr the content of the blob is opaque to graph, outside of the JSON serializable rule, we do not further process it
- No properties other than `@type` and `@value`
- On clone, every property is read at most once (getter are called at most once)
  - Except an enumerable `toJSON` getter where `toJSON()` returns the original object, it is read twice (once as the hook, once as a property), same as `JSON.stringify()`
- Similar to other property value types, when `edit()` failed, it should be rolled back

Special rules diverge from the original `JSON.parse(JSON.stringify(value))` logic:

- Object: property named `prototype` will not be cloned, other dangerous property names are also excluded
- Primitive wrapper object with `Object.prototype` (e.g. `Object.setPrototypeOf(new Number(1), Object.prototype)`) will be cloned as a plain object (`{}`), instead of being unwrapped (`null`) or thrown (`BigInt`)
  - Detecting a primitive wrapper object requires probing its internal slots, which throws for every non-wrapper object and is too costly (~4.5 µs per object, 9-27x slower than `JSON.parse(JSON.stringify(value))` for object-heavy values)
  - Thus, plain arrays and objects (with `Object.prototype`) are assumed to be not primitive wrapper objects

We will clone/freeze when `edit()` ends. However, during the same `edit()`, the JSON literal is not clone/freeze and is free to modify. And validation error will be thrown on post-`edit()` because we can only call getter once.

When `edit()` ends, the graph is considered outside of `edit()`. If `toJSON()` or getters called during cloning try to modify the graph (e.g. setting a property, writing to a custom property array, or calling `insertNode()`/`deleteNode()`), they will throw and the whole `edit()` will be rolled back.

# Golden stories

## Simple

```ts
const message = graph.queryByIdentifier('_:message-1')!;

let complexValueInsideEdit;
let primitiveValueInsideEdit;

controller.edit(() => {
  message.complexValue = [
    (complexValueInsideEdit = {
      '@type': '@json',
      '@value': { one: 1, two: 2, three: 3 }
    })
  ];

  message.primitiveValue = [
    (primitiveValueInsideEdit = {
      '@type': '@json',
      '@value': true
      // No extra properties are allowed.
    })
  ];
});

assert.deepEqual(message.complexValue[0]!['@value'], { one: 1, two: 2, three: 3 });
assert.equal(message.primitiveValue[0]!['@value'], true);

// Cloned/frozen, post-edit(), they become different object.
assert.notEqual(complexValueInsideEdit, message.complexValue);
assert.notEqual(primitiveValueInsideEdit, message.primitiveValue);
```

## Non-JSON serializable

### Graceful fallback to `undefined`/`void`

```ts
const message = graph.queryByIdentifier('_:message-1')!;

controller.edit(() => {
  message.complexValue = [
    {
      '@type': '@json',
      '@value': { fn: function () {} }
    }
  ];
});

assert.deepEqual(message.complexValue[0]!['@value'], {}); // Same as JSON.parse(JSON.stringify())
```

### Non-graceful

```ts
const message = graph.queryByIdentifier('_:message-1')!;

try {
  controller.edit(() => {
    message.complexValue = [
      {
        '@type': '@json',
        '@value': function () {}
      }
    ];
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
  message.complexValue = [
    {
      '@type': '@json',
      '@value': new SomeClass()
    }
  ];
});

assert.deepEqual(message.complexValue[0]!['@value'], {}); // Same as JSON.parse(JSON.stringify(new SomeClass()))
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
  message.complexValue = [
    {
      '@type': '@json',
      '@value': new SomeClass()
    }
  ];
});

assert.deepEqual(message.complexValue[0]!['@value'], 'Hello, World!'); // Same as JSON.parse(JSON.stringify(new SomeClass()))
```

## Modify before `edit()` end

```ts
const message = graph.queryByIdentifier('_:message-1')!;

controller.edit(() => {
  message.complexValue = [
    {
      '@type': '@json',
      '@value': { one: 1, two: 2, three: 3 }
    }
  ];

  message.complexValue = [
    {
      '@type': '@json',
      '@value': { ...message.complexValue[0]!['@value'], ten: 10 }
    }
  ];
});

const prevCommittedPropertyValue = message.complexValue;
const prevCommittedComplexValue = message.complexValue[0]!;

assert.deepEqual(message.complexValue[0]!['@value'], { one: 1, two: 2, three: 3, ten: 10 });

controller.edit(() => {
  try {
    message.complexValue[0]!['@value'] = {};
  } catch {
    // Modify after `edit()` will throw TypeError since the whole JSON literal under `complexValue` is frozen.
  }

  message.complexValue[0] = {
    '@type': '@json',
    '@value': null
  }; // This is okay, the whole JSON literal is being replaced.
});

assert.deepEqual(message.complexValue[0]!['@value'], null);

assert.equal(message.complexValue, prevCommittedPropertyValue);
assert.notEqual(message.complexValue[0], prevCommittedComplexValue);
```

## Getter are called at most once

> If `toJSON()` is available, the getter may not get called, or may get called more than once by the `toJSON()`.

```ts
const getter = mock.fn(() => 'Hello, World!');
const someObject = {};

Object.defineProperty(someObject, 'value', {
  enumerable: true,
  get() {
    return getter();
  }
});

const message = graph.queryByIdentifier('_:message-1');

controller.edit(() => {
  message.complexValue = [{ '@type': '@json', '@value': someObject }];
});

// On clone, every property value can only be read at most once.
assert.equal(getter.mock.callCount(), 1);

assert.deepEqual(message.complexValue, [{ '@type': '@json', '@value': { value: 'Hello, World!' } }]);
```

## Full clone on every modification

```ts
const message = graph.queryByIdentifier('_:message-1');

controller.edit(() => {
  message.complexValue = [{ '@type': '@json', '@value': { one: { value: 1 }, two: { value: 2 } } }];
});

const prevValue = message.complexValue[0]!['@value']!;

assert.deepEqual(prevValue, { one: { value: 1 }, two: { value: 2 } });

controller.edit(() => {
  message.complexValue = [{ '@type': '@json', '@value': { ...prevValue, three: { value: 3 } } }];
});

const value = message.complexValue[0]!['@value']!;

// When the JSON literal is changed, everything down the tree is being cloned again.
assert.notEqual(prevValue.one, value.one);
assert.notEqual(prevValue.two, value.two);

assert.deepEqual(value, { one: { value: 1 }, two: { value: 2 }, three: { value: 3 } });
```

## References

- [JSON-LD 1.1: JSON Literals](https://www.w3.org/TR/json-ld11/#json-literals)
