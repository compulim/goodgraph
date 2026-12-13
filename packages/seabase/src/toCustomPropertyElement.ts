import { type CustomPropertyValue } from './createCustomPropertyArray.ts';
import { assertOwnableNodeReference, type NodeReferenceOwner } from './ownNodeReference.ts';

/**
 * Validates an element of a custom property and returns the element to be written.
 *
 * Element must be `boolean`, `number` (except `NaN`), `string`, or a node reference (blank node), e.g.
 * `{ "@id": "_:person-1" }`. Node reference must not have any other properties and must not reference the node itself.
 *
 * Node reference is not copied, it must be ownable by the node, call `ownNodeReference()` after all elements are
 * validated.
 *
 * @param owner Node owning the custom property.
 * @param createError Creates the error to throw when the element is not of a supported type.
 */
function toCustomPropertyElement(
  owner: NodeReferenceOwner,
  key: string,
  value: unknown,
  createError: () => Error
): CustomPropertyValue {
  if (typeof value === 'object' && value !== null) {
    return assertOwnableNodeReference(owner, key, value, createError);
  } else if (
    typeof value === 'number' ? Number.isNaN(value) : typeof value !== 'boolean' && typeof value !== 'string'
  ) {
    throw createError();
  }

  return value as boolean | number | string;
}

export { toCustomPropertyElement };
