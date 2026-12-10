// Signs the packaged app for this Mac. With an "Apple Development" certificate (free, made in Xcode)
// every build has the same signer, so one "Always Allow" on the Keychain prompt lasts across builds.
// Without one it signs ad hoc, and macOS asks again after each install.
import * as NodeChildProcess from "node:child_process";

export default function sign({ app }) {
  const found = NodeChildProcess.execFileSync(
    "/usr/bin/security",
    ["find-identity", "-v", "-p", "codesigning"],
    {
      encoding: "utf8",
    },
  ).match(/([0-9A-F]{40}) "Apple Development:/);
  console.log(`T4 signing: ${found ? "Apple Development certificate" : "ad hoc, no certificate"}`);
  NodeChildProcess.execFileSync(
    "/usr/bin/codesign",
    ["--force", "--deep", "--timestamp=none", "--sign", found?.[1] ?? "-", app],
    { stdio: "inherit" },
  );
}
