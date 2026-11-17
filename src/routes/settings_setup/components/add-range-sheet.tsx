import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";

import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { client, orpc } from "#/orpc/client";
import { ADDRESS_RANGE_MAX, ipv4ToNumber, rangeSize } from "#/orpc/device/address-range";
import type { DeviceFormOptions, RangeAddress, RangeOutcome } from "#/orpc/device/contract";
import { addressRangeSchema } from "#/orpc/device/validation";
import { m } from "#/paraglide/messages";
import { rangeFormCheck } from "#/routes/settings_setup/schema";
import type { RangeFormValues } from "#/routes/settings_setup/schema";

/*===== Add a Range =====*/
// An admin gives a range of addresses and where the switches in it go (PLAN.md 3.10). The server tries the monitor's
// own SSH account on each address and adds every switch it signs in to, named by its hostname; each address's outcome
// streams in as it is known. Closing the sheet or Stop ends the stream, and the server starts no more addresses.

export function AddRangeSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // Read only while open: a sheet that is never opened costs no request.
  const options = useQuery({ ...orpc.device.formOptions.queryOptions(), enabled: open });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{m.device_range_title()}</SheetTitle>
          <SheetDescription>{m.device_range_description()}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {options.data ? (
            <RangeForm options={options.data} onDone={() => onOpenChange(false)} />
          ) : options.error ? (
            <FormAlert
              message={
                describeApiFailure({ error: options.error, fallback: m.device_range_failed_all() }).message ?? undefined
              }
            />
          ) : (
            <p className="flex items-center gap-2 text-body-sm text-muted-foreground">
              <Spinner />
              {m.device_form_loading()}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/*===== Form =====*/
const NONE = "";

type Run = {
  total: number;
  results: RangeAddress[];
  running: boolean;
  stopped: boolean;
  error: { message: string | null; fields: Record<string, string> } | null;
};

function RangeForm({ options, onDone }: { options: DeviceFormOptions; onDone: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [run, setRun] = useState<Run | null>(null);
  const abort = useRef<AbortController | null>(null);
  const form = useForm<RangeFormValues>({
    resolver: zodResolver(rangeFormCheck),
    defaultValues: {
      from: "",
      to: "",
      buildingId: String(options.buildings[0]?.id ?? NONE),
      areaId: NONE,
      parentDeviceId: NONE,
    },
  });

  // Closing the sheet mid-run stops the scan: nobody is left to read it.
  useEffect(() => () => abort.current?.abort(), []);

  /*------ Running ------*/
  const start = async (values: RangeFormValues) => {
    const range = addressRangeSchema.parse(values);
    const controller = new AbortController();
    abort.current = controller;
    setRun({ total: rangeSize(range), results: [], running: true, stopped: false, error: null });
    let added = 0;
    try {
      const events = await client.device.addRange(
        {
          from: values.from,
          to: values.to,
          buildingId: Number(values.buildingId),
          areaId: values.areaId === NONE ? null : Number(values.areaId),
          parentDeviceId: values.parentDeviceId === NONE ? null : Number(values.parentDeviceId),
        },
        { signal: controller.signal },
      );
      for await (const result of events) {
        if (result.outcome === "added") added += 1;
        setRun((current) => current && { ...current, results: [...current.results, result] });
      }
      setRun((current) => current && { ...current, running: false });
    } catch (error) {
      setRun(
        (current) =>
          current && {
            ...current,
            running: false,
            stopped: controller.signal.aborted,
            error: controller.signal.aborted
              ? null
              : describeApiFailure({ error, fallback: m.device_range_failed_all() }),
          },
      );
    } finally {
      abort.current = null;
      if (added > 0) {
        // New monitored switches: on the map (or its devices panel), in the device lists, the setup page's list of
        // incomplete ones, the archive and the availability page.
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.topology.key(), orpc.setup.key(), orpc.config.key()].map(
            (queryKey) => queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({ title: m.device_range_toast({ count: added }), type: "success" });
      }
    }
  };

  /*------ Choices ------*/
  const buildingId = useWatch({ control: form.control, name: "buildingId" });
  const buildingItems = options.buildings.map((building) => ({ value: String(building.id), label: building.name }));
  const areaItems = [
    { value: NONE, label: m.device_form_area_none() },
    ...(options.buildings.find((building) => String(building.id) === buildingId)?.areas ?? []).map((area) => ({
      value: String(area.id),
      label: area.name,
    })),
  ];
  // An access point is the end of a chain: it is nobody's parent.
  const parentItems = [
    { value: NONE, label: m.device_form_parent_none() },
    ...options.devices
      .filter((device) => device.kind !== "ap")
      .map((device) => ({ value: String(device.id), label: device.name })),
  ];

  /*------ Errors ------*/
  // The form's own check first, then what the server said about the same field.
  const errorOf = (name: keyof RangeFormValues) =>
    form.formState.errors[name]?.message ?? run?.error?.fields[name] ?? undefined;
  const fieldId = (name: string) => `${id}-${name}`;
  const described = (name: keyof RangeFormValues, hint: boolean) => {
    const ids = [hint && fieldId(`${name}-hint`), errorOf(name) && fieldId(`${name}-error`)].filter(Boolean);
    return {
      "aria-invalid": !!errorOf(name),
      "aria-describedby": ids.length > 0 ? ids.join(" ") : undefined,
    };
  };

  const field = ({
    name,
    label,
    hint,
    control,
  }: {
    name: keyof RangeFormValues;
    label: string;
    hint?: string;
    control: ReactNode;
  }) => (
    <Field data-invalid={!!errorOf(name) || undefined}>
      <FieldLabel htmlFor={fieldId(name)}>{label}</FieldLabel>
      {control}
      {hint && <FieldDescription id={fieldId(`${name}-hint`)}>{hint}</FieldDescription>}
      <FieldError id={fieldId(`${name}-error`)}>{errorOf(name)}</FieldError>
    </Field>
  );

  const address = (name: "from" | "to", hint: boolean) => (
    <Input
      id={fieldId(name)}
      dir="ltr"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      placeholder={name === "from" ? "192.168.0.1" : "192.168.0.254"}
      disabled={run?.running}
      {...described(name, hint)}
      {...form.register(name)}
    />
  );

  const select = ({
    name,
    items,
    onChange,
  }: {
    name: "buildingId" | "areaId" | "parentDeviceId";
    items: { value: string; label: string }[];
    onChange?: () => void;
  }) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field: control }) => (
        <Select
          items={items}
          value={control.value}
          disabled={run?.running}
          onValueChange={(value) => {
            control.onChange(value ?? NONE);
            onChange?.();
          }}
        >
          <SelectTrigger id={fieldId(name)} className="w-full" {...described(name, false)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    />
  );

  const finished = run !== null && !run.running;

  return (
    <form onSubmit={(event) => void form.handleSubmit(start)(event)} noValidate>
      <FieldGroup>
        <FormAlert message={run?.error?.message ?? undefined} />

        {/*===== Range =====*/}
        <div className="grid gap-4 sm:grid-cols-2">
          {field({ name: "from", label: m.device_range_from(), control: address("from", false) })}
          {field({ name: "to", label: m.device_range_to(), control: address("to", true) })}
        </div>
        <FieldDescription id={fieldId("to-hint")}>
          {m.device_range_to_hint({ max: ADDRESS_RANGE_MAX })}
        </FieldDescription>

        {/*===== Place =====*/}
        {field({
          name: "buildingId",
          label: m.device_form_building(),
          // Another building's floors don't fit: its floor is chosen again.
          control: select({ name: "buildingId", items: buildingItems, onChange: () => form.setValue("areaId", NONE) }),
        })}
        {field({ name: "areaId", label: m.device_form_area(), control: select({ name: "areaId", items: areaItems }) })}
        {field({
          name: "parentDeviceId",
          label: m.device_field_parent(),
          hint: m.device_range_place_hint(),
          control: select({ name: "parentDeviceId", items: parentItems }),
        })}

        {/*===== Actions =====*/}
        <div className="flex flex-wrap gap-2">
          {run?.running ? (
            <Button type="button" variant="outline" onClick={() => abort.current?.abort()}>
              {m.device_range_stop()}
            </Button>
          ) : (
            <Button type="submit">{finished ? m.device_range_again() : m.device_range_submit()}</Button>
          )}
          <Button type="button" variant="ghost" onClick={onDone}>
            {finished ? m.device_range_close() : m.device_add_cancel()}
          </Button>
        </div>

        {run && <RangeResults run={run} />}
      </FieldGroup>
    </form>
  );
}

/*===== Results =====*/
/** An answered address's badge: added (complete or lacking some of the template), already there, or not added. */
function badgeOf(result: RangeAddress) {
  if (result.outcome === "added") {
    return result.missing.length > 0
      ? { variant: "warning" as const, label: m.device_range_badge_missing() }
      : { variant: "success" as const, label: m.device_range_badge_added() };
  }
  return result.outcome === "exists"
    ? { variant: "secondary" as const, label: m.device_range_badge_exists() }
    : { variant: "destructive" as const, label: m.device_range_badge_failed() };
}

/** The run's tally, then every address that answered, in address order; the silent ones are only counted. */
function RangeResults({ run }: { run: Run }) {
  const count = (outcome: RangeOutcome) => run.results.filter((result) => result.outcome === outcome).length;
  const shown = run.results
    .filter((result) => result.outcome !== "silent")
    .toSorted((a, b) => ipv4ToNumber(a.address) - ipv4ToNumber(b.address));

  return (
    <section className="flex flex-col gap-3 border-t pt-4" aria-live="polite" aria-busy={run.running}>
      {/*------ Tally ------*/}
      <p className="flex items-center gap-2 text-body-sm text-foreground">
        {run.running && <Spinner />}
        {m.device_range_progress({ done: run.results.length, total: run.total })}
      </p>
      {run.stopped && <p className="text-body-sm text-muted-foreground">{m.device_range_stopped()}</p>}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
        <li>{m.device_range_added({ count: count("added") })}</li>
        <li>{m.device_range_exists({ count: count("exists") })}</li>
        <li>{m.device_range_failed({ count: count("failed") })}</li>
        <li>{m.device_range_silent({ count: count("silent") })}</li>
      </ul>

      {/*------ Each Address ------*/}
      {shown.length === 0 ? (
        !run.running && !run.error && <p className="text-body-sm text-muted-foreground">{m.device_range_none()}</p>
      ) : (
        <ul className="flex flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
          {shown.map((result) => {
            const badge = badgeOf(result);
            return (
              <li key={result.address} className="flex flex-col gap-1 border-b px-3 py-2 last:border-b-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <bdi dir="ltr" className="font-mono text-body-sm text-muted-foreground tabular-nums">
                    {result.address}
                  </bdi>
                  {result.name && (
                    <bdi dir="ltr" className="min-w-0 truncate text-body text-foreground">
                      {result.name}
                    </bdi>
                  )}
                  <Badge variant={badge.variant} className="ms-auto">
                    {badge.label}
                  </Badge>
                </div>
                {result.reason && (
                  <bdi dir="ltr" className="font-mono text-caption text-muted-foreground">
                    {result.reason}
                  </bdi>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
