#!/usr/bin/env node
// Re-keys GT catalogs after fork/rebrand.mjs (fork-only). GT keys messages by a hash of the English
// source, so a rename changes keys; this runs `gt generate` and carries each locale's translation
// from the old key to the new one by matching English text. Run from the repo root after `vp i`.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "..");
const APPS = ["apps/web", "apps/mobile", "apps/desktop"];

const readJson = (path) => JSON.parse(NodeFS.readFileSync(path, "utf8"));
const writeJson = (path, value) =>
  NodeFS.writeFileSync(path, JSON.stringify(value, null, 2) + "\n");

let failed = false;
for (const app of APPS) {
  const dir = NodePath.join(root, app, "src/i18n/translations");
  const files = NodeFS.readdirSync(dir).filter((f) => f.endsWith(".json"));
  const before = Object.fromEntries(files.map((f) => [f, readJson(NodePath.join(dir, f))]));

  const gt = NodeChildProcess.spawnSync(
    process.execPath,
    ["node_modules/gt/bin/main.js", "generate"],
    {
      cwd: NodePath.join(root, app),
      encoding: "utf8",
    },
  );
  if (gt.status !== 0) {
    console.error(`${app}: gt generate failed\n${gt.stdout}${gt.stderr}`);
    failed = true;
    continue;
  }

  const oldEn = before["en.json"];
  const newEn = readJson(NodePath.join(dir, "en.json"));
  const oldKeysByText = new Map();
  for (const [key, value] of Object.entries(oldEn)) {
    const text = JSON.stringify(value);
    oldKeysByText.set(text, [...(oldKeysByText.get(text) ?? []), key]);
  }

  const renamed = new Map();
  for (const [key, value] of Object.entries(newEn)) {
    if (key in oldEn) continue;
    const candidates = oldKeysByText.get(JSON.stringify(value)) ?? [];
    const oldKey = candidates.find((k) => !(k in newEn)) ?? candidates[0];
    if (oldKey) renamed.set(key, oldKey);
    else console.warn(`${app}: no previous translation for ${key}`);
  }

  for (const file of files) {
    if (file === "en.json") continue;
    const path = NodePath.join(dir, file);
    const generated = readJson(path);
    const old = before[file];
    // Keep each catalog's own key order so the diff only shows renamed keys.
    const newKeyFor = new Map([...renamed].map(([newKey, oldKey]) => [oldKey, newKey]));
    const next = {};
    for (const [key, value] of Object.entries(old)) {
      const target = newKeyFor.get(key) ?? key;
      if (target in newEn && !(target in next)) next[target] = value;
    }
    for (const key of Object.keys(newEn)) {
      if (!(key in next) && key in generated) next[key] = generated[key];
    }
    writeJson(path, next);
  }
  console.log(`${app}: re-keyed ${renamed.size} messages`);
}

if (failed) process.exitCode = 1;
