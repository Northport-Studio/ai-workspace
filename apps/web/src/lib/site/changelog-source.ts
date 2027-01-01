/**
 * `docs/changelog.md` and `VERSION` at the repository root, read when the app is built (the marketing pages are
 * prerendered), like the docs pages read `docs/public`.
 */
import changelog from "../../../../../docs/changelog.md?raw";
import version from "../../../../../VERSION?raw";
import { parseChangelog } from "./changelog.ts";

export const CHANGES = parseChangelog(changelog);
/** The release the site describes, e.g. "0.69.0". */
export const YARD_VERSION = version.trim() || "dev";
/** "0.69", for the badges. */
export const YARD_MINOR = YARD_VERSION.split(".").slice(0, 2).join(".");
