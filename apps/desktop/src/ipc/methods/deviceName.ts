import * as NodeOS from "node:os";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as IpcChannels from "../channels.ts";
import { makeSyncIpcMethod } from "../DesktopIpc.ts";

/** T4 fork: this computer's name, by which its sign-ins are told apart on other machines. */
export const readDeviceName = makeSyncIpcMethod({
  channel: IpcChannels.READ_DEVICE_NAME_CHANNEL,
  result: Schema.String,
  handler: Effect.fn("desktop.ipc.deviceName.read")(() =>
    Effect.sync(() => NodeOS.hostname().replace(/\.(?:local|lan|home)$/iu, "")),
  ),
});
