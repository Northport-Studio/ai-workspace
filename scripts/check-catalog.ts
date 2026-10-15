/**
 * Every component exported from packages/shared/ui must be demonstrated on
 * /design-system: its name has to appear in a section's `covers` list and as
 * either a story (`component: "…"` in catalog/stories/*.story.ts, driven by the
 * viewer's controls) or, until it is converted, a `<Demo name="…">`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const uiDir = join(root, "packages", "shared", "ui");
const sectionsDir = join(root, "apps", "web", "src", "lib", "catalog", "sections");

const exported = new Set<string>();
for (const file of readdirSync(uiDir).filter((f) => f.endsWith(".ts"))) {
	const src = readFileSync(join(uiDir, file), "utf8");
	for (const m of src.matchAll(/export \{ default as (\w+)/g)) exported.add(m[1]!);
}

const storiesDir = join(root, "apps", "web", "src", "lib", "catalog", "stories");
const storied = new Set<string>();
for (const file of readdirSync(storiesDir).filter((f) => (f.endsWith(".story.ts") || f.endsWith(".stories.ts") || f === "CanvasData.ts"))) {
	const src = readFileSync(join(storiesDir, file), "utf8");
	for (const m of src.matchAll(/component:\s*"(\w+)"/g)) storied.add(m[1]!);
	// the canvas stories build theirs with small helpers: `block("NoteBlock", …)`
	for (const m of src.matchAll(/^\s*(?:block|box|picker|chrome)\("(\w+)"/gm)) storied.add(m[1]!);
}

const covered = new Set<string>();
const demoed = new Set<string>();
for (const file of readdirSync(sectionsDir)) {
	const src = readFileSync(join(sectionsDir, file), "utf8");
	if (file.endsWith(".covers.ts")) for (const m of src.matchAll(/"(\w+)"/g)) covered.add(m[1]!);
	if (file.endsWith(".svelte")) for (const m of src.matchAll(/<Demo\s+name="(\w+)"/g)) demoed.add(m[1]!);
}

const problems: string[] = [];
for (const name of [...exported].sort()) {
	if (!covered.has(name)) problems.push(`${name} is exported but not listed in any sections/*.covers.ts`);
	else if (!demoed.has(name) && !storied.has(name)) problems.push(`${name} is listed as covered but has neither a story nor a <Demo name="${name}">`);
}
for (const name of [...covered].sort()) {
	if (!exported.has(name)) problems.push(`${name} is listed as covered but is not exported from packages/shared/ui`);
}

if (problems.length) {
	console.error(problems.map((p) => `✗ ${p}`).join("\n"));
	process.exit(1);
}
console.log(`catalog ok — ${exported.size} components on /design-system, ${[...exported].filter((n) => storied.has(n)).length} with stories`);
