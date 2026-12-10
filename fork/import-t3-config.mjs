#!/usr/bin/env node
// One-time import of an installed T3 Code's settings into T4 (fork-only, macOS for the SSH list).
// T4 keeps its own home (~/.t4); this copies T3's configuration across without touching T3:
// ~/.t3/userdata is only read. Quit T4 before running it.
//
//   node fork/import-t3-config.mjs                 into ~/.t4/userdata (packaged T4)
//   node fork/import-t3-config.mjs --dev           into ~/.t4/dev (`vp run dev` / `dev:desktop`)
//   node fork/import-t3-config.mjs --with-history  also copy projects and thread history
//   node fork/import-t3-config.mjs --no-catalog    skip saved environments (no keychain prompt)
//
// Saved environments (SSH and other remotes) live in connection-catalog.json, encrypted with T3's
// "t3code Safe Storage" keychain key. Reading that key makes macOS ask you to allow it. The
// decrypted catalog is written with mode 600 next to T4's state; T4 encrypts it with its own key
// on the next start and deletes the plaintext.
import { execFileSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const args = new Set(process.argv.slice(2));
const source = path.join(process.env.T3_HOME ?? path.join(os.homedir(), ".t3"), "userdata");
const target = path.join(
  process.env.T4_HOME ?? path.join(os.homedir(), ".t4"),
  args.has("--dev") ? "dev" : "userdata",
);
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

// Settings only. Server identity (secrets/, environment-id) stays per app so T3 and T4 never
// pose as the same environment.
const FILES = [
  "settings.json",
  "keybindings.json",
  "client-settings.json",
  "desktop-settings.json",
];
const DIRS = ["themes"];

if (!fs.existsSync(source)) {
  console.error(`No T3 Code data at ${source}.`);
  process.exit(1);
}
fs.mkdirSync(target, { recursive: true, mode: 0o700 });

const keepExisting = (file) => {
  if (!fs.existsSync(file)) return;
  const backup = `${file}.before-t3-import-${stamp}`;
  fs.renameSync(file, backup);
  console.log(`  kept previous ${path.basename(file)} as ${path.basename(backup)}`);
};

for (const name of FILES) {
  const from = path.join(source, name);
  if (!fs.existsSync(from)) continue;
  const to = path.join(target, name);
  keepExisting(to);
  fs.copyFileSync(from, to);
  console.log(`copied ${name}`);
}
for (const name of DIRS) {
  const from = path.join(source, name);
  if (!fs.existsSync(from)) continue;
  fs.cpSync(from, path.join(target, name), { recursive: true, force: false, errorOnExist: false });
  console.log(`copied ${name}/ (existing files kept)`);
}

if (args.has("--with-history")) {
  const { DatabaseSync, backup } = await import("node:sqlite");
  const to = path.join(target, "statev2.sqlite");
  for (const suffix of ["", "-wal", "-shm"]) keepExisting(to + suffix);
  // A read-only online backup gives a consistent copy even while T3 is running.
  const db = new DatabaseSync(path.join(source, "statev2.sqlite"), { readOnly: true });
  await backup(db, to);
  db.close();
  console.log("copied statev2.sqlite (projects and thread history)");
}

if (!args.has("--no-catalog")) {
  const catalogPath = path.join(source, "connection-catalog.json");
  if (fs.existsSync(catalogPath)) {
    const document = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
    console.log('reading the "t3code Safe Storage" key; macOS may ask you to allow this');
    let password;
    try {
      password = execFileSync(
        "security",
        ["find-generic-password", "-s", "t3code Safe Storage", "-w"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ).trim();
    } catch {
      console.error(
        "could not read the keychain key (denied or not found); saved environments were not imported.\n" +
          "Run again with --no-catalog to skip them, or rerun and allow access to import them.",
      );
      process.exit(2);
    }
    const catalog = decryptElectronSafeStorage(
      Buffer.from(document.encryptedCatalog, "base64"),
      password,
    );
    JSON.parse(catalog); // fail here, not in T4, if the key was wrong
    const to = path.join(target, "connection-catalog.import-from-t3.json");
    fs.writeFileSync(to, catalog, { mode: 0o600 });
    const existing = path.join(target, "connection-catalog.json");
    keepExisting(existing);
    console.log("saved environments staged; T4 stores them encrypted on its next start");
  }
}

console.log(`done: ${target}`);

// Chromium OSCrypt on macOS: "v10" + AES-128-CBC, key = PBKDF2-SHA1(keychain password,
// "saltysalt", 1003 rounds), IV of 16 spaces.
function decryptElectronSafeStorage(data, password) {
  if (data.subarray(0, 3).toString() !== "v10") throw new Error("unexpected safeStorage format");
  const key = crypto.pbkdf2Sync(password, "saltysalt", 1003, 16, "sha1");
  const decipher = crypto.createDecipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
  return Buffer.concat([decipher.update(data.subarray(3)), decipher.final()]).toString("utf8");
}
