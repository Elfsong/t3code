import { useAtomValue } from "@effect/atom-react";
import type { DesktopSshMachineSpecs } from "@t3tools/contracts/ipc";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import {
  compactMachineSpecs,
  gpuWorkerHostTarget,
  savedGpuWorkerSpecs,
} from "~/components/settings/ForkGpuWorkers.logic";

import { desktopSshHostInventoriesAtom } from "./desktopSshHostInventory";
import { environmentAtomList, environmentIdsKey } from "./environmentAtomList";
import type { EnvironmentPresentation } from "./environments";
import { serverEnvironment } from "./server";

const hostResourcesListAtom = environmentAtomList("fork:machine-specs", (environmentId) =>
  serverEnvironment.hostResources({ environmentId, input: {} }),
);

/**
 * T4 fork: the size of each connected machine, in a few characters. A server in a container
 * reports its host's size unless the container is on cgroup v2, so a machine reached over SSH is
 * asked over SSH, and a GPU worker keeps the size it was attached with.
 */
export function useMachineSpecs(
  environments: ReadonlyArray<EnvironmentPresentation>,
): ReadonlyMap<EnvironmentId, string> {
  const connected = environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const overSsh = connected.flatMap((environment) => {
    const target = gpuWorkerHostTarget(environment);
    return target === null ? [] : [{ environmentId: environment.environmentId, target }];
  });
  const direct = connected.filter(
    (environment) =>
      savedGpuWorkerSpecs(environment) === null &&
      !overSsh.some((host) => host.environmentId === environment.environmentId),
  );
  const inventories = useAtomValue(
    desktopSshHostInventoriesAtom(overSsh.map((host) => host.target)),
  );
  const resources = useAtomValue(
    hostResourcesListAtom(
      environmentIdsKey(direct.map((environment) => environment.environmentId)),
    ),
  );
  const specs = new Map<EnvironmentId, string>();
  const put = (environmentId: EnvironmentId, found: DesktopSshMachineSpecs | null | undefined) => {
    const text = found ? compactMachineSpecs(found) : null;
    if (text !== null) specs.set(environmentId, text);
  };
  for (const environment of connected) {
    put(environment.environmentId, savedGpuWorkerSpecs(environment));
  }
  overSsh.forEach((host, index) => {
    const result = inventories[index];
    if (result?._tag === "Success") put(host.environmentId, result.value.specs);
  });
  direct.forEach((environment, index) => {
    const result = resources[index];
    if (result?._tag !== "Success") return;
    put(environment.environmentId, {
      cpu: result.value.cpuCount || null,
      memoryGb: Math.max(1, Math.round(result.value.totalMemoryBytes / 2 ** 30)),
      gpu: null,
    });
  });
  return specs;
}
