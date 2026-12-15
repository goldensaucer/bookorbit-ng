/**
 * The passes that have a newspaper's files follow its hand edits. A library's passes run one at a time,
 * in the order they were asked for, and each reads the hand edits when its turn comes. Two at once would
 * each write the title under its own reading of them, and the older one could write last.
 */
export class HandEditFollows {
  private readonly lastOfLibrary = new Map<number, Promise<void>>();
  private readonly passesOfSeries = new Map<number, number>();

  /** Runs `pass` once the library's earlier passes are done, and settles as it does. `seriesIds` are the titles it reads again. */
  run<T>(libraryId: number, seriesIds: readonly number[], pass: () => Promise<T>): Promise<T> {
    for (const seriesId of seriesIds) this.passesOfSeries.set(seriesId, (this.passesOfSeries.get(seriesId) ?? 0) + 1);
    const result = (this.lastOfLibrary.get(libraryId) ?? Promise.resolve()).then(pass);
    const last: Promise<void> = result
      .then(
        () => undefined,
        () => undefined,
      )
      .then(() => {
        for (const seriesId of seriesIds) {
          const left = (this.passesOfSeries.get(seriesId) ?? 1) - 1;
          if (left > 0) this.passesOfSeries.set(seriesId, left);
          else this.passesOfSeries.delete(seriesId);
        }
        if (this.lastOfLibrary.get(libraryId) === last) this.lastOfLibrary.delete(libraryId);
      });
    this.lastOfLibrary.set(libraryId, last);
    return result;
  }

  /** Whether a pass that reads the series again is waiting or running. */
  isFollowing(seriesId: number): boolean {
    return this.passesOfSeries.has(seriesId);
  }
}
