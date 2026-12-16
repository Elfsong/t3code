// oxlint-disable effecttsgo/node-builtin-import -- The Mac updater bridges native DMG tools and Electron's stream and event APIs.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Electron from "electron";
import forkBuild from "../../../../fork/build.json" with { type: "json" };
import * as Updater from "./ElectronUpdater.ts";

export const currentVersion = `v${forkBuild.build}`;
const repo = "Elfsong/t3code";
const exec = NodeUtil.promisify(NodeChildProcess.execFile);
const Release = Schema.Struct({
  tag_name: Schema.String,
  draft: Schema.Boolean,
  prerelease: Schema.Boolean,
  body: Schema.optional(Schema.NullOr(Schema.String)),
  assets: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      size: Schema.Number,
      digest: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
});

const decodeRelease = Schema.decodeUnknownSync(Release);

export function parseRelease(input: unknown, installed: number) {
  const release = decodeRelease(input);
  const build = Number(/^t4-v([1-9]\d*)$/.exec(release.tag_name)?.[1]);
  if (release.draft || release.prerelease || !Number.isSafeInteger(build) || build <= installed)
    return null;
  const version = `v${build}`;
  const name = `T4-${version}.dmg`;
  const asset = release.assets.find((item) => item.name === name);
  if (
    !asset ||
    !asset.digest ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
    !Number.isSafeInteger(asset.size) ||
    asset.size <= 0
  )
    throw new Error("Missing T4 installer or SHA-256 digest.");
  return {
    version,
    releaseNotes: release.body ?? "",
    size: asset.size,
    digest: asset.digest,
    url: `https://github.com/${repo}/releases/download/${release.tag_name}/${name}`,
  };
}

type Offer = NonNullable<ReturnType<typeof parseRelease>>;

async function download(offer: Offer, path: string, progress: (percent: number) => void) {
  const response = await Electron.net.fetch(offer.url, {
    signal: AbortSignal.timeout(20 * 60_000),
  });
  if (!response.ok || !response.body)
    throw new Error(`T4 download failed (HTTP ${response.status}).`);
  const file = await NodeFSP.open(path, "wx", 0o600);
  const hash = NodeCrypto.createHash("sha256");
  let bytes = 0;
  let last = 0;
  try {
    const reader = response.body.getReader();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > offer.size) throw new Error("Unexpected T4 installer size.");
      hash.update(chunk.value);
      await file.writeFile(chunk.value);
      const percent = Math.floor((bytes * 100) / offer.size);
      if (percent > last) {
        last = percent;
        progress(percent);
      }
    }
  } finally {
    await file.close();
  }
  if (bytes !== offer.size || "sha256:" + hash.digest("hex") !== offer.digest)
    throw new Error("T4 installer checksum mismatch.");
}

async function plist(app: string, key: string) {
  return (
    await exec("/usr/bin/plutil", [
      "-extract",
      key,
      "raw",
      "-o",
      "-",
      NodePath.join(app, "Contents/Info.plist"),
    ])
  ).stdout.trim();
}

