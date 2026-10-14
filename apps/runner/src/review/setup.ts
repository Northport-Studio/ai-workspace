/**
 * "Before you deploy": what a pull request asks of whoever ships it, read from the changed files without a model.
 * New migrations, env variables added or no longer read, cron schedules, public routes, compose and Dockerfile
 * changes, Terraform version constraints and inputs, removed modules and upgrade guides. Each item names its paths
 * and, where it helps, a snippet to copy (an `.env` block, a cron line).
 */
import type { ReviewRename, ReviewSetupItem } from "@yard/shared/contract";
import type { z } from "zod";
import { diffLines, splitLines } from "./lines.ts";

export interface SetupFile {
	path: string;
	oldPath: string | null;
	status: "A" | "M" | "D" | "R" | "T";
	before: string | null;
	after: string | null;
}

type Rename = z.infer<typeof ReviewRename>;

/** Migrations drizzle and most tools write: `drizzle/0086_x.sql`, `migrations/20240101_x.sql`. */
export const MIGRATION_SQL = /(^|\/)(drizzle|migrations?|db\/migrate)\/(.+\/)?[^/]+\.sql$/i;
const ENV_TEMPLATE = /(^|\/)\.env(\.[\w-]+)?$|(^|\/)[^/]*\.env\.(example|sample|template)$/i;
const ENV_SCHEMA = /(^|\/)env\.(ts|mts|js|mjs|cjs)$/;
const COMPOSE = /(^|\/)(docker-)?compose(\.[\w-]+)?\.ya?ml$/i;
const DOCKERFILE = /(^|\/)(Dockerfile(\.[\w-]+)?|[^/]+\.Dockerfile|Containerfile)$/;
const GUIDE = /(^|\/)(UPGRADE|MIGRATION|MIGRATING)[^/]*\.md$/i;
const WORKFLOW = /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/;

