import { connectionRoutes } from "@t3tools/client-runtime/connection";
import type { DesktopSshEnvironmentTarget, DesktopSshGpuUsage } from "@t3tools/contracts";
import * as Option from "effect/Option";

import type { EnvironmentPresentation } from "~/state/environments";

/** A point of a usage line: when, and how full from 0 to 100. */
export interface UsagePoint {
  readonly at: number;
  readonly value: number;
}

export interface UsageLines {
  readonly busy: ReadonlyArray<UsagePoint>;
  readonly memory: ReadonlyArray<UsagePoint>;
}

export const GPU_USAGE_KEPT_SAMPLES = 720;
export const GPU_USAGE_RANGES_MINUTES = [5, 15, 60] as const;
export type GpuUsageRangeMinutes = (typeof GPU_USAGE_RANGES_MINUTES)[number];

/** Where a machine's GPUs are read: its SSH route, through the devbox for a GPU worker. */
export function gpuUsageTarget(
  environment: Pick<EnvironmentPresentation, "entry">,
): DesktopSshEnvironmentTarget | null {
  for (const route of connectionRoutes(environment.entry)) {
    const profile = Option.getOrNull(route.profile);
    if (profile?._tag === "SshConnectionProfile") return profile.target;
  }
  return null;
}

/** What is known of a machine plus what it just said; an answer holds only samples not yet seen. */
export function mergeGpuUsage(
  known: DesktopSshGpuUsage | undefined,
  next: DesktopSshGpuUsage,
): DesktopSshGpuUsage {
  const lastAt = known?.samples.at(-1)?.at ?? 0;
  return {
    available: next.available ?? known?.available ?? null,
    devices: next.devices.length > 0 ? next.devices : (known?.devices ?? []),
    samples: [
      ...(known?.samples ?? []),
      ...next.samples.filter((sample) => sample.at > lastAt),
    ].slice(-GPU_USAGE_KEPT_SAMPLES),
  };
}

const percent = (part: number, whole: number) =>
  whole <= 0 ? 0 : Math.min(100, Math.max(0, (part / whole) * 100));

/** One card: how busy it was and how much of its own memory it held. */
export function deviceUsageLines(usage: DesktopSshGpuUsage, position: number): UsageLines {
  const total = usage.devices[position]?.memoryTotalMb ?? 0;
  const busy: Array<UsagePoint> = [];
  const memory: Array<UsagePoint> = [];
  for (const sample of usage.samples) {
    const reading = sample.readings[position];
    if (reading === undefined) continue;
    busy.push({ at: sample.at, value: percent(reading.utilization, 100) });
    memory.push({ at: sample.at, value: percent(reading.memoryUsedMb, total) });
  }
  return { busy, memory };
}

/** A machine as a whole: its cards' mean busyness, and the share of all their memory in use. */
export function machineUsageLines(usage: DesktopSshGpuUsage): UsageLines {
  const total = usage.devices.reduce((sum, device) => sum + device.memoryTotalMb, 0);
  const busy: Array<UsagePoint> = [];
  const memory: Array<UsagePoint> = [];
  for (const sample of usage.samples) {
    if (sample.readings.length === 0) continue;
    const used = sample.readings.reduce((sum, reading) => sum + reading.memoryUsedMb, 0);
    const busySum = sample.readings.reduce((sum, reading) => sum + reading.utilization, 0);
    busy.push({ at: sample.at, value: percent(busySum / sample.readings.length, 100) });
    memory.push({ at: sample.at, value: percent(used, total) });
  }
  return { busy, memory };
}

const FLEET_STEP_MS = 10_000;

/**
 * Every card of every machine as one line. Machines report at their own moments, so time is cut
 * into steps and a machine counts in a step with the last thing it said there.
 */
export function fleetUsageLines(usages: ReadonlyArray<DesktopSshGpuUsage>): UsageLines {
  const steps = new Map<number, { busy: number; cards: number; used: number; total: number }>();
  for (const usage of usages) {
    const total = usage.devices.reduce((sum, device) => sum + device.memoryTotalMb, 0);
    const lastInStep = new Map<number, DesktopSshGpuUsage["samples"][number]>();
    for (const sample of usage.samples) {
      lastInStep.set(Math.floor(sample.at / FLEET_STEP_MS) * FLEET_STEP_MS, sample);
    }
    for (const [at, sample] of lastInStep) {
      const step = steps.get(at) ?? { busy: 0, cards: 0, used: 0, total: 0 };
      for (const reading of sample.readings) {
        step.busy += reading.utilization;
        step.used += reading.memoryUsedMb;
      }
      step.cards += sample.readings.length;
      step.total += total;
      steps.set(at, step);
    }
  }
  const ordered = [...steps].toSorted(([left], [right]) => left - right);
  return {
    busy: ordered.map(([at, step]) => ({ at, value: percent(step.busy / step.cards, 100) })),
    memory: ordered.map(([at, step]) => ({ at, value: percent(step.used, step.total) })),
  };
}

// Readings further apart than this are not joined: the machine was not being read in between.
const GAP_MS = 30_000;

// Room above and below, so a line at 0 or 100 is not cut in half by the box's edge.
const LINE_INSET = 2;

interface UsageBox {
  readonly from: number;
  readonly to: number;
  readonly width: number;
  readonly height: number;
}

/** The points inside the box as runs of joined readings, in box coordinates. */
function usageRuns(
  points: ReadonlyArray<UsagePoint>,
  box: UsageBox,
): ReadonlyArray<ReadonlyArray<readonly [x: string, y: string]>> {
  const span = box.to - box.from;
  if (span <= 0) return [];
  const runs: Array<Array<readonly [string, string]>> = [];
  let previousAt: number | null = null;
  for (const point of points) {
    if (point.at < box.from - GAP_MS || point.at > box.to) continue;
    const x = (((point.at - box.from) / span) * box.width).toFixed(1);
    const y = (LINE_INSET + (1 - point.value / 100) * (box.height - 2 * LINE_INSET)).toFixed(1);
    if (previousAt !== null && point.at - previousAt <= GAP_MS) runs.at(-1)!.push([x, y]);
    else runs.push([[x, y]]);
    previousAt = point.at;
  }
  return runs;
}

/** The line as an SVG path in a `width` by `height` box, newest at the right edge. */
export function usagePath(points: ReadonlyArray<UsagePoint>, box: UsageBox): string {
  return usageRuns(points, box)
    .map((run) => run.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`).join(""))
    .join("");
}

/** The same line closed down to the box's floor, to fill what is under it. */
export function usageAreaPath(points: ReadonlyArray<UsagePoint>, box: UsageBox): string {
  return usageRuns(points, box)
    .filter((run) => run.length > 1)
    .map(
      (run) =>
        `M${run[0]![0]} ${box.height}${run.map(([x, y]) => `L${x} ${y}`).join("")}L${run.at(-1)![0]} ${box.height}Z`,
    )
    .join("");
}

/** The newest moment any machine reported: the charts' right edge. */
export function latestUsageAt(usages: ReadonlyArray<DesktopSshGpuUsage>): number {
  return Math.max(0, ...usages.map((usage) => usage.samples.at(-1)?.at ?? 0));
}

/** Megabytes as gigabytes with one decimal below ten, none above. */
export function gigabytes(megabytes: number): string {
  const value = megabytes / 1024;
  return value < 10 ? value.toFixed(1) : String(Math.round(value));
}
