import type { LegendListRef } from "@legendapp/list/react";
import type { RunId } from "@t3tools/contracts";
import { use, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { getDocumentActivity, subscribeDocumentActivity } from "../../lib/documentActivity";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { HiddenThreadContext } from "./backgroundThread";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import type { MessagesTimelineHistoryControls } from "./MessagesTimeline";
import { CHAT_TIMELINE_ANCHOR_OFFSET } from "./timelineScrollAnchoring";
import type { TimelineViewport } from "./timelineViewport";

// Visiting a thread advances the server watermark even when only the tail is in
// view. Freeze it on entry, then advance by turn item ordinal in this tab.
type ReplyCursor = string | number | null;

function openingCursor(view: Window, key: string, visitedAt: string | null): ReplyCursor {
  try {
    const raw = view.sessionStorage.getItem(key);
    if (raw === null) return visitedAt;
    const saved: unknown = JSON.parse(raw);
    if (saved === null || typeof saved === "string" || typeof saved === "number") return saved;
  } catch {}
  return visitedAt;
}

function replyTarget(rows: ReadonlyArray<MessagesTimelineRow>, cursor: ReplyCursor) {
  let target;
  let newerRunId: RunId | null = null;
  const visited = typeof cursor === "string" ? Date.parse(cursor) : NaN;
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    if (row?.kind !== "message" || row.message.role !== "assistant") continue;
    const item = row.projectedItem?.item;
    if (
      item?.type !== "assistant_message" ||
      item.phase === "commentary" ||
      item.delivery === "async" ||
      (item.runId != null && item.runId === newerRunId && item.phase !== "final_answer") ||
      (!row.message.streaming && !row.message.text.trim() && !row.message.attachments?.length)
    )
      continue;
    newerRunId = item.runId;
    const unread =
      typeof cursor === "number"
        ? item.ordinal > cursor
        : !Number.isFinite(visited) || Date.parse(row.message.updatedAt) > visited;
    if (target && !unread) break;
    target = { index, id: row.id, ordinal: item.ordinal, streaming: row.message.streaming, unread };
    if (!unread) break;
  }
  return target;
}

// A detached jump can leave a gap in front of the first loaded unread reply.
// Only the reader's click should fetch pages, never opening a thread.
function earlierPage(
  history: MessagesTimelineHistoryControls | undefined,
  rows: ReadonlyArray<MessagesTimelineRow>,
  cursor: ReplyCursor,
  ordinal: number,
) {
  if (!history) return null;
  const gap = history.gaps?.findLast((seam) => seam.ordinal <= ordinal);
  if (!gap && !history.hasMoreHistory) return null;
  const first = rows.find(
    (row) =>
      row.kind === "message" &&
      row.projectedItem &&
      (!gap || row.projectedItem.item.ordinal >= gap.ordinal),
  );
  if (first?.kind !== "message" || !first.projectedItem) return null;
  if (
    typeof cursor === "number"
      ? first.projectedItem.item.ordinal <= cursor + 1
      : cursor !== null && Date.parse(first.createdAt) <= Date.parse(cursor)
  )
    return null;
  if (gap) return { id: gap.seamItemId, load: () => history.onLoadGap?.(gap.seamItemId) };
  return { id: rows[0]!.id, load: () => history.onLoadEarlier() };
}

export type ReplyJump = {
  readonly unread: boolean;
  readonly direction: "up" | "down";
  readonly loading: boolean;
  readonly jump: () => void;
};

