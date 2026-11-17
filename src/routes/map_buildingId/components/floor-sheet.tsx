import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useReactFlow } from "@xyflow/react";
import { Trash2Icon } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import type { MapNode } from "#/components/shared/building-map/build-map-graph";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { formatNumber } from "#/lib/locale";
import { AREA_KINDS } from "#/lib/network-constants";
import type { AreaKind } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import type { MapArea, MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { floorFormCheck, parseLevel } from "#/routes/map_buildingId/schema";
import type { FloorFormValues } from "#/routes/map_buildingId/schema";

/*===== Floor Sheet =====*/
// Adds a floor to the building, or renames one, changes its level or deletes it (`building.createArea`, `updateArea`,
// `removeArea`). A new floor appears on the map at once, ready to drag and resize; where it sits is saved with the
// arrangement, like every other box.

export type FloorSheetState = { kind: "add" } | { kind: "edit"; areaId: number } | null;

const KIND_LABEL: Record<AreaKind, () => string> = {
  floor: m.floor_kind_floor,
  outside: m.floor_kind_outside,
};

/*===== New Floor's Box =====*/
type Box = { x: number; y: number; width: number; height: number };

/** A new floor's height: the map's smallest floor, which grows when devices need more room. */
const NEW_FLOOR_HEIGHT = 200;
/** Its width on a map with no floors to line up with: the diagram's. */
const NEW_FLOOR_WIDTH = 820;

/**
 * Where a new floor goes, from the floors as the canvas draws them now (in arrange mode, moved but not saved yet): a
 * floor higher than every other on top of the highest, anything else below the lowest box it would overlap, lined up
 * with the highest floor. Null on an empty map: the map lays it out.
 */
function newFloorBox({
  nodes,
  areas,
  kind,
  level,
}: {
  nodes: MapNode[];
  areas: MapArea[];
  kind: AreaKind;
  level: number;
}): Box | null {
  const levels = new Map(areas.map((area) => [area.id, area]));
  const drawn = nodes.flatMap((node) =>
    node.type === "floor"
      ? [
          {
            area: levels.get(node.data.areaId),
            x: node.position.x,
            y: node.position.y,
            width: node.width ?? node.measured?.width ?? NEW_FLOOR_WIDTH,
            height: node.height ?? node.measured?.height ?? NEW_FLOOR_HEIGHT,
          },
        ]
      : [],
  );
  if (drawn.length === 0) return null;

  const floors = drawn.filter((box) => box.area?.kind === "floor");
  const anchor = (floors.length > 0 ? floors : drawn).reduce((top, box) => (box.y < top.y ? box : top));
  const width = Math.round(anchor.width);
  const x = Math.round(anchor.x);
  if (kind === "floor" && floors.every((box) => (box.area?.sort ?? 0) < level)) {
    return { x, y: Math.round(anchor.y - NEW_FLOOR_HEIGHT), width, height: NEW_FLOOR_HEIGHT };
  }
  const below = drawn.filter((box) => box.x < x + width && box.x + box.width > x);
  const bottom = Math.max(...below.map((box) => box.y + box.height));
  return { x, y: Math.round(bottom), width, height: NEW_FLOOR_HEIGHT };
}

/** What changed when a floor did: the maps, and the floor menus of the device forms and the devices page. */
function useInvalidatePlaces() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([orpc.map.key(), orpc.device.key()].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function FloorSheet({
  snapshot,
  state,
  onClose,
}: {
  snapshot: MapSnapshot;
  state: FloorSheetState;
  onClose: () => void;
}) {
  const area = state?.kind === "edit" ? snapshot.areas.find((entry) => entry.id === state.areaId) : undefined;
  // A floor deleted elsewhere since: nothing left to edit.
  const open = state?.kind === "add" || area !== undefined;

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{area ? m.floor_edit_title() : m.floor_add_title()}</SheetTitle>
          <SheetDescription>{area ? m.floor_edit_description() : m.floor_add_description()}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {/* Keyed by the floor, so another floor's form starts from its own values. */}
          {open && <FloorForm key={area?.id ?? "new"} snapshot={snapshot} area={area} onDone={onClose} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/*===== Form =====*/
function FloorForm({ snapshot, area, onDone }: { snapshot: MapSnapshot; area?: MapArea; onDone: () => void }) {
  const id = useId();
  const invalidate = useInvalidatePlaces();
  const [confirming, setConfirming] = useState(false);
  const { getNodes, fitView } = useReactFlow<MapNode>();

  // A new floor goes on top: one level above the highest.
  const top = Math.max(-1, ...snapshot.areas.filter((entry) => entry.kind === "floor").map((entry) => entry.sort));
  const form = useForm<FloorFormValues>({
    resolver: zodResolver(floorFormCheck),
    defaultValues: area
      ? { name: area.name, level: formatNumber(area.sort, { useGrouping: false }), kind: area.kind }
      : { name: "", level: formatNumber(top + 1, { useGrouping: false }), kind: "floor" },
  });

  /*------ Mutations ------*/
  const create = useMutation(
    orpc.building.createArea.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast.add({ title: m.floor_added(), type: "success" });
        onDone();
        // Bring the new floor into view with the rest, once the canvas has drawn it.
        setTimeout(() => void fitView({ padding: 0.05, duration: 300 }), 100);
      },
    }),
  );
  const update = useMutation(
    orpc.building.updateArea.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast.add({ title: m.floor_saved(), type: "success" });
        onDone();
      },
    }),
  );
  const remove = useMutation(
    orpc.building.removeArea.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast.add({ title: m.floor_removed(), type: "success" });
        onDone();
      },
    }),
  );
  const pending = create.isPending || update.isPending || remove.isPending;
  const error = create.error ?? update.error ?? remove.error;
  const failure = error ? describeApiFailure({ error, fallback: m.place_failed() }) : null;

  const submit = (values: FloorFormValues) => {
    const fields = { name: values.name, kind: values.kind, sort: parseLevel(values.level)! };
    if (area) update.mutate({ areaId: area.id, ...fields });
    else {
      const box = newFloorBox({ nodes: getNodes(), areas: snapshot.areas, kind: fields.kind, level: fields.sort });
      create.mutate({ buildingId: snapshot.building.id, ...fields, box });
    }
  };

  /*------ Errors ------*/
  // The form's own check first, then what the server said about the same field (its level is `sort`).
  const errorOf = (name: keyof FloorFormValues) =>
    form.formState.errors[name]?.message ?? failure?.fields[name === "level" ? "sort" : name];
  const fieldId = (name: string) => `${id}-${name}`;
  /** The control's id and what describes it: its hint, and its error when it has one. */
  const described = (name: keyof FloorFormValues, hint: boolean) => {
    const ids = [hint && fieldId(`${name}-hint`), errorOf(name) && fieldId(`${name}-error`)].filter(Boolean);
    return {
      id: fieldId(name),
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
    name: keyof FloorFormValues;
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

  const kindItems = AREA_KINDS.map((kind) => ({ value: kind, label: KIND_LABEL[kind]() }));
  const devices = area
    ? snapshot.devices.filter((device) => device.buildingId === snapshot.building.id && device.areaId === area.id)
        .length
    : 0;

  return (
    <form onSubmit={(event) => void form.handleSubmit(submit)(event)} noValidate>
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />

        {field({
          name: "name",
          label: m.floor_field_name(),
          control: <Input autoComplete="off" {...described("name", false)} {...form.register("name")} />,
        })}
        {field({
          name: "level",
          label: m.floor_field_level(),
          hint: m.floor_field_level_hint(),
          control: (
            <Input
              className="w-28"
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              {...described("level", true)}
              {...form.register("level")}
            />
          ),
        })}
        {field({
          name: "kind",
          label: m.floor_field_kind(),
          control: (
            <Controller
              control={form.control}
              name="kind"
              render={({ field: control }) => (
                <Select
                  items={kindItems}
                  value={control.value}
                  onValueChange={(value) => value && control.onChange(value)}
                >
                  <SelectTrigger className="w-full" {...described("kind", false)}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {kindItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          ),
        })}

        {/*===== Actions =====*/}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {(create.isPending || update.isPending) && <Spinner data-icon="inline-start" />}
            {area ? m.floor_save() : m.floor_add_submit()}
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            {m.device_add_cancel()}
          </Button>
          {area && !confirming && (
            <Button
              type="button"
              variant="ghost"
              className="ms-auto"
              disabled={pending}
              onClick={() => setConfirming(true)}
            >
              <Trash2Icon data-icon="inline-start" />
              {m.floor_remove()}
            </Button>
          )}
        </div>

        {/*===== Delete =====*/}
        {/* Asked here rather than in a dialog over the sheet: one modal at a time. */}
        {area && confirming && (
          <Alert variant="destructive">
            <Trash2Icon />
            <AlertTitle>{m.floor_remove_title({ name: area.name })}</AlertTitle>
            <AlertDescription>
              <p>{devices > 0 ? m.floor_remove_body({ count: devices }) : m.floor_remove_body_empty()}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={pending}
                  onClick={() => remove.mutate({ areaId: area.id })}
                >
                  {remove.isPending ? <Spinner data-icon="inline-start" /> : <Trash2Icon data-icon="inline-start" />}
                  {m.floor_remove_confirm()}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                  {m.device_add_cancel()}
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}
      </FieldGroup>
    </form>
  );
}
