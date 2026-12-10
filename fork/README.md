# T4 fork maintenance

T4 is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). Upstream's
[TRADEMARK.md](../TRADEMARK.md) lets forks redistribute the MIT-licensed source as long as they
drop the T3 Code name, wordmark, logos and icons and say clearly that they are unofficial. Everything
T4 changes for that lives in this folder or is produced by it, so syncing with upstream stays cheap.

## What the fork changes

| Change                                                                      | How                                                                   |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| "T3 Code" → "T4" in product copy, translations, docs/user, desktop metadata | `fork/rebrand.mjs` (codemod)                                          |
| T3 wordmark SVG path → geometric T4 mark, same bounding box                 | `fork/rebrand.mjs`                                                    |
| App icons and favicons (`assets/{dev,nightly,prod}`, `apps/web/public`)     | `fork/generate-placeholder-icons.py`                                  |
| i18n catalog keys follow the rewritten English source                       | `fork/remap-i18n.mjs`                                                 |
| Unofficial notice in README and the desktop About panel                     | hand edits (`README.md` header, `apps/desktop/src/app/ForkNotice.ts`) |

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

## Packaging a local build

```bash
T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR=1 node fork/package.mjs
```

- The build needs Rust for the native resource monitor. Without it, copy `t3-resource-monitor` from an installed T3 Code app into `native/resource-monitor/target/aarch64-apple-darwin/release/` and set `T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR=1`, as above.
- Output lands in `release/` as `T4-v<build>.dmg` (earlier builds and leftovers in `release/old/`), signed with your Xcode "Apple Development" certificate if you have one, otherwise ad hoc (macOS then asks for the Keychain password after every install). Other Macs will block it until you right-click → Open (or run `xattr -dr com.apple.quarantine`), because it is not notarized.
- Each run raises the number in `fork/build.json`, which names the installer and shows in Finder and Settings → About. Commit it. The app's own version stays upstream's, since SSH environments download the `t3` release of that version.
- With no `T3CODE_DESKTOP_UPDATE_REPOSITORY`, the app has no update feed. SSH environments download the upstream `t3` CLI release matching the package version.
