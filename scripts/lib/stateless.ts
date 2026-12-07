/**
 * The source rules of `bun run check:stateless` that read one file at a time (scripts/check-stateless.ts runs them over
 * the repo). Shared components hold no state of their own: what they show comes in by props and what happens goes out
 * by callbacks. A component may keep what only it can know (a menu that is open, the tab shown), marked
 * `// ui-state: <why>` on the line or the line above, and nothing it was given.
 */

/** What breaks a rule, as the baseline names it. */
export type StatelessRule = "view-state" | "prop-copy" | "io-in-ui";

/** The marker that says a `$state` is the component's own UI state: which tab is open, not the data. */
export const UI_STATE = /\/\/\s*ui-state:\s*\S/;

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
			out.push({ line, init: init.trim(), marked: UI_STATE.test(raw[line] ?? "") || UI_STATE.test(raw[line - 1] ?? "") });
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

/**
 * The rules an app component (`apps/web/src/lib/**.svelte`, and a route's own components) breaks besides its imports:
 * it fetches, opens a socket or uses web storage itself (io-in-ui), or copies a prop into a `$state` not marked as a
 * draft (prop-copy). An unmarked `$state` of its own is not checked here yet: about a hundred app components keep one.
 */
export function appComponentRules(source: string): StatelessRule[] {
	const script = scriptOf(source, true);
	const found = new Set<StatelessRule>();
	if (IO.test(codeOnly(script))) found.add("io-in-ui");
	for (const rule of propCopies(script, false)) found.add(rule);
	return [...found];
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
