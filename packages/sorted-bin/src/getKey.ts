// Use `Symbol.for()` so multiple copies of this package can interoperate.
const KEY = Symbol.for('@compulim/sorted-bin/key');

/**
 * Returns the object for checking version (more or less equality check) of an array returned by
 * `SortedBin.values()`, or an array of values in a bin.
 *
 * A new object is returned after the content of the array has changed.
 */
function getKey(array: readonly unknown[]): object {
  const key: unknown = Object.getOwnPropertyDescriptor(array, KEY)?.value;

  if (typeof key !== 'object' || key === null) {
    throw new TypeError('"array" must be an array returned by SortedBin');
  }

  return key;
}

export { getKey, KEY };
