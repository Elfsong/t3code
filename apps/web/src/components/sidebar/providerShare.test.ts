import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { providerShares } from "./providerShare";

const claude = ProviderInstanceId.make("claudeAgent");
const codex = ProviderInstanceId.make("codex");
const startedAt = DateTime.makeUnsafe("2026-12-10T00:00:00Z");
const run = (providerInstanceId: ProviderInstanceId, started = true) => ({
  providerInstanceId,
  startedAt: started ? startedAt : null,
});

describe("providerShares", () => {
  it("splits by started turns", () => {
    expect(
      providerShares([claude, codex], [run(claude), run(claude), run(claude), run(codex)]),
    ).toEqual([
      { instanceId: claude, share: 0.75 },
      { instanceId: codex, share: 0.25 },
    ]);
  });

  it("ignores queued turns, so an AI just switched to is empty", () => {
    expect(providerShares([claude, codex], [run(claude), run(codex, false)])).toEqual([
      { instanceId: claude, share: 1 },
      { instanceId: codex, share: 0 },
    ]);
  });

  it("fills a lone AI and leaves several unknown until their turns load", () => {
    expect(providerShares([claude], null)).toEqual([{ instanceId: claude, share: 1 }]);
    expect(providerShares([claude, codex], null).map(({ share }) => share)).toEqual([null, null]);
  });
});
