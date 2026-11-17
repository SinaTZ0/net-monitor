import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { planLineCount } from "#/components/shared/setup-plan/setup-plan";
import { mergeStep } from "#/components/shared/setup-steps/setup-steps";
import { describeApiFailure } from "#/lib/api-error";
import { limiter } from "#/lib/concurrency";
import { client, orpc } from "#/orpc/client";
import type { SetupPrepared, SetupStepEvent } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";

/*===== Group Setup State =====*/
// Each switch goes through the single setup's steps (`setup.prepare`, `setup.run`, `setup.save`), and the page holds
// where each one is. Reading changes nothing on a switch, so all are read at once, a few at a time. Applying changes
// them, so it goes one switch at a time: a mistake shows on the first, and Stop ends the run after the switch in hand.
// Used by the group setup page and the add flow's range of switches.

/** Switches read at once: each is an SSH session and a backup. */
const READS_AT_ONCE = 3;

/** `started`: past the gate of reads at once, so it is being read now, not waiting its turn. */
export type Reading =
  | { status: "reading"; started: boolean }
  | { status: "failed"; error: string }
  | { status: "ready"; prepared: SetupPrepared };

export type Applying = { steps: SetupStepEvent[]; running: boolean; error: string | null };

export type Saving =
  { status: "saving" } | { status: "saved"; unsaved: boolean | null } | { status: "failed"; error: string };

export type Entry = { reading: Reading; applying: Applying | null; saving: Saving | null };

const failureText = (error: unknown) =>
  describeApiFailure({ error, fallback: m.setup_failed() }).message ?? m.setup_failed();

/** Whether the switch's setup ran to the end. */
export const finishedDone = (entry: Entry) =>
  entry.applying?.steps.some((step) => step.step === "finished" && step.status === "done") ?? false;

/** Read, with lines to add, and not set up yet: what Apply goes through. */
export const isApplicable = (entry: Entry) =>
  entry.reading.status === "ready" &&
  planLineCount(entry.reading.prepared.plan) > 0 &&
  !finishedDone(entry) &&
  !entry.applying?.running;

/** Set up, and not saved yet: what Save goes through. */
export const isSaveable = (entry: Entry) => finishedDone(entry) && entry.saving?.status !== "saved";

/**
 * @param onApplied Called after each switch's apply ends, with whether it was set up: the add flow moves it on to its
 * check stage at once, so leaving the page keeps it where it is.
 */
