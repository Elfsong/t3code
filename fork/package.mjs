#!/usr/bin/env node
// Builds a T4 installer under the next T4 build number: node fork/package.mjs
// The number is only shown to people ("v5"). The app's real version stays upstream's.
// The server for SSH hosts has its own number, fork/server-runtime.json (see fork/README.md).
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const root = path.join(import.meta.dirname, "..");
const buildFile = path.join(root, "fork/build.json");
const before = fs.readFileSync(buildFile, "utf8");
const build = JSON.parse(before).build + 1;
fs.writeFileSync(buildFile, `{ "build": ${build} }\n`);
const { status } = spawnSync(
  process.execPath,
  [
    "scripts/build-desktop-artifact.ts",
    ...["--platform", "mac", "--target", "dmg", "--arch", "arm64", "--output-dir", "release/old"],
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit" },
);
if (status !== 0) fs.writeFileSync(buildFile, before);
else {
  // release/ shows only the newest installer; earlier ones and build leftovers are in release/old.
  for (const name of fs.readdirSync(path.join(root, "release"))) {
    if (name === "old") continue;
    fs.renameSync(path.join(root, "release", name), path.join(root, "release/old", name));
  }
  const dmg = `T4-v${build}.dmg`;
  fs.renameSync(path.join(root, "release/old", dmg), path.join(root, "release", dmg));
  console.log(`T4 build ${build}: commit fork/build.json`);
}
process.exit(status ?? 1);
