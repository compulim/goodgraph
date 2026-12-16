import { type NodeIdentifier } from './schema/NodeIdentifier.ts';

/**
 * Node of the graph.
 *
 * Nodes are locked outside of `edit()`. Inside `edit()`, all nodes of the graph are writable, regardless where the node
 * instance is queried, node instances could be carried across `edit()`.
 *
 * Writes are validated immediately (fail-fast), invalid writes throw and leave the node unchanged. Rules which need
 * other nodes or could be temporal (e.g. empty `@type`, conflicting aliases, missing parts) are asserted when `edit()`
 * ends, if they fail, the whole graph is restored.
 *
 * Changes to `hasPart`/`isPartOf` are auto-inversed immediately, if the referenced node does not exist yet, it is
 * auto-inversed when the node is inserted in the same `edit()`.
 *
 * Deleted nodes throw on any property access, unless the `edit()` failed.
 *
 * Standard properties:
 *
 * - `@id`, required, constant and not modifiable
 * - `@type`, required, must contain at least 1 value
 * - `hasPart`/`isPartOf`, optional, must not contain `@id` or `identifier` of this node
 * - `identifier`, optional, must not contain `@id`
 * - `temporal`, optional, ISO timestamp string, e.g. `"2000-01-02T03:04:05.678Z"`
 *
 * Other properties are custom properties, their values must be array of `boolean`, `number`, `string`, node reference,
 * or JSON literal.
 *
 * Elements of custom property arrays are validated on every write, invalid writes throw immediately and leave the array
 * unchanged, elements must be `boolean`, `number` (except `NaN`), `string`, node reference, or JSON literal.
 *
 * Node reference is a blank node, a strict object with "@id" only, e.g. `{ "@id": "_:person-1" }`:
 *
 * - other properties (including `@type`) are not allowed, referencing by `identifier` (alias) is not allowed
 * - must not reference the node itself, it throws immediately
 * - node references are written as-is, they are live inside the same `edit()`, e.g. the same object could be shared by
 *   multiple nodes and modifying it affects all of them, it is validated again when `edit()` ends
 * - when `edit()` ends, node references are copied into frozen objects (copy-on-write), each node owns its copy,
 *   modifying the original object after `edit()` has no effect
 * - node references written in a previous `edit()` are frozen, they cannot be modified, replace them instead, e.g.
 *   `node.sender[0] = { "@id": "_:person-2" }`
 * - referenced nodes must exist by their "@id" when `edit()` ends, they could be inserted later in the same `edit()`
 * - unlike `hasPart`/`isPartOf`, it is not auto-inversed, deleting a referenced node fails the `edit()`, unless all
 *   references to it are removed in the same `edit()`
 *
 * JSON literal is a strict object with "@type" of "@json" and "@value" only, e.g.
 * `{ "@type": "@json", "@value": { "one": 1 } }`:
 *
 * - other properties are not allowed, "@type" and "@value" must be data properties, it throws immediately
 * - JSON literals are written as-is, they are live inside the same `edit()`, "@value" is not read until `edit()` ends
 * - when `edit()` ends, "@value" is cloned and deeply frozen, similar to `JSON.parse(JSON.stringify(value))`, every
 *   property is read at most once, `toJSON()` is supported, dangerous property names (`__proto__`, `constructor`, and
 *   `prototype`) are skipped, throws if not JSON-serializable (e.g. function, `undefined`, BigInt, or circular)
 * - JSON literals written in a previous `edit()` are frozen, they cannot be modified, replace them instead
 * - "@value" is opaque, e.g. `{ "@id": "_:person-1" }` inside "@value" is not a node reference
 *
 * Holes and `undefined` are allowed inside `edit()`, they are removed when `edit()` finishes:
 *
 * - e.g. `delete array[1]`, `array[10] = 'x'`, `array.length = 10`, or `array.push(undefined)`
 * - inside `edit()`, holes read as `undefined`, e.g. via `array[1]`, `[...array]`, or `for...of`
 * - after `edit()`, remaining elements are moved forward, indices may shift, e.g. `['a', , 'c']` becomes `['a', 'c']`
 * - arrays which become empty are removed, the property becomes absent
 * - arrays detached from the node (e.g. replaced by another array) are not modified
 *
 * Optional properties are absent (`undefined`) when they are empty, userland should create them lazily:
 *
 * ```ts
 * node.hasPart ??= new Set();
 * node.hasPart.add('_:child');
 * ```
 */
type Node = {
  /** Always `undefined`, assumed "https://schema.org". */
  readonly '@context'?: undefined;
  readonly '@id': NodeIdentifier;
  '@type': Set<string>;
  hasPart?: Set<NodeIdentifier> | undefined;
  identifier?: Set<NodeIdentifier> | undefined;
  isPartOf?: Set<NodeIdentifier> | undefined;
  temporal?: string | undefined;
  [key: string]: unknown;
};

export { type Node };
