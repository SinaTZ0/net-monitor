import {
  ArrowLeftRightIcon,
  BatteryChargingIcon,
  BoxIcon,
  CctvIcon,
  ClockIcon,
  DoorClosedIcon,
  HardDriveIcon,
  MonitorIcon,
  NetworkIcon,
  PhoneIcon,
  PrinterIcon,
  RouterIcon,
  ServerIcon,
  ShieldIcon,
  WifiIcon,
} from "lucide-react";
import type { LucideIcon, LucideProps } from "lucide-react";

import { Field, FieldLabel } from "#/components/primitive/field/field";
import { RadioGroup, RadioGroupItem } from "#/components/primitive/radio-group/radio-group";
import { DEVICE_ICON_LABEL } from "#/lib/device-labels";
import { DEVICE_ICONS } from "#/lib/network-constants";
import type { DeviceIcon, DeviceKind } from "#/lib/network-constants";

/*===== Device Icons =====*/
// What a device is drawn with: its kind's icon, or for an other device the icon an admin picked (a printer, a camera,
// a hub, an access point). One place, so the map, the lists and the tree draw the same device the same way.

/** Each kind's icon, on its box and in the lists. An other device's own icon replaces `other`'s (`deviceIcon`). */
export const DEVICE_KIND_ICON: Record<DeviceKind, LucideIcon> = {
  switch: ArrowLeftRightIcon,
  core: ServerIcon,
  other: BoxIcon,
};

export const DEVICE_ICON: Record<DeviceIcon, LucideIcon> = {
  box: BoxIcon,
  printer: PrinterIcon,
  cctv: CctvIcon,
  "hard-drive": HardDriveIcon,
  server: ServerIcon,
  monitor: MonitorIcon,
  phone: PhoneIcon,
  "battery-charging": BatteryChargingIcon,
  shield: ShieldIcon,
  router: RouterIcon,
  network: NetworkIcon,
  wifi: WifiIcon,
  "door-closed": DoorClosedIcon,
  clock: ClockIcon,
};

/** The icon a device is drawn with: its kind's, or an other device's own. */
export function DeviceGlyph({
  device,
  ...props
}: { device: { kind: DeviceKind; icon?: DeviceIcon | null } } & LucideProps) {
  const Icon = device.kind === "other" && device.icon ? DEVICE_ICON[device.icon] : DEVICE_KIND_ICON[device.kind];
  return <Icon {...props} />;
}

/*===== Icon Picker =====*/

/** Every icon as a choice, its name under it; null means the default box. */
export function DeviceIconPicker({
  id,
  value,
  onChange,
  disabled,
  "aria-labelledby": labelledBy,
}: {
  id: string;
  value: DeviceIcon | null;
  onChange: (icon: DeviceIcon) => void;
  disabled?: boolean;
  "aria-labelledby": string;
}) {
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      value={value ?? "box"}
      onValueChange={(next) => onChange(next as DeviceIcon)}
      disabled={disabled}
      layout="tiles"
    >
      {DEVICE_ICONS.map((icon) => {
        const Icon = DEVICE_ICON[icon];
        return (
          <FieldLabel key={icon} htmlFor={`${id}-${icon}`}>
            <Field className="items-center text-center">
              <RadioGroupItem value={icon} id={`${id}-${icon}`} className="sr-only" />
              <Icon aria-hidden className="size-5 text-brand-text" />
              <span className="text-caption">{DEVICE_ICON_LABEL[icon]()}</span>
            </Field>
          </FieldLabel>
        );
      })}
    </RadioGroup>
  );
}
