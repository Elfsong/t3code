// Fork-only: picks up the plaintext catalog that fork/import-t3-config.mjs decrypted from an
// installed T3 Code, so T4 can re-encrypt it under its own keychain key on first start.
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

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