async function stageInstaller(dmg: string, directory: string, version: string, installed: string) {
  const mount = NodePath.join(directory, "volume");
  const staged = NodePath.join(directory, "T4 (Beta).app");
  await NodeFSP.mkdir(mount);
  await exec("/usr/bin/hdiutil", [
    "attach",
    "-readonly",
    "-nobrowse",
    "-noautoopen",
    "-mountpoint",
    mount,
    dmg,
  ]);
  try {
    await exec("/usr/bin/ditto", [NodePath.join(mount, "T4 (Beta).app"), staged]);
  } finally {
    await exec("/usr/bin/hdiutil", ["detach", mount]);
  }
  if (
    !(await NodeFSP.lstat(staged)).isDirectory() ||
    (await plist(staged, "CFBundleIdentifier")) !== "io.github.elfsong.t4" ||
    (await plist(staged, "CFBundleShortVersionString")) !== version ||
    (await plist(staged, "CFBundleExecutable")) !== "T4 (Beta)"
  )
    throw new Error("Unexpected T4 app identity or version.");
  await exec("/usr/bin/lipo", [
    "-verify_arch",
    "arm64",
    NodePath.join(staged, "Contents/MacOS/T4 (Beta)"),
  ]);
  const signature = await exec("/usr/bin/codesign", ["-d", "-r-", installed]);
  const requirement = /^(?:# )?designated => (.+)$/m.exec(signature.stdout + signature.stderr)?.[1];
  // Ad hoc builds have a different code hash on every build. Preserve certificate requirements when signed.
  if (!requirement) throw new Error("Cannot identify installed T4 signature.");
  await exec("/usr/bin/codesign", [
    "--verify",
    "--deep",
    "--strict",
    // codesign reads a bare -R argument as a file path; "=" marks it as requirement text.
    ...(/^cdhash /.test(requirement) ? [] : ["-R", `=${requirement}`]),
    staged,
  ]);
  return staged;
}

export async function replaceApp(installed: string, staged: string, restart: () => void) {
  const previous = NodePath.join(NodePath.dirname(staged), "previous.app");
  await NodeFSP.rename(installed, previous);
  try {
    await NodeFSP.rename(staged, installed);
    try {
      restart();
    } catch (error) {
      await NodeFSP.rename(installed, staged);
      throw error;
    }
  } catch (error) {
    await NodeFSP.rename(previous, installed);
    throw error;
  }
}

export function make(resourcesPath: string) {
  const installed = NodePath.resolve(resourcesPath, "../..");
  // Quitting to install can cut a cleanup short, so earlier runs leave half-deleted update
  // folders beside the app. This one is running, so none of them is needed for a rollback.
  void NodeFSP.readdir(NodePath.dirname(installed))
    .then((names) =>
      Promise.all(
        names
          .filter((name) => name.startsWith(".t4-update-"))
          .map((name) =>
            NodeFSP.rm(NodePath.join(NodePath.dirname(installed), name), {
              recursive: true,
              force: true,
            }).catch(() => undefined),
          ),
      ),
    )
    .catch(() => undefined);
  const events = new NodeEvents.EventEmitter();
  let offered: Offer | null = null;
  let ready: string | undefined;
  const cleanup = async (dir: string) => {
    // Never remove a rollback copy if restoring the original failed.
    if (
      await NodeFSP.stat(NodePath.join(dir, "previous.app")).then(
        () => true,
        () => false,
      )
    )
      return;
    await NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  };
  const ignoreOption = Effect.fn("T4MacUpdater.ignoreOption")(() => Effect.void);
  return Updater.ElectronUpdater.of({
    setFeedURL: ignoreOption,
    setAutoDownload: ignoreOption,
    setAutoInstallOnAppQuit: ignoreOption,
    setAllowPrerelease: ignoreOption,
    setAllowDowngrade: ignoreOption,
    allowDowngrade: Effect.succeed(false),
    setFullChangelog: ignoreOption,
    setDisableDifferentialDownload: ignoreOption,
    setChannel: ignoreOption,
    on: Effect.fn("T4MacUpdater.on")((event, listener) =>
      Effect.acquireRelease(
        Effect.sync(() => events.on(event, listener as unknown as (...args: unknown[]) => void)),
        () =>
          Effect.promise(async () => {
            events.off(event, listener as unknown as (...args: unknown[]) => void);
            if (event === "update-downloaded" && ready) await cleanup(NodePath.dirname(ready));
          }),
      ).pipe(Effect.asVoid),
    ),
    checkForUpdates: Effect.fn("T4MacUpdater.checkForUpdates")(() =>
      Effect.tryPromise({
        try: async () => {
          const result = await Electron.net.fetch(
            `https://api.github.com/repos/${repo}/releases/latest`,
            {
              headers: { Accept: "application/vnd.github+json" },
              cache: "no-store",
              signal: AbortSignal.timeout(15000),
            },
          );
          if (!result.ok) throw new Error(`GitHub release check failed (HTTP ${result.status}).`);
          offered = parseRelease(await result.json(), forkBuild.build);
          events.emit(offered ? "update-available" : "update-not-available", offered);
        },
        catch: (cause) =>
          new Updater.ElectronUpdaterCheckForUpdatesError({ channel: "latest", cause }),
      }),
    ),
    downloadUpdate: Effect.tryPromise({
      try: async () => {
        const offer = offered;
        if (!offer) throw new Error("Check for a T4 update first.");
        const directory = await NodeFSP.mkdtemp(
          NodePath.join(NodePath.dirname(installed), ".t4-update-"),
        );
        try {
          const dmg = NodePath.join(directory, "update.dmg");
          await download(offer, dmg, (percent) => events.emit("download-progress", { percent }));
          const path = await stageInstaller(dmg, directory, offer.version, installed);
          await NodeFSP.unlink(dmg);
          if (ready) await cleanup(NodePath.dirname(ready));
          ready = path;
          events.emit("update-downloaded", { version: offer.version, downloadedFile: path });
        } catch (error) {
          await cleanup(directory);
          throw error;
        }
      },
      catch: (cause) =>
        new Updater.ElectronUpdaterDownloadUpdateError({ channel: "latest", cause }),
    }),
    // The staged app is installed by replacing the bundle, so there is no Squirrel step to prepare.
    prepareInstall: Effect.void,
    quitAndInstall: Effect.fn("T4MacUpdater.quitAndInstall")((options) =>
      Effect.tryPromise({
        try: async () => {
          if (!ready || (await plist(installed, "CFBundleShortVersionString")) !== currentVersion)
            throw new Error("The installed T4 version changed. Restart and check again.");
          const dir = NodePath.dirname(ready);
          await replaceApp(installed, ready, () =>
            Electron.app.relaunch({
              execPath: NodePath.join(installed, "Contents/MacOS/T4 (Beta)"),
            }),
          );
          ready = undefined;
          await NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined);
          Electron.app.quit();
        },
        catch: (cause) =>
          new Updater.ElectronUpdaterQuitAndInstallError({ channel: "latest", cause, ...options }),
      }),
    ),
  });
}
