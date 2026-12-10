import { assert, describe, it } from "@effect/vitest";

import { parseHostSpecs, parseMlxWorkerList } from "./gpuWorkers.ts";

describe("parseHostSpecs", () => {
  // A cgroup v1 container: it sees its host's 256 processors and 2 TB, and may use 8 and 32 GB.
  it("reports what the container may use, not what its host has", () => {
    const stdout = [
      "t4-cpus=256",
      "t4-cpu-max=",
      "t4-cpu-quota=800000",
      "t4-cpu-period=100000",
      "t4-mem-kb=2112888832",
      "t4-mem-bytes=",
      "t4-mem-max=",
      "t4-mem-limit=34359738368",
      "t4-gpus=NVIDIA B200;NVIDIA B200;",
    ].join("\n");

    assert.deepEqual(parseHostSpecs(stdout), { cpu: 8, memoryGb: 32, gpu: "2 × NVIDIA B200" });
    assert.deepEqual(parseHostSpecs("t4-cpus=4\nt4-cpu-max=max 100000\nt4-mem-max=max\n"), {
      cpu: 4,
      memoryGb: null,
      gpu: null,
    });
    assert.isNull(parseHostSpecs(""));
  });
});

describe("parseMlxWorkerList", () => {
  // The webshell column carries a login secret, and a CPU-only worker leaves its GPU type empty.
  it("reads workers by column and leaves the webshell link behind", () => {
    const stdout = [
      "t4-user=tiger",
      "id       cpu  mem  gpu  gpuType      podIP                 port   createdAt            webshell",
      "1000001  30   350  1    NVIDIA-B200  fd00::18              10540  2026-12-10 16:20:01  https://example.com/shell?code=secret",
      "1000002  4    8    0                 10.1.2.3              9000   2026-12-10 16:25:01  https://example.com/shell?code=secret",
      "",
    ].join("\n");

    assert.deepEqual(parseMlxWorkerList(stdout), [
      {
        id: "1000001",
        hostname: "fd00::18",
        port: 10540,
        username: "tiger",
        cpu: 30,
        memoryGb: 350,
        gpuCount: 1,
        gpuType: "NVIDIA-B200",
      },
      {
        id: "1000002",
        hostname: "10.1.2.3",
        port: 9000,
        username: "tiger",
        cpu: 4,
        memoryGb: 8,
        gpuCount: 0,
        gpuType: null,
      },
    ]);
  });
});
