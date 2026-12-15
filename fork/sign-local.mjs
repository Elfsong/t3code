// Signs the packaged app for this Mac. With a stable signer, an "Apple Development" certificate
// (free, made in Xcode) or a self-signed "T4 Local Signing" one in the login keychain, one
// "Always Allow" on the Keychain prompt lasts across builds. Without one it signs ad hoc, and
// macOS asks again after each install. Once users run a certificate-signed build, the updater
// accepts only builds from that same certificate, so keep a backup of it.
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
