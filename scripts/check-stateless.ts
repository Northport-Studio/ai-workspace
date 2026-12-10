/**
 * Components are stateless: data comes in by props, events go out by callbacks (AGENTS.md). A ratchet, not a rewrite.
 * It fails when
 *   - a component in packages/shared/ui imports `#lib` (the shared UI knows nothing of the app),
 *   - a component in apps/web/src/lib imports the API client (`#lib/api.ts`),
 *   - a component in apps/web/src/lib imports global state (`#lib/state/…`); `#lib/state` holds what is live, and a
 *     pure helper or constant lives in `#lib/format/…`, which a component may import,
 *   - those two hold too for a route's own components (apps/web/src/routes, not its `+page`/`+layout`, which make the
 *     systems and hand them down; nor a By Yard mod's page, apps/web/src/lib/mods/pages, which is a route's page
 *     drawn by the mod's view),
 *   - a component in apps/web fetches, opens a socket or uses web storage itself, or copies a prop into a `$state`
 *     not marked `// ui-state: <why>`,
 *   - a component in apps/web keeps any other `$state` not marked `// ui-state: <why>` (unmarked-state), makes its own
 *     system with `new XxxState(` (own-state-class), or imports a module-level instance from any module: a singleton
 *     (`export const x = new …`) or an exported `$state` (module-instance),
 *   - a view component (packages/shared/ui/view) keeps a `$state` not marked `// ui-state: <why>`,
 *   - a shared component keeps a `$state` that starts from a prop, not marked `// ui-state:`,
 *   - shared UI fetches, opens a socket, or uses web storage or cookies (scripts/lib/stateless.ts),
 * unless that exact import is in the baseline (scripts/stateless-baseline.txt), which may only shrink: a line nothing
 * needs any more fails too, and so does a line that was not in the committed baseline.
 *
 *   bun run check:stateless           check
 *   bun run check:stateless --shrink  take out the lines nothing needs any more
 *   bun run check:stateless --adopt   once, when a rule is added: put its hits of today in the baseline
 */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { appComponentRules, moduleInstances, sharedUiRules, specifiers, valueImports } from "./lib/stateless.ts";
import { ROOT as root, type SourceFile, sourceFiles, under } from "./lib/walk.ts";

