import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import type { VariantProps } from "class-variance-authority";

import { cn } from "#/lib/utils";

import { switchRootVariants, switchThumbClasses } from "./switch.styles";

/*===== Switch =====*/

export type SwitchProps = SwitchPrimitive.Root.Props & VariantProps<typeof switchRootVariants>;

function Switch({ className, size = "default", ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(switchRootVariants({ size }), className)}
      {...props}
    >
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className={switchThumbClasses} />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
