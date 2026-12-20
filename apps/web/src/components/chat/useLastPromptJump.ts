import type { LegendListRef } from "@legendapp/list/react";
import { use, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

import { useStableCallback } from "../../hooks/useStableCallback";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { HiddenThreadContext } from "./backgroundThread";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import type { MessagesTimelineHistoryControls } from "./MessagesTimeline";
import { CHAT_TIMELINE_ANCHOR_OFFSET } from "./timelineScrollAnchoring";
import type { TimelineViewport } from "./timelineViewport";
import { lastUserMessageRowIndex } from "./useTimelinePositionRestore";

export type LastPromptJump = {
  readonly direction: "up" | "down";
  readonly loading: boolean;
  readonly jump: () => void;
};

export function useLastPromptJump({
  threadKey,
  rows,
  listRef,
  bottomInset,
  enabled,
  viewportRef,
  history,
}: {
  threadKey: string;
  rows: ReadonlyArray<MessagesTimelineRow>;
  listRef: RefObject<LegendListRef | null>;
  bottomInset: number;
  enabled: boolean;
  viewportRef: RefObject<TimelineViewport | null>;
  history: MessagesTimelineHistoryControls | undefined;
}) {
  const view = useOwnerWindow();
  const hidden = use(HiddenThreadContext);
  const available = enabled && !hidden;
  const index = available ? lastUserMessageRowIndex(rows) : -1;
  const row = rows[index];
  const targetId = row?.id;
  const ordinal = row?.kind === "message" ? row.projectedItem?.item.ordinal : undefined;
  // A skipped span after the loaded prompt can contain a newer one.
  const gap =
    available && history?.onLoadGap && (row === undefined || ordinal !== undefined)
      ? history.gaps?.findLast((seam) => ordinal === undefined || seam.ordinal > ordinal)
      : undefined;
  const page = gap
    ? { id: gap.seamItemId, load: () => history?.onLoadGap?.(gap.seamItemId) }
    : available && row === undefined && history?.hasMoreHistory && rows[0]
      ? { id: rows[0].id, load: () => history.onLoadEarlier() }
      : null;

  const [measured, setMeasured] = useState<{
    threadKey: string;
    id: string;
    side: "up" | "down" | "visible";
  } | null>(null);
  const side = page
    ? "up"
    : measured?.threadKey === threadKey && measured.id === targetId
      ? measured.side
      : null;
  const measure = useStableCallback((scroll: number) => {
    const state = listRef.current?.getState();
    if (page || targetId === undefined || !state || state.data !== rows || state.scrollLength <= 0)
      return;
    const y = state.positionAtIndex(index);
    if (y === undefined) return;
    const top = y - scroll;
    const next = top < -2 ? "up" : top > state.scrollLength - bottomInset - 36 ? "down" : "visible";
    if (next !== side) setMeasured({ threadKey, id: targetId, side: next });
  });

  const pending = useRef<{ threadKey: string; page: string } | null>(null);
  const jumping = useRef<{ threadKey: string } | null>(null);
  const isJumping = useStableCallback(() => jumping.current?.threadKey === threadKey);
  const advance = useStableCallback(() => {
    const list = listRef.current;
    if (!available || !list || list.getState().data !== rows) return;
    if (page) {
      pending.current = { threadKey, page: page.id };
      void page.load();
      return;
    }
    pending.current = null;
    if (index < 0) return;
    const jump = { threadKey };
    jumping.current = jump;
    const release = viewportRef.current?.holdProgrammaticScroll();
    void list
      .scrollToIndex({
        index,
        animated: false,
        viewPosition: 0,
        viewOffset: CHAT_TIMELINE_ANCHOR_OFFSET,
      })
      .finally(() => {
        view.requestAnimationFrame(() => {
          release?.();
          if (jumping.current === jump) jumping.current = null;
        });
      });
  });
  const pageId = page?.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- continue an explicit jump after the list lays out the history page
  useLayoutEffect(() => {
    const request = pending.current;
    let frame: number | undefined;
    if (request) {
      if (request.threadKey !== threadKey || !available || (history?.error && !history.loading)) {
        pending.current = null;
      } else if (!history?.loading && request.page !== pageId) {
        frame = view.requestAnimationFrame(() => {
          if (pending.current === request) advance();
        });
      }
    }
    if (!pageId && !request) return;
    const unsubscribe = viewportRef.current?.subscribe(() => {
      pending.current = null;
    });
    return () => {
      unsubscribe?.();
      if (frame !== undefined) view.cancelAnimationFrame(frame);
    };
  }, [threadKey, available, history?.error, history?.loading, pageId, advance, viewportRef, view]);

  const prompt: LastPromptJump | null =
    side && side !== "visible"
      ? {
          direction: side,
          loading: !!page && !!history?.loading,
          jump: () => {
            flushSync(() => viewportRef.current?.navigate({ releasesFollow: true }));
            advance();
          },
        }
      : null;
  return { prompt, measure, isJumping, targetId: page ? undefined : targetId };
}
