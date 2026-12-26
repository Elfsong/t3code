import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { DesktopSshGpuWorker } from "@t3tools/contracts/ipc";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useSyncExternalStore } from "react";

import { environmentCatalog } from "~/connection/catalog";
import { connectSshEnvironment as connectSshEnvironmentAtom } from "~/connection/onboarding";
import { desktopSshHostInventoryAtom, gpuWorkerHostKey } from "~/state/desktopSshHostInventory";
import type { EnvironmentPresentation } from "~/state/environments";
import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { useEnvironmentQueryData } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { formatDesktopSshConnectionError } from "./ConnectionsSettings.logic";
import { EnvironmentRow } from "./EnvironmentRow";
import {
  gpuWorkerHostTarget,
  gpuWorkerRenames,
  gpuWorkerSpecs,
  planGpuWorkerConnection,
  unsavedGpuWorkers,
} from "./ForkGpuWorkers.logic";

const NO_WORKERS: ReadonlyArray<DesktopSshGpuWorker> = [];

// Connections in flight, across every component that connects workers. Each holds the server home
// it was given, so a worker connected at the same time gets another; a home stays held after
// success, until the saved list that now has it reaches every component.
interface InFlight {
  readonly hostKey: string;
  readonly home: string;
  readonly replaces: EnvironmentId | null;
  done: boolean;
}
const inFlight = new Map<string, InFlight>();
const inFlightListeners = new Set<() => void>();
let inFlightVersion = 0;
const subscribeInFlight = (listener: () => void) => {
  inFlightListeners.add(listener);
  return () => inFlightListeners.delete(listener);
};
const readInFlightVersion = () => inFlightVersion;
const notifyInFlight = () => {
  inFlightVersion++;
  for (const listener of inFlightListeners) listener();
};
const workerKey = (hostKey: string, worker: DesktopSshGpuWorker) =>
  `${hostKey}\n${worker.id}\n${worker.hostname}:${worker.port}`;

function useGpuWorkerConnect(
  host: EnvironmentPresentation,
  saved: ReadonlyArray<EnvironmentPresentation>,
  live: ReadonlyArray<DesktopSshGpuWorker>,
) {
  const gt = useGT();
  useSyncExternalStore(subscribeInFlight, readInFlightVersion, readInFlightVersion);
  const connectSshEnvironment = useAtomCommand(connectSshEnvironmentAtom, {
    reportFailure: false,
  });
  const removeRoute = useAtomCommand(environmentCatalog.removeRoute, { reportFailure: false });
  const hostTarget = gpuWorkerHostTarget(host);
  const hostKey = hostTarget === null ? "" : gpuWorkerHostKey(hostTarget);

  const connecting = (worker: DesktopSshGpuWorker) =>
    inFlight.get(workerKey(hostKey, worker))?.done === false;

  const connect = async (worker: DesktopSshGpuWorker) => {
    if (hostTarget === null) return;
    const key = workerKey(hostKey, worker);
    if (inFlight.get(key)?.done === false) return;
    const claims = [...inFlight.values()].filter((entry) => entry.hostKey === hostKey);
    const plan = planGpuWorkerConnection({
      host: hostTarget,
      hostLabel: host.label,
      worker,
      saved,
      live,
      claimed: {
        homes: new Set(claims.map((entry) => entry.home)),
        environmentIds: new Set(claims.flatMap((entry) => entry.replaces ?? [])),
      },
    });
    const claim: InFlight = {
      hostKey,
      home: plan.target.hop?.serverHome ?? "",
      replaces: plan.replaces?.environmentId ?? null,
      done: false,
    };
    inFlight.set(key, claim);
    notifyInFlight();
    const result = await connectSshEnvironment({
      target: plan.target,
      ...(plan.replaces === null ? {} : { expectedEnvironmentId: plan.replaces.environmentId }),
    });
    if (result._tag === "Failure") {
      inFlight.delete(key);
      notifyInFlight();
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
    claim.done = true;
    notifyInFlight();
    toastManager.add({
      type: "success",
      title: gt`GPU worker connected`,
      description: gt`Worker ${{ id: worker.id }} is ready through ${{ host: host.label }}.`,
    });
  };

  return { hostTarget, connect, connecting };
}

function useLiveGpuWorkers(host: EnvironmentPresentation) {
  const hostTarget = gpuWorkerHostTarget(host);
  // Listing runs a command on the host, so it waits for a host that is known to answer.
  const listable =
    window.desktopBridge !== undefined &&
    hostTarget !== null &&
    host.entry.enabled &&
    host.connection.phase === "connected";
  return (
    useEnvironmentQueryData(listable ? desktopSshHostInventoryAtom(hostTarget) : null)
      ?.gpuWorkers ?? NO_WORKERS
  );
}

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
  const live = useLiveGpuWorkers(host);
  const { hostTarget, connect, connecting } = useGpuWorkerConnect(host, saved, live);
  const unsaved = unsavedGpuWorkers(live, saved);

  if (hostTarget === null || (saved.length === 0 && unsaved.length === 0)) return null;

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
          <Button size="sm" disabled={connecting(worker)} onClick={() => void connect(worker)}>
            {connecting(worker)
              ? gt`Connecting…`
              : gt({ context: "verb, connects to a machine" })`Connect`}
          </Button>
        </EnvironmentRow>
      ))}
    </div>
  );
}