/** No component or system compares provider names: what an agent can do is read from `AGENT_CATALOG`'s capabilities. */
const PROVIDER_CHECK = /(?:===|!==)\s*"(?:claude|codex|cursor|grok|fake)"|"(?:claude|codex|cursor|grok|fake)"\s*(?:===|!==)|new Set\(\[\s*"(?:claude|codex|cursor|grok|fake)"/;
const BASELINE = "scripts/stateless-baseline.txt";
const baselinePath = join(root, BASELINE);
const WEB_LIB = join(root, "apps/web/src/lib");
const SHARED_UI = join(root, "packages/shared/ui");
const ROUTES = join(root, "apps/web/src/routes");
/** A route's page, layout or error page: these make the systems and hand them to components, so they may import them. */
const ROUTE_FILE = /(^|\/)\+(page|layout|error)(@[^/]*)?\.svelte$/;
/** A By Yard mod's page (`#lib/mods/modules.ts`): what a route's page was, drawn now by the mod's view, so it makes the systems too. */
const MODULE_PAGE = /^apps\/web\/src\/lib\/mods\/pages\/[^/]+\/[A-Z][^/]*\.svelte$/;

/** The components under a directory, and with `scripts` its modules too. */
function components(files: SourceFile[], dir: string, scripts = false): SourceFile[] {
	return under(files, relative(root, dir)).filter(({ rel }) => rel.endsWith(".svelte") || (scripts && rel.endsWith(".ts") && !rel.endsWith(".test.ts")));
}

/** An import as `#lib/…`, whichever way it is written: `../state/x.ts` from a file in the lib is the same import. */
function libPath(spec: string, file: string): string | null {
	if (spec === "#lib" || spec.startsWith("#lib/")) return spec;
	if (!spec.startsWith(".")) return null;
	const target = resolve(dirname(file), spec);
	const inLib = relative(WEB_LIB, target);
	return inLib.startsWith("..") ? null : `#lib/${inLib}`;
}

const API = /^#lib\/api(\.ts)?$/;
const STATE = /^#lib\/state(\/|$)/;
const SHARED_PKG = join(root, "packages/shared");
const sharedExports = JSON.parse(readFileSync(join(SHARED_PKG, "package.json"), "utf8")).exports as Record<string, string | { default: string }>;

/** The file an import names, for the app's own modules and @yard/shared; null for packages from node_modules. */
function resolveModule(spec: string, from: string): string | null {
	let base: string | null = null;
	if (spec === "#lib" || spec.startsWith("#lib/")) base = join(WEB_LIB, spec.slice(5));
	else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
	else if (spec === "@yard/shared" || spec.startsWith("@yard/shared/")) {
		const sub = `.${spec.slice("@yard/shared".length)}`;
		const exact = sharedExports[sub];
		if (exact) base = join(SHARED_PKG, typeof exact === "string" ? exact : exact.default);
		else if (sub.startsWith("./ui/")) base = join(SHARED_PKG, sub);
	}
	if (!base) return null;
	for (const candidate of [base, `${base}.ts`, `${base}.svelte.ts`, join(base, "index.ts")]) {
		if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
	}
	return null;
}

const instanceCache = new Map<string, Set<string>>();
/** The names a module exports that are instances made at load, following its re-exports. */
function instancesOf(file: string, seen = new Set<string>()): Set<string> {
	const cached = instanceCache.get(file);
	if (cached) return cached;
	if (seen.has(file) || file.endsWith(".svelte") || !/\.(ts|js)$/.test(file)) return new Set();
	seen.add(file);
	const { names, reexports } = moduleInstances(readFileSync(file, "utf8"));
	for (const re of reexports) {
		const target = resolveModule(re.spec, file);
		if (!target) continue;
		const there = instancesOf(target, seen);
		if (re.names === "*") for (const n of there) if (n !== "default") names.add(n);
		else for (const { from, as } of re.names) if (there.has(from)) names.add(as);
	}
	instanceCache.set(file, names);
	return names;
}

/** Whether a component imports a module-level instance (a singleton system, a `$state` exported by a module). */
function importsInstance(source: string, file: string): boolean {
	const script = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).join("\n");
	for (const { spec, names } of valueImports(script)) {
		const target = resolveModule(spec, file);
		if (!target) continue;
		const instances = instancesOf(target);
		if (names.some((n) => (n === "*" ? instances.size > 0 : instances.has(n)))) return true;
	}
	return false;
}

/** Each `<rule> <file>` that breaks the rules today. */
function violations(files: SourceFile[]): Set<string> {
	const found = new Set<string>();
	for (const { rel, text } of components(files, SHARED_UI)) {
		for (const spec of specifiers(text)) if (spec === "#lib" || spec.startsWith("#lib/")) found.add(`ui-imports-lib ${rel}`);
	}
	for (const { rel, text } of [...components(files, WEB_LIB), ...components(files, SHARED_UI)]) {
		if (rel.includes("/catalog/")) continue;
		if (PROVIDER_CHECK.test(text)) found.add(`provider-name ${rel}`);
	}
	const routeComponents = components(files, ROUTES).filter(({ rel }) => !ROUTE_FILE.test(rel));
	const libComponents = components(files, WEB_LIB).filter(({ rel }) => !MODULE_PAGE.test(rel));
	for (const { path: file, rel, text: source } of [...libComponents, ...routeComponents]) {
		for (const spec of specifiers(source)) {
			const lib = libPath(spec, file);
			if (!lib) continue;
			if (API.test(lib)) found.add(`imports-api ${rel}`);
			if (STATE.test(lib)) found.add(`imports-state ${rel}`);
		}
		// A catalog story stands in for the system: it starts its demo state from the variant it is shown in.
		if (!rel.includes("/catalog/")) {
			for (const rule of appComponentRules(source)) found.add(`${rule} ${rel}`);
			if (importsInstance(source, file)) found.add(`module-instance ${rel}`);
		}
	}
	for (const { rel, text } of components(files, SHARED_UI, true)) {
		for (const rule of sharedUiRules(rel, text)) found.add(`${rule} ${rel}`);
	}
	return found;
}

const parse = (text: string) => text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));

let baseline: string[] = [];
try {
	baseline = parse(readFileSync(baselinePath, "utf8"));
} catch {
	// No baseline yet: everything is new.
}

