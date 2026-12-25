import { type Organization, organizationSettings } from "../shared/model";

export class PartialChange extends Error {}

// Keep the same canonical field order as the next useSettings snapshot.
// A native rename or deletion has already committed even if this save fails.
export async function commitChange(next: Organization, save: (value: Organization) => Promise<boolean>, native?: "deleted" | "renamed") {
  try {
    const value = organizationSettings.schema.parse(next);
    if (await save(value)) return value;
    throw new Error("Could not save. Reload projects and try again.");
  } catch (cause) {
    if (!native) throw cause;
    throw new PartialChange(`Project ${native}. Organization settings could not be saved. Reload to see the latest version.`, { cause });
  }
}
