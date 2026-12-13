import { type CustomPropertyValue } from './createCustomPropertyArray.ts';
import { forEachArrayElement } from './forEachArrayElement.ts';
import { type NodeReferenceOwner } from './ownNodeReference.ts';
import { toCustomPropertyElement } from './toCustomPropertyElement.ts';

/**
 * Validates the value of a custom property and returns a copy of its elements, holes and `undefined` are skipped.
 *
 * Node references are not copied and not owned yet, they are owned when the custom property array is created.
 *
 * Value of a custom property must be an array of `boolean`, `number` (except `NaN`), `string`, or node reference (blank
 * node, e.g. `{ "@id": "_:person-1" }`), node reference must not reference the node itself.
 *
 * Every element is read once, getters could return a different value on next read, the copy should be used instead.
 *
 * @param owner Node owning the custom property.
 */
function toCustomPropertyValues(owner: NodeReferenceOwner, key: string, value: unknown): CustomPropertyValue[] {
  const createError = () =>
    new TypeError(`Value of "${key}" must be an array of boolean, number, string, or node reference`);

  if (!Array.isArray(value)) {
    throw createError();
  }

  const values: CustomPropertyValue[] = [];

  forEachArrayElement(value as readonly unknown[], element => {
    typeof element === 'undefined' || values.push(toCustomPropertyElement(owner, key, element, createError));
  });

  return values;
}

export { toCustomPropertyValues };
