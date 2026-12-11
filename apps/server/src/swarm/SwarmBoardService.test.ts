import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { type OrchestrationV2ThreadShell, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SwarmBoardService from "./SwarmBoardService.ts";
import * as SwarmBoardStore from "./SwarmBoardStore.ts";

const root = ThreadId.make("root");
const parser = ThreadId.make("parser-thread");
const docs = ThreadId.make("docs-thread");
const shell = (id: ThreadId, title: string) =>
  ({
    id,
    title,
    lineage: {
      parentThreadId: id === root ? null : root,
      relationshipToParent: id === root ? null : "subagent",
      rootThreadId: root,
    },
  }) as OrchestrationV2ThreadShell;

const layerConfig = ServerConfig.layerTest(process.cwd(), { prefix: "t3-swarm-board-test-" }).pipe(
  Layer.provideMerge(NodeServices.layer),
);
// Built per use, over one state directory, so a second build stands in for a restart.
const layerBoard = SwarmBoardService.layer.pipe(
  Layer.provide(SwarmBoardStore.layer),
  Layer.provide(
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      readShellSnapshot: () =>
        Effect.succeed(
          Effect.succeed({
            schemaVersion: 1,
            snapshotSequence: 0,
            threads: [shell(root, "Build it"), shell(parser, "Parser"), shell(docs, "docs")],
            archivedThreads: [],
          }),
        ),
    }),
  ),
);

describe("SwarmBoardService", () => {
  it.effect("numbers posts, wakes only the members a post names, and keeps the board", () =>
    Effect.gen(function* () {
      const woken: Array<string> = [];
      const deliver = (member: SwarmBoardService.SwarmMember, message: string) =>
        Effect.sync(() => {
          woken.push(`${member.name}: ${message.split("\n")[0]}`);
          return member.name !== "docs";
        });

      const first = yield* Effect.gen(function* () {
        const board = yield* SwarmBoardService.SwarmBoardService;
        // Whether the subscription starts before or between the posts, each arrives once.
        const live = yield* board.changes(docs).pipe(
          Stream.flatMap((batch) => Stream.fromIterable(batch.posts)),
          Stream.take(2),
          Stream.runCollect,
          Effect.forkChild,
        );
        const one = yield* board.post({
          threadId: parser,
          authorThreadId: parser,
          text: "Schema changed, see a.ts. @parser @coordinator, please re-plan. mail me@docs.dev",
          deliver,
        });
        const two = yield* board.post({
          threadId: root,
          authorThreadId: null,
          text: "@docs. and @nobody: hold on",
          deliver,
        });
        return { one, two, seen: yield* Fiber.join(live) };
      }).pipe(Effect.provide(layerBoard));

      expect(first.one.post).toMatchObject({ seq: 1, authorName: "parser" });
      expect(first.one.post.mentions.map((mention) => mention.name)).toEqual(["coordinator"]);
      expect(first.one.notWoken).toEqual([]);
      expect(first.two.post).toMatchObject({ seq: 2, authorName: "user", authorThreadId: null });
      // `docs` refused the send and `nobody` is no member.
      expect(first.two.notWoken).toEqual(["docs", "nobody"]);
      expect(woken).toEqual([
        "coordinator: [Swarm board #1] `parser` mentioned you:",
        "docs: [Swarm board #2] The user mentioned you:",
      ]);
      expect([...first.seen].map((post) => post.seq)).toEqual([1, 2]);

      const afterRestart = yield* Effect.gen(function* () {
        const board = yield* SwarmBoardService.SwarmBoardService;
        return yield* board.read(parser);
      }).pipe(Effect.provide(layerBoard));
      expect(afterRestart.posts.map((post) => post.seq)).toEqual([1, 2]);
      expect(afterRestart.members.map((member) => member.name)).toEqual([
        "coordinator",
        "parser",
        "docs",
      ]);
    }).pipe(Effect.provide(layerConfig)),
  );
});
