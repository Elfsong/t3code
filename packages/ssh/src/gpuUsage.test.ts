import { describe, expect, it } from "vite-plus/test";

import { parseGpuUsage } from "./gpuUsage.ts";

describe("parseGpuUsage", () => {
  it("reads finished samples and leaves out the one still arriving", () => {
    const usage = parseGpuUsage(
      [
        "t4-at=1797057240",
        "0, NVIDIA H100 80GB HBM3, 37, 1024, 81559",
        "1, NVIDIA H100 80GB HBM3, [N/A], 2048, 81559",
        "t4-end",
        "t4-at=1797057245",
        "0, NVIDIA H100 80GB HBM3, 90, 4096, 81559",
      ].join("\n"),
    );
    expect(usage.available).toBe(true);
    expect(usage.devices).toEqual([
      { index: 0, name: "NVIDIA H100 80GB HBM3", memoryTotalMb: 81559 },
      { index: 1, name: "NVIDIA H100 80GB HBM3", memoryTotalMb: 81559 },
    ]);
    expect(usage.samples).toEqual([
      {
        at: 1797057240000,
        readings: [
          { utilization: 37, memoryUsedMb: 1024 },
          { utilization: 0, memoryUsedMb: 2048 },
        ],
      },
    ]);
  });

  it("knows a machine without GPUs from one that has not answered", () => {
    expect(parseGpuUsage("t4-gpu=none\n").available).toBe(false);
    expect(parseGpuUsage("").available).toBeNull();
  });
});
