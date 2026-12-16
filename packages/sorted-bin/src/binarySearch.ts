/**
 * Binary search over the range `[0, length)` with a monotonic predicate.
 *
 * The predicate must be monotonic: once it returns `true` for an index, it must return `true` for all greater indices.
 *
 * Pass `index => compare(value, array[index]) <= 0` to find the lower bound (first index of values equal to or greater
 * than `value`), or `index => compare(value, array[index]) < 0` to find the upper bound (first index of values greater
 * than `value`, insert at this index to keep the order of values compared equal).
 *
 * @param length Number of indices to search, the range is `[0, length)`.
 * @param predicate Function called with an index, returns `true` if the index is at or after the boundary.
 * @returns The first index in `[0, length)` which the predicate returns `true`, otherwise, `length`.
 */
export default function binarySearch(length: number, predicate: (index: number) => boolean): number {
  let low = 0;
  let high = length;

  while (low < high) {
    const middle = (low + high) >>> 1;

    if (predicate(middle)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  return low;
}
