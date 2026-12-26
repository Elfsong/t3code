import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { SwarmBoardError, type SwarmBoardPost } from "@t3tools/contracts/swarmBoard";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SwarmBoardStore from "./SwarmBoardStore.ts";

const SWARM_COORDINATOR_NAME = "coordinator";

/** A member named more often than this in the window still gets the post on the board, unwoken. */
export const SWARM_WAKES_PER_WINDOW = 12;
const SWARM_WAKE_WINDOW_MS = 10 * 60_000;

export interface SwarmMember {
  readonly name: string;
  readonly thread: OrchestrationV2ThreadShell;
}

/** A member's name is its thread title, as the coordinator set it: lowercase, no spaces. */
const swarmMemberName = (title: string): string =>
  title.trim().toLowerCase().replaceAll(/\s+/g, "-");

const MENTION = /(?<![\p{L}\p{N}_@])@([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/gu;

/** The names a post addresses with `@name`, lowercase, each once, without trailing punctuation. */
const swarmMentions = (text: string): ReadonlyArray<string> => [
  ...new Set(
    [...text.matchAll(MENTION)].map((match) => match[1]!.toLowerCase().replace(/[.-]+$/, "")),
  ),
];

/** What a mentioned member receives: the post itself and how to answer. */
const swarmMentionMessage = (post: SwarmBoardPost): string =>
  `[Swarm board #${post.seq}] ${post.authorThreadId === null ? "The user" : `\`${post.authorName}\``} mentioned you:\n\n${post.text}\n\nAnswer on the board with \`swarm_board\` (\`action:"post"\`). Earlier posts: \`action:"read"\`.`;

export class SwarmBoardService extends Context.Service<
  SwarmBoardService,
  {
    /** The swarm a thread belongs to: its family's root and every subagent under it. */
    readonly members: (
      threadId: ThreadId,
    ) => Effect.Effect<
      { readonly rootThreadId: ThreadId; readonly members: ReadonlyArray<SwarmMember> },
      SwarmBoardError
    >;
    readonly read: (threadId: ThreadId) => Effect.Effect<
      {
        readonly posts: ReadonlyArray<SwarmBoardPost>;
        readonly members: ReadonlyArray<SwarmMember>;
      },
      SwarmBoardError
    >;
    readonly changes: (
      threadId: ThreadId,
    ) => Stream.Stream<{ readonly posts: ReadonlyArray<SwarmBoardPost> }, SwarmBoardError>;
    /**
     * Appends a post and wakes each member it names. `deliver` sends the wake-up as the author
     * and says whether it went through, so the caller's own send rules apply.
     */
    readonly post: (input: {
      readonly threadId: ThreadId;
      /** Null when the user posts. */
      readonly authorThreadId: ThreadId | null;
      readonly text: string;
      readonly deliver: (member: SwarmMember, message: string) => Effect.Effect<boolean>;
    }) => Effect.Effect<
      { readonly post: SwarmBoardPost; readonly notWoken: ReadonlyArray<string> },
      SwarmBoardError
    >;
  }
>()("t3/swarm/SwarmBoardService") {}

const make = Effect.gen(function* () {
  const store = yield* SwarmBoardStore.SwarmBoardStore;
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;

  const members = Effect.fn("SwarmBoardService.members")(function* (threadId: ThreadId) {
    const snapshot = yield* threadManagement
      .readShellSnapshot({ location: "active", familyOf: threadId })
      .pipe(
        Effect.flatten,
        Effect.tapError((error) => Effect.logWarning("Could not load the swarm's threads", error)),
        Effect.mapError(
          () => new SwarmBoardError({ message: "Could not load the swarm's threads." }),
        ),
      );
    const self = snapshot.threads.find((thread) => thread.id === threadId);
    if (self === undefined) {
      return yield* new SwarmBoardError({ message: `Thread ${threadId} was not found.` });
    }
    const rootThreadId = self.lineage.rootThreadId;
    return {
      rootThreadId,
      members: snapshot.threads.flatMap((thread): ReadonlyArray<SwarmMember> =>
        thread.id === rootThreadId
          ? [{ name: SWARM_COORDINATOR_NAME, thread }]
          : thread.lineage.relationshipToParent === "subagent" && thread.lineage.sideChat !== true
            ? [{ name: swarmMemberName(thread.title), thread }]
            : [],
      ),
    };
  });

  return SwarmBoardService.of({
    members,
    read: Effect.fn("SwarmBoardService.read")(function* (threadId) {
      const swarm = yield* members(threadId);
      return { posts: yield* store.read(swarm.rootThreadId), members: swarm.members };
    }),
    changes: (threadId) =>
      Stream.unwrap(Effect.map(members(threadId), (swarm) => store.changes(swarm.rootThreadId))),
    post: Effect.fn("SwarmBoardService.post")(function* (input) {
      const swarm = yield* members(input.threadId);
      const author =
        input.authorThreadId === null
          ? null
          : swarm.members.find((member) => member.thread.id === input.authorThreadId);
      if (author === undefined) {
        return yield* new SwarmBoardError({ message: "Only a member of the swarm can post." });
      }
      const named = swarmMentions(input.text);
      const mentioned = swarm.members.filter(
        (member) => named.includes(member.name) && member.thread.id !== input.authorThreadId,
      );
      // Two members that answer each other's mentions would wake each other without end.
      const since = DateTime.toEpochMillis(yield* DateTime.now) - SWARM_WAKE_WINDOW_MS;
      const recent = (yield* store.read(swarm.rootThreadId)).filter(
        (earlier) => Date.parse(earlier.createdAt) >= since,
      );
      const awake = mentioned.filter(
        (member) =>
          recent.filter((earlier) =>
            earlier.mentions.some((mention) => mention.threadId === member.thread.id),
          ).length < SWARM_WAKES_PER_WINDOW,
      );
      const post = yield* store.append(swarm.rootThreadId, {
        authorThreadId: input.authorThreadId,
        authorName: author?.name ?? "user",
        text: input.text,
        mentions: awake.map((member) => ({ threadId: member.thread.id, name: member.name })),
      });
      const message = swarmMentionMessage(post);
      const delivered = yield* Effect.forEach(
        mentioned,
        (member) => input.deliver(member, message),
        {
          concurrency: "unbounded",
        },
      );
      return {
        post,
        notWoken: [
          ...mentioned
            .filter((member) => !awake.includes(member) || !delivered[awake.indexOf(member)])
            .map((member) => member.name),
          ...named.filter((name) => !swarm.members.some((member) => member.name === name)),
        ],
      };
    }),
  });
});

export const layer = Layer.effect(SwarmBoardService, make);
