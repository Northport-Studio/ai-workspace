/**
 * The source checks in one process over one file walk (scripts/lib/walk.ts): stateless components
 * (check-stateless.ts), design tokens (check-tokens.ts) and no pre-Pane styling (check-pane.ts). This is how
 * the root `check` runs `check:stateless`, `check:tokens` and `check:pane`. Each also runs alone, with its own
 * flags: `bun run check:stateless --shrink`, `bun run check:tokens --fix`. check:pane has no flags: any pre-Pane match fails.
 */
import { checkPane } from "./check-pane.ts";
import { checkStateless } from "./check-stateless.ts";
import { checkTokens } from "./check-tokens.ts";
import { sourceFiles } from "./lib/walk.ts";

const files = sourceFiles();
const failed = [checkStateless(files), checkTokens(files), checkPane(files)].some((problems) => problems.length > 0);
if (failed) process.exit(1);
