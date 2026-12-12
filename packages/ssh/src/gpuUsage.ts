// T4 fork: how busy a machine's GPUs are, read from its own `nvidia-smi` over one SSH session
// that stays open and reports every few seconds.
import type {
  DesktopSshEnvironmentTarget,
  DesktopSshGpuUsage,
  DesktopSshGpuUsageSample,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type { ChildProcessSpawner } from "effect/process";

import { runSshCommand, shellSingleQuote, targetConnectionKey } from "./command.ts";

export const GPU_USAGE_INTERVAL_SECONDS = 5;
/** One hour of samples per machine. */
export const GPU_USAGE_KEPT_SAMPLES = 17_280;
// A session's output is held until it ends, so a session is kept short enough to stay small.
const SESSION_SECONDS = 1_800;
// A machine nobody looked at for this long is no longer read.
const WATCHED_FOR_MS = 24 * 60 * 60_000;
const RETRY_AFTER_MS = 30_000;

// A machine can carry `nvidia-smi` and no GPU, so it is asked once before the loop.
const USAGE_SCRIPT = `nvidia-smi -L </dev/null 2>/dev/null | grep -q . || { echo t4-gpu=none; exit 0; }
end=$(( $(date +%s) + ${SESSION_SECONDS} ))
while [ "$(date +%s)" -lt "$end" ]; do
  printf 't4-at=%s\\n' "$(date +%s)"
  nvidia-smi --query-gpu=index,name,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits </dev/null 2>/dev/null
  echo t4-end
  sleep ${GPU_USAGE_INTERVAL_SECONDS}
done`;

type Devices = DesktopSshGpuUsage["devices"];

const numberOr = (text: string | undefined, fallback: number) => {
  const parsed = Number(text);
  return text !== undefined && text.trim() !== "" && Number.isFinite(parsed) ? parsed : fallback;
};

/** Only samples the machine finished writing count: output is read while it is still arriving. */
export function parseGpuUsage(stdout: string): DesktopSshGpuUsage {
  let available: boolean | null = null;
  let devices: Devices = [];
  const samples: Array<DesktopSshGpuUsageSample> = [];
  let at: number | null = null;
  let rows: Array<{ index: number; name: string; used: number; total: number; busy: number }> = [];
  for (const line of stdout.split(/\r?\n/u)) {
    if (line === "t4-gpu=none") {
      available = false;
    } else if (line.startsWith("t4-at=")) {
      at = numberOr(line.slice("t4-at=".length), Number.NaN) * 1_000;
      rows = [];
    } else if (line === "t4-end") {
      if (at !== null && Number.isFinite(at) && rows.length > 0) {
        available = true;
        devices = rows.map((row) => ({
          index: row.index,
          name: row.name,
          memoryTotalMb: row.total,
        }));
        samples.push({
          at,
          readings: rows.map((row) => ({ utilization: row.busy, memoryUsedMb: row.used })),
        });
      }
      at = null;
    } else if (at !== null) {
      // A card that cannot say (`[N/A]`) counts as idle.
      const cells = line.split(",").map((cell) => cell.trim());
      const index = numberOr(cells[0], Number.NaN);
      if (cells.length >= 5 && Number.isInteger(index)) {
        rows.push({
          index,
          name: cells.slice(1, -3).join(", "),
          busy: numberOr(cells.at(-3), 0),
          used: numberOr(cells.at(-2), 0),
          total: numberOr(cells.at(-1), 0),
        });
      }
    }
  }
  return { available, devices, samples };
}

interface Monitor {
  available: boolean | null;
  devices: Devices;
  /** Samples of sessions that ended. */
  history: ReadonlyArray<DesktopSshGpuUsageSample>;
  /** The running session's output so far. */
  live: { stdout: string; stderr: string };
  askedAt: number;
}

/**
 * Reads start with the first question about a machine and go on while questions keep coming.
 * Never prompts: a machine that needs a password says nothing.
 */
export const makeGpuUsageReader = Effect.gen(function* () {
  const scope = yield* Effect.scope;
  const services = yield* Effect.context<
    ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
  >();
  const monitors = new Map<string, Monitor>();

  const untilUnwatched = Effect.fnUntraced(function* (monitor: Monitor) {
    while ((yield* Clock.currentTimeMillis) - monitor.askedAt < WATCHED_FOR_MS) {
      yield* Effect.sleep(RETRY_AFTER_MS);
    }
  });

  const watch = Effect.fn("ssh/gpuUsage.watch")(function* (
    key: string,
    target: DesktopSshEnvironmentTarget,
    monitor: Monitor,
  ) {
    while (
      monitor.available !== false &&
      (yield* Clock.currentTimeMillis) - monitor.askedAt < WATCHED_FOR_MS
    ) {
      const live = { stdout: "", stderr: "" };
      monitor.live = live;
      const startedAt = yield* Clock.currentTimeMillis;
      yield* runSshCommand(target, {
        remoteCommandArgs: ["sh", "-c", shellSingleQuote(USAGE_SCRIPT)],
        batchMode: "yes",
        timeoutMs: (SESSION_SECONDS + 60) * 1_000,
        liveOutput: live,
      }).pipe(Effect.ignore, Effect.raceFirst(untilUnwatched(monitor)));
      const session = parseGpuUsage(live.stdout);
      monitor.live = { stdout: "", stderr: "" };
      monitor.history = [...monitor.history, ...session.samples].slice(-GPU_USAGE_KEPT_SAMPLES);
      if (session.devices.length > 0) monitor.devices = session.devices;
      monitor.available = session.available ?? monitor.available;
      // A session that ended at once could not reach the machine.
      if ((yield* Clock.currentTimeMillis) - startedAt < RETRY_AFTER_MS) {
        yield* Effect.sleep(RETRY_AFTER_MS);
      }
    }
    if (monitor.available !== false) monitors.delete(key);
  });

  return Effect.fn("ssh/gpuUsage.read")(function* (
    target: DesktopSshEnvironmentTarget,
    after: number,
  ) {
    const key = targetConnectionKey(target);
    const known = monitors.get(key);
    const monitor: Monitor = known ?? {
      available: null,
      devices: [],
      history: [],
      live: { stdout: "", stderr: "" },
      askedAt: 0,
    };
    monitor.askedAt = yield* Clock.currentTimeMillis;
    if (known === undefined) {
      monitors.set(key, monitor);
      yield* watch(key, target, monitor).pipe(Effect.provide(services), Effect.forkIn(scope));
    }
    const session = parseGpuUsage(monitor.live.stdout);
    return {
      available: session.available ?? monitor.available,
      devices: session.devices.length > 0 ? session.devices : monitor.devices,
      samples: [...monitor.history, ...session.samples]
        .filter((sample) => sample.at > after)
        .slice(-GPU_USAGE_KEPT_SAMPLES),
    } satisfies DesktopSshGpuUsage;
  });
});

export type GpuUsageReader = Effect.Success<typeof makeGpuUsageReader>;
