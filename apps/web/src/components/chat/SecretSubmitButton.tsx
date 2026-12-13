import {
  makeSecretSaveHold,
  SECRET_SAVE_HOLD_MS,
  secretSaveHoldHint,
  secretSaveReleaseHint,
  secretSubmitLabel,
  type SecretSaveHoldPhase,
} from "@t3tools/client-runtime/secret-request";
import { useGT, useMessages } from "gt-react";
import { MoreHorizontalIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { useOwnerWindow } from "../../lib/ownerWindow";

export function SecretSubmitButton(props: {
  readonly canRemember: boolean;
  readonly disabled: boolean;
  readonly onSubmit: (remember: boolean) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const hintId = useId();
  const view = useOwnerWindow();
  const [phase, setPhase] = useState<SecretSaveHoldPhase>("idle");
  const [hold] = useState(() => makeSecretSaveHold(setPhase));
  const pointer = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Arm the browser hold timer only while the pointer gesture is active, and clear it on cancellation or unmount.
  useEffect(() => {
    if (phase !== "holding") return;
    const timer = view.setTimeout(() => hold.ready(), SECRET_SAVE_HOLD_MS);
    return () => view.clearTimeout(timer);
  }, [phase, hold, view]);

  // Cancel an in-progress pointer gesture when its window loses focus or the card is disabled.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep DOM cancellation listeners and the hold timer scoped to the enabled card and its window.
  useEffect(() => {
    const cancel = () => {
      pointer.current = null;
      hold.cancel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    const owner = view.document;
    if (props.disabled || !props.canRemember) cancel();
    view?.addEventListener("blur", cancel);
    owner.addEventListener("visibilitychange", cancel);
    owner.addEventListener("keydown", onKeyDown);
    return () => {
      hold.dispose();
      view?.removeEventListener("blur", cancel);
      owner.removeEventListener("visibilitychange", cancel);
      owner.removeEventListener("keydown", onKeyDown);
    };
  }, [hold, view, props.disabled, props.canRemember]);

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-1">
        <Button
          type="submit"
          disabled={props.disabled}
          aria-describedby={props.canRemember ? hintId : undefined}
          onPointerDown={(event) => {
            if (props.disabled || event.button !== 0 || !event.isPrimary) return;
            pointer.current = event.pointerId;
            event.currentTarget.setPointerCapture(event.pointerId);
            hold.start();
          }}
          onPointerMove={(event) => {
            if (pointer.current !== event.pointerId) return;
            const rect = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < rect.left ||
              event.clientX > rect.right ||
              event.clientY < rect.top ||
              event.clientY > rect.bottom
            ) {
              pointer.current = null;
              hold.cancel();
            }
          }}
          onPointerUp={(event) => {
            if (pointer.current !== event.pointerId) return;
            pointer.current = null;
            const remember = hold.finish();
            if (!props.disabled && remember !== null) {
              props.onSubmit(props.canRemember && remember);
            }
          }}
          onPointerCancel={() => {
            pointer.current = null;
            hold.cancel();
          }}
          onLostPointerCapture={() => {
            pointer.current = null;
            hold.cancel();
          }}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            if (!props.disabled && event.detail === 0) {
              pointer.current = null;
              hold.cancel();
              props.onSubmit(false);
            }
          }}
        >
          {props.canRemember ? (
            <svg aria-hidden className="size-3.5 -rotate-90" viewBox="0 0 20 20" fill="none">
              <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" opacity="0.3" />
              <circle
                cx="10"
                cy="10"
                r="8"
                pathLength="100"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray="100"
                strokeDashoffset={phase === "idle" ? 100 : 0}
                className={
                  phase === "holding"
                    ? "transition-[stroke-dashoffset] ease-linear motion-reduce:transition-none"
                    : undefined
                }
                style={{
                  transitionDuration: phase === "holding" ? `${SECRET_SAVE_HOLD_MS}ms` : "0ms",
                }}
              />
            </svg>
          ) : null}
          <span className="grid">
            <span className="invisible col-start-1 row-start-1" aria-hidden>
              {secretSubmitLabel(true, m)}
            </span>
            <span className="col-start-1 row-start-1">
              {secretSubmitLabel(props.canRemember && phase === "ready", m)}
            </span>
          </span>
        </Button>
        {props.canRemember ? (
          <Menu>
            <MenuTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon"
                  disabled={props.disabled}
                  aria-label={gt`Secret options`}
                />
              }
            >
              <MoreHorizontalIcon aria-hidden />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => props.onSubmit(true)}>{secretSubmitLabel(true, m)}</MenuItem>
            </MenuPopup>
          </Menu>
        ) : null}
      </div>
      {props.canRemember ? (
        <p id={hintId} className="grid text-xs text-muted-foreground" aria-live="polite">
          <span className="invisible col-start-1 row-start-1" aria-hidden>
            {m(secretSaveReleaseHint)}
          </span>
          <span className="col-start-1 row-start-1">
            {m(phase === "ready" ? secretSaveReleaseHint : secretSaveHoldHint)}
          </span>
        </p>
      ) : null}
    </div>
  );
}
