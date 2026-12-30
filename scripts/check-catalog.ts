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
 * - a story's `section` is one of the registry's section ids, or an old id `SECTION_ALIASES` resolves;
 * - the rebuilt registry (round 3's sheets, F15) is whole: every covers file sits in `GROUPS`, every group and
 *   every `MOVED` entry sends its components to a section that exists, an alias points at a section, and each
 *   section shows something (components sent to it, or a page of its own).
 * - every Pane component in packages/pane/docs/component-api.md is in the catalog (F22). The names are
 *   generated into catalog/component-api.gen.ts (`bun run check:catalog --write` rewrites it; a stale file
 *   fails), and each must be exported, covered and storied, or listed in catalog/component-api.pending.txt
 *   with the F step that builds it (`Name  F27`) or the Yard name it ships under (`Name  =YardName`). That
 *   ledger only shrinks: a listed name that is now in the catalog fails until its line is removed.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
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
const registry = read(join(catalogDir, "registry.ts"));
/** The registry's blocks, by the name of the constant that holds them. */
const block = (name: string, open: string, close: string) => registry.match(new RegExp(`const ${name}[^=]*=\\s*\\${open}([\\s\\S]*?)\\n\\${close};`))?.[1] ?? "";
const sections = [...block("CATALOG", "[", "]").matchAll(/section\(\{\s*id:\s*"([\w-]+)"([^\n]*)/g)].map((m) => ({ id: m[1]!, own: /component:/.test(m[2]!) }));
const groups = [...block("GROUPS", "[", "]").matchAll(/\{\s*id:\s*"([\w-]+)",\s*covers:\s*(\w+|\[\]),\s*to:\s*"([\w-]+)"/g)].map((m) => ({ id: m[1]!, covers: m[2]!, to: m[3]! }));
const moved = [...block("MOVED", "{", "}").matchAll(/^\s*(\w+):\s*"([\w-]+)"/gm)].map((m) => ({ name: m[1]!, to: m[2]! }));
const aliases = [...(registry.match(/SECTION_ALIASES[^=]*=\s*\{([\s\S]*?)\n\};/)?.[1] ?? "").matchAll(/^\s*"?([\w-]+)"?:\s*"([\w-]+)"/gm)].map((m) => ({ from: m[1]!, to: m[2]! }));
const realSections = new Set(sections.map((s) => s.id));
const sectionIds = new Set([...realSections, ...aliases.map((a) => a.from)]);
if (!sections.length) problems.push("registry.ts: no `section({ id: … })` entries found in CATALOG");
for (const g of groups) if (!realSections.has(g.to)) problems.push(`registry.ts: group "${g.id}" sends its components to "${g.to}", which is not a section`);
for (const m of moved) if (!realSections.has(m.to)) problems.push(`registry.ts: MOVED sends ${m.name} to "${m.to}", which is not a section`);
for (const a of aliases) if (!realSections.has(a.to)) problems.push(`registry.ts: SECTION_ALIASES maps "${a.from}" to "${a.to}", which is not a section`);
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

const coveredBy = new Map<string, string[]>();
const demoed = new Set<string>();
for (const file of readdirSync(sectionsDir)) {
	const src = read(join(sectionsDir, file));
	if (file.endsWith(".covers.ts")) {
		if (!registry.includes(`"./sections/${file}"`)) problems.push(`sections/${file} is not imported by registry.ts, so what it covers is never shown`);
		else {
			const local = registry.match(new RegExp(`import \\{ covers as (\\w+) \\} from "\\./sections/${file.replace(/\./g, "\\.")}"`))?.[1];
			if (!local || !groups.some((g) => g.covers === local)) problems.push(`sections/${file} is imported by registry.ts but no GROUPS entry sends its covers to a section`);
		}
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
// A section with nothing sent to it and no page of its own would be an empty sheet.
const shown = new Set([...groups.map((g) => g.to), ...moved.map((m) => m.to)]);
for (const s of sections) if (!s.own && !shown.has(s.id)) problems.push(`registry.ts: section "${s.id}" has no components sent to it and no page of its own`);
for (const name of [...coveredBy.keys()].sort()) {
	if (!exported.has(name)) problems.push(`${name} is listed as covered but is not exported from packages/shared/ui`);
}

// Pane's component API (F22): the generated index of its names, then each name in the catalog or the ledger.
const apiDoc = read(join(root, "packages", "pane", "docs", "component-api.md"));
const apiIndex: { name: string; group: string }[] = [];
{
	let group = "";
	for (const line of apiDoc.split("\n")) {
		const heading = line.match(/^#{2,3}\s+(.+)/);
		if (heading) group = heading[1]!.trim();
		const row = line.match(/^\|\s*`([A-Z]\w*)`/);
		if (row && group !== "Shared types" && !apiIndex.some((e) => e.name === row[1])) apiIndex.push({ name: row[1]!, group });
	}
}
const genPath = join(catalogDir, "component-api.gen.ts");
const gen = [
	"// Generated by scripts/check-catalog.ts from packages/pane/docs/component-api.md. Do not edit:",
	"// run `bun run check:catalog --write` after the doc changes.",
	"export const COMPONENT_API: readonly { name: string; group: string }[] = [",
	...apiIndex.map((e) => `\t{ name: ${JSON.stringify(e.name)}, group: ${JSON.stringify(e.group)} },`),
	"];",
	"",
].join("\n");
if (process.argv.includes("--write")) writeFileSync(genPath, gen);
else if ((() => { try { return read(genPath); } catch { return ""; } })() !== gen) problems.push("catalog/component-api.gen.ts is stale or missing: run `bun run check:catalog --write`");
const pendingPath = join(catalogDir, "component-api.pending.txt");
const pending = new Map<string, string>();
for (const line of read(pendingPath).split("\n")) {
	const [name, why] = line.replace(/#.*/, "").trim().split(/\s+/);
	if (name) pending.set(name, why ?? "");
}
const inCatalog = (name: string) => exported.has(name) && storied.has(name) && (coveredBy.get(name) ?? []).length > 0;
for (const { name, group } of apiIndex) {
	const why = pending.get(name);
	const alias = why?.startsWith("=") ? why.slice(1) : undefined;
	if (inCatalog(name)) {
		if (why !== undefined) problems.push(`component-api.pending.txt still lists ${name}, which is in the catalog now: remove its line`);
	} else if (alias) {
		if (!inCatalog(alias)) problems.push(`component-api.pending.txt says Pane's ${name} ships as ${alias}, which is not in the catalog`);
	} else if (!why || !/^F\d+$/.test(why)) {
		problems.push(`Pane's ${name} (${group}, component-api.md) has no catalog entry: export it with a story, or list it in component-api.pending.txt with its F step`);
	}
}
for (const name of pending.keys()) if (!apiIndex.some((e) => e.name === name)) problems.push(`component-api.pending.txt lists ${name}, which component-api.md does not have`);

// The viewer opens one story per name (`?c=`), so a second `component: "X"` story is not reachable by its link.
const twice = [...storyCount].filter(([, n]) => n > 1).map(([name, n]) => `${name} (${n})`);
if (twice.length) console.warn(`! more than one story for: ${twice.join(", ")}; /design-system?c= opens only one of them`);

if (problems.length) {
	console.error(problems.map((p) => `✗ ${p}`).join("\n"));
	process.exit(1);
}
console.log(`catalog ok — ${exported.size} components on /design-system in ${sections.length} sections (${groups.length} groups, ${moved.length} moved, ${aliases.length} old ids), ${[...exported].filter((n) => storied.has(n)).length} with stories; Pane API ${apiIndex.length - pending.size}/${apiIndex.length} (${pending.size} pending)`);