/** Reads of an env variable in code, by language. */
const ENV_READS = [
	/\bprocess\.env\.([A-Z_][A-Z0-9_]*)\b/g,
	/\bprocess\.env\[\s*["'`]([A-Z_][A-Z0-9_]*)["'`]\s*\]/g,
	/\bBun\.env\.([A-Z_][A-Z0-9_]*)\b/g,
	/\bDeno\.env\.get\(\s*["'`]([A-Z_][A-Z0-9_]*)["'`]/g,
	/\bimport\.meta\.env\.([A-Z_][A-Z0-9_]*)\b/g,
	/\bstd::env::var(?:_os)?\(\s*"([A-Z_][A-Z0-9_]*)"/g,
	/\benv::var(?:_os)?\(\s*"([A-Z_][A-Z0-9_]*)"/g,
	/\bos\.(?:Getenv|LookupEnv)\(\s*"([A-Z_][A-Z0-9_]*)"/g,
	/\bos\.environ(?:\.get)?[[(]\s*["']([A-Z_][A-Z0-9_]*)["']/g,
	/\bos\.getenv\(\s*["']([A-Z_][A-Z0-9_]*)["']/g,
];
/** `NAME: z.string()` in an env schema (t3-env, a zod object). */
const ENV_SCHEMA_KEY = /^\s*([A-Z_][A-Z0-9_]*)\s*:\s*z\b/gm;
/** `NAME=value` in an `.env` template, commented out or not. */
const ENV_LINE = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=/gm;

/** Env names read anywhere in a text, by any of the forms above. */
export function envNames(path: string, text: string | null): Set<string> {
	const out = new Set<string>();
	if (!text) return out;
	if (ENV_TEMPLATE.test(path)) {
		for (const m of text.matchAll(ENV_LINE)) out.add(m[1]!);
		return out;
	}
	if (COMPOSE.test(path)) {
		for (const m of text.matchAll(/^\s+-\s*([A-Z_][A-Z0-9_]*)(?:=|\s*$)/gm)) out.add(m[1]!);
		for (const m of text.matchAll(/^\s+([A-Z_][A-Z0-9_]*)\s*:/gm)) out.add(m[1]!);
		return out;
	}
	for (const re of ENV_READS) for (const m of text.matchAll(re)) out.add(m[1]!);
	if (ENV_SCHEMA.test(path) && /z\.object|createEnv/.test(text)) for (const m of text.matchAll(ENV_SCHEMA_KEY)) out.add(m[1]!);
	return out;
}

const CRON_FIELD = String.raw`(?:\*|\d+(?:-\d+)?)(?:\/\d+)?(?:,(?:\*|\d+(?:-\d+)?)(?:\/\d+)?)*`;
const CRON = new RegExp(String.raw`["'\`](${CRON_FIELD} ${CRON_FIELD} ${CRON_FIELD} ${CRON_FIELD} ${CRON_FIELD})["'\`]`, "g");
const ROUTE = /\.(get|post|put|patch|delete|all|route|options|head)\(\s*["'`](\/[^"'`]*)["'`]/g;

/** Lines `after` has that `before` did not, trimmed. */
export function addedLines(before: string | null, after: string | null): string[] {
	const a = splitLines(before ?? "");
	const b = splitLines(after ?? "");
	return diffLines(a, b)
		.filter((o) => o.op === "+")
		.map((o) => b[o.b]!);
}

export function removedLines(before: string | null, after: string | null): string[] {
	const a = splitLines(before ?? "");
	const b = splitLines(after ?? "");
	return diffLines(a, b)
		.filter((o) => o.op === "-")
		.map((o) => a[o.a]!);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the SQL of a migration does, counted by statement. */
export function sqlCounts(sql: string): { create: number; alter: number; drop: number; index: number } {
	const count = (re: RegExp) => (sql.match(re) ?? []).length;
	return {
		create: count(/\bCREATE\s+TABLE\b/gi),
		alter: count(/\bALTER\s+TABLE\b/gi),
		drop: count(/\bDROP\s+(TABLE|COLUMN|INDEX|TYPE|VIEW)\b/gi),
		index: count(/\bCREATE\s+(UNIQUE\s+)?INDEX\b/gi),
	};
}

interface TfConstraints {
	terraform: string | null;
	providers: Map<string, string>;
}

/** `required_version` and `required_providers { x = { version = "…" } }` of a Terraform file. */
export function tfConstraints(text: string | null): TfConstraints {
	const out: TfConstraints = { terraform: null, providers: new Map() };
	if (!text) return out;
	const version = /^\s*required_version\s*=\s*"([^"]*)"/m.exec(text);
	if (version) out.terraform = version[1]!;
	const at = /required_providers\s*\{/.exec(text);
	const block = at ? braced(text, at.index + at[0].length - 1) : null;
	if (block) for (const m of block.matchAll(/^\s*([\w-]+)\s*=\s*\{([^}]*)\}/gm)) {
		const v = /version\s*=\s*"([^"]*)"/.exec(m[2]!);
		if (v) out.providers.set(m[1]!, v[1]!);
	}
	return out;
}

/** The text inside the braces that open at `open`. */
function braced(text: string, open: number): string {
	let depth = 0;
	for (let i = open; i < text.length; i++) {
		if (text[i] === "{") depth++;
		else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
	}
	return text.slice(open + 1);
}

interface TfVariable {
	name: string;
	body: string;
	description: string;
}

/** The `variable "x" { … }` blocks of a Terraform file, by name. Bodies are compared without whitespace. */
export function tfVariables(text: string | null): Map<string, TfVariable> {
	const out = new Map<string, TfVariable>();
	if (!text) return out;
	const re = /^variable\s+"([^"]+)"\s*\{/gm;
	for (const m of text.matchAll(re)) {
		const body = braced(text, m.index! + m[0].length - 1).replace(/\s+/g, " ").trim();
		const description = /description\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(body)?.[1] ?? "";
		out.set(m[1]!, { name: m[1]!, body, description });
	}
	return out;
}

/**
 * Pairs removed and added Terraform inputs. The rule is named: "Same body" (only the name changed), "Prefix
 * dropped" (`cluster_name` → `name`), "Same description". A pair no rule backs is not made.
 */
export function pairInputs(removed: TfVariable[], added: TfVariable[]): Rename[] {
	const rows: Rename[] = [];
	const left = new Set(added);
	const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
	for (const r of removed) {
		let pick: { v: TfVariable; rule: string; guess: boolean } | null = null;
		for (const a of left) {
			if (a.body === r.body) {
				pick = { v: a, rule: "Same body", guess: false };
				break;
			}
		}
		if (!pick) {
			for (const a of left) {
				const dropped = r.name.endsWith(`_${a.name}`) || r.name.startsWith(`${a.name}_`);
				if (dropped) {
					pick = { v: a, rule: r.name.endsWith(`_${a.name}`) ? "Prefix dropped" : "Suffix dropped", guess: false };
					break;
				}
			}
		}
		if (!pick && r.description) {
			for (const a of left) {
				if (a.description && norm(a.description) === norm(r.description)) {
					pick = { v: a, rule: "Same description", guess: true };
					break;
				}
			}
		}
		if (!pick) continue;
		left.delete(pick.v);
		rows.push({ before: r.name, after: pick.v.name, pairedBy: pick.rule, guess: pick.guess });
	}
	return rows;
}

export interface SetupResult {
	items: ReviewSetupItem[];
	/** Renamed Terraform inputs by file: the digest shows them as a table on that file's change. */
	renames: Map<string, { rows: Rename[]; removed: string[] }>;
	/** Paths whose change is setup: listed under Setup rather than Read first. */
	setupPaths: Set<string>;
}

/**
 * The setup items of a pull request. `stillRead(name)` says whether an env name is still read at head outside the
 * changed files (by `git grep`), so a variable dropped from one app's template is not called removed while another
 * app reads it.
 */
export function extractSetup(files: SetupFile[], stillRead: Set<string> = new Set()): SetupResult {
	const items: ReviewSetupItem[] = [];
	const setupPaths = new Set<string>();
	const renames = new Map<string, { rows: Rename[]; removed: string[] }>();

	// Migrations.
	for (const f of files) {
		if (f.status !== "A" || !MIGRATION_SQL.test(f.path) || !f.after) continue;
		const c = sqlCounts(f.after);
		const parts = [c.create && `creates ${plural(c.create, "table")}`, c.alter && `alters ${plural(c.alter, "table")}`, c.drop && `drops ${plural(c.drop, "object")}`, c.index && `adds ${plural(c.index, "index", "indexes")}`].filter(Boolean);
		const name = f.path.split("/").pop()!.replace(/\.sql$/, "");
		items.push({ type: "migration", title: `Migration ${name}`, detail: parts.length ? `It ${parts.join(", ")}.${c.drop ? " It drops data: back it up first." : ""}` : "SQL that runs once on deploy.", paths: [f.path], snippet: null });
		setupPaths.add(f.path);
	}

	// Env variables: names read in the changed files at head that were not at base, and the other way round.
	const beforeNames = new Map<string, Set<string>>();
	const afterNames = new Map<string, Set<string>>();
	for (const f of files) {
		for (const n of envNames(f.oldPath ?? f.path, f.before)) beforeNames.set(n, (beforeNames.get(n) ?? new Set()).add(f.path));
		for (const n of envNames(f.path, f.after)) afterNames.set(n, (afterNames.get(n) ?? new Set()).add(f.path));
	}
	const added = [...afterNames.keys()].filter((n) => !beforeNames.has(n)).sort();
	const gone = [...beforeNames.keys()].filter((n) => !afterNames.has(n) && !stillRead.has(n)).sort();
	if (added.length) {
		const paths = [...new Set(added.flatMap((n) => [...afterNames.get(n)!]))].sort();
		const optional = added.filter((n) => files.some((f) => afterNames.get(n)?.has(f.path) && new RegExp(`\\b${n}\\b[^\\n]*\\.(optional|default)\\(`).test(f.after ?? "")));
		items.push({
			type: "envNew",
			title: `${plural(added.length, "new env variable")}: ${added.join(", ")}`,
			detail: `Read at head and not at base.${optional.length ? ` Optional: ${optional.join(", ")}.` : ""} Set ${added.length === 1 ? "it" : "them"} where the app runs before deploying.`,
			paths,
			snippet: added.map((n) => `${n}=`).join("\n"),
		});
		for (const p of paths) if (ENV_TEMPLATE.test(p) || ENV_SCHEMA.test(p)) setupPaths.add(p);
	}
	if (gone.length) {
		const paths = [...new Set(gone.flatMap((n) => [...beforeNames.get(n)!]))].sort();
		items.push({ type: "envRemoved", title: `${plural(gone.length, "env variable")} no longer read: ${gone.join(", ")}`, detail: "Read at base and nowhere at head. They can be removed where the app runs once this is deployed.", paths, snippet: gone.join("\n") });
		for (const p of paths) if (ENV_TEMPLATE.test(p) || ENV_SCHEMA.test(p)) setupPaths.add(p);
	}

	// Cron schedules and public routes, from the lines this pull request added.
	const crons: { expr: string; path: string; name: string | null }[] = [];
	const routes: { method: string; path: string; file: string }[] = [];
	for (const f of files) {
		if (!f.after) continue;
		const lines = addedLines(f.before, f.after);
		const text = lines.join("\n");
		const all = splitLines(f.after);
		for (const m of text.matchAll(CRON)) {
			const at = all.findIndex((l) => l.includes(m[1]!));
			const near = all.slice(Math.max(0, at - 3), at + 3).join("\n");
			const name = /name\s*[:=]\s*["'`]([^"'`]+)["'`]/.exec(near)?.[1] ?? null;
			crons.push({ expr: m[1]!, path: f.path, name });
		}
		if (WORKFLOW.test(f.path)) for (const m of text.matchAll(/cron:\s*["']([^"']+)["']/g)) crons.push({ expr: m[1]!, path: f.path, name: null });
		if (/\.(ts|tsx|js|mjs|cjs|py|go|rs)$/.test(f.path) && !/\.(test|spec)\./.test(f.path)) for (const m of text.matchAll(ROUTE)) routes.push({ method: m[1]!, path: m[2]!, file: f.path });
	}
	for (const c of crons) {
		items.push({ type: "cron", title: `New schedule ${c.expr}${c.name ? ` (${c.name})` : ""}`, detail: "Runs on its own once deployed. Check the time zone and that the job is safe to run twice.", paths: [c.path], snippet: c.expr });
		setupPaths.add(c.path);
	}
	if (routes.length) {
		const byFile = new Map<string, string[]>();
		for (const r of routes) byFile.set(r.file, [...(byFile.get(r.file) ?? []), r.method === "route" ? `${r.path} (mounted)` : `${r.method.toUpperCase()} ${r.path}`]);
		const list = [...new Set(routes.map((r) => (r.method === "route" ? `${r.path} (mounted)` : `${r.method.toUpperCase()} ${r.path}`)))];
		items.push({ type: "routes", title: `${plural(list.length, "new public route")}`, detail: `${list.slice(0, 8).join(", ")}${list.length > 8 ? ", …" : ""}. Check who may call ${list.length === 1 ? "it" : "them"} and what a proxy in front lets through.`, paths: [...byFile.keys()].sort(), snippet: list.join("\n") });
	}

	// Compose and Dockerfiles.
	const containers = files.filter((f) => COMPOSE.test(f.path) || DOCKERFILE.test(f.path));
	if (containers.length) {
		items.push({ type: "compose", title: `Container setup changed in ${plural(containers.length, "file")}`, detail: "Images, services or their environment change: rebuild and redeploy them, not only the app.", paths: containers.map((f) => f.path), snippet: null });
		for (const f of containers) setupPaths.add(f.path);
	}

	// Terraform constraints and inputs.
	const versionChanges = new Map<string, { from: string | null; to: string | null; paths: string[] }>();
	for (const f of files) {
		if (!/\.tf$/.test(f.path)) continue;
		const a = tfConstraints(f.before);
		const b = tfConstraints(f.after);
		const note = (what: string, from: string | null, to: string | null) => {
			if (from === to || !to) return;
			const key = `${what}\u0000${from}\u0000${to}`;
			const entry = versionChanges.get(key) ?? { from, to, paths: [] };
			entry.paths.push(f.path);
			versionChanges.set(key, entry);
		};
		note("Terraform", a.terraform, b.terraform);
		for (const [name, to] of b.providers) note(`Provider ${name}`, a.providers.get(name) ?? null, to);
		if (a.terraform !== b.terraform || [...b.providers].some(([n, v]) => a.providers.get(n) !== v)) setupPaths.add(f.path);
	}
	for (const [key, v] of versionChanges) {
		const what = key.split("\u0000")[0]!;
		items.push({ type: "versions", title: `${what} ${v.to}${v.from ? ` (was ${v.from})` : ""}`, detail: `Whoever uses this needs ${what === "Terraform" ? "Terraform" : `the ${what.replace("Provider ", "")} provider`} ${v.to}. ${plural(v.paths.length, "file")} changed it.`, paths: v.paths.sort(), snippet: `${what === "Terraform" ? "required_version" : `${what.replace("Provider ", "")}.version`} = "${v.to}"` });
	}
	const removedVars: { v: TfVariable; path: string }[] = [];
	const addedVars: { v: TfVariable; path: string }[] = [];
	for (const f of files) {
		if (!/\.tf$/.test(f.path)) continue;
		const a = tfVariables(f.before);
		const b = tfVariables(f.after);
		for (const [n, v] of a) if (!b.has(n)) removedVars.push({ v, path: f.path });
		for (const [n, v] of b) if (!a.has(n)) addedVars.push({ v, path: f.path });
	}
	// A whole module deleted is one "removed" item, not a list of its inputs.
	const deletedDirs = new Map<string, string[]>();
	for (const f of files) {
		if (f.status !== "D") continue;
		const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
		if (dir) deletedDirs.set(dir, [...(deletedDirs.get(dir) ?? []), f.path]);
	}
	const goneModules = [...deletedDirs.entries()].filter(([dir]) => !files.some((f) => f.status !== "D" && f.path.startsWith(`${dir}/`)) && /(^|\/)(modules?|packages?|crates?|apps?)\//.test(`${dir}/`));
	for (const [dir, paths] of goneModules) {
		items.push({ type: "removed", title: `${dir} removed`, detail: `The whole folder is gone (${plural(paths.length, "file")}). Anything that uses it must move off it first.`, paths, snippet: null });
		for (const p of paths) setupPaths.add(p);
	}
	const inModule = (p: string) => goneModules.some(([dir]) => p.startsWith(`${dir}/`));
	const byPath = new Map<string, { removed: TfVariable[]; added: TfVariable[] }>();
	for (const r of removedVars) if (!inModule(r.path)) (byPath.get(r.path) ?? byPath.set(r.path, { removed: [], added: [] }).get(r.path)!).removed.push(r.v);
	for (const a of addedVars) (byPath.get(a.path) ?? byPath.set(a.path, { removed: [], added: [] }).get(a.path)!).added.push(a.v);
	for (const [path, { removed, added: adds }] of byPath) {
		if (!removed.length) continue;
		const rows = pairInputs(removed, adds);
		const paired = new Set(rows.map((r) => r.before));
		const dropped = removed.filter((r) => !paired.has(r.name)).map((r) => r.name);
		renames.set(path, { rows, removed: dropped });
		const guesses = rows.filter((r) => r.guess).length;
		items.push({
			type: "inputs",
			title: `${plural(rows.length, "input")} renamed, ${dropped.length} removed in ${path}`,
			detail: `A caller that still passes an old name fails to plan. ${rows.length ? `Paired by rule${guesses ? `; ${plural(guesses, "pairing")} is a guess, check it` : ""}.` : ""}${dropped.length ? ` Removed: ${dropped.slice(0, 10).join(", ")}${dropped.length > 10 ? ", …" : ""}.` : ""}`,
			paths: [path],
			snippet: rows.length ? rows.map((r) => `${r.before} → ${r.after}`).join("\n") : null,
		});
		setupPaths.add(path);
	}

	// Upgrade guides.
	for (const f of files) {
		if (f.status !== "A" || !GUIDE.test(f.path)) continue;
		const heading = /^#\s+(.+)$/m.exec(f.after ?? "")?.[1]?.trim();
		items.push({ type: "guide", title: `Upgrade guide: ${heading ?? f.path.split("/").pop()}`, detail: "The pull request ships a guide for whoever upgrades. Read it before releasing.", paths: [f.path], snippet: null });
		setupPaths.add(f.path);
	}
	return { items, renames, setupPaths };
}
