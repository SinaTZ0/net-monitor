/*===== Syslog Tracking =====*/
// Pure, in-memory state the syslog listener keeps between messages (PLAN.md 3.2): the commands of a configuration
// session waiting for the `CONFIG_I` that closes it, and the sequence numbers still missing per sender. Both are lost
// on a restart, which costs at most one session's grouping and one gap report.

/*===== Configuration Sessions =====*/
// IOS logs each command of a session (CFGLOG) as it is typed, then one `CONFIG_I` when the user leaves configuration
// mode. There is no logout to wait for on SSH, so the `CONFIG_I` closes the group: one event, one notification, with
// every command in it.

/** How long commands wait for their `CONFIG_I`. A lost one still gives an event after this, marked incomplete. */
export const CONFIG_SESSION_MAX_MS = 30 * 60_000;

export type ConfigSession = { source: string; user: string; commands: string[]; startedAt: Date };

export type ConfigSessions = {
  /** Adds one logged command to the session of `user` on the switch at `source`. */
  add: (input: { source: string; user: string; command: string; at: Date }) => void;
  /** The commands of the session the `CONFIG_I` ends (none when CFGLOG is off or its lines were lost). */
  close: (input: { source: string; user: string }) => string[];
  /** Removes and returns the sessions no `CONFIG_I` came for within `CONFIG_SESSION_MAX_MS`. */
  expired: (now: Date) => ConfigSession[];
};

// Usernames on IOS have no spaces, so a space can't make two keys collide.
const keyOf = (source: string, user: string) => `${source} ${user}`;

export function createConfigSessions(): ConfigSessions {
  const open = new Map<string, ConfigSession>();
  return {
    add({ source, user, command, at }) {
      const key = keyOf(source, user);
      const session = open.get(key) ?? { source, user, commands: [], startedAt: at };
      session.commands.push(command);
      open.set(key, session);
    },
    close({ source, user }) {
      const key = keyOf(source, user);
      const commands = open.get(key)?.commands ?? [];
      open.delete(key);
      return commands;
    },
    expired(now) {
      const done: ConfigSession[] = [];
      for (const [key, session] of open) {
        if (now.getTime() - session.startedAt.getTime() < CONFIG_SESSION_MAX_MS) continue;
        open.delete(key);
        done.push(session);
      }
      return done;
    },
  };
}

/*===== Sequence Gaps =====*/
// `service sequence-numbers` numbers every message a switch logs. UDP can drop or reorder datagrams, so a number
// skipped now may still arrive a moment later: a missing number is reported only once it has been missing for
// `GAP_SETTLE_MS`. A number far below the last one means the switch restarted its count (a reload).

export const GAP_SETTLE_MS = 30_000;
/** A drop of more than this below the highest number seen is a restarted count, not a late message. */
const RESTART_DROP = 100;
/** Past this many numbers missing at once, the gap is reported whole at once instead of waited on one by one. */
const LARGE_GAP = 500;

/** A run of numbers that never arrived. */
export type SequenceGap = { source: string; from: number; to: number };

export type SequenceTracker = {
  see: (input: { source: string; seq: number; at: Date }) => void;
  /** Removes and returns the gaps missing for `GAP_SETTLE_MS`, joined into runs. */
  due: (now: Date) => SequenceGap[];
};

export function createSequenceTracker(): SequenceTracker {
  const senders = new Map<string, { last: number; missing: Map<number, number> }>();
  const large: SequenceGap[] = [];
  return {
    see({ source, seq, at }) {
      const sender = senders.get(source);
      if (!sender) {
        senders.set(source, { last: seq, missing: new Map() });
        return;
      }
      if (seq > sender.last) {
        if (seq - sender.last - 1 > LARGE_GAP) large.push({ source, from: sender.last + 1, to: seq - 1 });
        else for (let n = sender.last + 1; n < seq; n++) sender.missing.set(n, at.getTime());
        sender.last = seq;
      } else if (sender.missing.has(seq)) {
        sender.missing.delete(seq);
      } else if (sender.last - seq > RESTART_DROP) {
        // What was missing before a reload is moot: the switch lost its buffer too.
        senders.set(source, { last: seq, missing: new Map() });
      }
      // Anything else is a duplicate, which UDP allows.
    },
    due(now) {
      const gaps = large.splice(0);
      for (const [source, sender] of senders) {
        const settled = [...sender.missing]
          .filter(([, since]) => now.getTime() - since >= GAP_SETTLE_MS)
          .map(([seq]) => seq)
          .toSorted((a, b) => a - b);
        for (const seq of settled) {
          sender.missing.delete(seq);
          const last = gaps.at(-1);
          if (last?.source === source && last.to === seq - 1) last.to = seq;
          else gaps.push({ source, from: seq, to: seq });
        }
      }
      return gaps;
    },
  };
}
