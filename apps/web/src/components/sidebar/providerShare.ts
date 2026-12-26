// Fork-only: how much of a thread each AI did, for the sidebar's water balls.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2Run } from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";

export interface ProviderShare {
  readonly instanceId: ProviderInstanceId;
  /** 0 to 1, or null until the thread's turns are known. */
  readonly share: number | null;
}

/** Every AI the thread has used, oldest first, the current one last. */
export function threadProviderInstances(
  thread: Pick<EnvironmentThreadShell, "providerInstanceHistory" | "modelSelection" | "runtime">,
): ReadonlyArray<ProviderInstanceId> {
  const current = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  return [...new Set(thread.providerInstanceHistory.filter((id) => id !== current)), current];
}

/** Shares by turns run. Providers count tokens too differently to compare, and some not at all. */
export function providerShares(
  instances: ReadonlyArray<ProviderInstanceId>,
  runs: ReadonlyArray<Pick<OrchestrationV2Run, "providerInstanceId" | "startedAt">> | null,
): ReadonlyArray<ProviderShare> {
  if (instances.length === 1) return [{ instanceId: instances[0]!, share: 1 }];
  const counts = new Map(instances.map((instanceId) => [instanceId, 0]));
  let total = 0;
  for (const run of runs ?? []) {
    const count = counts.get(run.providerInstanceId);
    if (run.startedAt === null || count === undefined) continue;
    counts.set(run.providerInstanceId, count + 1);
    total += 1;
  }
  return instances.map((instanceId) => ({
    instanceId,
    share: total === 0 ? null : counts.get(instanceId)! / total,
  }));
}
