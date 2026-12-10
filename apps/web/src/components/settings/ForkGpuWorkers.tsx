import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { DesktopSshGpuWorker } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { type ReactNode, useState } from "react";

import { environmentCatalog } from "~/connection/catalog";
import { connectSshEnvironment as connectSshEnvironmentAtom } from "~/connection/onboarding";
import { desktopSshHostInventoryAtom } from "~/state/desktopSshHostInventory";
import type { EnvironmentPresentation } from "~/state/environments";
import { useEnvironmentQueryData } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { formatDesktopSshConnectionError } from "./ConnectionsSettings.logic";
import { EnvironmentRow } from "./EnvironmentRow";
import {
  gpuWorkerHostTarget,
  gpuWorkerSpecs,
  planGpuWorkerConnection,
  unsavedGpuWorkers,
} from "./ForkGpuWorkers.logic";

const NO_WORKERS: ReadonlyArray<DesktopSshGpuWorker> = [];

/**
 * T4 fork: the GPU workers of an SSH host, under its row. Saved ones are environments of their
 * own; one that is attached and not saved yet connects with a click.
 */
export function ForkGpuWorkerRows({
  host,
  saved,
  renderSaved,
}: {
  readonly host: EnvironmentPresentation;
  readonly saved: ReadonlyArray<EnvironmentPresentation>;
  readonly renderSaved: (worker: EnvironmentPresentation) => ReactNode;
}) {
  const gt = useGT();
  const hostTarget = gpuWorkerHostTarget(host);
  // Listing runs a command on the host, so it waits for a host that is known to answer.
  const listable =
    window.desktopBridge !== undefined &&
    hostTarget !== null &&
    host.entry.enabled &&
    host.connection.phase === "connected";
  const live =
    useEnvironmentQueryData(listable ? desktopSshHostInventoryAtom(hostTarget) : null)
      ?.gpuWorkers ?? NO_WORKERS;
  const connectSshEnvironment = useAtomCommand(connectSshEnvironmentAtom, {
    reportFailure: false,
  });
  const removeRoute = useAtomCommand(environmentCatalog.removeRoute, { reportFailure: false });
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const unsaved = unsavedGpuWorkers(live, saved);

  if (hostTarget === null || (saved.length === 0 && unsaved.length === 0)) return null;

  const connect = async (worker: DesktopSshGpuWorker) => {
    const plan = planGpuWorkerConnection({
      host: hostTarget,
      hostLabel: host.label,
      worker,
      saved,
      live,
    });
    setConnectingId(worker.id);
    const result = await connectSshEnvironment({
      target: plan.target,
      ...(plan.replaces === null ? {} : { expectedEnvironmentId: plan.replaces.environmentId }),
    });
    setConnectingId(null);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not connect GPU worker ${{ id: worker.id }}`,
          description: formatDesktopSshConnectionError(squashAtomCommandFailure(result)),
        }),
      );
      return;
    }
    if (plan.replaces !== null) {
      for (const routeId of plan.replaces.routeIds) {
        await removeRoute({ environmentId: plan.replaces.environmentId, routeId });
      }
    }
    toastManager.add({
      type: "success",
      title: gt`GPU worker connected`,
      description: gt`Worker ${{ id: worker.id }} is ready through ${{ host: host.label }}.`,
    });
  };

  return (
    <div className="border-t border-border/50 pl-7 *:not-first:border-t *:not-first:border-border/50">
      {saved.map(renderSaved)}
      {unsaved.map((worker) => (
        <EnvironmentRow
          key={worker.id}
          kind="server"
          label={gt`GPU worker ${{ id: worker.id }}`}
          subtitle={gpuWorkerSpecs(worker) || gt`Attached to ${{ host: host.label }}`}
        >
          <Button size="sm" disabled={connectingId !== null} onClick={() => void connect(worker)}>
            {connectingId === worker.id
              ? gt`Connecting…`
              : gt({ context: "verb, connects to a machine" })`Connect`}
          </Button>
        </EnvironmentRow>
      ))}
    </div>
  );
}
