/*===== Folded Repeats =====*/
// Pure, in-memory state of the syslog listener (PLAN.md 3.12): a MAC flap or a duplicate address is logged again every
// few seconds while it lasts, so the lines of one switch and one subject fold into the event the first line made,
// as failed logins do. Lost on a restart, which costs one extra event.

/** Lines of the same subject this close together belong to one episode. */
export const FOLD_GAP_MS = 5 * 60_000;
/**
 * An episode still going after this long is closed and the next line starts a new event, so a loop that lasts all day
 * shows in each hour's list and alerts again, instead of hiding in one event that began in the morning.
 */
export const FOLD_MAX_MS = 60 * 60_000;

export type OpenFold<D> = { eventId: number; data: D; startedAt: number; lastAt: number };

export type Folds<D> = {
  /** The open event a line at `at` belongs to, or null when the line starts a new one. */
  find: (key: string, at: Date) => OpenFold<D> | null;
  /** Keeps the event a line just made (or the folded data of the one it joined). */
  keep: (key: string, fold: { eventId: number; data: D; at: Date }) => void;
  /** Forgets the episodes no line came for within `FOLD_GAP_MS`, or older than `FOLD_MAX_MS`. */
  expire: (now: Date) => void;
};

export function createFolds<D>(): Folds<D> {
  const open = new Map<string, OpenFold<D>>();
  const isOver = (fold: OpenFold<D>, at: number) => at - fold.lastAt > FOLD_GAP_MS || at - fold.startedAt > FOLD_MAX_MS;
  return {
    find(key, at) {
      const fold = open.get(key);
      if (!fold) return null;
      if (isOver(fold, at.getTime())) {
        open.delete(key);
        return null;
      }
      return fold;
    },
    keep(key, { eventId, data, at }) {
      const fold = open.get(key);
      if (fold?.eventId === eventId) {
        fold.data = data;
        fold.lastAt = at.getTime();
      } else open.set(key, { eventId, data, startedAt: at.getTime(), lastAt: at.getTime() });
    },
    expire(now) {
      for (const [key, fold] of open) if (isOver(fold, now.getTime())) open.delete(key);
    },
  };
}
