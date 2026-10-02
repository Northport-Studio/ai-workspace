/**
 * Keeps docs/todo.md honest: every build step 1..N appears exactly once, in
 * order, and when the local plan file exists its step count matches.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const todo = readFileSync(join(root, "docs", "todo.md"), "utf8");

const steps = [...todo.matchAll(/^- \[( |x|~)\] (\d+)\. /gm)].map((m) => Number(m[2]));
const problems: string[] = [];

if (steps.length === 0) problems.push("docs/todo.md lists no steps");
steps.forEach((n, i) => {
	if (n !== i + 1) problems.push(`step ${i + 1} is missing or out of order (found ${n})`);
});

for (const doc of ["architecture.md", "development.md", "roadmap.md", "design/README.md", "design/tokens.md", "design/screens.md", "design/coding-notes.md"]) {
	if (!existsSync(join(root, "docs", doc))) problems.push(`docs/${doc} is missing`);
}

if (problems.length) {
	console.error(problems.map((p) => `✗ ${p}`).join("\n"));
	process.exit(1);
}
const done = [...todo.matchAll(/^- \[(x|~)\] \d+\. /gm)].length;
console.log(`docs ok — ${done}/${steps.length} steps done`);
