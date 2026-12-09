#!/usr/bin/env node
// T4 rebrand codemod (fork-only). Rewrites upstream T3 Code branding in place.
// It is idempotent: run it again after every upstream merge, then commit the result.
//   node fork/rebrand.mjs            rewrite files
//   node fork/rebrand.mjs --check    exit 1 if anything is left to rewrite
// After it changes user-facing copy, run `node fork/remap-i18n.mjs` (see fork/README.md).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const check = process.argv.includes("--check");

export const NAME_FROM = "T3 Code";
export const NAME_TO = "T4";

// Files that must keep upstream wording: legal text, third-party code, upstream's own website,
// and contributor docs that describe the upstream project.
const EXCLUDE = [
  /^fork\//,
  /\/ForkNotice\.ts$/,
  // Speech vocabulary fixture: its spoken input spells the upstream name out phonetically.
  /^apps\/server\/src\/speech\/SpeechService\.test\.ts$/,
  /^TRADEMARK\.md$/,
  /^LICENSE$/,
  /^README\.md$/,
  /^AGENTS\.md$/,
  /^CLAUDE\.md$/,
  /^CONTRIBUTING\.md$/,
  /^SECURITY\.md$/,
  /^pnpm-lock\.yaml$/,
  /^third-party-licenses/,
  /^\.repos\//,
  /^\.github\//,
  /^\.agents\//,
  /^patches\//,
  /^apps\/marketing\//,
  /^docs\/(internals|operations)\//,
  /^evals\//,
  /^skills\//,
];

const BINARY =
  /\.(png|jpe?g|gif|webp|ico|icns|woff2?|ttf|otf|mp[34]|mov|zip|gz|wasm|sqlite|pdf|car|jar|keystore)$/i;

// The upstream T3 mark as one SVG path, and a plain geometric T4 in the same bounding box
// (x 15.5309..109.925, y 37..93.96) so every viewBox and layout keeps working.
const T3_PATH = /M33\.4509 93V47\.56H15\.5309[^"'<>]*?86\.7253 93\.96Z/g;
const T4_PATH = (() => {
  const polys = [
    [
      [0, 0],
      [44, 0],
      [44, 12],
      [0, 12],
    ],
    [
      [16, 12],
      [28, 12],
      [28, 60],
      [16, 60],
    ],
    [
      [76, 0],
      [88, 0],
      [88, 60],
      [76, 60],
    ],
    [
      [50, 36],
      [100, 36],
      [100, 48],
      [50, 48],
    ],
    [
      [74, 0],
      [88, 0],
      [63, 36],
      [50, 36],
    ],
  ];
  const f = (n) => Number(n.toFixed(4)).toString();
  return polys
    .map(
      (p) =>
        "M" +
        p.map(([x, y]) => `${f(15.5309 + x * 0.943941)} ${f(37 + y * 0.9493333)}`).join("L") +
        "Z",
    )
    .join("");
})();

const RULES = [
  [new RegExp(NAME_FROM, "g"), NAME_TO],
  [T3_PATH, T4_PATH],
  [/aria-label="T3"/g, 'aria-label="T4"'],
  [/accessibilityLabel="T3"/g, 'accessibilityLabel="T4"'],
  // Upstream sets "Code" next to the T3 mark; the T4 mark stands alone.
  [
    /\n\s*\{\/\* oxlint-disable-next-line t3code\/no-untranslated-copy -- product wordmark \*\/\}\n\s*(?:<span[^>]*>Code<\/span>|\{"Code"\})(?=\n)/g,
    "",
  ],
  [/const WORDMARK_SUFFIX = "Code";/g, 'const WORDMARK_SUFFIX = "";'],
];

// Only files that mention a pattern; a full ls-files listing overflows the spawn buffer.
const files = execFileSync(
  "git",
  [
    "grep",
    "-lzI",
    "-e",
    NAME_FROM,
    "-e",
    "M33.4509 93V47.56",
    "-e",
    'aria-label="T3"',
    "-e",
    'accessibilityLabel="T3"',
    "-e",
    "product wordmark",
    "-e",
    'WORDMARK_SUFFIX = "Code"',
  ],
  { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
)
  .split("\0")
  .filter((f) => f && !BINARY.test(f) && !EXCLUDE.some((re) => re.test(f)));

let changed = 0;
for (const file of files) {
  const path = resolve(root, file);
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    continue; // deleted in the working tree, or a submodule
  }
  if (text.includes("\0")) continue;
  let next = text;
  for (const [from, to] of RULES) next = next.replace(from, to);
  if (next !== text) {
    changed++;
    if (check) console.log(file);
    else writeFileSync(path, next);
  }
}

console.log(`${check ? "would rewrite" : "rewrote"} ${changed} files`);
if (check && changed > 0) process.exitCode = 1;
