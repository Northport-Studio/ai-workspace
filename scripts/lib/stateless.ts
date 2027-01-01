/**
 * The source rules of `bun run check:stateless` that read one file at a time (scripts/check-stateless.ts runs them over
 * the repo). Shared components hold no state of their own: what they show comes in by props and what happens goes out
 * by callbacks. A component may keep what only it can know (a menu that is open, the tab shown), marked
 * `// ui-state: <why>` on the line or in the comment just above it (the ported Pane components write the mark on
 * its own line, sometimes as the first line of a longer `//` comment, or as `/* ui-state: … *\/`), and nothing it
 * was given.
 */

/** What breaks a rule, as the baseline names it. */
export type StatelessRule = "view-state" | "prop-copy" | "io-in-ui" | "unmarked-state" | "own-state-class" | "module-instance";

/** The marker that says a `$state` is the component's own UI state: which tab is open, not the data. */
export const UI_STATE = /(?:\/\/|\/\*+|^\s*\*)\s*ui-state:\s*\S/;

/** Whether the statement on `line` is marked: the mark on that line, or in the comment lines right above it. */
export function markedAt(raw: string[], line: number): boolean {
	if (UI_STATE.test(raw[line] ?? "")) return true;
	// The lines above count only when they are a comment and nothing else: a trailing mark belongs to the statement it ends.
	for (let i = line - 1; i >= 0; i--) {
		const above = (raw[i] ?? "").trim();
		if (!/^(\/\/|\/\*|\*)/.test(above)) return false;
		if (UI_STATE.test(above)) return true;
	}
	return false;
}

/** `import type { X } from "x"` and `import { type X } from "x"`: erased at build, so they bring in no state and no client. */
const TYPE_ONLY = /\bimport\s+type\s[^;"']*?\bfrom\s+["'][^"']+["'];?|\bimport\s*\{(?:\s*type\s+[^,}]+,?)+\s*\}\s*from\s+["'][^"']+["'];?/g;

/** Every module a file takes code from: `from "x"`, a bare `import "x"`, and `import("x")`. A type a prop is declared with is not one. */
export function specifiers(source: string): string[] {
	return [...source.replace(TYPE_ONLY, "").matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*)["']([^"']+)["']/g)].map((m) => m[1]!);
}

/** The code of a component's `<script>` blocks; a `.ts` file is all code. */
export function scriptOf(source: string, svelte: boolean): string {
	if (!svelte) return source;
	return [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).join("\n");
}

/** The code with strings emptied and comments taken out, lines kept: `"fetch(x)"` in a snippet shown to people is not a fetch. */
export function codeOnly(source: string): string {
	return source.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (token) => {
		const lines = token.split("\n").length - 1;
		const kept = "\n".repeat(lines);
		return token.startsWith("/") ? kept : `""${kept}`;
	});
}

/** The names a component's `$props()` gives it (`let { a, b = 1, c: d, ...rest }: Props = $props()`), as the script uses them. */
export function propNames(script: string): string[] {
	const found = /let\s*\{([\s\S]*?)\}\s*(?::\s*[\w.<>[\]\s|&,]+)?=\s*\$props\(\)/.exec(script);
	if (!found) return [];
	const names: string[] = [];
	let depth = 0;
	let part = "";
	const flush = () => {
		const raw = part.trim();
		part = "";
		if (!raw) return;
		const bare = raw.replace(/^\.\.\./, "").split("=")[0]!;
		const local = bare.includes(":") ? bare.split(":")[1]! : bare;
		const name = local.trim();
		if (/^[A-Za-z_$][\w$]*$/.test(name)) names.push(name);
	};
	for (const ch of found[1]!) {
		if ("([{".includes(ch)) depth++;
		if (")]}".includes(ch)) depth--;
		if (ch === "," && depth === 0) flush();
		else part += ch;
	}
	flush();
	return names;
}

