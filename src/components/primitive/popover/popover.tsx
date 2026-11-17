import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { cn } from "#/lib/utils";
import { popoverContentClasses, popoverPositionerClasses, popoverTitleClasses } from "./popover.styles";

/*===== Popover =====*/

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

/*===== Popup =====*/

export type PopoverContentProps = PopoverPrimitive.Popup.Props &
  Pick<PopoverPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">;

/** Renders the portal, positioner and popup together. */
function PopoverContent({
  className,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  ...props
}: PopoverContentProps) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className={popoverPositionerClasses}
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(popoverContentClasses, className)}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return <PopoverPrimitive.Title data-slot="popover-title" className={cn(popoverTitleClasses, className)} {...props} />;
}

export { Popover, PopoverTrigger, PopoverContent, PopoverTitle };
