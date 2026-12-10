import { existsSync } from "node:fs";
import { join } from "node:path";

/** The first org's namespace under `orgs/`: a single-org runner's state moves there on its first start (`migrateToOrgLayout`). */
export const PRIMARY_ORG = "default";

/** Written by the migration; its presence is what says the data directory has the per-org layout. */
export const layoutMarker = (dataDir: string) => join(dataDir, "orgs", ".migrated");

/** Where the first org's state, homes and vault key are: `orgs/default` once migrated, else the data directory itself. */
export const layoutRoot = (dataDir: string) => (existsSync(layoutMarker(dataDir)) ? join(dataDir, "orgs", PRIMARY_ORG) : dataDir);
