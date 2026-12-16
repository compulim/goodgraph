import { safeParse } from 'valibot';
import { type CustomPropertyValue } from './createCustomPropertyArray.ts';
import { OwnedJSONLiteral } from './OwnedJSONLiteral.ts';
import { OwnedNodeReference } from './OwnedNodeReference.ts';
import { type JSONLiteral } from './schema/JSONLiteral.ts';
import { type NodeIdentifier } from './schema/NodeIdentifier.ts';
import { nodeReferenceSchema, type NodeReference } from './schema/NodeReference.ts';
import { toJSONValue } from './toJSONValue.ts';

/** Returns `true` if the object is a JSON literal, i.e. its "@type" is a data property of "@json", getter is never run. */
function isJSONLiteral(value: object): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(value, '@type');

  return !!descriptor && 'value' in descriptor && descriptor.value === '@json';
}

/**
 * Validates the shape of a JSON literal and returns the descriptor of its "@value", getter is never run.
 *
 * JSON literal must only have "@type" and "@value" as data properties, "@value" is validated when copied.
 */
function getJSONLiteralValueDescriptor(key: string, value: object): PropertyDescriptor {
  const keys = Reflect.ownKeys(value);
  const typeDescriptor = Object.getOwnPropertyDescriptor(value, '@type');
  const valueDescriptor = Object.getOwnPropertyDescriptor(value, '@value');

  if (
    keys.length !== 2 ||
    !typeDescriptor ||
    !('value' in typeDescriptor) ||
    typeDescriptor.value !== '@json' ||
    !valueDescriptor ||
    !('value' in valueDescriptor)
  ) {
    throw new TypeError(`JSON literal in "${key}" must only have "@type" and "@value" as data properties`);
  }

  return valueDescriptor;
}

/**
 * Validates an element of a custom property and returns the element to be written.
 *
 * Element must be `boolean`, `number` (except `NaN`), `string`, a node reference (blank node), e.g.
 * `{ "@id": "_:person-1" }`, or a JSON literal, e.g. `{ "@type": "@json", "@value": {} }`. Node reference must not have
 * any other properties and must not reference the node itself. JSON literal must not have any other properties, its
 * "@value" is not read until copied.
 *
 * Node reference and JSON literal are returned as-is, userland could still modify them, they should be copied by
 * `toOwnedElement()` when `edit()` ends.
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
    if (isJSONLiteral(value)) {
      getJSONLiteralValueDescriptor(key, value);

      return value as JSONLiteral;
    }

    toOwnedNodeReference(atId, key, value, createError);

    return value as NodeReference;
  } else if (
    typeof value === 'number' ? Number.isNaN(value) : typeof value !== 'boolean' && typeof value !== 'string'
  ) {
    throw createError();
  }

  return value as boolean | number | string;
}

/**
 * Validates a node reference and returns a copy of it owned by the node, the copy is frozen.
 *
 * Node reference must be a plain object with "@id" as a data property (getter is not allowed), must not have any other
 * properties and must not reference the node itself.
 *
 * @param atId "@id" of the node owning the custom property.
 * @param createError Creates the error to throw when the value is not a node reference.
 */
function toOwnedNodeReference(
  atId: NodeIdentifier,
  key: string,
  value: object,
  createError: () => Error
): OwnedNodeReference {
  // Read the descriptor instead of the value, so getter is never run.
  const descriptor = Object.getOwnPropertyDescriptor(value, '@id');
  const result = descriptor && 'value' in descriptor && safeParse(nodeReferenceSchema, value);

  if (!result || !result.success) {
    throw createError();
  } else if (result.output['@id'] === atId) {
    // "@id" is permanent, referencing the node itself is never temporal, fail fast.
    throw new Error(`"${key}" property must not reference "@id" of this node`);
  }

  return new OwnedNodeReference(result.output['@id']);
}

/**
 * Validates a JSON literal and returns a copy of it owned by the node, the copy and its "@value" are deeply frozen.
 *
 * "@value" is cloned similar to `JSON.parse(JSON.stringify(value))`, every property is read at most once. Throws if the
 * JSON literal is invalid or its "@value" is not JSON-serializable.
 */
function toOwnedJSONLiteral(key: string, value: object): OwnedJSONLiteral {
  const { value: jsonValue } = getJSONLiteralValueDescriptor(key, value);

  try {
    return new OwnedJSONLiteral(toJSONValue(jsonValue));
  } catch (error) {
    if (error instanceof TypeError) {
      throw new TypeError(`"@value" of JSON literal in "${key}" must be JSON-serializable`, { cause: error });
    }

    throw error;
  }
}

/** Returns `true` if the element is a node reference or JSON literal not yet copied by `toOwnedElement()`. */
function isUnownedElement(value: unknown): value is object {
  return (
    typeof value === 'object' &&
    value !== null &&
    !OwnedNodeReference.isOwned(value) &&
    !OwnedJSONLiteral.isOwned(value)
  );
}

/**
 * Validates a node reference or JSON literal and returns a frozen copy of it owned by the node.
 *
 * @param atId "@id" of the node owning the custom property.
 * @param createError Creates the error to throw when the value is not a node reference.
 */
function toOwnedElement(
  atId: NodeIdentifier,
  key: string,
  value: object,
  createError: () => Error
): OwnedJSONLiteral | OwnedNodeReference {
  return isJSONLiteral(value) ? toOwnedJSONLiteral(key, value) : toOwnedNodeReference(atId, key, value, createError);
}

export { isUnownedElement, toCustomPropertyElement, toOwnedElement };
