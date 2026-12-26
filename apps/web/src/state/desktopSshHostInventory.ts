import * as Atom from "effect/reactivity/Atom";
import type { DesktopSshEnvironmentTarget, DesktopSshHostInventory } from "@t3tools/contracts/ipc";
import * as Effect from "effect/Effect";

const NOTHING: DesktopSshHostInventory = { specs: null, gpuWorkers: [] };

// Electron keeps a covered window "visible", so the library's visibility signal misses a return
// from the browser where a worker was just attached.
const windowFocusCountAtom = Atom.readable((get) => {
  if (typeof window === "undefined") return 0;
  let count = 0;
  const onFocus = () => get.setSelf(++count);
  window.addEventListener("focus", onFocus);
  get.addFinalizer(() => window.removeEventListener("focus", onFocus));
  return count;
});

export function gpuWorkerHostKey(host: DesktopSshEnvironmentTarget): string {
  return JSON.stringify([host.alias, host.hostname, host.username, host.port]);
}

const hostsByKey = new Map<string, DesktopSshEnvironmentTarget>();

const inventoryAtom = Atom.family((hostKey: string) =>
  Atom.make(
    Effect.promise(async () => {
      const bridge = typeof window === "undefined" ? undefined : window.desktopBridge;
      const host = hostsByKey.get(hostKey);
      if (!bridge || host === undefined) return NOTHING;
      // An unreachable host and a host with nothing to say both say nothing.
      return bridge.inspectSshHost(host).catch(() => NOTHING);
    }),
  ).pipe(
    Atom.swr({
      staleTime: 30_000,
      revalidateOnMount: true,
      revalidateOnFocus: true,
      focusSignal: windowFocusCountAtom,
    }),
    Atom.withLabel(`desktop:ssh-host-inventory:${hostKey}`),
  ),
);

const register = (target: DesktopSshEnvironmentTarget) => {
  const { hop: _hop, ...host } = target;
  const key = gpuWorkerHostKey(host);
  hostsByKey.set(key, host);
  return key;
};

/** T4 fork: an SSH host's own size and the GPU workers attached to it right now. */
export const desktopSshHostInventoryAtom = (target: DesktopSshEnvironmentTarget) =>
  inventoryAtom(register(target));

const inventoryListAtom = Atom.family((keys: string) =>
  Atom.make((get) => (keys === "" ? [] : keys.split("\n").map((key) => get(inventoryAtom(key))))),
);

/** The same for several hosts, in their order. */
export const desktopSshHostInventoriesAtom = (
  targets: ReadonlyArray<DesktopSshEnvironmentTarget>,
) => inventoryListAtom(targets.map(register).join("\n"));
