import { createSwarmBoardEnvironmentAtoms } from "@t3tools/client-runtime/state/swarmBoard";

import { connectionAtomRuntime } from "../connection/runtime";

export const swarmBoardEnvironment = createSwarmBoardEnvironmentAtoms(connectionAtomRuntime);
