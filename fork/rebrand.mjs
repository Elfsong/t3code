#!/usr/bin/env node
// T4 rebrand codemod (fork-only), idempotent: run it after every upstream merge and commit.
//   node fork/rebrand.mjs [--check]   (--check exits 1 if anything is left to rewrite)
// After it changes user-facing copy, run `node fork/remap-i18n.mjs` (see fork/README.md).
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "..");
const check = process.argv.includes("--check");

export const NAME_FROM = "T3 Code";
export const NAME_TO = "T4";

// Files that must keep upstream wording: legal text, third-party code, upstream's own website,
// and contributor docs that describe the upstream project.
const EXCLUDE = [
  /^fork\//,
  /\/ForkNotice\.ts$/,
  /\/ForkCatalogImport\.ts$/,
  // Fixtures whose input spells the upstream name its own way: spoken, spaced out, or as "t3code".
  /^apps\/server\/src\/speech\/SpeechService\.test\.ts$/,
  /^packages\/shared\/src\/speech\.test\.ts$/,
  /^packages\/shared\/src\/paletteSearch\.test\.ts$/,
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

// T4 keeps its own state so it can run beside an installed T3 Code: data home ~/.t4, its own
// Electron profile and bundle id. Each rule is pinned to the files that own it.
// Remote SSH hosts keep upstream's ~/.t3 layout. Import T3 data with fork/import-t3-config.mjs.
const BUNDLE_ID = "io.github.elfsong.t4";
const TARGETED = {
  ".github/triage/PLAYBOOK.md": [[NAME_FROM, NAME_TO]],
  "apps/desktop/src/app/DesktopStatePaths.ts": [
    ['input.joinPath(input.homeDirectory, ".t3")', 'input.joinPath(input.homeDirectory, ".t4")'],
  ],
  "apps/server/src/os-jank.ts": [
    [
      'join(yield* HostProcess.HomeDirectory, ".t3")',
      'join(yield* HostProcess.HomeDirectory, ".t4")',
    ],
  ],
  "apps/server/src/cli/browser.ts": [['path.join(home, ".t3")', 'path.join(home, ".t4")']],
  "scripts/dev-runner.ts": [
    ['path.join(NodeOS.homedir(), ".t3")', 'path.join(NodeOS.homedir(), ".t4")'],
    [
      'path.resolve(yield* HostProcess.HomeDirectory, ".t3")',
      'path.resolve(yield* HostProcess.HomeDirectory, ".t4")',
    ],
    [
      'path.join(yield* HostProcess.HomeDirectory, ".t3", "userdata"',
      'path.join(yield* HostProcess.HomeDirectory, ".t4", "userdata"',
    ],
  ],
  "apps/desktop/src/app/DesktopUserData.ts": [
    ['current: "t3code-dev"', 'current: "t4-dev"'],
    ['current: "t3code-v2"', 'current: "t4"'],
  ],
  "scripts/build-desktop-artifact.ts": [
    ['const DESKTOP_APP_ID = "com.t3tools.t3code";', `const DESKTOP_APP_ID = "${BUNDLE_ID}";`],
    // Electron names its macOS keychain item after the packaged app's package name.
    ['name: "t3code",\n    version: appVersion,', 'name: "t4",\n    version: appVersion,'],
    [
      'artifactName: "T3-Code-${version}-${arch}.${ext}"',
      "artifactName: `T4-v${forkBuild.build}.\\${ext}`",
    ],
    [
      '"T3-Code-Nightly-${arch}.${ext}" : "T3-Code-${arch}.${ext}"',
      '"T4-Nightly-${arch}.${ext}" : "T4-${arch}.${ext}"',
    ],
  ],
  "scripts/build-desktop-artifact.test.ts": [
    ['      appId: "com.t3tools.t3code",', `      appId: "${BUNDLE_ID}",`],
    ["<string>ABC1234567.com.t3tools.t3code</string>", `<string>ABC1234567.${BUNDLE_ID}</string>`],
  ],
  "apps/desktop/scripts/electron-launcher.mjs": [
    ["`com.t3tools.t3code.dev.${", `\`${BUNDLE_ID}.dev.\${`],
    [': "com.t3tools.t3code";', `: "${BUNDLE_ID}";`],
  ],
  "apps/desktop/src/app/DesktopEnvironment.ts": [
    [
      'isDevelopment ? "com.t3tools.t3code.dev" : "com.t3tools.t3code"',
      `isDevelopment ? "${BUNDLE_ID}.dev" : "${BUNDLE_ID}"`,
    ],
  ],
  // Tests that pin the paths above.
  "apps/desktop/src/app/DesktopAppIdentity.test.ts": [
    ["Application Support/t3code-v2", "Application Support/t4"],
  ],
  "apps/desktop/src/app/DesktopClerk.test.ts": [
    ["/tmp/app-data/t3code-v2", "/tmp/app-data/t4"],
    ["/tmp/app-data/t3code-dev", "/tmp/app-data/t4-dev"],
  ],
  "apps/desktop/src/app/DesktopEnvironment.test.ts": [["/Users/alice/.t3/", "/Users/alice/.t4/"]],
  "scripts/dev-runner.test.ts": [
    ['homeFor("~/.t3")', 'homeFor("~/.t4")'],
    ['homeFor("~/.t3/")', 'homeFor("~/.t4/")'],
    ['homeFor("/home/dev/.t3/")', 'homeFor("/home/dev/.t4/")'],
    ['path.join(home, ".t3", "userdata"', 'path.join(home, ".t4", "userdata"'],
  ],
  "apps/desktop/src/app/DesktopUserData.test.ts": [
    ['path.join(directory, "t3code-v2")', 'path.join(directory, "t4")'],
  ],
  // The renamed client label as the request body carries it.
  "packages/client-runtime/src/authorization/remote.test.ts": [
    ["client_label=T3+Code+Mobile", "client_label=T4+Mobile"],
  ],
};

// Only files that mention a pattern; a full ls-files listing overflows the spawn buffer.
const files = NodeChildProcess.execFileSync(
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
for (const file of Object.keys(TARGETED)) if (!files.includes(file)) files.push(file);

let changed = 0;
for (const file of files) {
  const path = NodePath.resolve(root, file);
  let text;
  try {
    text = NodeFS.readFileSync(path, "utf8");
  } catch {
    continue; // deleted in the working tree, or a submodule
  }
  if (text.includes("\0")) continue;
  let next = text;
  for (const [from, to] of RULES) next = next.replace(from, to);
  for (const [from, to] of TARGETED[file] ?? []) {
    if (!next.includes(from) && !next.includes(to))
      console.warn(`${file}: rule no longer matches: ${from}`);
    next = next.replaceAll(from, to);
  }
  if (next !== text) {
    changed++;
    if (check) console.log(file);
    else NodeFS.writeFileSync(path, next);
  }
}

console.log(`${check ? "would rewrite" : "rewrote"} ${changed} files`);
if (check && changed > 0) process.exitCode = 1;
