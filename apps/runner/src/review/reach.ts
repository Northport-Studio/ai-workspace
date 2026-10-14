/**
 * Reach: who calls a changed symbol at head, counted by text (`git grep -w`), never more precisely than it says.
 * Calls in tests are counted apart; the definition and the pull request's own files are left out. For TypeScript and
 * JavaScript, one hop through a wrapper is followed: `export const protectedProcedure = t.procedure.use(enforceAuth)`
 * makes every use of `protectedProcedure` a use of `enforceAuth`.
 */
import type { ReviewReach } from "@yard/shared/contract";

export interface GrepMatch {
	path: string;
	line: number;
	text: string;
}

export type Grep = (words: string[]) => Promise<GrepMatch[]>;

export const TEST_PATH = /(^|\/)(__tests__|__mocks__|tests?|spec|e2e|testing|fixtures?|__fixtures__)\/|\.(test|spec|e2e)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$|(^|\/)conftest\.py$/;

/** Words too common to count: a reach for them says nothing. */
const COMMON = new Set(["get", "set", "run", "new", "init", "main", "default", "handler", "index", "render", "load", "create", "update", "delete", "list", "use", "name", "id", "value", "data", "type", "config", "options", "props", "state", "test", "describe", "it", "expect"]);

/** A module-level binding (no indentation) whose value is not awaited: `export const protectedProcedure = t.procedure.use(x)`. */
const WRAPPER = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?!await\b)(.*)$/;

export interface ReachTarget {
	id: string;
	names: string[];
	/** Where the symbol is defined and what the pull request touched: not counted as callers. */
	ownPaths: string[];
	jsLike: boolean;
}

/** Reach for every target, with one `git grep` for all names and one more for the wrappers found. */
export async function measureReach(targets: ReachTarget[], grep: Grep, headSha: string): Promise<Map<string, ReviewReach>> {
	const out = new Map<string, ReviewReach>();
	const words = [...new Set(targets.flatMap((t) => t.names))].filter((w) => w.length >= 3 && !COMMON.has(w));
	if (!words.length) return out;
	const matches = await grep(words);
	const byWord = new Map<string, GrepMatch[]>();
	const wordRe = new Map(words.map((w) => [w, new RegExp(`(^|[^\\w$])${w.replace(/\$/g, "\\$")}($|[^\\w$])`)]));
	for (const m of matches) for (const w of words) if (wordRe.get(w)!.test(m.text)) (byWord.get(w) ?? byWord.set(w, []).get(w)!).push(m);
	// Wrappers: a const whose value mentions the word, outside the symbol's own files.
	const wrappers = new Map<string, { target: string; wrapper: string }>();
	for (const t of targets) {
		if (!t.jsLike) continue;
		for (const w of t.names) {
			for (const m of byWord.get(w) ?? []) {
				if (TEST_PATH.test(m.path)) continue;
				const def = WRAPPER.exec(m.text);
				if (def && def[1] !== w && wordRe.get(w)!.test(def[2]!) && !COMMON.has(def[1]!)) wrappers.set(def[1]!, { target: t.id, wrapper: def[1]! });
			}
		}
	}
	const wrapperMatches = wrappers.size ? await grep([...wrappers.keys()]) : [];
	const short = headSha.slice(0, 7);
	for (const t of targets) {
		const own = new Set(t.ownPaths);
		let callers = 0;
		let testCallers = 0;
		const files = new Set<string>();
		for (const w of t.names) {
			for (const m of byWord.get(w) ?? []) {
				if (own.has(m.path) && isDefinition(m.text, w)) continue;
				if (isImport(m.text)) continue;
				if (TEST_PATH.test(m.path)) testCallers++;
				else {
					callers++;
					files.add(m.path);
				}
			}
		}
		const through = [...wrappers.values()].filter((x) => x.target === t.id);
		let throughText: string | null = null;
		if (through.length) {
			const best = through
				.map((x) => ({ name: x.wrapper, n: wrapperMatches.filter((m) => !TEST_PATH.test(m.path) && !isImport(m.text) && !isDefinition(m.text, x.wrapper) && new RegExp(`(^|[^\\w$])${x.wrapper}($|[^\\w$])`).test(m.text)).length }))
				.sort((a, b) => b.n - a.n)[0]!;
			if (best.n > 0) throughText = `through \`${best.name}\`, about ${best.n} ${best.n === 1 ? "use" : "uses"}`;
		}
		out.set(t.id, {
			callers,
			testCallers,
			through: throughText,
			measured: "text",
			note: `By text at ${short}: ${callers} ${callers === 1 ? "line" : "lines"} in ${files.size} ${files.size === 1 ? "file" : "files"} name it${testCallers ? `, ${testCallers} more in tests` : ""}; not checked one by one.`,
		});
	}
	return out;
}

function isImport(text: string): boolean {
	return /^\s*(import\b|export\s*\{|export\s+\*|from\s+\S+\s+import|use\s|}\s*from\s)/.test(text) || /^\s*[\w$,\s]+,?\s*$/.test(text);
}

function isDefinition(text: string, word: string): boolean {
	return new RegExp(`\\b(function\\*?|class|interface|type|enum|const|let|var|def|fn|func|struct|trait|impl)\\s+(\\([^)]*\\)\\s*)?${word.replace(/\$/g, "\\$")}\\b`).test(text);
}
