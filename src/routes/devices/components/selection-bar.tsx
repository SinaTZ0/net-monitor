import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArchiveIcon, MoveIcon, RefreshCwIcon, Trash2Icon, WrenchIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { LiveDot } from "#/components/shared/live-dot/live-dot";
import { describeApiFailure } from "#/lib/api-error";
import { kindNeedsSetup } from "#/lib/network-constants";
import { client, orpc } from "#/orpc/client";
import type { DeviceRow } from "#/orpc/device/contract";
import type { SetupCheckResult } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";
import { MoveSheet } from "#/routes/devices/components/move-sheet";
import { RemoveDialog } from "#/routes/devices/components/remove-dialog";

/*===== Selection Bar =====*/
// What an admin can do with the devices selected on the list (PLAN.md 3.7), shown while any are. Each action says how
// many of the selection it applies to: checking again, fetching the config and setting up are for switches only, and
// the config only of those the monitor already signs in to.

export function SelectionBar({
  devices,
  setupOn,
  onClear,
}: {
  devices: DeviceRow[];
  /** Whether the setup can run (`MONITOR_ADDRESS` is set). */
  setupOn: boolean;
  onClear: () => void;
}) {
  const switches = devices.filter((device) => kindNeedsSetup(device.kind));
  const archived = devices.filter((device) => device.sshEnabled);
  const check = useCheckMany(devices);
  const fetch = useFetchConfigs();
  const [moving, setMoving] = useState(false);
  const [removing, setRemoving] = useState(false);

  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg bg-card p-3 shadow-lg ring-1 ring-border">
      <p aria-live="polite" className="me-2 text-body-sm font-medium text-foreground tabular-nums">
        {m.devices_selected({ count: devices.length })}
      </p>

      {/*------ Switches ------*/}
      <Button
        variant="outline"
        size="sm"
        disabled={switches.length === 0 || check.progress !== null}
        onClick={() => void check.run(switches.map((device) => device.id))}
      >
        {check.progress ? <LiveDot data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
        {check.progress
          ? m.devices_group_checking({ done: check.progress.done, total: check.progress.total })
          : m.devices_group_check({ count: switches.length })}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={archived.length === 0 || fetch.isPending}
        onClick={() => fetch.mutate({ deviceIds: archived.map((device) => device.id) })}
      >
        {fetch.isPending ? <Spinner data-icon="inline-start" /> : <ArchiveIcon data-icon="inline-start" />}
        {m.devices_group_fetch({ count: archived.length })}
      </Button>
      {/* Setup tells each switch the monitor's address: nothing to set up without one. */}
      {setupOn && switches.length > 0 && (
        <Link
          to="/settings/setup"
          search={{ ids: switches.map((device) => device.id) }}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <WrenchIcon data-icon="inline-start" />
          {m.devices_group_setup({ count: switches.length })}
        </Link>
      )}

      {/*------ Every Device ------*/}
      <Button variant="outline" size="sm" onClick={() => setMoving(true)}>
        <MoveIcon data-icon="inline-start" />
        {m.devices_group_move()}
      </Button>
      <Button variant="destructive" size="sm" onClick={() => setRemoving(true)}>
        <Trash2Icon data-icon="inline-start" />
        {m.devices_group_remove()}
      </Button>

      <Button variant="ghost" size="sm" className="ms-auto" onClick={onClear}>
        <XIcon data-icon="inline-start" />
        {m.devices_group_clear()}
      </Button>

      <MoveSheet open={moving} onOpenChange={setMoving} devices={devices} onMoved={onClear} />
      <RemoveDialog open={removing} onOpenChange={setRemoving} devices={devices} onRemoved={onClear} />
    </div>
  );
}

/*===== Check Again =====*/
/**
 * The monitor signs in to each switch again with its own account (`setup.checkMany`) and records what it still lacks;
 * the outcomes stream in, and a toast sums them up at the end, naming the switches it couldn't sign in to.
 */
function useCheckMany(devices: DeviceRow[]) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  // Leaving the page stops starting more: nobody is left to read them.
  useEffect(() => () => abort.current?.abort(), []);

  const run = async (deviceIds: number[]) => {
    const controller = new AbortController();
    abort.current = controller;
    const results: SetupCheckResult[] = [];
    setProgress({ done: 0, total: deviceIds.length });
    try {
      const events = await client.setup.checkMany({ deviceIds }, { signal: controller.signal });
      for await (const result of events) {
        results.push(result);
        setProgress({ done: results.length, total: deviceIds.length });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        toast.add({
          title: describeApiFailure({ error, fallback: m.setup_failed() }).message ?? m.setup_failed(),
          type: "error",
        });
      }
    } finally {
      abort.current = null;
      setProgress(null);
      // What each switch lacks may have changed: on this list, the map's SNMP polling, the archive.
      await Promise.all(
        [orpc.device.key(), orpc.map.key(), orpc.config.key(), orpc.availability.key()].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    }
    if (results.length === 0) return;

    /*------ Summary ------*/
    const count = (outcome: SetupCheckResult["outcome"]) => results.filter((result) => result.outcome === outcome);
    const failed = count("failed");
    const names = new Map(devices.map((device) => [device.id, device.name]));
    toast.add({
      title: m.devices_group_checked({
        complete: count("complete").length,
        missing: count("missing").length,
        failed: failed.length,
      }),
      description: failed.map((result) => `${names.get(result.deviceId) ?? "?"}: ${result.reason}`).join("\n"),
      type: failed.length > 0 ? "warning" : "success",
    });
  };

  return { progress, run };
}

/*===== Fetch the Configs =====*/
/** Queues a fetch of each switch's running-config (`config.fetchSome`); the archive shows them as they arrive. */
function useFetchConfigs() {
  const queryClient = useQueryClient();
  return useMutation(
    orpc.config.fetchSome.mutationOptions({
      onSuccess: async ({ queued }) => {
        toast.add({ title: m.devices_group_fetch_queued({ count: queued }), type: "success" });
        await queryClient.invalidateQueries({ queryKey: orpc.config.key() });
      },
      onError: (error) =>
        toast.add({
          title: describeApiFailure({ error, fallback: m.devices_group_failed() }).message ?? m.devices_group_failed(),
          type: "error",
        }),
    }),
  );
}
