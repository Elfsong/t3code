#!/usr/bin/env node
// Builds a T4 installer under the next T4 build number: node fork/package.mjs
// The number is only shown to people ("0.1.15-t4.3"). The app's real version stays upstream's,
// because SSH environments download the t3 release of that version.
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
    ...["--platform", "mac", "--target", "dmg", "--arch", "arm64", "--output-dir", "release"],
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit" },
);
if (status !== 0) fs.writeFileSync(buildFile, before);
else console.log(`T4 build ${build}: commit fork/build.json`);
process.exit(status ?? 1);
