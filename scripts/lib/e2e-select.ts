/**
 * Picks the e2e files a set of changed files can break (`bun run e2e:changed`).
 * Pure: the caller passes the changed paths, the e2e files, what each e2e file
 * imports and the rules (`e2e/coverage.ts`). See scripts/e2e-changed.ts.
 */
import { readFileSync } from "node:fs";
import { dirname, relative, sep } from "node:path";
import type { Rule } from "../../e2e/coverage.ts";

export interface Selection {
	/** E2E file names (`canvas` for `e2e/canvas.test.ts`), sorted. Every e2e file when `all`. */
	files: string[];
	all: boolean;
	/** Why each e2e file runs: the changed files that pulled it in, with the reason. */
	reasons: Map<string, string[]>;
	/** Changed files that pulled in everything, with the reason. */
	everything: string[];
	/** Changed files no rule matched (they run everything: add them to e2e/coverage.ts). */
	unmapped: string[];
	/** Changed files that need no browser test. */
	skipped: string[];
}

export interface SelectInput {
	changed: string[];
	/** Every e2e file name. */
	e2e: string[];
	rules: readonly Rule[];
	/** For each e2e file name, the repository files it imports (directly or not). */
	imports?: Map<string, Set<string>>;
}

/** `e2e/canvas.test.ts` → `canvas`; anything else → undefined. */
export const e2eName = (path: string): string | undefined => /^e2e\/([^/]+)\.test\.ts$/.exec(path)?.[1];

export function selectE2E({ changed, e2e, rules, imports = new Map() }: SelectInput): Selection {
	const known = new Set(e2e);
	const reasons = new Map<string, string[]>();
	const everything: string[] = [];
	const unmapped: string[] = [];
	const skipped: string[] = [];
	const globs = rules.map((rule) => ({ rule, globs: rule.paths.map((p) => new Bun.Glob(p)) }));
	const add = (name: string, why: string) => {
		if (!reasons.has(name)) reasons.set(name, []);
		reasons.get(name)!.push(why);
	};

	for (const path of [...new Set(changed)].sort()) {
		// 1. An e2e file runs itself (a deleted one has nothing left to run).
		const own = e2eName(path);
		if (own) {
			if (known.has(own)) add(own, `${path} changed`);
			else skipped.push(path);
			continue;
		}
		// 2. A file an e2e file imports runs that file: for the harness that is all of them.
		const importers = e2e.filter((name) => imports.get(name)?.has(path));
		if (importers.length === e2e.length && e2e.length > 0) {
			everything.push(`${path} (imported by every e2e file)`);
			continue;
		}
		const matched = globs.find(({ globs }) => globs.some((g) => g.match(path)))?.rule;
		for (const name of importers) add(name, `${path} (imported by the test)`);
		if (!matched) {
			if (importers.length === 0) unmapped.push(path);
			continue;
		}
		// 3. The first rule that matches.
		if (matched.run === "all") everything.push(`${path} (${matched.why})`);
		else if (matched.run === "none") {
			if (importers.length === 0) skipped.push(path);
		} else for (const name of matched.run) add(name, `${path} (${matched.why})`);
	}

	const all = everything.length > 0 || unmapped.length > 0;
	return { files: all ? [...e2e].sort() : [...reasons.keys()].sort(), all, reasons, everything, unmapped, skipped };
}

/**
 * The short run for one work step (`e2e:changed --quick`): when shared infrastructure or an unmapped file
 * would run everything, run only the journeys the changed files map to directly, plus the smoke journey.
 * The full selection is left to the pull request's checks.
 */
export function quickFiles(selection: Selection, e2e: string[], smoke = "smoke"): string[] {
	if (!selection.all) return selection.files;
	const files = new Set(selection.reasons.keys());
	if (e2e.includes(smoke)) files.add(smoke);
	return [...files].sort();
}

/** Rule targets that name no e2e file (a renamed or deleted test). */
export function unknownTargets(rules: readonly Rule[], e2e: string[]): string[] {
	const known = new Set(e2e);
	const out = new Set<string>();
	for (const rule of rules) if (Array.isArray(rule.run)) for (const name of rule.run) if (!known.has(name)) out.add(name);
	return [...out].sort();
}

/** E2E files no rule names: only a change to the file itself (or a full run) would ever run them. */
export function uncovered(rules: readonly Rule[], e2e: string[]): string[] {
	const named = new Set(rules.flatMap((rule) => (Array.isArray(rule.run) ? rule.run : [])));
	return e2e.filter((name) => !named.has(name)).sort();
}

/**
 * The repository files `entry` imports, followed through other repository files (not into dependencies).
 * Only static imports: the test stack loads the API and the runner with computed paths, and those are
 * covered by rules instead.
 */
export function importClosure(root: string, entry: string, seen = new Set<string>()): Set<string> {
	const transpiler = new Bun.Transpiler({ loader: "ts" });
	const visit = (abs: string) => {
		const rel = relative(root, abs).split(sep).join("/");
		if (seen.has(rel)) return;
		seen.add(rel);
		if (!/\.[cm]?[jt]s$/.test(abs)) return;
		let found: { path: string }[];
		try {
			found = transpiler.scanImports(readFileSync(abs, "utf8"));
		} catch {
			return;
		}
		for (const { path } of found) {
			let resolved: string;
			try {
				resolved = Bun.resolveSync(path, dirname(abs));
			} catch {
				continue;
			}
			const inRepo = relative(root, resolved);
			// Workspace packages resolve to their real files; anything else under node_modules is a dependency.
			if (inRepo.startsWith("..") || inRepo.split(sep).includes("node_modules")) continue;
			visit(resolved);
		}
	};
	visit(entry);
	return seen;
}