export function useReplyJump({
  threadKey,
  visitedAt,
  rows,
  listRef,
  bottomInset,
  enabled,
  viewportRef,
  history,
}: {
  threadKey: string;
  visitedAt: string | null | undefined;
  rows: ReadonlyArray<MessagesTimelineRow>;
  listRef: RefObject<LegendListRef | null>;
  bottomInset: number;
  enabled: boolean;
  viewportRef: RefObject<TimelineViewport | null>;
  history: MessagesTimelineHistoryControls | undefined;
}) {
  const view = useOwnerWindow();
  const hidden = use(HiddenThreadContext);
  const key = visitedAt === undefined ? null : `t4:reply-position:${threadKey}`;
  const initial = () => ({ key, cursor: key ? openingCursor(view, key, visitedAt ?? null) : null });
  const [position, setPosition] = useState(initial);
  if (position.key !== key) setPosition(initial());
  const target = enabled && key && !hidden ? replyTarget(rows, position.cursor) : undefined;
  const page = target?.unread ? earlierPage(history, rows, position.cursor, target.ordinal) : null;
  const [measured, setMeasured] = useState<{
    threadKey: string;
    id: string;
    side: "up" | "down" | "visible";
  } | null>(null);
  const side = page
    ? "up"
    : measured?.threadKey === threadKey && measured.id === target?.id
      ? measured.side
      : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the reading boundary across thread switches and reloads without storing message bodies
  useEffect(() => {
    if (position.key === null) return;
    try {
      view.sessionStorage.setItem(position.key, JSON.stringify(position.cursor));
    } catch {}
  }, [position, view]);

  const measure = useStableCallback((scroll: number) => {
    const state = listRef.current?.getState();
    if (page || !target || !state || state.data !== rows || state.scrollLength <= 0) return;
    const y = state.positionAtIndex(target.index);
    if (y === undefined) return;
    const top = y - scroll;
    const beforeViewport = top + (state.sizeAtIndex(target.index) ?? 0) <= 0;
    const next =
      !target.unread && beforeViewport
        ? null
        : top < -2
          ? "up"
          : top > state.scrollLength - bottomInset - 36
            ? "down"
            : "visible";
    if (next !== side) setMeasured(next ? { threadKey, id: target.id, side: next } : null);
  });

  const reading = side === "visible" && target?.unread && !target.streaming ? target.ordinal : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only a reply beginning visible in the focused window long enough to read advances the cursor
  useEffect(() => {
    if (reading === null || key === null) return;
    let timer: number | undefined;
    const update = () => {
      view.clearTimeout(timer);
      const activity = getDocumentActivity(view);
      if (activity.visible && activity.focused) {
        timer = view.setTimeout(() => setPosition({ key, cursor: reading }), 700);
      }
    };
    const unsubscribe = subscribeDocumentActivity(update, view);
    update();
    return () => {
      unsubscribe();
      view.clearTimeout(timer);
    };
  }, [reading, view, key]);

  const pending = useRef<{ key: string; page: string } | null>(null);
  const jumping = useRef<{ threadKey: string } | null>(null);
  const isJumping = useStableCallback(() => jumping.current?.threadKey === threadKey);
  const advance = useStableCallback(() => {
    const list = listRef.current;
    if (!key || !target || !list || list.getState().data !== rows) return;
    if (page) {
      pending.current = { key, page: page.id };
      void page.load();
      return;
    }
    pending.current = null;
    const jump = { threadKey };
    jumping.current = jump;
    void list
      .scrollToIndex({
        index: target.index,
        animated: false,
        viewPosition: 0,
        viewOffset: CHAT_TIMELINE_ANCHOR_OFFSET,
      })
      .then(() => {
        // A native scroll event from this jump can arrive one frame after the list resolves.
        view.requestAnimationFrame(() => {
          if (jumping.current === jump) jumping.current = null;
        });
      });
  });
  const pageId = page?.id;
  const targetId = target?.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- let the list measure a fetched page before continuing an explicit jump
  useLayoutEffect(() => {
    const request = pending.current;
    let frame: number | undefined;
    if (request) {
      if (request.key !== key || !targetId || (history?.error && !history.loading)) {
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
  }, [key, targetId, history?.error, history?.loading, pageId, advance, viewportRef, view]);

  const jump = () => {
    viewportRef.current?.navigate({ releasesFollow: true });
    advance();
  };
  const reply: ReplyJump | null =
    target && side && side !== "visible" && (target.unread || side === "up")
      ? { unread: target.unread, direction: side, jump, loading: !!page && !!history?.loading }
      : null;
  return { reply, measure, isJumping, targetId: page ? undefined : targetId };
}
