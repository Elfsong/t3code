#!/usr/bin/env node
// One-time import of an installed T3 Code's settings into T4 (fork-only; ~/.t3 is only read).
// Flags: --dev (into ~/.t4/dev), --with-history, --no-catalog (skip the Keychain prompt).
// The saved-environment catalog is decrypted with T3's keychain key and written mode 600; T4
// re-encrypts it under its own key on the next start. Quit T4 first.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const args = new Set(process.argv.slice(2));
const source = NodePath.join(
  process.env.T3_HOME ?? NodePath.join(NodeOS.homedir(), ".t3"),
  "userdata",
);
const target = NodePath.join(
  process.env.T4_HOME ?? NodePath.join(NodeOS.homedir(), ".t4"),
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

if (!NodeFS.existsSync(source)) {
  console.error(`No T3 Code data at ${source}.`);
  process.exit(1);
}
NodeFS.mkdirSync(target, { recursive: true, mode: 0o700 });

const keepExisting = (file) => {
  if (!NodeFS.existsSync(file)) return;
  const backup = `${file}.before-t3-import-${stamp}`;
  NodeFS.renameSync(file, backup);
  console.log(`  kept previous ${NodePath.basename(file)} as ${NodePath.basename(backup)}`);
};

for (const name of FILES) {
  const from = NodePath.join(source, name);
  if (!NodeFS.existsSync(from)) continue;
  const to = NodePath.join(target, name);
  keepExisting(to);
  NodeFS.copyFileSync(from, to);
  console.log(`copied ${name}`);
}
for (const name of DIRS) {
  const from = NodePath.join(source, name);
  if (!NodeFS.existsSync(from)) continue;
  NodeFS.cpSync(from, NodePath.join(target, name), {
    recursive: true,
    force: false,
    errorOnExist: false,
  });
  console.log(`copied ${name}/ (existing files kept)`);
}

if (args.has("--with-history")) {
  const { DatabaseSync, backup } = await import("node:sqlite");
  const to = NodePath.join(target, "statev2.sqlite");
  for (const suffix of ["", "-wal", "-shm"]) keepExisting(to + suffix);
  // A read-only online backup gives a consistent copy even while T3 is running.
  const db = new DatabaseSync(NodePath.join(source, "statev2.sqlite"), { readOnly: true });
  await backup(db, to);
  db.close();
  console.log("copied statev2.sqlite (projects and thread history)");
}

if (!args.has("--no-catalog")) {
  const catalogPath = NodePath.join(source, "connection-catalog.json");
  if (NodeFS.existsSync(catalogPath)) {
    const document = JSON.parse(NodeFS.readFileSync(catalogPath, "utf8"));
    console.log('reading the "t3code Safe Storage" key; macOS may ask you to allow this');
    let password;
    try {
      password = NodeChildProcess.execFileSync(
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
    const to = NodePath.join(target, "connection-catalog.import-from-t3.json");
    NodeFS.writeFileSync(to, catalog, { mode: 0o600 });
    const existing = NodePath.join(target, "connection-catalog.json");
    keepExisting(existing);
    console.log("saved environments staged; T4 stores them encrypted on its next start");
  }
}

console.log(`done: ${target}`);

// Chromium OSCrypt on macOS: "v10" + AES-128-CBC, key = PBKDF2-SHA1(keychain password,
// "saltysalt", 1003 rounds), IV of 16 spaces.
function decryptElectronSafeStorage(data, password) {
  if (data.subarray(0, 3).toString() !== "v10") throw new Error("unexpected safeStorage format");
  const key = NodeCrypto.pbkdf2Sync(password, "saltysalt", 1003, 16, "sha1");
  const decipher = NodeCrypto.createDecipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
  return Buffer.concat([decipher.update(data.subarray(3)), decipher.final()]).toString("utf8");
}
