import { Button } from "#/components/primitive/button/button";
import { Kicker } from "#/components/shared/page-header/page-header";
import { m } from "#/paraglide/messages";

/*===== Building Filter =====*/
// "All buildings" and one button per building, the pressed one showing the filter in force: for the tool pages that
// list switches (the unused and error ports). The page keeps the choice in its address; this only shows and changes it.

export type BuildingOption = { id: number; name: string };

/** The buildings these switches stand in, in the order they come (the lists come by building order). */
export function buildingsOf(switches: { buildingId: number | null; buildingName: string | null }[]): BuildingOption[] {
  const seen = new Map<number, string>();
  for (const entry of switches) {
    if (entry.buildingId !== null && entry.buildingName !== null) seen.set(entry.buildingId, entry.buildingName);
  }
  return [...seen].map(([id, name]) => ({ id, name }));
}

/** Hidden with fewer than two buildings: there is nothing to choose between. */
export function BuildingFilter({
  buildings,
  value,
  onChange,
}: {
  buildings: BuildingOption[];
  /** The chosen building; undefined for all of them. */
  value: number | undefined;
  onChange: (buildingId: number | undefined) => void;
}) {
  if (buildings.length < 2) return null;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2">
        <Kicker>{m.ports_building()}</Kicker>
      </legend>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" aria-pressed={value === undefined} onClick={() => onChange(undefined)}>
          {m.ports_all_buildings()}
        </Button>
        {buildings.map((entry) => (
          <Button key={entry.id} variant="outline" aria-pressed={entry.id === value} onClick={() => onChange(entry.id)}>
            {entry.name}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}
