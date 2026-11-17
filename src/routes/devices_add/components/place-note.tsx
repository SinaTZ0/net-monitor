import { Building2Icon } from "lucide-react";

import { m } from "#/paraglide/messages";

/*===== Place Note =====*/
// Where the new device goes, shown, never asked: the building of the map it was added from, or none yet.

export type AddPlace = { buildingId: number | null; buildingName: string | null };

export function PlaceNote({ place }: { place: AddPlace }) {
  return (
    <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-body-sm text-muted-foreground">
      <Building2Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-text" />
      <span>
        {place.buildingId === null ? m.add_place_none() : m.add_place_building({ building: place.buildingName ?? "…" })}
      </span>
    </p>
  );
}
