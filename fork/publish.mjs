#!/usr/bin/env node
// Publishes the newest packaged installer as a GitHub release: node fork/publish.mjs
// Run it after `fork/package.mjs`, once `fork/build.json` is committed and pushed. The release is
// tagged `t4-v<build>` at that commit and marked latest, so `releases/latest` is the newest T4.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.join(import.meta.dirname, "..");
const { build } = JSON.parse(NodeFS.readFileSync(NodePath.join(root, "fork/build.json"), "utf8"));
const tag = `t4-v${build}`;
const dmg = NodePath.join(root, "release", `T4-v${build}.dmg`);

function run(command, args, { allowFailure = false } = {}) {
  const result = NodeChildProcess.spawnSync(command, args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0 && !allowFailure) {
    console.error(`${command} ${args.join(" ")}\n${result.stderr.trim()}`);
    process.exit(1);
  }
  return { ok: result.status === 0, out: result.stdout.trim() };
}

if (!NodeFS.existsSync(dmg)) {
  console.error(`No installer at ${dmg}. Run fork/package.mjs first.`);
  process.exit(1);
}
if (run("git", ["status", "--porcelain", "fork/build.json"]).out !== "") {
  console.error("fork/build.json is not committed. Commit and push it first.");
  process.exit(1);
}
// The commit that recorded this build's number is the one the installer was made from.
const head = run("git", ["log", "-1", "--format=%H", "--", "fork/build.json"]).out;
// A release tag must name a commit GitHub has.
if (run("git", ["branch", "-r", "--contains", head]).out === "") {
  console.error("The commit of fork/build.json is not pushed. Push it first.");
  process.exit(1);
}
// Named from `origin`: in a fork, `gh` would otherwise pick the repository it was forked from.
const repo = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(
  run("git", ["remote", "get-url", "origin"]).out,
)?.[1];
if (repo === undefined) {
  console.error("origin is not a GitHub repository.");
  process.exit(1);
}

// What changed since the installer before this one, from the commits' own titles.
const tags = run("gh", [
  "release",
  "list",
  "-R",
  repo,
  "-L",
  "100",
  "--json",
  "tagName",
  "-q",
  ".[].tagName",
]).out.split("\n");
const previous = tags
  .map((name) => Number(/^t4-v(\d+)$/.exec(name)?.[1]))
  .filter((number) => Number.isInteger(number) && number < build)
  .toSorted((left, right) => right - left)[0];
// GitHub made the earlier tag, so this checkout may not have it yet.
if (previous !== undefined) run("git", ["fetch", "--quiet", "origin", "tag", `t4-v${previous}`]);
const range = previous === undefined ? ["-15", head] : [`t4-v${previous}..${head}`];
const changes = run("git", ["log", "--format=%s", ...range])
  .out.split("\n")
  .filter(
    (title) =>
      title !== "" && !title.startsWith("chore(fork): T4 build") && !title.startsWith("Merge "),
  )
  .map((title) => `- ${title}`);
// GitHub rejects release notes over 125,000 characters; an upstream merge lists thousands of titles.
const MAX_LISTED_CHANGES = 300;
const notes = [
  `T4 build ${build} for Apple silicon Macs. T4 is an unofficial fork of T3 Code.`,
  "",
  "## Install",
  "",
  `Download \`T4-v${build}.dmg\`, open it and drag T4 to Applications. The app is not notarized, so`,
  "the first time right-click it and choose Open, or run",
  "`xattr -dr com.apple.quarantine '/Applications/T4 (Beta).app'`.",
  "",
  previous === undefined ? "## Recent changes" : `## Changes since build ${previous}`,
  "",
  ...(changes.length === 0 ? ["- No code changes."] : changes.slice(0, MAX_LISTED_CHANGES)),
  ...(changes.length > MAX_LISTED_CHANGES
    ? [`- …and ${changes.length - MAX_LISTED_CHANGES} more (an upstream merge).`]
    : []),
  "",
].join("\n");

const exists = run("gh", ["release", "view", tag, "-R", repo], { allowFailure: true }).ok;
if (exists) {
  run("gh", ["release", "upload", tag, dmg, "-R", repo, "--clobber"]);
} else {
  const create = ["release", "create", tag, dmg, "-R", repo];
  run("gh", [
    ...create,
    "--target",
    head,
    "--title",
    `T4 v${build} · macOS desktop`,
    "--notes",
    notes,
    "--latest",
  ]);
}
console.log(run("gh", ["release", "view", tag, "-R", repo, "--json", "url", "-q", ".url"]).out);
