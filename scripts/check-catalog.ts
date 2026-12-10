/**
 * Every component exported from packages/shared/ui must be demonstrated on
 * /design-system:
 * - its name is in the `covers` array of exactly one sections/*.covers.ts, and that
 *   file is wired into the registry (a covers file the registry does not import
 *   shows nothing);
 * - it has a story (`component: "…"` in catalog/stories/*.story.ts, driven by the
 *   viewer's controls) or, until it is converted, a `<Demo name="…">`;
 * - the catalog really draws it: some file under apps/web/src/lib/catalog imports
 *   it from @yard/shared/ui and uses it (a story or demo that only names it, and
 *   renders something else, does not count);
 * - a story's `section` is one of the registry's section ids.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const uiDir = join(root, "packages", "shared", "ui");
const catalogDir = join(root, "apps", "web", "src", "lib", "catalog");
const sectionsDir = join(catalogDir, "sections");
const storiesDir = join(catalogDir, "stories");
const read = (path: string) => readFileSync(path, "utf8");
const problems: string[] = [];

// Every entry file of the package (app.ts, view.ts, controls.ts, …), not only index.ts.
const exported = new Set<string>();
for (const file of readdirSync(uiDir).filter((f) => f.endsWith(".ts"))) {
	for (const m of read(join(uiDir, file)).matchAll(/export\s*\{\s*default as (\w+)/g)) exported.add(m[1]!);
}

const storied = new Set<string>();
const storyCount = new Map<string, number>();
const sectionIds = new Set([...read(join(catalogDir, "registry.ts")).matchAll(/\{\s*id:\s*"([\w-]+)"/g)].map((m) => m[1]!));
for (const file of readdirSync(storiesDir).filter((f) => f.endsWith(".story.ts") || f.endsWith(".stories.ts") || f === "CanvasData.ts")) {
	const src = read(join(storiesDir, file));
	for (const m of src.matchAll(/component:\s*"(\w+)"/g)) {
		storyCount.set(m[1]!, (storyCount.get(m[1]!) ?? 0) + 1);
		storied.add(m[1]!);
	}
	// the canvas stories build theirs with small helpers: `block("NoteBlock", …)`
	for (const m of src.matchAll(/^\s*(?:block|box|picker|chrome)\("(\w+)"/gm)) storied.add(m[1]!);
	// a story's own `section: "…"` starts its line (an arg called section sits inside `args: { … }`)
	for (const m of src.matchAll(/(?:^\s*section:|const section =)\s*"([\w-]+)"/gm)) {
		if (!sectionIds.has(m[1]!)) problems.push(`stories/${file} puts a story in section "${m[1]}", which the registry does not have`);
	}
}

const registry = read(join(catalogDir, "registry.ts"));
const coveredBy = new Map<string, string[]>();
const demoed = new Set<string>();
for (const file of readdirSync(sectionsDir)) {
	const src = read(join(sectionsDir, file));
	if (file.endsWith(".covers.ts")) {
		if (!registry.includes(`"./sections/${file}"`)) problems.push(`sections/${file} is not imported by registry.ts, so what it covers is never shown`);
		const list = src.match(/covers\s*(?::[^=]+)?=\s*\[([\s\S]*?)\]/)?.[1];
		if (list === undefined) problems.push(`sections/${file} has no \`covers = [ … ]\` array`);
		for (const m of (list ?? "").matchAll(/"(\w+)"/g)) coveredBy.set(m[1]!, [...(coveredBy.get(m[1]!) ?? []), file]);
	}
	if (file.endsWith(".svelte")) for (const m of src.matchAll(/<Demo\s+name="(\w+)"/g)) demoed.add(m[1]!);
}

// What the catalog imports from the shared UI and uses past its import line.
const drawn = new Set<string>();
const catalogFiles = [catalogDir, sectionsDir, storiesDir].flatMap((dir) => readdirSync(dir).filter((f) => /\.(svelte|ts)$/.test(f)).map((f) => join(dir, f)));
for (const path of catalogFiles) {
	const src = read(path);
	const imported = new Set<string>();
	for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@yard\/shared\/ui[^"]*"/g)) {
		for (const part of m[1]!.split(",")) {
			const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop()!.trim();
			if (name && !part.trim().startsWith("type ")) imported.add(name);
		}
	}
	for (const m of src.matchAll(/import\s+(\w+)\s+from\s*"@yard\/shared\/ui\/[^"]*\.svelte"/g)) imported.add(m[1]!);
	const body = src.replace(/^\s*import\b[\s\S]*?from\s*"[^"]*";?/gm, "");
	for (const name of imported) if (new RegExp(`\\b${name}\\b`).test(body)) drawn.add(name);
}

for (const name of [...exported].sort()) {
	const sections = coveredBy.get(name) ?? [];
	if (!sections.length) problems.push(`${name} is exported but not listed in any sections/*.covers.ts`);
	else if (sections.length > 1) problems.push(`${name} is listed in more than one covers file (${sections.join(", ")}); keep it in the section that shows it`);
	if (sections.length && !demoed.has(name) && !storied.has(name)) problems.push(`${name} is listed as covered but has neither a story nor a <Demo name="${name}">`);
	if (!drawn.has(name)) problems.push(`${name} has an entry but nothing under apps/web/src/lib/catalog imports it from @yard/shared/ui and draws it`);
}
for (const name of [...coveredBy.keys()].sort()) {
	if (!exported.has(name)) problems.push(`${name} is listed as covered but is not exported from packages/shared/ui`);
}

// The viewer opens one story per name (`?c=`), so a second `component: "X"` story is not reachable by its link.
const twice = [...storyCount].filter(([, n]) => n > 1).map(([name, n]) => `${name} (${n})`);
if (twice.length) console.warn(`! more than one story for: ${twice.join(", ")}; /design-system?c= opens only one of them`);

if (problems.length) {
	console.error(problems.map((p) => `✗ ${p}`).join("\n"));
	process.exit(1);
}
console.log(`catalog ok — ${exported.size} components on /design-system, ${[...exported].filter((n) => storied.has(n)).length} with stories`);
