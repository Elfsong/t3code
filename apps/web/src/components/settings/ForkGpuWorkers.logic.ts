import { connectionRouteId, connectionRoutes } from "@t3tools/client-runtime/connection";
import type {
  DesktopSshEnvironmentTarget,
  DesktopSshGpuWorker,
  DesktopSshHop,
  DesktopSshMachineSpecs,
  EnvironmentId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";

import type { EnvironmentPresentation } from "~/state/environments";
import { gpuWorkerHostKey } from "~/state/desktopSshHostInventory";

type WorkerEnvironment = Pick<EnvironmentPresentation, "environmentId" | "entry">;

interface WorkerRoute {
  readonly routeId: string;
  readonly target: DesktopSshEnvironmentTarget;
  readonly hop: DesktopSshHop;
}

function sshRoutes(environment: WorkerEnvironment) {
  return connectionRoutes(environment.entry).flatMap((route) => {
    const profile = Option.getOrNull(route.profile);
    return profile?._tag === "SshConnectionProfile"
      ? [{ routeId: connectionRouteId(route.target), target: profile.target }]
      : [];
  });
}

function workerRoutes(environment: WorkerEnvironment): ReadonlyArray<WorkerRoute> {
  return sshRoutes(environment).flatMap(({ routeId, target }) =>
    target.hop === undefined ? [] : [{ routeId, target, hop: target.hop }],
  );
}

/** The SSH host an environment runs on; null for a GPU worker and for anything not reached over SSH. */
export function gpuWorkerHostTarget(
  environment: WorkerEnvironment,
): DesktopSshEnvironmentTarget | null {
  return sshRoutes(environment).find(({ target }) => target.hop === undefined)?.target ?? null;
}

/** Saved GPU workers leave the list and go under the saved SSH host they are reached through. */
export function nestGpuWorkers<E extends WorkerEnvironment>(
  environments: ReadonlyArray<E>,
): {
  readonly topLevel: ReadonlyArray<E>;
  readonly workersByHost: ReadonlyMap<EnvironmentId, ReadonlyArray<E>>;
} {
  const hostIds = new Map<string, EnvironmentId>();
  for (const environment of environments) {
    const host = gpuWorkerHostTarget(environment);
    if (host !== null) hostIds.set(gpuWorkerHostKey(host), environment.environmentId);
  }
  const topLevel: Array<E> = [];
  const workersByHost = new Map<EnvironmentId, Array<E>>();
  for (const environment of environments) {
    const hostId =
      gpuWorkerHostTarget(environment) === null
        ? workerRoutes(environment)
            .map(({ target }) => hostIds.get(gpuWorkerHostKey(target)))
            .find((id) => id !== undefined)
        : undefined;
    if (hostId === undefined) {
      topLevel.push(environment);
      continue;
    }
    workersByHost.set(hostId, [...(workersByHost.get(hostId) ?? []), environment]);
  }
  return { topLevel, workersByHost };
}

/** The saved SSH host each of a saved GPU worker's routes passes through, by route id. */
export function gpuWorkerRouteHosts(
  environments: ReadonlyArray<WorkerEnvironment>,
): ReadonlyMap<EnvironmentId, ReadonlyMap<string, EnvironmentId>> {
  const hosts = new Map<EnvironmentId, ReadonlyMap<string, EnvironmentId>>();
  for (const [hostId, workers] of nestGpuWorkers(environments).workersByHost) {
    for (const worker of workers) {
      hosts.set(
        worker.environmentId,
        new Map(workerRoutes(worker).map(({ routeId }) => [routeId, hostId])),
      );
    }
  }
  return hosts;
}

const reaches = (hop: DesktopSshHop, worker: DesktopSshGpuWorker) =>
  hop.hostname === worker.hostname && hop.port === worker.port;

/** The workers attached now that no saved environment reaches yet. */
export function unsavedGpuWorkers(
  live: ReadonlyArray<DesktopSshGpuWorker>,
  saved: ReadonlyArray<WorkerEnvironment>,
): ReadonlyArray<DesktopSshGpuWorker> {
  const hops = saved.flatMap((environment) => workerRoutes(environment).map(({ hop }) => hop));
  return live.filter((worker) => !hops.some((hop) => reaches(hop, worker)));
}

export interface GpuWorkerConnectionPlan {
  readonly target: DesktopSshEnvironmentTarget;
  /** The saved environment whose worker is gone, which the new worker takes over. */
  readonly replaces: {
    readonly environmentId: EnvironmentId;
    readonly routeIds: ReadonlyArray<string>;
  } | null;
}

/**
 * A worker's server home is its identity: threads, name and pin follow the home, not the worker.
 * A new worker takes the home of a saved one that is gone, so the environment carries over, and
 * otherwise the first home no saved worker of this host uses, so two live workers never share one.
 */
export function planGpuWorkerConnection(input: {
  readonly host: DesktopSshEnvironmentTarget;
  readonly hostLabel: string;
  readonly worker: DesktopSshGpuWorker;
  readonly saved: ReadonlyArray<WorkerEnvironment>;
  readonly live: ReadonlyArray<DesktopSshGpuWorker>;
}): GpuWorkerConnectionPlan {
  const saved = input.saved.map((environment) => ({
    environmentId: environment.environmentId,
    label: environment.entry.target.label,
    routes: workerRoutes(environment),
  }));
  const gone = saved.find(
    ({ routes }) =>
      routes.length > 0 &&
      !routes.some(({ hop }) => input.live.some((worker) => reaches(hop, worker))),
  );
  const usedHomes = new Set(saved.flatMap(({ routes }) => routes.map(({ hop }) => hop.serverHome)));
  let slot = 1;
  while (usedHomes.has(`.t3-gpu-${slot}`)) slot++;
  return {
    target: {
      ...input.host,
      hop: {
        hostname: input.worker.hostname,
        port: input.worker.port,
        username: input.worker.username,
        serverHome: gone?.routes[0]?.hop.serverHome ?? `.t3-gpu-${slot}`,
        // A worker's own name is a pod name that changes with every worker.
        // oxlint-disable-next-line t3code/no-untranslated-copy -- machine name stored on its server
        serverLabel: gone?.label ?? `${input.hostLabel} · GPU${slot === 1 ? "" : ` ${slot}`}`,
        specs: {
          cpu: input.worker.cpu,
          memoryGb: input.worker.memoryGb,
          gpu: gpuLabel(input.worker),
        },
      },
    },
    replaces:
      gone === undefined
        ? null
        : {
            environmentId: gone.environmentId,
            routeIds: gone.routes.map(({ routeId }) => routeId),
          },
  };
}

const gpuLabel = (worker: DesktopSshGpuWorker) =>
  worker.gpuType === null
    ? null
    : worker.gpuCount !== null && worker.gpuCount > 0
      ? `${worker.gpuCount} × ${worker.gpuType}`
      : worker.gpuType;

/** The size a saved GPU worker was attached with. */
export const savedGpuWorkerSpecs = (environment: WorkerEnvironment) =>
  workerRoutes(environment).find(({ hop }) => hop.specs !== undefined)?.hop.specs ?? null;

/** A machine's size in the few characters a map card has, such as "1×B200 · 30C · 350G". */
export function compactMachineSpecs(specs: DesktopSshMachineSpecs): string | null {
  const parts = [
    // A name saved without a count is one GPU.
    specs.gpu
      ?.split(", ")
      .map((gpu) => gpu.replace(/nvidia[-_ ]*/giu, "").replace(/\s*×\s*/gu, "×"))
      .map((gpu) => (/^\d+×/u.test(gpu) ? gpu : `1×${gpu}`))
      .join(", ") ?? null,
    specs.cpu === null ? null : `${specs.cpu}C`,
    specs.memoryGb === null ? null : `${specs.memoryGb}G`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(" · ");
}

export function gpuWorkerSpecs(worker: DesktopSshGpuWorker): string {
  return [
    gpuLabel(worker),
    worker.cpu === null ? null : `${worker.cpu} CPU`,
    worker.memoryGb === null ? null : `${worker.memoryGb} GB`,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}
