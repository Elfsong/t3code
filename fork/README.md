# T4 fork maintenance

T4 is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). Upstream's
[TRADEMARK.md](../TRADEMARK.md) lets forks redistribute the MIT-licensed source as long as they
drop the T3 Code name, wordmark, logos and icons and say clearly that they are unofficial. Everything
T4 changes for that lives in this folder or is produced by it, so syncing with upstream stays cheap.

## What the fork changes

| Change                                                                      | How                                                                                             |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| "T3 Code" → "T4" in product copy, translations, docs/user, desktop metadata | `fork/rebrand.mjs` (codemod)                                                                    |
| T3 wordmark SVG path → geometric T4 mark, same bounding box                 | `fork/rebrand.mjs`                                                                              |
| App icons and favicons (`assets/{dev,nightly,prod}`, `apps/web/public`)     | `fork/generate-placeholder-icons.py`                                                            |
| i18n catalog keys follow the rewritten English source                       | `fork/remap-i18n.mjs`                                                                           |
| Unofficial notice in README and the desktop About panel                     | hand edits (`README.md` header, `apps/desktop/src/app/ForkNotice.ts`)                           |
| `/swarm`: a thread coordinates a team of agents over a shared board         | `packages/shared/src/swarm.ts`, `apps/server/src/swarm`, `SwarmBoardSection.tsx` (hand-written) |
| GPU usage over time for machines reached over SSH (Settings → Connections)  | `packages/ssh/src/gpuUsage.ts`, `ForkGpuUsage.tsx` (hand-written)                               |

## T4's own data

T4 keeps its state apart from an installed T3 Code, so both can run side by side:

|                                                                | T3 Code                                   | T4                                 |
| -------------------------------------------------------------- | ----------------------------------------- | ---------------------------------- |
| Data home (settings, keybindings, saved environments, threads) | `~/.t3/userdata`                          | `~/.t4/userdata`                   |
| Dev runs (`vp run dev`, `dev:desktop`)                         | `~/.t3/dev`                               | `~/.t4/dev`                        |
| Electron profile (macOS)                                       | `~/Library/Application Support/t3code-v2` | `~/Library/Application Support/t4` |
| Bundle id                                                      | `com.t3tools.t3code`                      | `io.github.elfsong.t4`             |

These are targeted rules in `fork/rebrand.mjs`. SSH hosts come from `~/.ssh/config`, which both
apps share. Remote machines reached over SSH keep upstream's `~/.t3` layout.

## T4's server on SSH hosts

An SSH host runs the fork's own server, not upstream's. T4 asks the host to download
`t3-<version>-<platform>.tar.gz` from this repository's GitHub releases, where `<version>` is the
upstream version plus the number in `fork/server-runtime.json`, such as `0.1.15-t4.3`
(`resolveDesktopSshCliRunner` in `apps/desktop/src/ssh/DesktopSshEnvironment.ts`). The app shows that
version as `T4 server v3` (`packages/shared/src/t4ServerVersion.ts`); the full form stays in file
names, the release tag and `t3 --version`, because updates and version checks compare it.

After changing anything the server runs (`apps/server`, `packages/*`), publish a new one:

1. Raise the number in `fork/server-runtime.json`, commit and push `local-build`. The
   `T4 server runtime` workflow builds the Linux x64 archive and publishes release `v<version>`.
2. When the release is up, package and install T4 (below). On its next connect, T4 replaces the
   server it started on each host with the new one.

- A T4 packaged before the release exists cannot connect to a host that lacks that version.
- T4 does not replace a server that another app started (an installed T3 Code, say) or one
  running a higher version. Disconnect the host in that app first.
- A fork version sorts below upstream's release of the same number. Do not let an upstream build
  that is ahead of the fork run on the same host: it may migrate `~/.t3` past what the fork knows.
- Only Linux x64 is built. For another platform, add it to `.github/workflows/fork-server-runtime.yml`.
- `T4_SSH_SERVER_VERSION=<upstream version>` in T4's environment makes it use that upstream release.

To bring an existing T3 setup over once, quit T4 and run:

```bash
node fork/import-t3-config.mjs          # into ~/.t4/userdata; add --dev for ~/.t4/dev
```

It copies `settings.json`, `keybindings.json`, `client-settings.json`, `desktop-settings.json` and
`themes/` (renaming anything it replaces to `*.before-t3-import-*`). `--with-history` also copies
projects and threads. Saved environments are encrypted with T3's keychain key, so the script asks
macOS for the "t3code Safe Storage" key, decrypts them into a mode-600 file, and T4 re-encrypts
them under its own key on its next start and deletes that file
(`apps/desktop/src/app/ForkCatalogImport.ts`). `--no-catalog` skips that step. T3's data is only
read, never changed.

