import {
  makeSecretSaveHold,
  SECRET_SAVE_HOLD_MS,
  secretSaveHoldHint,
  secretSubmitLabel,
  type SecretSaveHoldPhase,
} from "@t3tools/client-runtime/secret-request";
import { useGT, useMessages } from "gt-react";
import { MoreHorizontalIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { useOwnerWindow } from "../../lib/ownerWindow";

const SENT_FEEDBACK_MS = 900;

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
  const holdTimer = useRef<number | null>(null);
  const [sent, setSent] = useState(false);
  const stopHold = () => {
    if (holdTimer.current !== null) view.clearTimeout(holdTimer.current);
    holdTimer.current = null;
    pointer.current = null;
    hold.cancel();
  };

  // Cancel an in-progress pointer gesture when its window loses focus or the card is disabled.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep DOM cancellation listeners and the hold timer scoped to the enabled card and its window.
  useEffect(() => {
    const cancel = () => {
      if (holdTimer.current !== null) view.clearTimeout(holdTimer.current);
      holdTimer.current = null;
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
      if (holdTimer.current !== null) view.clearTimeout(holdTimer.current);
      holdTimer.current = null;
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
            if (!props.canRemember) return;
            // A complete hold sends at once, with the values typed when the hold began.
            const submit = props.onSubmit;
            holdTimer.current = view.setTimeout(() => {
              holdTimer.current = null;
              pointer.current = null;
              hold.ready();
              if (!hold.finish()) return;
              setSent(true);
              view.setTimeout(() => setSent(false), SENT_FEEDBACK_MS);
              submit(true);
            }, SECRET_SAVE_HOLD_MS);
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
              stopHold();
            }
          }}
          onPointerUp={(event) => {
            if (pointer.current !== event.pointerId) return;
            if (holdTimer.current !== null) view.clearTimeout(holdTimer.current);
            holdTimer.current = null;
            pointer.current = null;
            // Released before the hold completed: send once without saving.
            if (hold.finish() !== null && !props.disabled) props.onSubmit(false);
          }}
          onPointerCancel={stopHold}
          onLostPointerCapture={stopHold}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            if (!props.disabled && event.detail === 0) {
              stopHold();
              props.onSubmit(false);
            }
          }}
        >
          {props.canRemember && sent ? (
            <span aria-hidden className="relative grid size-3.5 place-items-center">
              <span className="absolute inset-0 rounded-full border border-current opacity-0 motion-safe:animate-step-ping" />
              <svg className="size-3.5" viewBox="0 0 20 20" fill="none">
                <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" />
                <path
                  d="M6.5 10.5 9 13l4.5-5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray="12"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="motion-safe:animate-check-draw"
                />
              </svg>
            </span>
          ) : props.canRemember ? (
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
              {secretSubmitLabel(props.canRemember && sent, m)}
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
        <p id={hintId} className="text-xs text-muted-foreground">
          {m(secretSaveHoldHint)}
        </p>
      ) : null}
    </div>
  );
}
