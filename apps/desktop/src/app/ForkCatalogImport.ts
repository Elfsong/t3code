// oxlint-disable effecttsgo/node-builtin-import -- reads one macOS keychain item through `security` and decrypts with Node crypto.
// Fork-only: picks up the plaintext catalog that fork/import-t3-config.mjs decrypted from an
// installed T3 Code, so T4 can re-encrypt it under its own keychain key on first start.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

export const IMPORT_FILE_NAME = "connection-catalog.import-from-t3.json";

/** Reads the pending import, if any. Failures leave the file for the next start. */
export const readPendingImport = (
  fileSystem: FileSystem.FileSystem,
  path: Path.Path,
  stateDir: string,
) => {
  const importPath = path.join(stateDir, IMPORT_FILE_NAME);
  return fileSystem.readFileString(importPath).pipe(
    Effect.map((contents) => ({ importPath, contents })),
    Effect.option,
  );
};

/** The plaintext holds credentials, so it is removed as soon as T4 has stored it encrypted. */
export const removePendingImport = (fileSystem: FileSystem.FileSystem, importPath: string) =>
  fileSystem.remove(importPath).pipe(Effect.ignore);

/** Chromium OSCrypt on macOS: "v10", then AES-128-CBC under a key derived from the keychain password. */
export function decryptOsCrypt(data: Uint8Array, password: string): string {
  const bytes = Buffer.from(data);
  if (bytes.subarray(0, 3).toString() !== "v10") throw new Error("Not an OSCrypt v10 value.");
  const key = NodeCrypto.pbkdf2Sync(password, "saltysalt", 1003, 16, "sha1");
  const decipher = NodeCrypto.createDecipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
  return Buffer.concat([decipher.update(bytes.subarray(3)), decipher.final()]).toString("utf8");
}

class T3KeyError extends Schema.TaggedError<T3KeyError>()("T3KeyError", {
  cause: Schema.Defect(),
}) {}

const readT3Password = () =>
  new Promise<string>((resolve, reject) => {
    NodeChildProcess.execFile(
      "/usr/bin/security",
      ["find-generic-password", "-s", "t3code Safe Storage", "-w"],
      (error, stdout) => (error ? reject(error) : resolve(stdout.trim())),
    );
  });

let triedT3Key = false;

/**
 * Early T4 builds encrypted the catalog with T3 Code's keychain key. Reads such a catalog so it can
 * be saved under T4's own key. macOS asks the user, so this runs at most once per launch.
 */
export const decryptWithT3Key = Effect.fn("desktop.forkCatalogImport.decryptWithT3Key")(function* (
  encrypted: Uint8Array,
) {
  if (triedT3Key || process.versions.electron === undefined) {
    return Option.none<string>();
  }
  triedT3Key = true;
  return yield* Effect.tryPromise({
    try: async () => decryptOsCrypt(encrypted, await readT3Password()),
    catch: (cause) => new T3KeyError({ cause }),
  }).pipe(Effect.option);
});
