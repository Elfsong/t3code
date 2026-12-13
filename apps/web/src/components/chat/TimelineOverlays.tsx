import { T } from "gt-react";
import { ChevronDownIcon, ChevronsDownIcon, ChevronUpIcon, PaperclipIcon } from "lucide-react";

import { Button } from "../ui/button";
import type { ReplyJump } from "./useReplyJump";

export function WorkspaceFileDropOverlay() {
  return (
    <div
      className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-primary/[0.035]"
      data-chat-workspace-drop-overlay="true"
    >
      <div
        role="status"
        className="flex items-center gap-2 rounded-full border border-primary/25 bg-background/95 px-4 py-2.5 text-sm font-medium text-foreground shadow-lg"
      >
        <PaperclipIcon className="size-4 text-primary" aria-hidden="true" />
        <T>Drop files to attach</T>
      </div>
    </div>
  );
}

/**
 * Sits `bottom` pixels up, clear of the composer and its attached banners. The summary names
 * what waits at the end of the timeline, which is out of view while it shows.
 */
export function TimelineScrollButtons(props: {
  readonly bottom: number;
  readonly summary: string | null;
  readonly onScrollToEnd: () => void;
  readonly showEnd?: boolean;
  readonly reply?: ReplyJump | null;
}) {
  const { showEnd = true, reply } = props;
  const showReply = reply && (reply.unread || !showEnd);
  const compactEnd = showReply && props.summary === null;
  if (!showEnd && !showReply) return null;
  return (
    <div
      className="chat-scroll-to-bottom pointer-events-none absolute z-30 flex flex-wrap items-center justify-center gap-2 py-1.5"
      style={{ bottom: props.bottom }}
    >
      {showReply && (
        <Button
          data-reply-jump={reply.direction}
          disabled={reply.loading}
          aria-busy={reply.loading || undefined}
          onPointerDown={(event) => event.preventDefault()}
          onClick={reply.jump}
          className="pointer-events-auto"
          size="xs"
          variant="glass"
        >
          {reply.direction === "up" ? (
            <ChevronUpIcon className="size-3.5" />
          ) : (
            <ChevronDownIcon className="size-3.5" />
          )}
          {reply.unread ? <T>First unread reply</T> : <T>Start of reply</T>}
        </Button>
      )}
      {showEnd && (
        <Button
          data-scroll-to-end="true"
          onPointerDown={(event) => event.preventDefault()}
          onClick={props.onScrollToEnd}
          className="pointer-events-auto"
          size={compactEnd ? "icon-xs-pill" : "xs"}
          variant="glass"
        >
          {compactEnd ? (
            <ChevronsDownIcon className="size-3.5" />
          ) : (
            <ChevronDownIcon className="size-3.5" />
          )}
          <span className={compactEnd ? "sr-only" : undefined}>
            <T>Scroll to end</T>
          </span>
          {props.summary === null ? null : (
            <span className="text-muted-foreground">
              <span aria-hidden>· </span>
              {props.summary}
            </span>
          )}
        </Button>
      )}
    </div>
  );
}
