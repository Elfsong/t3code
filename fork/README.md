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

Deliberately left alone: the MIT `LICENSE` and its copyright line, `TRADEMARK.md`, upstream's
website (`apps/marketing`, not deployed by T4), contributor docs (`AGENTS.md`, `docs/internals`,
`docs/operations`), CI workflows, internal identifiers (`@t3tools/*` packages, the `t3` CLI,
`t3code` URL schemes, `com.t3tools.*` bundle ids, `~/.t3` data dir) and the name of the
**T3 Connect** service, which T4 still talks to.

The icons are placeholders. Replace them by editing the generator or dropping real artwork into
the same paths.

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
