import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { SWARM_BOARD_POST_MAX_CHARS } from "@t3tools/contracts/swarmBoard";
import { T, useGT } from "gt-react";
import { SendHorizontalIcon } from "lucide-react";
import { useState } from "react";

import { RelativeTime } from "~/components/RelativeTime";
import { cn } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { swarmBoardEnvironment } from "~/state/swarmBoard";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toastManager } from "../ui/toast";

/** The swarm's shared board: what members told each other, and a way to tell them something. */
export function SwarmBoardSection({
  threadRef,
  swarm = false,
}: {
  readonly threadRef: ScopedThreadRef;
  /** The thread started a swarm: the board is named even before anyone posts. */
  readonly swarm?: boolean;
}) {
  const gt = useGT();
  const { environmentId, threadId } = threadRef;
  const board = useEnvironmentQuery(
    swarmBoardEnvironment.posts({ environmentId, input: { threadId } }),
  );
  const post = useAtomCommand(swarmBoardEnvironment.post, { reportFailure: false });
  const canPost = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  // A server without boards (an older or upstream one) fails the subscription: show nothing.
  if (board.data === null) return null;
  const posts = board.data;

  const send = async () => {
    const text = draft.trim();
    if (text === "" || sending) return;
    setSending(true);
    const result = await post({ environmentId, input: { threadId, text } });
    setSending(false);
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: gt`Could not post to the board` });
      return;
    }
    setDraft("");
  };

  return (
    <section
      aria-label={gt`Swarm board`}
      data-testid="swarm-board"
      className="flex max-h-[55%] min-h-0 shrink-0 flex-col border-t border-border/60"
    >
      {posts.length === 0 && !swarm ? null : (
        <header className="flex items-center justify-between px-2.5 pt-2 pb-1 text-2xs font-medium text-muted-foreground">
          <span>
            <T>Board</T>
          </span>
          <span className="tabular-nums">{posts.length}</span>
        </header>
      )}
      {posts.length === 0 && swarm ? (
        <p className="m-0 px-2.5 pb-2 text-xs text-muted-foreground">
          <T>Nothing posted yet. Members post here what the others need to know.</T>
        </p>
      ) : null}
      {posts.length === 0 ? null : (
        <ol className="m-0 flex min-h-0 list-none flex-col-reverse gap-2 overflow-y-auto px-2.5 pb-2">
          {posts.toReversed().map((entry) => (
            <li key={entry.seq} className="min-w-0 text-xs">
              <div className="flex items-baseline gap-1.5 text-2xs text-muted-foreground">
                <span className="tabular-nums">#{entry.seq}</span>
                <span className="min-w-0 truncate font-medium text-foreground">
                  {entry.authorThreadId === null ? <T>You</T> : entry.authorName}
                </span>
                <span className="shrink-0">
                  <RelativeTime timestamp={entry.createdAt} />
                </span>
              </div>
              <p className="m-0 break-words whitespace-pre-wrap">{entry.text}</p>
            </li>
          ))}
        </ol>
      )}
      {canPost ? (
        <form
          className={cn(
            "flex items-center gap-1.5 p-1.5",
            (posts.length > 0 || swarm) && "border-t border-border/60",
          )}
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Input
            size="sm"
            value={draft}
            maxLength={SWARM_BOARD_POST_MAX_CHARS}
            aria-label={gt`Post to the board`}
            placeholder={gt`Post to the board. @name wakes a member`}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button
            type="submit"
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Post`}
            disabled={sending || draft.trim() === ""}
          >
            <SendHorizontalIcon aria-hidden className="size-3.5" />
          </Button>
        </form>
      ) : null}
    </section>
  );
}
