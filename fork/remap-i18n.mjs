#!/usr/bin/env node
// Re-keys the GT translation catalogs after fork/rebrand.mjs rewrites English source copy (fork-only).
// GT keys each message by a hash of its English source, so renaming the product changes the key of
// every message that mentions it. This regenerates en.json with `gt generate`, then carries each
// locale's existing translation over from the old key to the new one by matching the English text.
// Run from the repository root after `vp i`:  node fork/remap-i18n.mjs
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const APPS = ["apps/web", "apps/mobile", "apps/desktop"];

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");

let failed = false;
for (const app of APPS) {
  const dir = join(root, app, "src/i18n/translations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const before = Object.fromEntries(files.map((f) => [f, readJson(join(dir, f))]));

  const gt = spawnSync(process.execPath, ["node_modules/gt/bin/main.js", "generate"], {
    cwd: join(root, app),
    encoding: "utf8",
  });
  if (gt.status !== 0) {
    console.error(`${app}: gt generate failed\n${gt.stdout}${gt.stderr}`);
    failed = true;
    continue;
  }

  const oldEn = before["en.json"];
  const newEn = readJson(join(dir, "en.json"));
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
    const path = join(dir, file);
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