Deliberately left alone: the MIT `LICENSE` and its copyright line, `TRADEMARK.md`, upstream's
website (`apps/marketing`, not deployed by T4), contributor docs (`AGENTS.md`, `docs/internals`,
`docs/operations`), CI workflows, internal identifiers (`@t3tools/*` packages, the `t3` CLI,
`t3code` URL schemes, the `t3` CLI's launchd service) and the name of the
**T3 Connect** service, which T4 still talks to.

The icons are placeholders. Replace them by editing the generator or dropping real artwork into
the same paths.

`assets/{nightly,prod}/Assets.car` is what macOS 26 and newer show instead of the `.icns`. The generator
does not write it: compile it from the `app-icon.icon` beside it with the `actool` command in
`assets/README.md`. Never take upstream's copy in a merge; it holds the T3 mark.

## GPU workers on a Merlin devbox

A devbox can have GPU workers attached (`mlx worker launch`). T4 lists them on the devbox with
`mlx worker list` and connects to one through the devbox, with the devbox's own SSH key:
Settings → Environments shows each worker under its devbox, with a Connect button until it is
saved. The code is `packages/ssh/src/gpuWorkers.ts`, the `hop` on `DesktopSshEnvironmentTarget`,
and `apps/web/src/components/settings/ForkGpuWorkers*`.

- A worker shares the devbox's disk, so its server never uses `~/.t3`: each worker slot of a
  devbox has its own home, `~/.t3-gpu-<n>`. The environment (threads, name, pin) follows that
  home, so a new worker takes over the slot of one that is gone.
- T4 starts the worker's server and stops it when it disconnects or quits. If T4 is killed
  instead, that server runs on until T4 connects again and takes it back, or the worker is
  released.
- The map shows each machine's size. A server inside a Merlin container reports its host's
  processors and memory, so SSH hosts are asked over SSH for their container limits, and a
  worker keeps the size `mlx` listed it with.

## Syncing with upstream

```bash
git remote add upstream https://github.com/pingdotgg/t3code.git   # once
git fetch upstream
git merge upstream/main          # on conflicts in rebranded lines, take upstream's side
node fork/rebrand.mjs            # re-apply the name and wordmark
python3 fork/generate-placeholder-icons.py   # only if upstream touched the icons
node fork/remap-i18n.mjs         # re-key translation catalogs after copy changes
node fork/rebrand.mjs --check    # must print "would rewrite 0 files"
```

Conflicts in rebranded files are always resolved the same way: take upstream's version and let
the codemod rewrite it again.

A merge brings server changes and often a new upstream version, so publish a new server for SSH
hosts (see [T4's server on SSH hosts](#t4s-server-on-ssh-hosts)) before packaging.
`fork/package.mjs` refuses to build until that release exists.

## Packaging a local build

```bash
T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR=1 node fork/package.mjs
```

- The build needs Rust for the native resource monitor. Without it, copy `t3-resource-monitor` from an installed T3 Code app into `native/resource-monitor/target/aarch64-apple-darwin/release/` and set `T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR=1`, as above.
- Output lands in `release/` as `T4-v<build>.dmg` (earlier builds and leftovers in `release/old/`), signed with a "T4 Local Signing" self-signed certificate in your login keychain if there is one, else your Xcode "Apple Development" certificate, otherwise ad hoc (macOS then asks for the Keychain password after every install). Keep a `.p12` backup of the certificate: once people run a certificate-signed build, the updater only accepts builds signed by that same certificate. Other Macs will block it until you right-click → Open (or run `xattr -dr com.apple.quarantine`), because it is not notarized.
- Each run raises the number in `fork/build.json`, which names the installer and shows in Finder and Settings → About. Commit it. The app's own version stays upstream's.
- Apple Silicon builds without a configured update feed check the latest public GitHub release of `Elfsong/t3code`. Publish a stable `t4-v<N>` release with `T4-v<N>.dmg` using the script below. The app checks the GitHub asset digest, bundle identity, build and signature before offering restart. Install in a writable Applications folder first. Existing versions without this updater need one manual install. SSH server versions remain independent.

To hand a build to other people, commit and push `fork/build.json`, then publish the installer:

```bash
node fork/publish.mjs
```

It creates the GitHub release `t4-v<build>` on this repository at that commit, with the installer
attached and the commit titles since the previous build as notes, and marks it latest, so
`https://github.com/Elfsong/t3code/releases/latest` always offers the newest T4. The repository is
public, and so is every release. Server releases (`v<version>`) are pre-releases and never latest.
