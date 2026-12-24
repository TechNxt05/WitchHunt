/**
 * Runs async work one at a time per key. Rooms and games are read, changed and
 * written back as whole documents, so two overlapping writers would otherwise
 * silently discard each other's changes.
 *
 * Lock order is always game -> room. Never take a game lock while holding a
 * room lock.
 */
export class KeyedMutex {
  private tails = new Map<string, Promise<unknown>>();

  run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const result = previous.then(work, work);
    const tail = result.catch(() => undefined);
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }
}
