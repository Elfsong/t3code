#!/usr/bin/env node
// Builds a T4 installer under the next T4 build number: node fork/package.mjs
// The number is only shown to people ("v5"). The app's real version stays upstream's.
// The server for SSH hosts has its own number, fork/server-runtime.json (see fork/README.md).
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.join(import.meta.dirname, "..");
const readJson = (file) => JSON.parse(NodeFS.readFileSync(NodePath.join(root, file), "utf8"));

// The installer asks SSH hosts for this exact server release; without it no SSH host can connect.
const serverVersion = `${readJson("apps/server/package.json").version}-t4.${readJson("fork/server-runtime.json").build}`;
const origin = NodeChildProcess.execFileSync("git", ["remote", "get-url", "origin"], {
  cwd: root,
  encoding: "utf8",
});
const repo = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\s*$/.exec(origin)?.[1];
const serverRelease = NodeChildProcess.spawnSync(
  "gh",
  ["release", "view", `v${serverVersion}`, "-R", repo ?? ""],
  { cwd: root, stdio: "ignore" },
);
if (repo === undefined || serverRelease.status !== 0) {
  console.error(
    `Server release v${serverVersion} is not published, so SSH hosts could not start a server.\n` +
      "Raise fork/server-runtime.json, push local-build and wait for the T4 server runtime workflow.",
  );
  process.exit(1);
}

const buildFile = NodePath.join(root, "fork/build.json");
const before = NodeFS.readFileSync(buildFile, "utf8");
const build = JSON.parse(before).build + 1;
NodeFS.writeFileSync(buildFile, `{ "build": ${build} }\n`);
const { status } = NodeChildProcess.spawnSync(
  process.execPath,
  [
    "scripts/build-desktop-artifact.ts",
    "--platform",
    "mac",
    "--target",
    "dmg",
    "--arch",
    "arm64",
    "--output-dir",
    "release/old",
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit" },
);
if (status !== 0) NodeFS.writeFileSync(buildFile, before);
else {
  const dmg = `T4-v${build}.dmg`;
  // release/ shows only the newest installer; earlier ones and build leftovers are in release/old.
  // One left from packaging this same number before must not replace the installer just built.
  for (const name of NodeFS.readdirSync(NodePath.join(root, "release"))) {
    if (name === "old" || name === dmg) continue;
    NodeFS.renameSync(
      NodePath.join(root, "release", name),
      NodePath.join(root, "release/old", name),
    );
  }
  NodeFS.renameSync(NodePath.join(root, "release/old", dmg), NodePath.join(root, "release", dmg));
  console.log(`T4 build ${build}: commit fork/build.json`);
}
process.exit(status ?? 1);
