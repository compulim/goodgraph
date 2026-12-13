import { safeParse } from 'valibot';
import { type CustomPropertyValue } from './createCustomPropertyArray.ts';
import { type NodeIdentifier } from './schema/NodeIdentifier.ts';
import { nodeReferenceSchema, type NodeReference } from './schema/NodeReference.ts';

/**
 * Validates an element of a custom property and returns the element to be written.
 *
 * Element must be `boolean`, `number` (except `NaN`), `string`, or a node reference (blank node), e.g.
 * `{ "@id": "_:person-1" }`. Node reference must not have any other properties and must not reference the node itself.
 *
 * Node reference is returned as-is, userland could still modify it, it should be copied by `toFrozenNodeReference()`
 * when `edit()` ends.
 *
 * @param atId "@id" of the node owning the custom property.
 * @param createError Creates the error to throw when the element is not of a supported type.
 */
function toCustomPropertyElement(
  atId: NodeIdentifier,
  key: string,
  value: unknown,
  createError: () => Error
): CustomPropertyValue {
  if (typeof value === 'object' && value !== null) {
    toFrozenNodeReference(atId, key, value, createError);

    return value as NodeReference;
  } else if (
    typeof value === 'number' ? Number.isNaN(value) : typeof value !== 'boolean' && typeof value !== 'string'
  ) {
    throw createError();
  }

  return value as boolean | number | string;
}

/**
 * Validates a node reference and returns a copy of it in a frozen object, the node reference is read once.
 *
 * Node reference must not have any other properties and must not reference the node itself.
 *
 * @param atId "@id" of the node owning the custom property.
 * @param createError Creates the error to throw when the value is not a node reference.
 */
function toFrozenNodeReference(
  atId: NodeIdentifier,
  key: string,
  value: object,
  createError: () => Error
): NodeReference {
  const result = safeParse(nodeReferenceSchema, value);

  if (!result.success) {
    throw createError();
  } else if (result.output['@id'] === atId) {
    // "@id" is permanent, referencing the node itself is never temporal, fail fast.
    throw new Error(`"${key}" property must not reference "@id" of this node`);
  }

  return Object.freeze(result.output);
}

export { toCustomPropertyElement, toFrozenNodeReference };
