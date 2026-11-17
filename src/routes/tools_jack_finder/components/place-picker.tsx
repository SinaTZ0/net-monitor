import { Building2Icon, PlayIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { Kicker } from "#/components/shared/page-header/page-header";
import type { JackPlaces } from "#/orpc/jack/contract";
import { m } from "#/paraglide/messages";

/*===== Place Picker =====*/
// The first screen: which switches to watch. Large tiles in one or two columns, since it is used on a phone in a
// corridor. A tile is a toggle button (`aria-pressed`), lit mint when chosen, like the app's other toggles.

type Props = {
  places: JackPlaces;
  buildingId: number | undefined;
  /** Undefined: the whole building. */
  areaId: number | undefined;
  onPick: (place: { buildingId: number; areaId?: number }) => void;
  onStart: () => void;
  starting: boolean;
};

export function PlacePicker({ places, buildingId, areaId, onPick, onStart, starting }: Props) {
  const building = places.buildings.find((entry) => entry.id === buildingId);

  return (
    <div className="flex flex-col gap-6">
      {/*===== Building =====*/}
      {places.buildings.length > 1 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2">
            <Kicker>{m.jack_building()}</Kicker>
          </legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {places.buildings.map((entry) => (
              <Button
                key={entry.id}
                variant="outline"
                size="tile"
                aria-pressed={entry.id === buildingId}
                onClick={() => onPick({ buildingId: entry.id })}
              >
                <span className="flex items-center gap-2">
                  <Building2Icon className="size-4" />
                  {entry.name}
                </span>
                <SwitchCount count={entry.switches} />
              </Button>
            ))}
          </div>
        </fieldset>
      )}

      {/*===== Floor =====*/}
      {building && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2">
            <Kicker>{m.jack_floor()}</Kicker>
          </legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {building.areas.map((entry) => (
              <Button
                key={entry.id}
                variant="outline"
                size="tile"
                aria-pressed={entry.id === areaId}
                disabled={entry.switches === 0}
                onClick={() => onPick({ buildingId: building.id, areaId: entry.id })}
              >
                <span>{entry.name}</span>
                <SwitchCount count={entry.switches} />
              </Button>
            ))}
            {/* A jack can be patched to a closet on another floor: the whole building is one more choice. */}
            <Button
              variant="outline"
              size="tile"
              aria-pressed={areaId === undefined}
              disabled={building.switches === 0}
              className="col-span-2 sm:col-span-1"
              onClick={() => onPick({ buildingId: building.id })}
            >
              <span>{m.jack_whole_building()}</span>
              <SwitchCount count={building.switches} />
            </Button>
          </div>
        </fieldset>
      )}

      {/*===== Start =====*/}
      <Button
        variant="highlight"
        size="lg"
        className="w-full sm:w-fit sm:min-w-48"
        disabled={!building || starting || selectedCount(building, areaId) === 0}
        onClick={onStart}
      >
        <PlayIcon data-icon="inline-start" />
        {m.jack_start()}
      </Button>
    </div>
  );
}

/*===== Parts =====*/

function SwitchCount({ count }: { count: number }) {
  return (
    <span className="text-caption text-muted-foreground">
      {count === 0 ? m.jack_no_switches() : m.jack_switch_count({ count })}
    </span>
  );
}

function selectedCount(building: JackPlaces["buildings"][number], areaId: number | undefined) {
  if (areaId === undefined) return building.switches;
  return building.areas.find((entry) => entry.id === areaId)?.switches ?? 0;
}
