import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import type { SidebarProviderEntry } from "./SidebarThreadRow";
import { ProviderBall } from "./ThreadProviderBalls";

const entry = (driver: string) =>
  ({
    instanceId: ProviderInstanceId.make(driver),
    driverKind: ProviderDriverKind.make(driver),
    displayName: driver,
  }) as unknown as SidebarProviderEntry;

describe("ProviderBall", () => {
  it("fills to the share, keeping a small one visible and an unused one empty", async () => {
    await page.viewport(400, 200);
    await using screen = await render(
      <div data-testid="balls" className="flex gap-1 p-4">
        {[
          ["claudeAgent", 0.7],
          ["codex", 0.25],
          ["antigravity", 0.01],
          ["cursor", 0],
          ["claudeAgent", 1],
        ].map(([driver, share]) => (
          <ProviderBall
            key={`${driver}-${share}`}
            entry={entry(driver as string)}
            share={share as number}
            showBadge={false}
          />
        ))}
      </div>,
    );
    const row = screen.getByTestId("balls");
    await expect.element(row).toBeVisible();
    const heights = [...row.element().querySelectorAll<HTMLElement>("[style*=height]")].map(
      (water) => water.style.height,
    );
    expect(heights).toEqual(["70%", "25%", "14%", "0%", "100%"]);
  });
});
