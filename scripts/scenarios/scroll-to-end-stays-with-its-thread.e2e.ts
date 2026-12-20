/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "A conversation opens at its end and jumps to its last prompt on request",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo");
    const seed = (title: string) =>
      t3.thread({
        project,
        title,
        messages: Array.from({ length: 8 }, (_, index) => `${title} note ${index + 1}`),
      });
    const incoming = await seed("Reading notes");
    const outgoing = await seed("Other notes");

    await browser.emulateMedia({ reducedMotion: "reduce" });
    await browser.setViewport({ width: 1280, height: 480 });
    await t3.open(incoming);
    const end = screen.getByRole("button", /^Scroll to end/);
    const scroller = ".messages-timeline-scroll";
    const scrollUp = async () => {
      const area = await browser.evaluate((selector) => {
        const rect = document.querySelector(selector)!.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + 150 };
      }, scroller);
      await browser.mouse.move(area.x, area.y);
      await browser.mouse.wheel(0, -900);
      await end.waitFor();
    };
    const open = async (threadId: string, title: string) => {
      await browser.locator(`[data-sidebar-row$=":${threadId}"]`).click();
      await screen.getByRole("textbox", `Message ${title}`, { exact: true }).waitFor();
    };

    await screen.getByText("Reading notes note 8", { exact: true }).first().waitFor();
    await scrollUp();
    await open(outgoing.threadId, "Other notes");
    await screen.getByText("Other notes note 8", { exact: true }).first().waitFor();
    await scrollUp();

    await browser.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>("[data-scroll-to-end]")!;
      const requestFrame = window.requestAnimationFrame;
      const cancelFrame = window.cancelAnimationFrame;
      const held = new Map<number, FrameRequestCallback>();
      let nextId = -1;
      window.requestAnimationFrame = (callback) => {
        const id = nextId--;
        held.set(id, callback);
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        if (id < 0) held.delete(id);
        else cancelFrame.call(window, id);
      };
      try {
        button.click();
      } finally {
        window.requestAnimationFrame = requestFrame;
      }
      document.addEventListener(
        "release-scroll-to-end",
        () => {
          window.cancelAnimationFrame = cancelFrame;
          for (const callback of held.values()) window.requestAnimationFrame(callback);
        },
        { once: true },
      );
      return null;
    });
    await open(incoming.threadId, "Reading notes");
    const distanceFromEnd = () =>
      browser.evaluate((selector) => {
        const element = document.querySelector(selector)!;
        return element.scrollHeight - element.clientHeight - element.scrollTop;
      }, scroller);
    const prompt = screen.getByRole("button", "Jump to last prompt");
    await expect.poll(distanceFromEnd).toBeLessThanOrEqual(1);
    await app.screenshot("opened-at-end");
    await scrollUp();
    const reading = await distanceFromEnd();
    expect(reading).toBeGreaterThan(100);
    await browser.evaluate(() => {
      document.dispatchEvent(new Event("release-scroll-to-end"));
      return new Promise<null>((resolve) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
        );
      });
    });

    const distance = await distanceFromEnd();
    expect(Math.abs(distance - reading)).toBeLessThan(4);
    await prompt.waitFor();
    await app.screenshot("last-prompt-pill");
    await prompt.tap();
    await screen.getByText("Reading notes note 8", { exact: true }).first().waitFor();
    await app.screenshot("jumped-to-last-prompt");
  },
);