export function useGroupSetup({
  deviceIds,
  enabled,
  onApplied,
}: {
  deviceIds: number[];
  enabled: boolean;
  onApplied?: (deviceId: number, done: boolean) => Promise<void> | void;
}) {
  const queryClient = useQueryClient();
  const [clock, setClock] = useState(true);
  const [entries, setEntries] = useState<Record<number, Entry>>(() =>
    Object.fromEntries(
      deviceIds.map((id) => [id, { reading: { status: "reading", started: false }, applying: null, saving: null }]),
    ),
  );
  const [phase, setPhase] = useState<"idle" | "applying" | "saving">("idle");
  // The switch being applied: what Stop finishes before it ends the run.
  const [inHand, setInHand] = useState<number | null>(null);
  const stopping = useRef(false);
  const [stopRequested, setStopRequested] = useState(false);
  // Leaving the page starts no more switches; the one in hand finishes on the server.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const update = useCallback(
    (deviceId: number, change: (entry: Entry) => Entry) =>
      setEntries((current) => {
        const entry = current[deviceId];
        return entry ? { ...current, [deviceId]: change(entry) } : current;
      }),
    [],
  );

  /*------ Reading ------*/
  const readSome = useCallback(
    async (ids: number[], nextClock: boolean) => {
      const gate = limiter(READS_AT_ONCE);
      for (const id of ids) {
        update(id, () => ({ reading: { status: "reading", started: false }, applying: null, saving: null }));
      }
      await Promise.all(
        ids.map((deviceId) =>
          gate(async () => {
            update(deviceId, (entry) => ({ ...entry, reading: { status: "reading", started: true } }));
            try {
              const prepared = await client.setup.prepare({ deviceId, clock: nextClock });
              update(deviceId, (entry) => ({ ...entry, reading: { status: "ready", prepared } }));
            } catch (error) {
              update(deviceId, (entry) => ({ ...entry, reading: { status: "failed", error: failureText(error) } }));
            }
          }),
        ),
      );
    },
    [update],
  );

  // Once on opening (React runs effects twice in development).
  const readOnce = useRef(false);
  useEffect(() => {
    if (!enabled || readOnce.current) return;
    readOnce.current = true;
    void readSome(deviceIds, true);
  }, [enabled, deviceIds, readSome]);

  /** Turning the clock option over reads every switch again: the plan applying checks against is the one shown. */
  const changeClock = (nextClock: boolean) => {
    setClock(nextClock);
    void readSome(
      deviceIds.filter((id) => !(entries[id] && finishedDone(entries[id]))),
      nextClock,
    );
  };

  /*------ Applying ------*/
  /** Applies every switch ready for it, or only `only` (Try again on one switch). */
  const applyAll = async (only?: number[]) => {
    const queue = (only ?? deviceIds).filter((id) => entries[id] && isApplicable(entries[id]));
    stopping.current = false;
    setStopRequested(false);
    setPhase("applying");
    for (const deviceId of queue) {
      if (stopping.current || !mounted.current) break;
      const reading = entries[deviceId]?.reading;
      if (reading?.status !== "ready") continue;
      setInHand(deviceId);
      update(deviceId, (entry) => ({ ...entry, applying: { steps: [], running: true, error: null } }));
      let done = false;
      try {
        const events = await client.setup.run({ deviceId, clock, planHash: reading.prepared.planHash });
        for await (const step of events) {
          if (step.step === "finished") done = step.status === "done";
          update(deviceId, (entry) => ({
            ...entry,
            applying: { running: true, error: null, steps: mergeStep(entry.applying?.steps ?? [], step) },
          }));
        }
        update(deviceId, (entry) => ({ ...entry, applying: entry.applying && { ...entry.applying, running: false } }));
      } catch (error) {
        update(deviceId, (entry) => ({
          ...entry,
          applying: { steps: entry.applying?.steps ?? [], running: false, error: failureText(error) },
        }));
      }
      // Not stopping the run: the add flow moves the switch on again when its stage ends.
      await Promise.resolve(onApplied?.(deviceId, done)).catch(() => undefined);
    }
    setInHand(null);
    setPhase("idle");
    // What the switches lack changed: on the devices page, their SNMP polling on the map, and the archive.
    await Promise.all(
      [orpc.setup.key(), orpc.device.key(), orpc.map.key(), orpc.config.key(), orpc.availability.key()].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };

  const stop = () => {
    stopping.current = true;
    setStopRequested(true);
  };

  /*------ Saving ------*/
  const saveAll = async () => {
    const queue = deviceIds.filter((id) => entries[id] && isSaveable(entries[id]));
    setPhase("saving");
    for (const deviceId of queue) {
      if (!mounted.current) break;
      update(deviceId, (entry) => ({ ...entry, saving: { status: "saving" } }));
      try {
        const { unsaved } = await client.setup.save({ deviceId });
        update(deviceId, (entry) => ({ ...entry, saving: { status: "saved", unsaved } }));
      } catch (error) {
        update(deviceId, (entry) => ({ ...entry, saving: { status: "failed", error: failureText(error) } }));
      }
    }
    setPhase("idle");
    // The archive read each one again: its "unsaved" flag changed.
    await queryClient.invalidateQueries({ queryKey: orpc.config.key() });
  };

  return {
    clock,
    entries,
    phase,
    inHand,
    stopRequested,
    changeClock,
    readAgain: (deviceId: number) => void readSome([deviceId], clock),
    applyAll,
    stop,
    saveAll,
  };
}
