import { expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";

import { act, fakeTimers, render } from "../../../test/render";
import { SECRET_SAVE_HOLD_MS } from "@t3tools/client-runtime/secret-request";
import { SecretSubmitButton } from "./SecretSubmitButton";

it("remembers as soon as a hold completes, or from the menu", async () => {
  const submit = vi.fn();
  const content = (canRemember = true, disabled = false) => (
    <form onSubmit={(event) => event.preventDefault()}>
      <SecretSubmitButton canRemember={canRemember} disabled={disabled} onSubmit={submit} />
    </form>
  );
  await using screen = await render(content());
  const button = screen.getByRole("button", { name: "Use once", exact: true });
  await button.click();
  expect(submit.mock.calls).toEqual([[false]]);
  await userEvent.keyboard("{Enter}");
  expect(submit.mock.calls).toEqual([[false], [false]]);

  const timers = fakeTimers();
  try {
    await button.hover();
    await commands.pointerDown();
    await act(() => vi.advanceTimersByTimeAsync(SECRET_SAVE_HOLD_MS - 1));
    expect(submit).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(submit.mock.calls.at(-1)).toEqual([true]);
    expect(submit).toHaveBeenCalledTimes(3);
    await expect
      .element(screen.getByRole("button", { name: "Save and use", exact: true }))
      .toBeVisible();
    await commands.pointerUp();
    expect(submit).toHaveBeenCalledTimes(3);
    await act(() => vi.advanceTimersByTimeAsync(SECRET_SAVE_HOLD_MS));

    await button.hover();
    await commands.pointerDown();
    await act(() => vi.advanceTimersByTimeAsync(SECRET_SAVE_HOLD_MS / 2));
    await commands.resetPointer();
    await act(() => vi.advanceTimersByTimeAsync(SECRET_SAVE_HOLD_MS));
    await commands.pointerUp();
    expect(submit).toHaveBeenCalledTimes(3);

    await button.hover();
    await commands.pointerDown();
    await userEvent.keyboard("{Escape}");
    await act(() => vi.advanceTimersByTimeAsync(SECRET_SAVE_HOLD_MS));
    await commands.pointerUp();
    expect(submit).toHaveBeenCalledTimes(3);

    await button.hover();
    await commands.pointerDown();
    await act(() => {
      window.dispatchEvent(new Event("blur"));
      return vi.advanceTimersByTimeAsync(SECRET_SAVE_HOLD_MS);
    });
    await commands.pointerUp();
    expect(submit).toHaveBeenCalledTimes(3);

    await button.hover();
    await commands.pointerDown();
    await screen.rerender(content(true, true));
    await act(() => vi.advanceTimersByTimeAsync(SECRET_SAVE_HOLD_MS));
    await commands.pointerUp();
    expect(submit).toHaveBeenCalledTimes(3);
  } finally {
    await commands.pointerUp();
    timers[Symbol.dispose]();
  }

  await screen.rerender(content());
  await screen.getByRole("button", { name: "Secret options" }).click();
  await page.getByRole("menuitem", { name: "Save and use" }).click();
  expect(submit.mock.calls.at(-1)).toEqual([true]);
  expect(submit).toHaveBeenCalledTimes(4);

  await screen.rerender(content(false));
  await expect
    .element(screen.getByRole("button", { name: "Secret options" }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Use once", exact: true }).click();
  expect(submit.mock.calls.at(-1)).toEqual([false]);
});
