import * as Schema from "effect/Schema";

import { IsoDateTime, PositiveInt, ThreadId } from "./baseSchemas.ts";

export const SWARM_BOARD_POST_MAX_CHARS = 4_000;
/** A board keeps its newest posts; older ones are dropped. */
export const SWARM_BOARD_MAX_POSTS = 500;

/** One message on a swarm's board. Posts are append-only and numbered from 1. */
export const SwarmBoardPost = Schema.Struct({
  seq: PositiveInt,
  /** The member's thread; null when the user posted. */
  authorThreadId: Schema.NullOr(ThreadId),
  authorName: Schema.String,
  text: Schema.String,
  /** Members the post named with `@name`; each was woken with it. */
  mentions: Schema.Array(Schema.Struct({ threadId: ThreadId, name: Schema.String })),
  createdAt: IsoDateTime,
});
export type SwarmBoardPost = typeof SwarmBoardPost.Type;

/** Any thread of the swarm names its board: the board belongs to the family's root thread. */
export const SwarmBoardSubscribeInput = Schema.Struct({ threadId: ThreadId });
export type SwarmBoardSubscribeInput = typeof SwarmBoardSubscribeInput.Type;

/** The first value holds every post so far; each later one holds only the new posts. */
export const SwarmBoardPosts = Schema.Struct({ posts: Schema.Array(SwarmBoardPost) });
export type SwarmBoardPosts = typeof SwarmBoardPosts.Type;

export const SwarmBoardPostInput = Schema.Struct({
  threadId: ThreadId,
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(SWARM_BOARD_POST_MAX_CHARS)),
});
export type SwarmBoardPostInput = typeof SwarmBoardPostInput.Type;

export class SwarmBoardError extends Schema.TaggedError<SwarmBoardError>()("SwarmBoardError", {
  message: Schema.String,
}) {}

/** `swarm_board`: the one tool a swarm's members share. */
export const SwarmBoardToolInput = Schema.Struct({
  action: Schema.Literals(["post", "read"]),
  /** For `post`. */
  text: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(SWARM_BOARD_POST_MAX_CHARS)),
  ),
  /** For `read`: only posts numbered above this. */
  afterSeq: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});
export type SwarmBoardToolInput = typeof SwarmBoardToolInput.Type;

export const SwarmBoardToolResult = Schema.Struct({
  /** The number the post got. */
  seq: Schema.optional(PositiveInt),
  /** Names the post used that woke nobody: no such member, or the send was refused. */
  notWoken: Schema.optional(Schema.Array(Schema.String)),
  posts: Schema.optional(
    Schema.Array(
      Schema.Struct({
        seq: PositiveInt,
        from: Schema.String,
        text: Schema.String,
        at: IsoDateTime,
      }),
    ),
  ),
  members: Schema.optional(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        threadId: ThreadId,
        status: Schema.String,
        you: Schema.optional(Schema.Literal(true)),
      }),
    ),
  ),
});
export type SwarmBoardToolResult = typeof SwarmBoardToolResult.Type;
