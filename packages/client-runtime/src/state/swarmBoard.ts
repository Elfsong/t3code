import { SWARM_BOARD_MAX_POSTS, type SwarmBoardPost, WS_METHODS } from "@t3tools/contracts";
import * as Stream from "effect/Stream";
import { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createSwarmBoardEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    posts: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:swarm-board:posts",
      tag: WS_METHODS.swarmBoardSubscribe,
      idleTtlMs: 30_000,
      // The server sends the whole board once and then only what is new.
      transform: (stream) => {
        let posts: ReadonlyArray<SwarmBoardPost> = [];
        return stream.pipe(
          Stream.map((batch) => {
            // The server keeps this many posts too; a long session must not outgrow it.
            posts = [...posts, ...batch.posts].slice(-SWARM_BOARD_MAX_POSTS);
            return posts;
          }),
        );
      },
    }),
    post: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:swarm-board:post",
      tag: WS_METHODS.swarmBoardPost,
    }),
  };
}
