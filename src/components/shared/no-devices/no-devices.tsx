import { Link } from "@tanstack/react-router";
import { ListPlusIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";

import { buttonVariants } from "#/components/primitive/button/button.styles";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#/components/primitive/empty/empty";
import { m } from "#/paraglide/messages";

/*===== No Devices =====*/
// A page on a fresh install, before any switch is added: in place of its readouts, filters and empty table, what will
// show here and the one way to get there. An admin gets the add flow (a range of addresses first: it's how a building's
// switches go in); a viewer is told who fills it in.

type Props = {
  /** The page's own icon, as in the sidebar. */
  icon: ReactNode;
  title: string;
  /** What the page shows once there are devices. */
  details: string;
  isAdmin: boolean;
};

export function NoDevices({ icon, title, details, isAdmin }: Props) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{details}</EmptyDescription>
        {!isAdmin && <EmptyDescription>{m.empty_added_by_admin()}</EmptyDescription>}
      </EmptyHeader>
      {isAdmin && (
        <EmptyContent>
          <Link
            to="/devices/add"
            search={{ type: "switch", range: true }}
            className={buttonVariants({ variant: "highlight" })}
          >
            <ListPlusIcon data-icon="inline-start" />
            {m.device_range_open()}
          </Link>
          <Link to="/devices/add" className={buttonVariants({ variant: "outline" })}>
            <PlusIcon data-icon="inline-start" />
            {m.map_devices_add()}
          </Link>
        </EmptyContent>
      )}
    </Empty>
  );
}
