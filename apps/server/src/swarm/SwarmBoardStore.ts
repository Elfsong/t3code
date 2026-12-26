import {
  SWARM_BOARD_MAX_POSTS,
  type SwarmBoardPost,
  SwarmBoardPost as SwarmBoardPostSchema,
} from "@t3tools/contracts/swarmBoard";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";

const PostLine = Schema.fromJsonString(SwarmBoardPostSchema);
const decodeLine = Schema.decodeUnknownOption(PostLine);
const encodeLine = Schema.encodeSync(PostLine);

type NewPost = Omit<SwarmBoardPost, "seq" | "createdAt">;

/**
 * Boards live in one JSON-lines file per swarm rather than in the database: this is a fork-only
 * feature, and a migration here would take a number that an upstream migration later reuses.
 */
export class SwarmBoardStore extends Context.Service<
  SwarmBoardStore,
  {
    readonly read: (rootThreadId: ThreadId) => Effect.Effect<ReadonlyArray<SwarmBoardPost>>;
    readonly append: (rootThreadId: ThreadId, post: NewPost) => Effect.Effect<SwarmBoardPost>;
    /** Every post so far, then each new post as it lands. */
    readonly changes: (
      rootThreadId: ThreadId,
    ) => Stream.Stream<{ readonly posts: ReadonlyArray<SwarmBoardPost> }>;
  }
>()("t3/swarm/SwarmBoardStore") {}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const directory = path.join(config.stateDir, "swarm-boards");
  const boards = new Map<ThreadId, Array<SwarmBoardPost>>();
  /** Lines in each board's file, which grows past the kept posts until it is rewritten. */
  const savedLines = new Map<ThreadId, number>();
  const lock = yield* Semaphore.make(1);
  const appended = yield* PubSub.unbounded<{
    readonly rootThreadId: ThreadId;
    readonly post: SwarmBoardPost;
  }>();
  const fileFor = (rootThreadId: ThreadId) =>
    path.join(directory, `${encodeURIComponent(rootThreadId)}.jsonl`);

  const load = Effect.fnUntraced(function* (rootThreadId: ThreadId) {
    const cached = boards.get(rootThreadId);
    if (cached !== undefined) return cached;
    const text = yield* fs
      .readFileString(fileFor(rootThreadId))
      .pipe(Effect.orElseSucceed(() => ""));
    const posts = text.split("\n").flatMap((line) => {
      const post = line === "" ? undefined : decodeLine(line);
      return post !== undefined && post._tag === "Some" ? [post.value] : [];
    });
    savedLines.set(rootThreadId, posts.length);
    const kept = posts.slice(-SWARM_BOARD_MAX_POSTS);
    boards.set(rootThreadId, kept);
    return kept;
  });

  return SwarmBoardStore.of({
    read: Effect.fn("SwarmBoardStore.read")(function* (rootThreadId) {
      return [...(yield* lock.withPermits(1)(load(rootThreadId)))];
    }),
    append: Effect.fn("SwarmBoardStore.append")(function* (rootThreadId, input) {
      return yield* lock.withPermits(1)(
        Effect.gen(function* () {
          const posts = yield* load(rootThreadId);
          const post: SwarmBoardPost = {
            ...input,
            seq: (posts.at(-1)?.seq ?? 0) + 1,
            createdAt: DateTime.formatIso(yield* DateTime.now),
          };
          posts.push(post);
          if (posts.length > SWARM_BOARD_MAX_POSTS) posts.shift();
          // Appending is cheap; the file is cut back to the kept posts once it holds twice as many.
          const lines = (savedLines.get(rootThreadId) ?? 0) + 1;
          const rewrite = lines > SWARM_BOARD_MAX_POSTS * 2;
          savedLines.set(rootThreadId, rewrite ? posts.length : lines);
          // The board in memory is the truth for this run; a failed write only costs a restart.
          yield* fs.makeDirectory(directory, { recursive: true }).pipe(
            Effect.andThen(
              rewrite
                ? fs.writeFileString(
                    fileFor(rootThreadId),
                    posts.map((kept) => `${encodeLine(kept)}\n`).join(""),
                  )
                : fs.writeFileString(fileFor(rootThreadId), `${encodeLine(post)}\n`, {
                    flag: "a",
                  }),
            ),
            Effect.catch((cause) =>
              Effect.logWarning("Could not save a swarm board post").pipe(
                Effect.annotateLogs({ cause }),
              ),
            ),
          );
          yield* PubSub.publish(appended, { rootThreadId, post });
          return post;
        }),
      );
    }),
    changes: (rootThreadId) =>
      Stream.unwrap(
        // Subscribe and read under the lock so no post is missed or sent twice.
        lock.withPermits(1)(
          Effect.gen(function* () {
            const subscription = yield* PubSub.subscribe(appended);
            const posts = [...(yield* load(rootThreadId))];
            return Stream.concat(
              Stream.make({ posts }),
              Stream.fromSubscription(subscription).pipe(
                Stream.filter((change) => change.rootThreadId === rootThreadId),
                Stream.map((change) => ({ posts: [change.post] })),
              ),
            );
          }),
        ),
      ).pipe(Stream.scoped),
  });
});

export const layer = Layer.effect(SwarmBoardStore, make);
