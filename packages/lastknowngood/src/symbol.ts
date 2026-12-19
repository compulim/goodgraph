/**
 * Saves all changes made since the last checkpoint or restore.
 *
 * The symbol is shared via the global registry, so objects created by different copies of this package work together.
 */
const checkpoint: unique symbol = Symbol.for('@compulim/lastknowngood/checkpoint');

/**
 * Discards all changes made since the last checkpoint or restore.
 *
 * The symbol is shared via the global registry, so objects created by different copies of this package work together.
 */
const restore: unique symbol = Symbol.for('@compulim/lastknowngood/restore');

/**
 * Disallows modifications, `checkpoint()`, and `restore()`.
 *
 * The symbol is shared via the global registry, so objects created by different copies of this package work together.
 */
const lock: unique symbol = Symbol.for('@compulim/lastknowngood/lock');

/**
 * Allows modifications, `checkpoint()`, and `restore()`.
 *
 * The symbol is shared via the global registry, so objects created by different copies of this package work together.
 */
const unlock: unique symbol = Symbol.for('@compulim/lastknowngood/unlock');

export { checkpoint, lock, restore, unlock };
