import type { DesktopSshEnvironmentTarget, DesktopSshGpuUsage } from "@t3tools/contracts/ipc";
import { useSyncExternalStore } from "react";

import { mergeGpuUsage } from "~/components/settings/ForkGpuUsage.logic";

import { gpuWorkerHostKey } from "./desktopSshHostInventory";

// T4 fork: GPU usage of machines reached over SSH. The desktop process reads each machine; this
// asks it every few seconds for what is new while something on screen shows the machine.
const POLL_MS = 5_000;

const usageByKey = new Map<string, DesktopSshGpuUsage>();
const watched = new Map<string, { target: DesktopSshEnvironmentTarget; watchers: number }>();
const asking = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setInterval> | null = null;

const targetKey = (target: DesktopSshEnvironmentTarget) =>
  `${gpuWorkerHostKey(target)}|${target.hop ? `${target.hop.hostname}:${target.hop.port}` : ""}`;

async function ask(key: string, target: DesktopSshEnvironmentTarget) {
  const bridge = window.desktopBridge;
  if (!bridge || asking.has(key)) return;
  asking.add(key);
  try {
    const known = usageByKey.get(key);
    const next = await bridge.readSshGpuUsage({ target, after: known?.samples.at(-1)?.at ?? 0 });
    if (next.samples.length > 0 || next.available !== (known?.available ?? null)) {
      usageByKey.set(key, mergeGpuUsage(known, next));
      version += 1;
      for (const listener of listeners) listener();
    }
  } catch {
    // An older desktop build, or a machine that cannot be reached: it simply shows nothing.
  } finally {
    asking.delete(key);
  }
}

function askAll() {
  for (const [key, { target }] of watched) void ask(key, target);
}

function watch(targets: ReadonlyArray<DesktopSshEnvironmentTarget>, listener: () => void) {
  for (const target of targets) {
    const key = targetKey(target);
    const entry = watched.get(key) ?? { target, watchers: 0 };
    entry.watchers += 1;
    watched.set(key, entry);
  }
  listeners.add(listener);
  askAll();
  timer ??= setInterval(askAll, POLL_MS);
  return () => {
    listeners.delete(listener);
    for (const target of targets) {
      const key = targetKey(target);
      const entry = watched.get(key);
      if (entry === undefined) continue;
      entry.watchers -= 1;
      if (entry.watchers <= 0) watched.delete(key);
    }
    if (watched.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

// One subscribe function per set of machines, so a render with the same machines keeps watching.
const subscribers = new Map<string, (listener: () => void) => () => void>();

/** What each machine's GPUs did lately, in the targets' order; null until a machine answered. */
export function useGpuUsage(
  targets: ReadonlyArray<DesktopSshEnvironmentTarget>,
): ReadonlyArray<DesktopSshGpuUsage | null> {
  const keys = targets.map(targetKey);
  const joined = keys.join("\n");
  let subscribe = subscribers.get(joined);
  if (subscribe === undefined) {
    subscribe = (listener) => watch(targets, listener);
    subscribers.set(joined, subscribe);
  }
  useSyncExternalStore(subscribe, () => version);
  return keys.map((key) => usageByKey.get(key) ?? null);
}
