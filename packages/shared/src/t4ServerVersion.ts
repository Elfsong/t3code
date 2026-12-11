const FORK_SERVER_VERSION = /-t4\.(\d+)$/;

/**
 * How a server's version reads in the UI. T4's own server is versioned `<upstream>-t4.<n>` so the
 * update and mismatch logic can still compare it with upstream's; people see it as `T4 server v<n>`.
 */
export function serverVersionLabel(version: string): string {
  const build = FORK_SERVER_VERSION.exec(version.trim())?.[1];
  return build === undefined ? version : `T4 server v${build}`;
}

export function isT4ServerVersion(version: string): boolean {
  return FORK_SERVER_VERSION.test(version.trim());
}
