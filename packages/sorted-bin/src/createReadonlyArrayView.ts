import { KEY } from './getKey.ts';

function throwReadonly(): never {
  throw new TypeError('Cannot modify a read-only array');
}

const readonlyHandler: ProxyHandler<unknown[]> = Object.freeze({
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
 *
 * The key is retrieved via `getKey()`. To keep reading elements fast, the key is exposed through the
 * `getOwnPropertyDescriptor` trap instead of the `get` trap, which would slow down every read.
 */
export default function createReadonlyArrayView<T>(array: T[], getKey: () => object): readonly T[] {
  return new Proxy(array, {
    ...(readonlyHandler as ProxyHandler<T[]>),
    getOwnPropertyDescriptor: (target, property) =>
      property === KEY
        ? { configurable: true, enumerable: false, value: getKey(), writable: false }
        : Reflect.getOwnPropertyDescriptor(target, property)
  });
}
