import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleMinusIcon,
  CircleXIcon,
  ClockIcon,
  RotateCwIcon,
  SquareIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { Control } from "react-hook-form";

import { Alert, AlertDescription } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Progress, ProgressLabel, ProgressValue } from "#/components/primitive/progress/progress";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { LiveDot } from "#/components/shared/live-dot/live-dot";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import { client, orpc } from "#/orpc/client";
import { ADDRESS_RANGE_MAX, ipv4ToNumber, rangeSize } from "#/orpc/device/address-range";
import type { RangeAddress } from "#/orpc/device/contract";
import { addressRangeSchema } from "#/orpc/device/validation";
import { m } from "#/paraglide/messages";
import { BatchRow, BatchTable, SwitchCell } from "#/routes/devices_add/components/batch-table";
import { PlaceNote } from "#/routes/devices_add/components/place-note";
import type { AddPlace } from "#/routes/devices_add/components/place-note";
import { TreePlaceLine, placeOf } from "#/routes/devices_add/components/tree-place";
import { rangeFormCheck } from "#/routes/devices_add/schema";
import type { RangeFormValues } from "#/routes/devices_add/schema";

/*===== Range Search =====*/
// A range's address stage (PLAN.md 3.10): the server tries the monitor's own account on every address and stores each
// switch it signs in to at once, unfinished, so leaving mid-way loses nothing. Only the new switches get rows; the
// addresses already monitored are a folded line, the silent ones a count, and the failed ones a red folded box with
// each reason. Then the switches found go through the next stages together (`BatchStages`).

type Run = {
  range: { from: string; to: string };
  total: number;
  results: RangeAddress[];
  running: boolean;
  stopped: boolean;
};

/** Refetching the tree while the search runs: each switch found reads its CDP, which can place the others. */
const TREE_REFETCH_MS = 5000;

const isNew = (result: RangeAddress) => result.outcome === "added" || result.outcome === "unfinished";
const byAddress = (a: RangeAddress, b: RangeAddress) => ipv4ToNumber(a.address) - ipv4ToNumber(b.address);

