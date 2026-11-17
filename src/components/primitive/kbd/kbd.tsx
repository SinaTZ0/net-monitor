import type { ComponentProps } from "react";

import { cn } from "#/lib/utils";
import { kbdClasses, kbdGroupClasses } from "./kbd.styles";

/*===== Kbd =====*/

/** A key on the keyboard, or a mouse button, named in a hint («Shift»). */
function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return <kbd data-slot="kbd" className={cn(kbdClasses, className)} {...props} />;
}

/** Keys pressed together: put the `+` between them as text. */
function KbdGroup({ className, ...props }: ComponentProps<"kbd">) {
  return <kbd data-slot="kbd-group" className={cn(kbdGroupClasses, className)} {...props} />;
}

export { Kbd, KbdGroup };
