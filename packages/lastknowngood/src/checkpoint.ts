import { checkpoint as checkpointSymbol, restore as restoreSymbol } from './symbol.ts';

/** Object which supports checkpoint and restore, i.e. created by any copies of the `lastknowngood` package. */
type CheckpointTarget = {
  readonly [checkpointSymbol]: () => void;
  readonly [restoreSymbol]: () => void;
};

function invoke(target: unknown, symbol: typeof checkpointSymbol | typeof restoreSymbol, name: string): void {
  const operation =
    target !== null && (typeof target === 'object' || typeof target === 'function')
      ? (target as Partial<CheckpointTarget>)[symbol]
      : undefined;

  if (typeof operation !== 'function') {
    throw new TypeError(`Cannot ${name}, the object is not created by the "lastknowngood" package.`);
  }

  operation.call(target);
}

/**
 * Saves all changes made since the last checkpoint or restore, only the last checkpoint is kept.
 *
 * Throws `TypeError` if the object is not created by the `lastknowngood` package.
 */
function checkpoint(target: CheckpointTarget): void {
  invoke(target, checkpointSymbol, 'checkpoint');
}

/**
 * Discards all changes made since the last checkpoint or restore. Without a checkpoint, restores to the content passed
 * to the constructor.
 *
 * Throws `TypeError` if the object is not created by the `lastknowngood` package.
 */
function restore(target: CheckpointTarget): void {
  invoke(target, restoreSymbol, 'restore');
}

export { checkpoint, restore, type CheckpointTarget };
