// T4 fork: what an SSH host says about itself, and the GPU workers attached to a Merlin devbox,
// read from the devbox's own `mlx` CLI.
import type {
  DesktopSshEnvironmentTarget,
  DesktopSshGpuWorker,
  DesktopSshHostInventory,
  DesktopSshMachineSpecs,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { runSshCommand, shellSingleQuote } from "./command.ts";

const INSPECT_TIMEOUT_MS = 45_000;

// A container sees its host's processors and memory, so its own limits are read beside them:
// cgroup v2's, then v1's. A worker shares the devbox's disk and accounts, so it is entered as the
// devbox's own user.
const INSPECT_SCRIPT = `say() { printf 't4-%s=%s\\n' "$1" "$(cat "$2" 2>/dev/null | head -n 1)"; }
printf 't4-cpus=%s\\n' "$(getconf _NPROCESSORS_ONLN 2>/dev/null)"
say cpu-max /sys/fs/cgroup/cpu.max
say cpu-quota /sys/fs/cgroup/cpu/cpu.cfs_quota_us
say cpu-period /sys/fs/cgroup/cpu/cpu.cfs_period_us
printf 't4-mem-kb=%s\\n' "$(sed -n 's/^MemTotal: *\\([0-9]*\\) kB$/\\1/p' /proc/meminfo 2>/dev/null)"
printf 't4-mem-bytes=%s\\n' "$(sysctl -n hw.memsize 2>/dev/null)"
say mem-max /sys/fs/cgroup/memory.max
say mem-limit /sys/fs/cgroup/memory/memory.limit_in_bytes
printf 't4-gpus=%s\\n' "$(nvidia-smi --query-gpu=name --format=csv,noheader </dev/null 2>/dev/null | tr '\\n' ';')"
command -v mlx >/dev/null 2>&1 || exit 0
printf 't4-user=%s\\n' "$(id -un)"
mlx worker list --limit 50 </dev/null`;

const WORKER_ADDRESS = /^[A-Za-z0-9][A-Za-z0-9.:_-]*$/u;

function numberOrNull(value: string | undefined): number | null {
  const parsed = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(parsed) ? parsed : null;
}

/**
 * `mlx worker list` prints a table padded to its header, and a cell can be empty (a CPU-only
 * worker has no GPU type), so each row is cut at the header's column offsets.
 */
export function parseMlxWorkerList(stdout: string): ReadonlyArray<DesktopSshGpuWorker> {
  const lines = stdout.split(/\r?\n/u);
  const username = lines
    .find((line) => line.startsWith("t4-user="))
    ?.slice("t4-user=".length)
    .trim();
  const headerIndex = lines.findIndex((line) => /^id\s.*\spodIP\s+port\b/u.test(line));
  if (!username || headerIndex === -1) return [];

  const header = lines[headerIndex]!;
  const columns = [...header.matchAll(/\S+/gu)].map((match) => ({
    name: match[0],
    start: match.index,
  }));
  const workers: Array<DesktopSshGpuWorker> = [];
  for (const line of lines.slice(headerIndex + 1)) {
    const cell = (name: string) => {
      const index = columns.findIndex((column) => column.name === name);
      if (index === -1) return undefined;
      return line.slice(columns[index]!.start, columns[index + 1]?.start).trim();
    };
    const id = cell("id") ?? "";
    const hostname = cell("podIP") ?? "";
    const port = Number(cell("port"));
    if (
      !/^[\w-]+$/u.test(id) ||
      !WORKER_ADDRESS.test(hostname) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65_535
    ) {
      continue;
    }
    workers.push({
      id,
      hostname,
      port,
      username,
      cpu: numberOrNull(cell("cpu")),
      memoryGb: numberOrNull(cell("mem")),
      gpuCount: numberOrNull(cell("gpu")),
      gpuType: cell("gpuType") || null,
    });
  }
  return workers;
}

/** The smaller of what the machine has and what its container may use. */
export function parseHostSpecs(stdout: string): DesktopSshMachineSpecs | null {
  const said = new Map(
    [...stdout.matchAll(/^t4-([a-z-]+)=(.*)$/gmu)].map((match) => [match[1]!, match[2]!.trim()]),
  );
  const positive = (text: string | undefined) => {
    const parsed = Number(text);
    return text !== undefined && text !== "" && Number.isFinite(parsed) && parsed > 0
      ? parsed
      : null;
  };
  const least = (...values: ReadonlyArray<number | null>) => {
    const known = values.filter((value) => value !== null);
    return known.length === 0 ? null : Math.min(...known);
  };
  const share = (quota: number | null, period: number | null) =>
    quota === null || period === null ? null : Math.ceil(quota / period);
  const [quota, period] = (said.get("cpu-max") ?? "").split(" ");
  const cpu = least(
    positive(said.get("cpus")),
    share(positive(quota), positive(period)),
    share(positive(said.get("cpu-quota")), positive(said.get("cpu-period"))),
  );
  const kilobytes = positive(said.get("mem-kb"));
  const memoryBytes = least(
    kilobytes === null ? positive(said.get("mem-bytes")) : kilobytes * 1024,
    positive(said.get("mem-max")),
    positive(said.get("mem-limit")),
  );
  const counts = new Map<string, number>();
  for (const name of (said.get("gpus") ?? "").split(";")) {
    if (name.trim() !== "") counts.set(name.trim(), (counts.get(name.trim()) ?? 0) + 1);
  }
  const gpu = [...counts].map(([name, count]) => (count > 1 ? `${count} × ${name}` : name));
  if (cpu === null && memoryBytes === null && gpu.length === 0) return null;
  return {
    cpu,
    memoryGb: memoryBytes === null ? null : Math.max(1, Math.round(memoryBytes / 2 ** 30)),
    gpu: gpu.length === 0 ? null : gpu.join(", "),
  };
}

/** Never prompts: a host that needs a password simply says nothing until it is connected. */
export const inspectSshHost = Effect.fn("ssh/gpuWorkers.inspectSshHost")(function* (
  target: DesktopSshEnvironmentTarget,
) {
  const { hop: _hop, ...host } = target;
  const result = yield* runSshCommand(host, {
    remoteCommandArgs: ["sh", "-c", shellSingleQuote(INSPECT_SCRIPT)],
    batchMode: "yes",
    timeoutMs: INSPECT_TIMEOUT_MS,
  });
  return {
    specs: parseHostSpecs(result.stdout),
    gpuWorkers: parseMlxWorkerList(result.stdout),
  } satisfies DesktopSshHostInventory;
});
