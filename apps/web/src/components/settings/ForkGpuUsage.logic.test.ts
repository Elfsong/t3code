import type { DesktopSshGpuUsage } from "@t3tools/contracts/ipc";
import { describe, expect, it } from "vite-plus/test";

import {
  fleetUsageLines,
  machineUsageLines,
  mergeGpuUsage,
  recentUsage,
  usageBridgePath,
  usagePath,
} from "./ForkGpuUsage.logic";

const usage = (
  totals: ReadonlyArray<number>,
  samples: ReadonlyArray<readonly [number, ReadonlyArray<readonly [number, number]>]>,
): DesktopSshGpuUsage => ({
  available: true,
  devices: totals.map((memoryTotalMb, index) => ({ index, name: "GPU", memoryTotalMb })),
  samples: samples.map(([at, readings]) => ({
    at,
    readings: readings.map(([utilization, memoryUsedMb]) => ({ utilization, memoryUsedMb })),
  })),
});

describe("GPU usage lines", () => {
  it("a machine is its cards' mean busyness and the share of all their memory", () => {
    const lines = machineUsageLines(
      usage(
        [100, 300],
        [
          [
            1_000,
            [
              [20, 100],
              [60, 100],
            ],
          ],
        ],
      ),
    );
    expect(lines.busy).toEqual([{ at: 1_000, value: 40 }]);
    expect(lines.memory).toEqual([{ at: 1_000, value: 50 }]);
  });

  it("the fleet weighs every card the same, whichever machine it is on", () => {
    const lines = fleetUsageLines([
      usage([100], [[10_000, [[100, 100]]]]),
      usage(
        [100, 100, 100],
        [
          [
            12_000,
            [
              [0, 0],
              [0, 0],
              [0, 0],
            ],
          ],
        ],
      ),
    ]);
    expect(lines.busy).toEqual([{ at: 10_000, value: 25 }]);
    expect(lines.memory).toEqual([{ at: 10_000, value: 25 }]);
  });

  it("a machine that has not answered yet still counts in the newest step", () => {
    const lines = fleetUsageLines([
      usage([100], [[10_000, [[100, 100]]]]),
      usage(
        [100],
        [
          [10_000, [[0, 0]]],
          [20_000, [[0, 0]]],
          [60_000, [[0, 0]]],
        ],
      ),
    ]);
    expect(lines.busy.map((point) => point.value)).toEqual([50, 50, 0]);
    expect(recentUsage(lines.busy)).toBe(0);
    expect(recentUsage(lines.busy.slice(0, 2))).toBe(50);
  });

  it("an answer adds only samples newer than the ones known", () => {
    const known = usage(
      [100],
      [
        [1_000, [[1, 1]]],
        [2_000, [[2, 2]]],
      ],
    );
    const next = {
      ...usage(
        [100],
        [
          [2_000, [[2, 2]]],
          [3_000, [[3, 3]]],
        ],
      ),
      devices: [],
    };
    const merged = mergeGpuUsage(known, next);
    expect(merged.samples.map((sample) => sample.at)).toEqual([1_000, 2_000, 3_000]);
    expect(merged.devices).toHaveLength(1);
  });

  it("does not join readings across a stretch with none, and smooths what it joins", () => {
    const points = [
      { at: 0, value: 0 },
      { at: 5_000, value: 100 },
      { at: 10_000, value: 50 },
      { at: 100_000, value: 50 },
    ];
    const box = { from: 0, to: 100_000, width: 100, height: 10 };
    const path = usagePath(points, box);
    // Each of the first three is the mean of all three: 50, drawn at half height.
    expect(path).toBe("M0.0 5.0Q5.0 5.0 7.5 5.0L10.0 5.0M100.0 5.0");
    expect(usageBridgePath(points, box)).toBe("M10.0 5.0C55.0 5.0 55.0 5.0 100.0 5.0");
  });
});