/** Each `$state(…)` of a script: its line (0-based), what it starts from, and whether it is marked as UI state. */
export function stateCalls(script: string): { line: number; init: string; marked: boolean }[] {
	const raw = script.split("\n");
	const code = codeOnly(script).split("\n");
	const out: { line: number; init: string; marked: boolean }[] = [];
	code.forEach((text, line) => {
		for (const m of text.matchAll(/\$state(?:\.raw)?(?:<[^>]*>)?\(/g)) {
			let depth = 1;
			let i = m.index! + m[0].length;
			let init = "";
			for (; i < text.length && depth > 0; i++) {
				const ch = text[i]!;
				if (ch === "(") depth++;
				if (ch === ")") depth--;
				if (depth > 0) init += ch;
			}
			out.push({ line, init: init.trim(), marked: markedAt(raw, line) });
		}
	});
	return out;
}

/** What a shared UI script may not do: talk to the network or keep things in the browser. A system (`*.svelte.ts` in the app) does. */
const IO = /(?<![.\w$])fetch\s*\(|\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bnew\s+WebSocket\b|\bnew\s+EventSource\b|\bdocument\.cookie\b/;

/**
 * The rules one shared UI file breaks.
 *   view-state  a `$state` in a view component (packages/shared/ui/view) not marked `// ui-state:`: a view draws what
 *               its host gives it, and the host keeps the data
 *   prop-copy   a `$state` that starts from a prop (or from `untrack(…)`) and is not marked: a copy of what it was given
 *               goes stale when the prop changes
 *   io-in-ui    a fetch, a socket, web storage or cookies in shared UI: a component is given its data
 */
export function sharedUiRules(path: string, source: string): StatelessRule[] {
	const svelte = path.endsWith(".svelte");
	const script = scriptOf(source, svelte);
	const found = new Set<StatelessRule>();
	if (IO.test(codeOnly(script))) found.add("io-in-ui");
	if (!svelte) return [...found];
	for (const rule of propCopies(script, /(^|\/)packages\/shared\/ui\/view\//.test(path))) found.add(rule);
	return [...found];
}

/** `new XxxState(` in code: a component that makes its own system instead of being given one. */
const OWN_STATE_CLASS = /(?<![\w$])new\s+[A-Z][\w$]*State\s*[(<]/;

/**
 * The rules an app component (`apps/web/src/lib/**.svelte`, and a route's own components) breaks besides its imports:
 *   io-in-ui         it fetches, opens a socket or uses web storage itself
 *   prop-copy        it copies a prop into a `$state` not marked as a draft
 *   unmarked-state   it keeps any other `$state` not marked `// ui-state: <why>`: data state belongs in a system
 *   own-state-class  it makes a system of its own (`new XxxState(`) instead of being given one by its parent
 * Importing a module-level instance (module-instance) needs the imported module, so the check script finds it.
 */
export function appComponentRules(source: string): StatelessRule[] {
	const script = scriptOf(source, true);
	const code = codeOnly(script);
	const found = new Set<StatelessRule>();
	if (IO.test(code)) found.add("io-in-ui");
	if (OWN_STATE_CLASS.test(code)) found.add("own-state-class");
	const copies = propCopies(script, false);
	for (const rule of copies) found.add(rule);
	if (!copies.length && stateCalls(script).some((call) => !call.marked)) found.add("unmarked-state");
	return [...found];
}

/** Each value import of a file: the module and the names it takes (`*` for a namespace, `default` for a default import). */
export function valueImports(source: string): { spec: string; names: string[] }[] {
	const out: { spec: string; names: string[] }[] = [];
	for (const m of source.matchAll(/\bimport\s+(?!type\s)([\w$]+\s*,?\s*)?(\*\s*as\s+[\w$]+|\{[^}]*\})?\s*from\s*["']([^"']+)["']/g)) {
		const names: string[] = [];
		if (m[1]?.trim()) names.push("default");
		if (m[2]?.startsWith("*")) names.push("*");
		else if (m[2]) {
			for (const part of m[2].slice(1, -1).split(",")) {
				const name = part.trim();
				if (!name || name.startsWith("type ")) continue;
				names.push(name.split(/\s+as\s+/)[0]!.trim());
			}
		}
		if (names.length) out.push({ spec: m[3]!, names });
	}
	return out;
}

/**
 * What a module exports that is a live instance made when the module loads: `export const x = new …`,
 * `export const x = $state(…)` (or `let`), `export default new …`, and such a top-level binding exported by name
 * (`export { x }`). Re-exports (`export { x } from`, `export * from`) are listed for the caller to follow.
 */
export function moduleInstances(source: string): { names: Set<string>; reexports: { spec: string; names: { from: string; as: string }[] | "*" }[] } {
	const code = codeOnly(source);
	const raw = source.split("\n");
	const names = new Set<string>();
	const local = new Set<string>();
	for (const m of code.matchAll(/^(export\s+)?(?:const|let)\s+([\w$]+)\s*(?::[^=\n]+)?=\s*(new\s+[\w$]|\$state\b)/gm)) {
		// A module `$state` marked `// ui-state:` (Pane's toast list) is UI state its components share, not a system.
		if (m[3] === "$state" && markedAt(raw, code.slice(0, m.index).split("\n").length - 1)) continue;
		if (m[1]) names.add(m[2]!);
		else local.add(m[2]!);
	}
	if (/^export\s+default\s+new\s+[\w$]/m.test(code)) names.add("default");
	const reexports: { spec: string; names: { from: string; as: string }[] | "*" }[] = [];
	// Strings were emptied in `code`; read the export lists from the source, whose lines are the same.
	for (const m of source.matchAll(/^export\s*\{([^}]*)\}\s*(?:from\s*["']([^"']+)["'])?/gm)) {
		const pairs = m[1]!
			.split(",")
			.map((p) => p.trim())
			.filter((p) => p && !p.startsWith("type "))
			.map((p) => {
				const [from, as] = p.split(/\s+as\s+/).map((s) => s.trim());
				return { from: from!, as: as ?? from! };
			});
		if (m[2]) reexports.push({ spec: m[2], names: pairs });
		else for (const p of pairs) if (local.has(p.from)) names.add(p.as);
	}
	for (const m of source.matchAll(/^export\s*\*\s*from\s*["']([^"']+)["']/gm)) reexports.push({ spec: m[1]!, names: "*" });
	return { names, reexports };
}

function propCopies(script: string, view: boolean): StatelessRule[] {
	const found = new Set<StatelessRule>();
	const props = propNames(script);
	// A prop by its name (`rules`, `...given`), not a field of something else (`x.rules`).
	const fromProp = props.length ? new RegExp(`(?<![\\w$]|(?<!\\.)\\.)(?:${props.map((p) => p.replace(/\$/g, "\\$")).join("|")})\\b`) : null;
	for (const call of stateCalls(script)) {
		if (call.marked) continue;
		if (view) found.add("view-state");
		if (/\buntrack\s*\(/.test(call.init) || fromProp?.test(call.init)) found.add("prop-copy");
	}
	return [...found];
}
