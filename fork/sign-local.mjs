// Signs the packaged app with "T4 Local Signing" or "Apple Development" from the login keychain so
// one Keychain "Always Allow" lasts across builds; ad hoc otherwise. The updater accepts only builds
// from the installed build's certificate, so never switch signer (see fork/README.md for the backup).
import * as NodeChildProcess from "node:child_process";

const identities = (args) =>
  NodeChildProcess.execFileSync("/usr/bin/security", ["find-identity", ...args, "codesigning"], {
    encoding: "utf8",
  });

export default function sign({ app }) {
  const apple = identities(["-v", "-p"]).match(/([0-9A-F]{40}) "Apple Development:/);
  // Self-signed, so `-v` leaves it out as untrusted; codesign still signs with it.
  const local = identities(["-p"]).match(/([0-9A-F]{40}) "T4 Local Signing"/);
  // The local certificate wins when both exist: switching signers would stop updates.
  const found = local ?? apple;
  console.log(
    `T4 signing: ${local ? "T4 Local Signing certificate" : apple ? "Apple Development certificate" : "ad hoc, no certificate"}`,
  );
  NodeChildProcess.execFileSync(
    "/usr/bin/codesign",
    ["--force", "--deep", "--timestamp=none", "--sign", found?.[1] ?? "-", app],
    { stdio: "inherit" },
  );
}
