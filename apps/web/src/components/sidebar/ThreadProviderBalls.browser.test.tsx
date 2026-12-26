import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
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
  it("renders a circular icon without water-level fill", async () => {
    await page.viewport(400, 200);
    await using screen = await render(
      <div data-testid="balls" className="flex gap-1 p-4">
        {["claudeAgent", "codex", "antigravity", "cursor"].map((driver) => (
          <ProviderBall key={driver} entry={entry(driver)} showBadge={false} />
        ))}
      </div>,
    );
    const row = screen.getByTestId("balls");
    await expect.element(row).toBeVisible();
    expect(row.element().children).toHaveLength(4);
    expect(row.element().querySelectorAll("[style*=height]")).toHaveLength(0);
  });
});
