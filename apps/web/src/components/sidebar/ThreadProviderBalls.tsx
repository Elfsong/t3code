// Fork-only: a circular icon per AI the thread has used.
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as Atom from "effect/reactivity/Atom";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";

import { cn } from "~/lib/utils";

import { connectionAtomRuntime } from "../../connection/runtime";
import { shouldShowInstanceBadge } from "../../providerInstances";
import { useEnvironmentQuery } from "../../state/query";
import { environmentThreadShells } from "../../state/threads";
import { ProviderInstanceIcon, providerLogoColor } from "../chat/ProviderInstanceIcon";
import { type ProviderShare, providerShares, threadProviderInstances } from "./providerShare";
import type { SidebarProviderEntry } from "./SidebarThreadRow";

const threadRuns = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:thread:provider-runs",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: 5 * 60_000,
  idleTtlMs: 30 * 60_000,
  // A new turn, or another AI taking over, changes the shares.
  refreshTrigger: ({ environmentId, input }) =>
    Atom.make((get) => {
      const shell = get(
        environmentThreadShells.threadShellAtom({ environmentId, threadId: input.threadId }),
      );
      return `${shell?.latestRun?.runId}:${shell?.latestRun?.startedAt}:${shell?.providerInstanceHistory.length}`;
    }),
});

/** Reads the thread's turns only when several AIs share it. */
export function useThreadProviderShares(
  thread: EnvironmentThreadShell,
): ReadonlyArray<ProviderShare> {
  const instances = threadProviderInstances(thread);
  const query = useEnvironmentQuery(
    instances.length > 1
      ? threadRuns({
          environmentId: thread.environmentId,
          input: { threadId: thread.id, fields: ["runs"] },
        })
      : null,
  );
  return providerShares(instances, query.data?.runs ?? null);
}

export function formatProviderShares(
  shares: ReadonlyArray<ProviderShare>,
  entries: ReadonlyMap<string, SidebarProviderEntry>,
): string {
  return shares
    .map(({ instanceId, share }) => {
      const name = entries.get(instanceId)?.displayName ?? instanceId;
      return share === null ? name : `${name} ${Math.round(share * 100)}%`;
    })
    .join(" · ");
}

export function ThreadProviderBalls(props: {
  thread: EnvironmentThreadShell;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
}) {
  const instances = threadProviderInstances(props.thread);
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {instances.map((instanceId) => {
        const entry = props.providerEntryByInstanceId.get(instanceId);
        return entry === undefined ? null : (
          <ProviderBall
            key={instanceId}
            entry={entry}
            showBadge={shouldShowInstanceBadge(entry, props.providerEntryByInstanceId.values())}
          />
        );
      })}
    </span>
  );
}

export function ProviderBall(props: { entry: SidebarProviderEntry; showBadge: boolean }) {
  const { entry } = props;
  const color = entry.accentColor ?? providerLogoColor(entry.driverKind);
  return (
    <span
      className={cn(
        "relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full inset-ring inset-ring-current/45 bg-linear-to-br from-white/50 to-transparent to-60% dark:from-white/20",
        color === null && "text-foreground",
      )}
      style={color ? { color } : undefined}
    >
      <ProviderInstanceIcon
        driverKind={entry.driverKind}
        displayName={entry.displayName}
        accentColor={entry.accentColor}
        showBadge={props.showBadge}
        size="compact"
        acpRegistryAgentId={entry.acpRegistryAgentId}
        acpRegistryIconUrl={entry.acpRegistryIconUrl}
        iconClassName="size-2.5"
      />
    </span>
  );
}
