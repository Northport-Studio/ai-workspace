/**
 * The source checks in one process over one file walk (scripts/lib/walk.ts): stateless components
 * (check-stateless.ts) and design tokens (check-tokens.ts). Each also runs alone, with its own flags:
 * `bun run check:stateless --shrink`, `bun run check:tokens --fix`.
 */
import { checkStateless } from "./check-stateless.ts";
import { checkTokens } from "./check-tokens.ts";
import { sourceFiles } from "./lib/walk.ts";

const files = sourceFiles();
const failed = [checkStateless(files), checkTokens(files)].some((problems) => problems.length > 0);
if (failed) process.exit(1);