export function RangeSearch({
  settings,
  place,
  tabs,
}: {
  settings: { account: boolean };
  place: AddPlace;
  /** One address or a range: shown above the form. */
  tabs: ReactNode;
}) {
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [run, setRun] = useState<Run | null>(null);
  const [failure, setFailure] = useState<{ message: string | null; fields: Record<string, string> } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const form = useForm<RangeFormValues>({
    resolver: zodResolver(rangeFormCheck),
    defaultValues: { from: "", to: "" },
  });

  // Leaving the page mid-search stops it: the switches already stored stay, unfinished.
  useEffect(() => () => abort.current?.abort(), []);

  /*------ Searching ------*/
  const start = async (values: RangeFormValues) => {
    const range = addressRangeSchema.parse(values);
    const controller = new AbortController();
    abort.current = controller;
    setFailure(null);
    setRun({ range, total: rangeSize(range), results: [], running: true, stopped: false });
    let stored = 0;
    try {
      const events = await client.device.addRange(
        { from: values.from, to: values.to, buildingId: place.buildingId },
        { signal: controller.signal },
      );
      for await (const result of events) {
        if (result.outcome === "added") stored += 1;
        setRun((current) => current && { ...current, results: [...current.results, result] });
      }
      setRun((current) => current && { ...current, running: false });
    } catch (error) {
      if (controller.signal.aborted) {
        setRun((current) => current && { ...current, running: false, stopped: true });
      } else {
        // Before any address (a field the server refused, the account not set), or the stream broke: back to the form,
        // which keeps what was typed.
        setRun(null);
        setFailure(describeApiFailure({ error, fallback: m.device_range_failed_all() }));
      }
    } finally {
      abort.current = null;
      if (stored > 0) {
        // New switches: in the device lists (the devices page's "Not finished" among them), the map's devices panel,
        // the network tree, the archive and the availability page.
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.topology.key(), orpc.config.key(), orpc.availability.key()].map(
            (queryKey) => queryClient.invalidateQueries({ queryKey }),
          ),
        );
      }
    }
  };

  if (run) {
    return (
      <SearchRun
        run={run}
        onStop={() => abort.current?.abort()}
        onAgain={() => setRun(null)}
        onNext={(ids) => void navigate({ to: "/devices/add", search: { batch: ids } })}
      />
    );
  }

  /*------ The Form ------*/
  const errorOf = (name: keyof RangeFormValues) =>
    form.formState.errors[name]?.message ?? failure?.fields[name] ?? undefined;
  const fieldId = (name: string) => `${id}-${name}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.add_stage_address()}</CardTitle>
        <CardDescription>{m.add_range_intro()}</CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={(event) => void form.handleSubmit(start)(event)}>
          <FieldGroup>
            {tabs}
            {!settings.account && (
              <Alert variant="warning">
                <CircleAlertIcon />
                <AlertDescription>{m.setup_detail_no_account()}</AlertDescription>
              </Alert>
            )}
            <FormAlert message={failure?.message ?? undefined} />

            <div className="grid gap-4 sm:grid-cols-2">
              {(["from", "to"] as const).map((name) => {
                const error = errorOf(name);
                return (
                  <Field key={name} data-invalid={!!error || undefined}>
                    <FieldLabel htmlFor={fieldId(name)}>
                      {name === "from" ? m.device_range_from() : m.device_range_to()}
                    </FieldLabel>
                    <Input
                      id={fieldId(name)}
                      dir="ltr"
                      inputMode="decimal"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={name === "from" ? "192.168.0.1" : "192.168.0.254"}
                      aria-invalid={!!error}
                      aria-describedby={`${fieldId("hint")}${error ? ` ${fieldId(`${name}-error`)}` : ""}`}
                      {...form.register(name)}
                    />
                    <FieldError id={fieldId(`${name}-error`)}>{error}</FieldError>
                  </Field>
                );
              })}
            </div>
            <RangeHint id={fieldId("hint")} control={form.control} />

            <PlaceNote place={place} />

            <div>
              <Button type="submit" variant="highlight" disabled={!settings.account}>
                {m.add_range_submit()}
                <ArrowLeftIcon data-icon="inline-end" className="ltr:rotate-180" />
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

/** How many addresses the range holds once both ends are valid, else the rule. */
function RangeHint({ id, control }: { id: string; control: Control<RangeFormValues> }) {
  const [from, to] = useWatch({ control, name: ["from", "to"] });
  const parsed = addressRangeSchema.safeParse({ from, to });
  return (
    <FieldDescription id={id}>
      {parsed.success
        ? m.add_range_hint_count({ count: rangeSize(parsed.data), max: ADDRESS_RANGE_MAX })
        : m.add_range_hint({ max: ADDRESS_RANGE_MAX })}
    </FieldDescription>
  );
}

/*===== The Search, Running and Done =====*/
function SearchRun({
  run,
  onStop,
  onAgain,
  onNext,
}: {
  run: Run;
  onStop: () => void;
  onAgain: () => void;
  onNext: (ids: number[]) => void;
}) {
  const found = run.results.filter(isNew).toSorted(byAddress);
  const existing = run.results.filter((result) => result.outcome === "exists").toSorted(byAddress);
  const failed = run.results.filter((result) => result.outcome === "failed").toSorted(byAddress);
  const silent = run.results.filter((result) => result.outcome === "silent").length;
  const done = run.results.length;
  const tree = useQuery({
    ...orpc.topology.tree.queryOptions(),
    staleTime: 0,
    refetchInterval: run.running ? TREE_REFETCH_MS : false,
    enabled: found.length > 0,
  });
  const rangeText = (
    <bdi dir="ltr" className="font-mono tabular-nums">
      {run.range.from} – {run.range.to}
    </bdi>
  );
  const ids = found.flatMap((result) => (result.deviceId === null ? [] : [result.deviceId]));

  return (
    <>
      <Card live={run.running}>
        <CardHeader>
          <CardTitle>
            {run.running ? (
              <>
                {m.add_range_searching()} {rangeText}
              </>
            ) : found.length > 0 ? (
              m.add_range_found_title({ count: found.length })
            ) : (
              m.add_range_found_none()
            )}
          </CardTitle>
          <CardDescription>
            {run.running ? (
              m.add_range_searching_intro()
            ) : (
              <>
                {rangeText} · {m.add_range_found_intro({ silent })}
              </>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            {run.running && (
              <Progress value={done} max={run.total}>
                <ProgressLabel>
                  <LiveDot />
                  {m.device_range_progress({ done, total: run.total })}
                </ProgressLabel>
                <ProgressValue>{() => formatNumber(done / run.total, { style: "percent" })}</ProgressValue>
              </Progress>
            )}
            <Tally found={found.length} existing={existing.length} failed={failed.length} silent={silent} />
            {run.stopped && <p className="text-body-sm text-muted-foreground">{m.device_range_stopped()}</p>}
            <div className="flex flex-wrap gap-2">
              {run.running ? (
                <Button variant="outline" onClick={onStop}>
                  <SquareIcon data-icon="inline-start" />
                  {m.device_range_stop()}
                </Button>
              ) : (
                <>
                  {ids.length > 0 && (
                    <Button variant="highlight" onClick={() => onNext(ids)}>
                      {m.add_range_next({ count: ids.length })}
                      <ArrowLeftIcon data-icon="inline-end" className="ltr:rotate-180" />
                    </Button>
                  )}
                  <Button variant={ids.length > 0 ? "ghost" : "outline"} onClick={onAgain}>
                    <RotateCwIcon data-icon="inline-start" />
                    {m.add_range_again()}
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/*------ The New Switches ------*/}
      {found.length > 0 && (
        <BatchTable
          head={
            <>
              <span>{m.add_batch_col_switch()}</span>
              <span>{m.add_batch_col_kind()}</span>
              <span>{m.add_batch_col_tree()}</span>
            </>
          }
        >
          {found.map((result) => (
            <BatchRow key={result.address}>
              <SwitchCell
                name={result.name ?? result.address}
                address={result.address}
                model={result.model}
                note={
                  result.outcome === "unfinished" && (
                    <span className="text-caption text-info">{m.add_range_joined()}</span>
                  )
                }
              />
              <span className="text-body-sm text-muted-foreground">
                {result.kind && m.add_range_guess({ kind: DEVICE_KIND_LABEL[result.kind]() })}
              </span>
              {tree.data &&
              result.deviceId !== null &&
              result.kind &&
              (result.kind === "switch" || result.kind === "core") ? (
                <TreePlaceLine
                  place={placeOf({
                    tree: tree.data,
                    deviceId: result.deviceId,
                    storedKind: result.kind,
                    kind: result.kind,
                  })}
                />
              ) : (
                <span />
              )}
            </BatchRow>
          ))}
        </BatchTable>
      )}

      {/*------ The Rest, Folded ------*/}
      {failed.length > 0 && <FailedList failed={failed} open={!run.running} />}
      {existing.length > 0 && <ExistingList existing={existing} />}
    </>
  );
}

/*===== Tally =====*/
function Tally({
  found,
  existing,
  failed,
  silent,
}: {
  found: number;
  existing: number;
  failed: number;
  silent: number;
}) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-body-sm" aria-live="polite">
      <li className="flex items-center gap-1.5 text-foreground">
        <CircleCheckIcon aria-hidden className="size-4 text-success" />
        {m.add_range_tally_new({ count: found })}
      </li>
      <li className="flex items-center gap-1.5 text-muted-foreground">
        <CircleMinusIcon aria-hidden className="size-4" />
        {m.add_range_tally_existing({ count: existing })}
      </li>
      <li className={cn("flex items-center gap-1.5", failed > 0 ? "text-destructive" : "text-muted-foreground")}>
        <CircleXIcon aria-hidden className="size-4" />
        {m.add_range_tally_failed({ count: failed })}
      </li>
      <li className="flex items-center gap-1.5 text-muted-foreground">
        <ClockIcon aria-hidden className="size-4" />
        {m.add_range_tally_silent({ count: silent })}
      </li>
    </ul>
  );
}

/*===== Folded Lists =====*/
const summaryClasses =
  "cursor-pointer rounded-lg px-4 py-3 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring";

function FailedList({ failed, open }: { failed: RangeAddress[]; open: boolean }) {
  return (
    <details open={open} className="rounded-lg border border-destructive/35 bg-destructive-surface/40">
      <summary className={cn(summaryClasses, "font-medium text-destructive")}>
        {m.add_range_failed_title({ count: failed.length })}
      </summary>
      <ul className="flex flex-col border-t border-destructive/20">
        {failed.map((result) => (
          <li key={result.address} className="flex flex-col gap-0.5 px-4 py-2 sm:flex-row sm:items-baseline sm:gap-4">
            <bdi dir="ltr" className="w-32 shrink-0 font-mono text-body-sm text-foreground tabular-nums">
              {result.address}
            </bdi>
            {/* The SSH side's English: a developer's diagnostic, kept as it is. */}
            <span dir="auto" className="text-body-sm text-muted-foreground">
              {result.name && <bdi dir="ltr">{result.name}: </bdi>}
              {result.reason}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ExistingList({ existing }: { existing: RangeAddress[] }) {
  return (
    <details className="rounded-lg border border-border">
      <summary className={cn(summaryClasses, "text-muted-foreground")}>
        {m.add_range_existing_title({ count: existing.length })}
      </summary>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 border-t px-4 py-3 text-caption text-muted-foreground">
        {existing.map((result) => (
          <li key={result.address}>
            <bdi dir="ltr">{result.name ?? result.address}</bdi>
          </li>
        ))}
      </ul>
    </details>
  );
}
