import { useAtomSet } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthProvidersManageScope, PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useRef, useState } from "react";
import { useMessages, T, useGT } from "gt-react";

import { useEnvironmentProviders, useEnvironments } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentsWithScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  canOneClickUpdateProviderCandidate,
  collectProviderUpdateCandidates,
  getProviderUpdateRunToastView,
  type ProviderUpdateRun,
} from "./ProviderUpdateLaunchNotification.logic";
import { UpdateEverythingDialog } from "./sidebar/UpdateEverythingDialog";
import { Button } from "./ui/button";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export const providerUpdateCheckFailedAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("provider-update-check-failed"),
);

// `refreshModels` always drops the server's hour-long latest-version cache. `modelCatalogOnly`
// drops it only when the model manifest changed.
export function useCheckProviderUpdates() {
  const m = useMessages();
  const gt = useGT();
  const { environments } = useEnvironments();
  const manageableIds = useEnvironmentsWithScope(environments, AuthProvidersManageScope);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const inFlight = useRef<Promise<void> | null>(null);
  const setCheckFailed = useAtomSet(providerUpdateCheckFailedAtom);

  const check = async (quiet: boolean) => {
    const failures = await Promise.all(
      environments
        .filter(
          (environment) =>
            environment.connection.phase === "connected" &&
            manageableIds.has(environment.environmentId),
        )
        .map(async ({ environmentId, label }) => {
          const result = await refreshProviders({ environmentId, input: { refreshModels: true } });
          if (result._tag !== "Failure") return [];
          if (isAtomCommandInterrupted(result)) return null;
          const error = squashAtomCommandFailure(result);
          return [`${label}: ${thrownErrorMessage(error, m) ?? gt`Refresh failed.`}`];
        }),
    );
    const lines = failures.flatMap((failure) => failure ?? []);
    if (lines.length > 0 || (failures.length > 0 && !failures.includes(null))) {
      setCheckFailed(lines.length > 0);
    }
    if (quiet || lines.length === 0) return;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt`Could not check provider updates`,
        description: <span className="whitespace-pre-line">{lines.join("\n")}</span>,
      }),
    );
  };

  // A repeat click must not start a second model rediscovery while one is running.
  return ({ quiet = false }: { readonly quiet?: boolean } = {}) => {
    if (inFlight.current) return inFlight.current;
    const running = check(quiet).finally(() => {
      inFlight.current = null;
    });
    inFlight.current = running;
    return running;
  };
}

export function useProviderUpdates() {
  const m = useMessages();
  const { environments } = useEnvironments();
  const manageableIds = useEnvironmentsWithScope(environments, AuthProvidersManageScope);
  const providersByEnvironment = useEnvironmentProviders();
  const updateProvider = useAtomCommand(serverEnvironment.updateProvider, {
    reportFailure: false,
  });
  const machines = environments.flatMap((environment) => {
    const providers = providersByEnvironment.get(environment.environmentId) ?? [];
    if (
      environment.connection.phase !== "connected" ||
      !manageableIds.has(environment.environmentId)
    ) {
      return [];
    }
    const candidates = collectProviderUpdateCandidates(providers)
      .filter((candidate) => canOneClickUpdateProviderCandidate(candidate, providers))
      .map((candidate) => ({
        ...candidate,
        key: JSON.stringify([environment.environmentId, candidate.driver, candidate.instanceId]),
        label: PROVIDER_DISPLAY_NAMES[candidate.driver] ?? candidate.driver,
      }));
    return candidates.length > 0
      ? [{ environmentId: environment.environmentId, label: environment.label, candidates }]
      : [];
  });

  const selectMachines = (selection?: ReadonlySet<string>) =>
    selection === undefined
      ? machines
      : machines.flatMap((machine) => {
          const candidates = machine.candidates.filter((candidate) => selection.has(candidate.key));
          return candidates.length ? [{ ...machine, candidates }] : [];
        });

  const updateAll = async ({
    quiet = false,
    selection,
    onMachineFinished,
  }: {
    readonly quiet?: boolean;
    readonly selection?: ReadonlySet<string>;
    readonly onMachineFinished?: (
      environmentId: ProviderUpdateRun["environmentId"],
      runs: readonly ProviderUpdateRun[],
    ) => void;
  } = {}) => {
    const batches = await Promise.all(
      selectMachines(selection).map(async ({ environmentId, label, candidates }) => {
        const runs = await Promise.all(
          candidates.map(async (candidate): Promise<ProviderUpdateRun> => ({
            environmentId,
            machineLabel: label,
            driver: candidate.driver,
            instanceId: candidate.instanceId,
            result: await updateProvider({
              environmentId,
              input: { provider: candidate.driver, instanceId: candidate.instanceId },
            }),
          })),
        );
        onMachineFinished?.(environmentId, runs);
        return runs;
      }),
    );
    const runs = batches.flat();
    const view = quiet ? null : getProviderUpdateRunToastView(runs, m);
    if (view) {
      toastManager.add(
        stackedThreadToast({
          ...view,
          description: <span className="whitespace-pre-line">{view.description}</span>,
        }),
      );
    }
    return runs;
  };

  return { machines, selectMachines, updateAll };
}

export function ProviderUpdatesAction() {
  const { machines, updateAll } = useProviderUpdates();
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [open, setOpen] = useState(false);
  if (machines.length === 0 && !isPending && !open) {
    return null;
  }

  const handleUpdate = async (selection: ReadonlySet<string>) => {
    setOpen(false);
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    await settlePromise(() => updateAll({ selection }));
    pending.current = false;
    setIsPending(false);
  };

  return (
    <>
      <UpdateEverythingDialog
        open={open}
        onOpenChange={setOpen}
        selectable
        version={null}
        providerCount={machines.reduce((total, machine) => total + machine.candidates.length, 0)}
        rows={machines.map((machine) => ({
          environmentId: machine.environmentId,
          label: machine.label,
          app: null,
          skipped: null,
          providers: machine.candidates,
        }))}
        restarts={[]}
        onConfirm={(selection) => void handleUpdate(selection)}
      />
      <SharedTooltipTrigger
        render={
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={isPending}
            onClick={() => setOpen(true)}
          >
            {isPending ? <T>Updating…</T> : <T>Updates</T>}
          </Button>
        }
        label={machines.map((machine) => (
          <div key={machine.environmentId}>
            {machine.label}:{" "}
            {machine.candidates
              .map((candidate) => PROVIDER_DISPLAY_NAMES[candidate.driver] ?? candidate.driver)
              .join(", ")}
          </div>
        ))}
      />
    </>
  );
}
