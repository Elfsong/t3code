import { SshConnectionProfile, SshConnectionTarget } from "@t3tools/client-runtime/connection";
import type { DesktopSshGpuWorker } from "@t3tools/contracts/ipc";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { gpuWorkerRenames, nestGpuWorkers, planGpuWorkerConnection } from "./ForkGpuWorkers.logic";

const host = { alias: "devbox", hostname: "devbox.example.com", username: "me", port: 22 };

function worker(id: string, port: number): DesktopSshGpuWorker {
  return {
    id,
    hostname: "10.0.0.8",
    port,
    username: "tiger",
    cpu: null,
    memoryGb: null,
    gpuCount: null,
    gpuType: null,
  };
}

function saved(id: string, hop?: { readonly port: number; readonly serverHome: string }) {
  const environmentId = EnvironmentId.make(id);
  const base = { environmentId, label: id, connectionId: `ssh:${id}` };
  return {
    environmentId,
    entry: {
      target: new SshConnectionTarget(base),
      profile: Option.some(
        new SshConnectionProfile({
          ...base,
          target:
            hop === undefined
              ? host
              : { ...host, hop: { hostname: "10.0.0.8", username: "tiger", ...hop } },
        }),
      ),
      enabled: true,
    },
  };
}

describe("GPU worker environments", () => {
  // Two servers in one home would write the same database.
  it("gives a second live worker its own home and hands a gone worker's home to its successor", () => {
    const first = saved("first", { port: 9001, serverHome: ".t3-gpu-1" });
    const live = [worker("a", 9001), worker("b", 9002)];

    const second = planGpuWorkerConnection({
      host,
      hostLabel: "Devbox",
      worker: live[1]!,
      saved: [first],
      live,
    });
    expect(second.target.hop).toMatchObject({
      serverHome: ".t3-gpu-2",
      serverLabel: "Devbox · b",
    });
    expect(second.replaces).toBeNull();

    const successor = planGpuWorkerConnection({
      host,
      hostLabel: "Devbox",
      worker: live[1]!,
      saved: [first],
      live: [live[1]!],
    });
    // "first" is a name someone chose, so it stays with the home.
    expect(successor.target.hop).toMatchObject({
      port: 9002,
      serverHome: ".t3-gpu-1",
      serverLabel: "first",
    });
    expect(successor.replaces).toEqual({
      environmentId: first.environmentId,
      routeIds: ["ssh:first"],
    });

    // Connected at the same time, a worker skips what one still connecting has taken.
    const alongside = planGpuWorkerConnection({
      host,
      hostLabel: "Devbox",
      worker: worker("c", 9003),
      saved: [first],
      live: [live[1]!, worker("c", 9003)],
      claimed: {
        homes: new Set([".t3-gpu-1", ".t3-gpu-2"]),
        environmentIds: new Set([first.environmentId]),
      },
    });
    expect(alongside.target.hop).toMatchObject({ serverHome: ".t3-gpu-3" });
    expect(alongside.replaces).toBeNull();
  });

  it("lists a saved worker under its saved host, and on its own once the host is gone", () => {
    const devbox = saved("devbox");
    const gpu = saved("gpu", { port: 9001, serverHome: ".t3-gpu-1" });

    const nested = nestGpuWorkers([gpu, devbox]);
    expect(nested.topLevel).toEqual([devbox]);
    expect(nested.workersByHost.get(devbox.environmentId)).toEqual([gpu]);
    expect(nestGpuWorkers([gpu]).topLevel).toEqual([gpu]);
  });

  // A rename writes to the worker's server, so a name someone chose must never match.
  it("renames only the workers T4 named, after the worker they reach now", () => {
    const hop = { port: 9001, serverHome: ".t3-gpu-1" };
    const renames = (label: string) =>
      gpuWorkerRenames({
        hostLabel: "Devbox",
        live: [worker("1222667", 9001)],
        saved: [{ ...saved("gpu", hop), label }],
      }).map(({ name }) => name);

    expect(renames("Devbox · GPU 2")).toEqual(["Devbox · 1222667"]);
    expect(renames("Devbox · 1200000")).toEqual(["Devbox · 1222667"]);
    expect(renames("Devbox · 1222667")).toEqual([]);
    expect(renames("Devbox · training")).toEqual([]);
  });
});
