function throwReadonly(): never {
  throw new TypeError('Cannot modify a read-only array');
}

const handler: ProxyHandler<unknown[]> = Object.freeze({
  defineProperty: throwReadonly,
  deleteProperty: throwReadonly,
  preventExtensions: throwReadonly,
  set: throwReadonly,
  setPrototypeOf: throwReadonly
});

/**
 * Creates a live, read-only view of the array.
 *
 * Changes made to the underlying array are reflected immediately. Any attempt to modify the view throws `TypeError`,
 * regardless of strict mode, similar to modifying a frozen array in strict mode.
 */
export default function createReadonlyArrayView<T>(array: T[]): readonly T[] {
  return new Proxy(array, handler as ProxyHandler<T[]>);
}
