import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleAlertIcon, PlayIcon, RefreshCwIcon, TriangleAlertIcon, WrenchIcon, XIcon } from "lucide-react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { SwitchSetup } from "#/components/shared/switch-setup/switch-setup";
import { useCheckAgain } from "#/hooks/use-check-again";
import { SETUP_SECTION_LABEL } from "#/lib/device-labels";
import { formatList } from "#/lib/locale";
import type { SetupStage } from "#/lib/network-constants";
import type { DeviceDetail } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { setupSettingsQuery } from "#/routes/devices_deviceId/queries";

/*===== Setup Status =====*/
// A switch's place in the monitor's template, for admins: unfinished (Continue in the add flow), lacking sections that
// Check again found (Fix), or being fixed here. Fix is the one place the template is applied again after adding: it
// runs only the add flow's set-up stage (read, plan, apply, a separate save), and its plan holds only the lines the
// switch lacks. Nothing shows for a complete switch.

const STAGE_LABEL: Record<SetupStage, () => string> = {
  kind: m.add_stage_kind,
  setup: m.add_stage_setup,
  check: m.add_stage_check,
};

export function SetupStatus({
  device,
  fixing,
  onFix,
  onClose,
}: {
  device: DeviceDetail["device"];
  /** Fix is open. It stays open once the apply clears `missing`, so its save step and outcome stay on screen. */
  fixing: boolean;
  onFix: () => void;
  onClose: () => void;
}) {
  const { data: settings } = useSuspenseQuery(setupSettingsQuery());
  const check = useCheckAgain(device.name);

  /*------ Not Finished ------*/
  if (device.setupStage !== null) {
    return (
      <Alert variant="info">
        <CircleAlertIcon />
        <AlertTitle>{m.devices_unfinished()}</AlertTitle>
        <AlertDescription>{m.devices_unfinished_stage({ stage: STAGE_LABEL[device.setupStage]() })}</AlertDescription>
        <AlertAction>
          <Link to="/devices/add" search={{ device: device.id }} className={buttonVariants({ size: "sm" })}>
            <PlayIcon data-icon="inline-start" />
            {m.devices_continue()}
          </Link>
        </AlertAction>
      </Alert>
    );
  }

  /*------ Fixing ------*/
  if (fixing) {
    return (
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-h3">{m.device_fix_title()}</h2>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <XIcon data-icon="inline-start" />
            {m.common_close()}
          </Button>
        </div>
        <SwitchSetup device={device} settings={settings} />
      </section>
    );
  }

  /*------ Missing ------*/
  if (device.missing.length === 0) return null;
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{m.device_missing_title()}</AlertTitle>
      <AlertDescription>
        {m.setup_incomplete_missing()} {formatList(device.missing.map((section) => SETUP_SECTION_LABEL[section]()))}.{" "}
        {m.device_missing_body()}
      </AlertDescription>
      {/* Two buttons: a row under the text, where the corner's AlertAction has room for one. */}
      <div className="col-start-2 mt-3 flex flex-wrap gap-2">
        {/* Setup tells the switch the monitor's address: nothing to fix without one. */}
        {settings.monitor && (
          <Button size="sm" onClick={onFix}>
            <WrenchIcon data-icon="inline-start" />
            {m.device_fix()}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={check.isPending}
          onClick={() => check.mutate({ deviceId: device.id })}
        >
          {check.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
          {m.setup_check_again()}
        </Button>
      </div>
    </Alert>
  );
}
