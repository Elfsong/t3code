// T4 fork: a client's sign-in names its system ("macOS"). A T4 desktop adds its computer's name
// and an id of the install to that same text, as "macOS · Name · id", which servers store whole.

const SEPARATOR = " · ";
const MAX_NAME = 40;

export interface ClientDevice {
  readonly system: string;
  readonly name: string | null;
  readonly id: string | null;
}

const clean = (part: string | null) => {
  const text = part?.replaceAll("·", " ").replace(/\s+/gu, " ").trim().slice(0, MAX_NAME) ?? "";
  return text === "" ? null : text;
};

/** The system text a sign-in carries. A name without an id, or the reverse, is left out. */
export function describedClientOs(device: ClientDevice): string {
  const name = clean(device.name);
  const id = clean(device.id);
  return name === null || id === null ? device.system : [device.system, name, id].join(SEPARATOR);
}

/** Reads back what `describedClientOs` wrote; any other text is a plain system name. */
export function parseClientOs(os: string): ClientDevice {
  const parts = os.split(SEPARATOR);
  const [system, name, id] = parts;
  return parts.length === 3 && system && name && id
    ? { system, name, id }
    : { system: os, name: null, id: null };
}
