import { AuthRelayWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { useCloudLinkController } from "~/cloud/useCloudLinkController";
import { useEnvironmentScope } from "~/state/session";
import { useT3ConnectAuthPrompt } from "../clerk/useT3ConnectAuthPrompt";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";

/**
 * T4 fork: turns T3 Connect on or off for the machine picked on the map, so an account's few
 * tunnels can be moved between machines without opening each one's settings.
 */
export function ForkMapConnectSwitch({ environmentId }: { readonly environmentId: EnvironmentId }) {
  return hasCloudPublicConfig() ? <ConnectSwitch environmentId={environmentId} /> : null;
}

function ConnectSwitch({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const controller = useCloudLinkController(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthRelayWriteScope);
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  const [busy, setBusy] = useState(false);
  const on = controller.managedTunnelActive;
  const reachability = on ? controller.linkState.data?.reachability : undefined;
  // Turning it on makes a new link, which needs more than turning it off does.
  const cannotTurnOn =
    !on && controller.needsRelayConfiguration({ managedTunnel: true, publish: true });
  const status = !canWrite
    ? gt`This connection may not change T3 Connect here.`
    : controller.isSignedIn === false
      ? gt`Sign in to turn T3 Connect on or off from here.`
      : controller.tunnelLimit !== null
        ? gt`Your account allows ${{ count: controller.tunnelLimit }} tunnels and all are in use. Turn one off on another machine first.`
        : (controller.operationError ??
          controller.linkState.error ??
          (cannotTurnOn
            ? gt`This connection may not turn T3 Connect on. Remove this environment and add it again, or run \`t3 connect link\` on the machine.`
            : on
              ? reachability?.status === "unreachable"
                ? gt`On, but other devices cannot reach this machine yet.`
                : gt`On: your other devices can reach this machine and get its notifications.`
              : gt`Off: this machine uses none of your account's tunnels.`));
  const change = async (enabled: boolean) => {
    setBusy(true);
    // Notifications follow the tunnel: a machine a phone can open is one it should hear from.
    await controller.reconcileCloudState({ managedTunnel: enabled, publish: enabled });
    setBusy(false);
  };
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-medium text-foreground">T3 Connect</p>
        <p className="max-w-2xl text-muted-foreground">{status}</p>
      </div>
      {controller.isSignedIn === false ? (
        <Button size="sm" variant="outline" onClick={openAuthPrompt}>
          <T>Sign in</T>
        </Button>
      ) : (
        <Switch
          aria-label={gt`Enable T3 Connect`}
          checked={on}
          disabled={
            !canWrite ||
            !controller.isSignedIn ||
            controller.linkState.data === null ||
            controller.linkState.isPending ||
            busy ||
            cannotTurnOn
          }
          onCheckedChange={(enabled) => void change(enabled)}
        />
      )}
    </div>
  );
}
