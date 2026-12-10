// Fork-only: a ball per AI the thread has used, filled to the share of turns it ran.
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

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

// Used a little still shows as a puddle; the circle hides the lowest slice of the fill.
const waterHeight = (share: number) => (share === 0 ? 0 : Math.max(14, Math.round(share * 100)));

export function ThreadProviderBalls(props: {
  thread: EnvironmentThreadShell;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
}) {
  const shares = useThreadProviderShares(props.thread);
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {shares.map(({ instanceId, share }) => {
        const entry = props.providerEntryByInstanceId.get(instanceId);
        return entry === undefined ? null : (
          <ProviderBall
            key={instanceId}
            entry={entry}
            share={share}
            showBadge={shouldShowInstanceBadge(entry, props.providerEntryByInstanceId.values())}
          />
        );
      })}
    </span>
  );
}

export function ProviderBall(props: {
  entry: SidebarProviderEntry;
  share: number | null;
  showBadge: boolean;
}) {
  const { entry } = props;
  const color = entry.accentColor ?? providerLogoColor(entry.driverKind);
  return (
    <span
      className={cn(
        "relative isolate inline-flex size-4.5 shrink-0 items-center justify-center rounded-full",
        color === null && "text-foreground",
      )}
      style={color ? { color } : undefined}
      data-provider-share={props.share ?? undefined}
    >
      <span className="absolute inset-0 overflow-hidden rounded-full">
        <span
          className="absolute inset-x-0 bottom-0 bg-current/35 transition-[height] duration-500 motion-reduce:transition-none"
          style={{ height: `${waterHeight(props.share ?? 0)}%` }}
        />
        <span className="absolute inset-0 rounded-full inset-ring inset-ring-current/45 bg-linear-to-br from-white/50 to-transparent to-60% dark:from-white/20" />
      </span>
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
