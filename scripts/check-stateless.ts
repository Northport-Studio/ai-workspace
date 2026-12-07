/**
 * Components are stateless: data comes in by props, events go out by callbacks (AGENTS.md). A ratchet, not a rewrite.
 * It fails when
 *   - a component in packages/shared/ui imports `#lib` (the shared UI knows nothing of the app),
 *   - a component in apps/web/src/lib imports the API client (`#lib/api.ts`),
 *   - a component in apps/web/src/lib imports global state (`#lib/state/…`); `#lib/state` holds what is live, and a
 *     pure helper or constant lives in `#lib/format/…`, which a component may import,
 *   - those two hold too for a route's own components (apps/web/src/routes, not its `+page`/`+layout`, which make the
 *     systems and hand them down),
 *   - a component in apps/web fetches, opens a socket or uses web storage itself, or copies a prop into a `$state`
 *     not marked `// ui-state: <why>`,
 *   - a view component (packages/shared/ui/view) keeps a `$state` not marked `// ui-state: <why>`,
 *   - a shared component keeps a `$state` that starts from a prop, not marked `// ui-state:`,
 *   - shared UI fetches, opens a socket, or uses web storage or cookies (scripts/lib/stateless.ts),
 * unless that exact import is in the baseline (scripts/stateless-baseline.txt), which may only shrink: a line nothing
 * needs any more fails too, and so does a line that was not in the committed baseline.
 *
 *   bun run check:stateless           check
 *   bun run check:stateless --shrink  take out the lines nothing needs any more
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { appComponentRules, sharedUiRules, specifiers } from "./lib/stateless.ts";

const root = join(import.meta.dir, "..");
/** No component or system compares provider names: what an agent can do is read from `AGENT_CATALOG`'s capabilities. */
const PROVIDER_CHECK = /(?:===|!==)\s*"(?:claude|codex|cursor|grok|fake)"|"(?:claude|codex|cursor|grok|fake)"\s*(?:===|!==)|new Set\(\[\s*"(?:claude|codex|cursor|grok|fake)"/;
const BASELINE = "scripts/stateless-baseline.txt";
const baselinePath = join(root, BASELINE);
const WEB_LIB = join(root, "apps/web/src/lib");
const SHARED_UI = join(root, "packages/shared/ui");
const ROUTES = join(root, "apps/web/src/routes");
/** A route's page, layout or error page: these make the systems and hand them to components, so they may import them. */
const ROUTE_FILE = /(^|\/)\+(page|layout|error)(@[^/]*)?\.svelte$/;

function components(dir: string, out: string[] = [], scripts = false): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) components(path, out, scripts);
		else if (name.endsWith(".svelte") || (scripts && name.endsWith(".ts") && !name.endsWith(".test.ts"))) out.push(path);
	}
	return out;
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

/** Each `<rule> <file>` that breaks the rules today. */
function violations(): Set<string> {
	const found = new Set<string>();
	for (const file of components(SHARED_UI)) {
		const rel = relative(root, file);
		for (const spec of specifiers(readFileSync(file, "utf8"))) if (spec === "#lib" || spec.startsWith("#lib/")) found.add(`ui-imports-lib ${rel}`);
	}
	for (const file of [...components(WEB_LIB), ...components(SHARED_UI)]) {
		const rel = relative(root, file);
		if (rel.includes("/catalog/")) continue;
		if (PROVIDER_CHECK.test(readFileSync(file, "utf8"))) found.add(`provider-name ${rel}`);
	}
	const routeComponents = components(ROUTES).filter((file) => file.endsWith(".svelte") && !ROUTE_FILE.test(file));
	for (const file of [...components(WEB_LIB), ...routeComponents]) {
		const rel = relative(root, file);
		const source = readFileSync(file, "utf8");
		for (const spec of specifiers(source)) {
			const lib = libPath(spec, file);
			if (!lib) continue;
			if (API.test(lib)) found.add(`imports-api ${rel}`);
			if (STATE.test(lib)) found.add(`imports-state ${rel}`);
		}
		// A catalog story stands in for the system: it starts its demo state from the variant it is shown in.
		if (!rel.includes("/catalog/")) for (const rule of appComponentRules(source)) found.add(`${rule} ${rel}`);
	}
	for (const file of components(SHARED_UI, [], true)) {
		const rel = relative(root, file);
		for (const rule of sharedUiRules(rel, readFileSync(file, "utf8"))) found.add(`${rule} ${rel}`);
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

/** The baseline at the point this work started from: the merge base with main, or else the last commit. */
function committedBaseline(): string[] | null {
	const git = (...args: string[]) => {
		const run = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "ignore" });
		return run.exitCode === 0 ? run.stdout.toString() : null;
	};
	const base = git("merge-base", "HEAD", "origin/main")?.trim();
	for (const rev of [base, "HEAD"]) {
		if (!rev) continue;
		const text = git("show", `${rev}:${BASELINE}`);
		if (text !== null) return parse(text);
	}
	return null;
}

const HEADER = "# Components that break the stateless rules today (scripts/check-stateless.ts). This list may only shrink.\n";
const now = violations();
const known = new Set(baseline);

if (process.argv.includes("--shrink")) {
	const kept = baseline.filter((line) => now.has(line));
	writeFileSync(baselinePath, `${HEADER}${kept.join("\n")}\n`);
	console.log(`baseline: ${baseline.length} -> ${kept.length}`);
	process.exit(0);
}

const WHY: Record<string, string> = {
	"ui-imports-lib": "imports #lib, and the shared UI must not know the app",
	"imports-api": "imports #lib/api.ts: a component takes data by props, and a system (`*.svelte.ts`) calls the API",
	"imports-state": "imports #lib/state: a component takes state by props, and a system holds it",
	"provider-name": "compares a provider's name: a control shows or hides by the catalog's capabilities (`capabilitiesOf`)",
	"view-state": "keeps a $state in a view component: a view draws what its host gives it; mark only UI state (`// ui-state: <why>`)",
	"prop-copy": "copies a prop into a $state, which goes stale when the prop changes: read the prop, or mark a deliberate draft `// ui-state: <why>`",
	"io-in-ui": "fetches, opens a socket or uses web storage in a component: a component is given its data and a system (`*.svelte.ts`) loads it",
};

const problems: string[] = [];
for (const line of [...now].sort()) {
	if (known.has(line)) continue;
	const [rule, file] = line.split(" ");
	problems.push(`${file} ${WHY[rule!]}`);
}
for (const line of baseline) if (!now.has(line)) problems.push(`${BASELINE}: "${line}" no longer applies, so take it out (bun run check:stateless --shrink)`);
const committed = committedBaseline();
if (committed) {
	const before = new Set(committed);
	for (const line of baseline) if (!before.has(line)) problems.push(`${BASELINE}: "${line}" was added, and this list may only shrink`);
}

if (problems.length) {
	console.error(problems.map((problem) => `✗ ${problem}`).join("\n"));
	process.exit(1);
}
const files = new Set(baseline.map((line) => line.split(" ")[1]));
console.log(`stateless ok: ${files.size} components in the baseline`);