const git = (...args: string[]) => {
	const run = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "ignore" });
	return run.exitCode === 0 ? run.stdout.toString() : null;
};

/**
 * The baseline at the point this work started from (the merge base with main, or else the last commit), and the
 * rules the check knew then: a rule added since may bring its hits of that day into the baseline once (`--adopt`).
 */
function committedBaseline(): { lines: string[]; knows: (rule: string) => boolean } | null {
	const base = git("merge-base", "HEAD", "origin/main")?.trim();
	for (const rev of [base, "HEAD"]) {
		if (!rev) continue;
		const text = git("show", `${rev}:${BASELINE}`);
		if (text === null) continue;
		const script = git("show", `${rev}:scripts/check-stateless.ts`) ?? "";
		return { lines: parse(text), knows: (rule) => script.includes(`"${rule}":`) };
	}
	return null;
}

const HEADER = "# Components that break the stateless rules today (scripts/check-stateless.ts). This list may only shrink.\n";
const WHY: Record<string, string> = {
	"ui-imports-lib": "imports #lib, and the shared UI must not know the app",
	"imports-api": "imports #lib/api.ts: a component takes data by props, and a system (`*.svelte.ts`) calls the API",
	"imports-state": "imports #lib/state: a component takes state by props, and a system holds it",
	"provider-name": "compares a provider's name: a control shows or hides by the catalog's capabilities (`capabilitiesOf`)",
	"view-state": "keeps a $state in a view component: a view draws what its host gives it; mark only UI state (`// ui-state: <why>`)",
	"prop-copy": "copies a prop into a $state, which goes stale when the prop changes: read the prop, or mark a deliberate draft `// ui-state: <why>`",
	"io-in-ui": "fetches, opens a socket or uses web storage in a component: a component is given its data and a system (`*.svelte.ts`) loads it",
	"unmarked-state": "keeps a $state not marked `// ui-state: <why>`: data state lives in a system (`#lib/state/…`) the route makes and passes down",
	"own-state-class": "makes its own system (`new XxxState(`): the route or parent makes it and passes it in",
	"module-instance": "imports a module-level instance (a singleton or an exported $state): take it as a prop from the route",
};

/** Checks these files against the baseline (or with `--adopt` / `--shrink`, rewrites it); the problems found. */
export function checkStateless(files: SourceFile[], argv: string[] = []): string[] {
	const now = violations(files);
	const known = new Set(baseline);
	const committed = committedBaseline();

	if (argv.includes("--adopt")) {
		// Today's hits of the rules added since the committed baseline: the starting point of their ratchet.
		const adopted = [...now].filter((line) => !known.has(line) && committed && !committed.knows(line.split(" ")[0]!));
		writeFileSync(baselinePath, `${HEADER}${[...baseline, ...adopted].sort().join("\n")}\n`);
		console.log(`baseline: adopted ${adopted.length} lines of new rules`);
		return [];
	}
	if (argv.includes("--shrink")) {
		const kept = baseline.filter((line) => now.has(line));
		writeFileSync(baselinePath, `${HEADER}${kept.join("\n")}\n`);
		console.log(`baseline: ${baseline.length} -> ${kept.length}`);
		return [];
	}

	const problems: string[] = [];
	for (const line of [...now].sort()) {
		if (known.has(line)) continue;
		const [rule, file] = line.split(" ");
		problems.push(`${file} ${WHY[rule!]}`);
	}
	for (const line of baseline) if (!now.has(line)) problems.push(`${BASELINE}: "${line}" no longer applies, so take it out (bun run check:stateless --shrink)`);
	if (committed) {
		const before = new Set(committed.lines);
		for (const line of baseline) {
			if (before.has(line) || !committed.knows(line.split(" ")[0]!)) continue;
			problems.push(`${BASELINE}: "${line}" was added, and this list may only shrink`);
		}
	}

	if (problems.length) console.error(problems.map((problem) => `✗ ${problem}`).join("\n"));
	else console.log(`stateless ok: ${new Set(baseline.map((line) => line.split(" ")[1])).size} components in the baseline`);
	return problems;
}

if (import.meta.main && checkStateless(sourceFiles(), process.argv).length) process.exit(1);