// Workers connected on their own once, by `workerKey`. One removed afterwards stays removed.
const AUTO_CONNECTED_KEY = "t4:gpu-workers:auto-connected";
const autoConnected = new Set<string>(
  (() => {
    try {
      const stored = JSON.parse(localStorage.getItem(AUTO_CONNECTED_KEY) ?? "[]");
      return Array.isArray(stored) ? stored.filter((key) => typeof key === "string") : [];
    } catch {
      return [];
    }
  })(),
);

/** T4 fork: connects each GPU worker newly attached to an SSH host, once. */
export function ForkGpuWorkerAutoConnect({
  host,
  saved,
}: {
  readonly host: EnvironmentPresentation;
  readonly saved: ReadonlyArray<EnvironmentPresentation>;
}) {
  const live = useLiveGpuWorkers(host);
  const { hostTarget, connect } = useGpuWorkerConnect(host, saved, live);
  const fresh =
    hostTarget === null
      ? []
      : unsavedGpuWorkers(live, saved).filter(
          (worker) => !autoConnected.has(workerKey(gpuWorkerHostKey(hostTarget), worker)),
        );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- connecting starts the worker's server over SSH
  useEffect(() => {
    if (hostTarget === null || fresh.length === 0) return;
    for (const worker of fresh) autoConnected.add(workerKey(gpuWorkerHostKey(hostTarget), worker));
    try {
      localStorage.setItem(AUTO_CONNECTED_KEY, JSON.stringify([...autoConnected]));
    } catch {
      // Without storage a worker is connected again after a restart, which is still right.
    }
    for (const worker of fresh) void connect(worker);
  });
  return null;
}

// One ask per name: a refused rename says so once instead of on every render.
const askedNames = new Set<string>();

function FollowWorkerName({
  environmentId,
  name,
}: {
  readonly environmentId: EnvironmentPresentation["environmentId"];
  readonly name: string;
}) {
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the name lives on the worker's server; writing it there is the sync
  useEffect(() => {
    const key = `${environmentId}\n${name}`;
    if (!canWrite || askedNames.has(key)) return;
    askedNames.add(key);
    updateSettings({ environmentName: name });
  });
  return null;
}

/**
 * T4 fork: a saved worker T4 named is called after the worker it reaches now. The name is the
 * server's, so it is set there and every client sees it.
 */
export function ForkGpuWorkerNames({
  host,
  saved,
}: {
  readonly host: EnvironmentPresentation;
  readonly saved: ReadonlyArray<EnvironmentPresentation>;
}) {
  const live = useLiveGpuWorkers(host);
  const renames = gpuWorkerRenames({
    hostLabel: host.label,
    live,
    saved: saved.filter(
      (worker) =>
        worker.connection.phase === "connected" &&
        worker.serverConfig?.environment.capabilities.environmentName === true,
    ),
  });
  return renames.map((rename) => <FollowWorkerName key={rename.environmentId} {...rename} />);
}
