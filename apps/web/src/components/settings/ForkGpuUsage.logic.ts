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

// A day of readings, one every five seconds.
export const GPU_USAGE_KEPT_SAMPLES = 17_280;
export const GPU_USAGE_RANGES_MINUTES = [10, 240, 1_440] as const;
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
 * into steps; a machine counts in a step with the last thing it said by then, for as long as it
 * is still being read. Without that the newest step would hold only whoever answered first.
 */
export function fleetUsageLines(usages: ReadonlyArray<DesktopSshGpuUsage>): UsageLines {
  const machines = usages.map((usage) => {
    const lastInStep = new Map<number, DesktopSshGpuUsage["samples"][number]>();
    for (const sample of usage.samples) {
      lastInStep.set(Math.floor(sample.at / FLEET_STEP_MS) * FLEET_STEP_MS, sample);
    }
    return {
      total: usage.devices.reduce((sum, device) => sum + device.memoryTotalMb, 0),
      lastInStep,
    };
  });
  const ordered = [...new Set(machines.flatMap((machine) => [...machine.lastInStep.keys()]))].sort(
    (left, right) => left - right,
  );
  const held = machines.map(() => ({ at: Number.NEGATIVE_INFINITY, busy: 0, cards: 0, used: 0 }));
  const busy: Array<UsagePoint> = [];
  const memory: Array<UsagePoint> = [];
  for (const at of ordered) {
    const step = { busy: 0, cards: 0, used: 0, total: 0 };
    machines.forEach((machine, index) => {
      const sample = machine.lastInStep.get(at);
      if (sample !== undefined && sample.readings.length > 0) {
        held[index] = {
          at,
          busy: sample.readings.reduce((sum, reading) => sum + reading.utilization, 0),
          cards: sample.readings.length,
          used: sample.readings.reduce((sum, reading) => sum + reading.memoryUsedMb, 0),
        };
      }
      const last = held[index]!;
      if (at - last.at > GAP_MS) return;
      step.busy += last.busy;
      step.cards += last.cards;
      step.used += last.used;
      step.total += machine.total;
    });
    if (step.cards === 0) continue;
    busy.push({ at, value: percent(step.busy / step.cards, 100) });
    memory.push({ at, value: percent(step.used, step.total) });
  }
  return { busy, memory };
}

// A single reading catches a card between two batches as idle; the number shown is the mean of
// the last half minute instead.
const RECENT_MS = 30_000;

/** Where a line stands now: the mean of its last half minute, or null without readings. */
export function recentUsage(points: ReadonlyArray<UsagePoint>): number | null {
  const last = points.at(-1);
  if (last === undefined) return null;
  let sum = 0;
  let count = 0;
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const point = points[index]!;
    if (point.at < last.at - RECENT_MS) break;
    sum += point.value;
    count += 1;
  }
  return sum / count;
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

type Run = ReadonlyArray<readonly [x: number, y: number]>;

// Usage jumps from one reading to the next; each point is drawn as the mean of itself and its
// two neighbours on either side, which keeps a spike visible and takes the teeth out of the line.
const SMOOTHED_OVER = 2;

// How far apart, in box units, two drawn points are at the least.
const POINT_EVERY = 2;

/** The points inside the box as runs of joined readings, smoothed, in box coordinates. */
function usageRuns(points: ReadonlyArray<UsagePoint>, box: UsageBox): ReadonlyArray<Run> {
  const span = box.to - box.from;
  if (span <= 0) return [];
  // A day holds far more readings than the box has room for: those that would land on the same
  // spot are drawn as their mean, and a stretch counts as unread only once it is wider than that.
  const step = (span / box.width) * POINT_EVERY;
  const gap = Math.max(GAP_MS, 3 * step);
  const spots: Array<{ slot: number; at: number; value: number; count: number }> = [];
  for (const point of points) {
    if (point.at < box.from - gap || point.at > box.to) continue;
    const slot = Math.floor((point.at - box.from) / step);
    const spot = spots.at(-1);
    if (spot?.slot === slot) {
      spot.at += point.at;
      spot.value += point.value;
      spot.count += 1;
    } else {
      spots.push({ slot, at: point.at, value: point.value, count: 1 });
    }
  }
  const runs: Array<Array<UsagePoint>> = [];
  let previousAt: number | null = null;
  for (const spot of spots) {
    const point = { at: spot.at / spot.count, value: spot.value / spot.count };
    if (previousAt !== null && point.at - previousAt <= gap) runs.at(-1)!.push(point);
    else runs.push([point]);
    previousAt = point.at;
  }
  return runs.map((run) =>
    run.map((point, index) => {
      const near = run.slice(Math.max(0, index - SMOOTHED_OVER), index + SMOOTHED_OVER + 1);
      const value = near.reduce((sum, each) => sum + each.value, 0) / near.length;
      return [
        ((point.at - box.from) / span) * box.width,
        LINE_INSET + (1 - value / 100) * (box.height - 2 * LINE_INSET),
      ] as const;
    }),
  );
}

const at = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** A run as one curve: it bends at each point toward the next, so it never overshoots a value. */
function curve(run: Run): string {
  let path = "";
  for (let index = 1; index < run.length - 1; index += 1) {
    const [x, y] = run[index]!;
    const [nextX, nextY] = run[index + 1]!;
    path += `Q${at(x, y)} ${at((x + nextX) / 2, (y + nextY) / 2)}`;
  }
  const last = run.at(-1)!;
  return run.length > 1 ? `${path}L${at(last[0], last[1])}` : path;
}

/** The line as an SVG path in a `width` by `height` box, newest at the right edge. */
export function usagePath(points: ReadonlyArray<UsagePoint>, box: UsageBox): string {
  return usageRuns(points, box)
    .map((run) => `M${at(run[0]![0], run[0]![1])}${curve(run)}`)
    .join("");
}

/** An easy curve from the last value before a stretch without readings to the first after. */
function bridge(from: Run, to: Run): string {
  const [fromX, fromY] = from.at(-1)!;
  const [toX, toY] = to[0]!;
  const middle = (fromX + toX) / 2;
  return `C${at(middle, fromY)} ${at(middle, toY)} ${at(toX, toY)}`;
}

/**
 * What joins the line across each stretch without readings. Drawn dashed, since nothing was
 * measured there.
 */
export function usageBridgePath(points: ReadonlyArray<UsagePoint>, box: UsageBox): string {
  const runs = usageRuns(points, box);
  return runs
    .slice(1)
    .map((run, index) => {
      const [fromX, fromY] = runs[index]!.at(-1)!;
      return `M${at(fromX, fromY)}${bridge(runs[index]!, run)}`;
    })
    .join("");
}

/** The whole line, bridges included, closed down to the box's floor, to fill what is under it. */
export function usageAreaPath(points: ReadonlyArray<UsagePoint>, box: UsageBox): string {
  const runs = usageRuns(points, box);
  const first = runs[0]?.[0];
  const last = runs.at(-1)?.at(-1);
  if (first === undefined || last === undefined || first === last) return "";
  const line = runs
    .map((run, index) => `${index === 0 ? "" : bridge(runs[index - 1]!, run)}${curve(run)}`)
    .join("");
  return `M${at(first[0], box.height)}L${at(first[0], first[1])}${line}L${at(last[0], box.height)}Z`;
}

/** A machine's readings from just before `from` on, so a long history costs nothing to draw. */
export function usageSince(usage: DesktopSshGpuUsage, from: number): DesktopSshGpuUsage {
  const first = usage.samples.findIndex((sample) => sample.at >= from);
  return first <= 0 ? usage : { ...usage, samples: usage.samples.slice(first) };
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
