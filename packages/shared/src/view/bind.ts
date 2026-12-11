/**
 * Bindings: what a view's names mean. A row of a query is an entity (`StoredEntity`), whose fields are read as
 * `Title.text` or `jira.Priority.level`; a row of an action's result is a plain object read by path. Everything
 * here is pure: the web system (`apps/web/src/lib/views`) fetches, this shapes.
 */
import { interpolate, run, valueAt, type Scope } from "./expr.ts";
import type { ViewAction, ViewQuery } from "./schema.ts";

/** An entity as views read it: `{ id, kind, components: { Title: { data: { text } } } }`. */
export interface ViewEntity {
	id: string;
	kind: string;
	components: Record<string, { data: unknown } | undefined>;
	[key: string]: unknown;
}

const isEntity = (row: unknown): row is ViewEntity => !!row && typeof row === "object" && typeof (row as ViewEntity).id === "string" && typeof (row as ViewEntity).components === "object";

/**
 * A field of a row. On an entity, the first part (or the first two, for a mod's `jira.Priority`) names the
 * component and the rest is a path in its data: `Status` is the whole component, `Due.on` one field. `id` and
 * `kind` are the entity's own.
 */
export function fieldOf(row: unknown, field: string): unknown {
	if (!isEntity(row)) return valueAt(row, field);
	if (field === "id" || field === "kind" || field === "createdAt" || field === "createdBy") return row[field];
	const parts = field.split(".");
	const two = parts.length > 1 ? `${parts[0]}.${parts[1]}` : null;
	if (two && /^[a-z]/.test(parts[0]!) && row.components[two]) return valueAt(row.components[two]!.data, parts.slice(2));
	const component = row.components[parts[0]!];
	if (!component) return undefined;
	return parts.length === 1 ? component.data : valueAt(component.data, parts.slice(1));
}

/** The row's title: its `Title`, else a `title` or `name` field, else its id. */
export const titleOf = (row: unknown): string => String(fieldOf(row, "Title.text") ?? valueAt(row, "title") ?? valueAt(row, "name") ?? valueAt(row, "id") ?? "");

/** The entity API's query string for a view query. One value per `where` goes to the server; the rest is filtered here. */
export function queryParams(query: ViewQuery, scope: Scope = {}): URLSearchParams {
	const params = new URLSearchParams();
	if (query.kind) params.set("kind", query.kind);
	if (query.has?.length) params.set("has", query.has.join(","));
	// Only one plain value goes to the server; lists, and bindings that are lists or empty, are applied here.
	const where = Object.entries(query.where ?? {})
		.map(([field, value]) => [field, Array.isArray(value) ? undefined : bindValue(value, scope)] as const)
		.filter(([, value]) => value !== undefined && value !== null && value !== "" && !Array.isArray(value) && typeof value !== "object" && !String(value).includes(","))
		.map(([field, value]) => `${field}:${value}`);
	if (where.length) params.set("where", where.join(","));
	if (query.q) params.set("q", String(bindValue(query.q, scope)));
	params.set("limit", String(Math.min(query.limit ?? 100, 200)));
	return params;
}

/** Applies what the server did not: `where` with several values, `sort` and `limit`. */
export function applyQuery<T>(rows: T[], query: ViewQuery, scope: Scope = {}): T[] {
	let out = rows;
	for (const [field, want] of Object.entries(query.where ?? {})) {
		// A bound value may be a list (a filter's picks); nothing picked, or nothing bound, filters nothing.
		const allowed = (Array.isArray(want) ? want : [want]).flatMap((v) => bindValue(v, scope)).filter((v) => v !== undefined && v !== null).map(String);
		if (!allowed.length) continue;
		out = out.filter((row) => {
			const value = fieldOf(row, field);
			return Array.isArray(value) ? value.some((v) => allowed.includes(String(v))) : allowed.includes(String(value));
		});
	}
	if (query.sort) out = sortRows(out, query.sort);
	return query.limit ? out.slice(0, query.limit) : out;
}

/** `-Due.on` newest first; `Title.text` A to Z. Missing values go last either way. */
export function sortRows<T>(rows: T[], sort: string): T[] {
	const desc = sort.startsWith("-");
	const field = desc ? sort.slice(1) : sort;
	return [...rows].sort((a, b) => {
		const x = fieldOf(a, field);
		const y = fieldOf(b, field);
		if (x === undefined || x === null) return y === undefined || y === null ? 0 : 1;
		if (y === undefined || y === null) return -1;
		const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true });
		return desc ? -cmp : cmp;
	});
}

/**
 * A prop's value: a `$path` or a bare expression for data props (`rows: issues`, `value: len(issues)`), text with
 * `{{ }}` for words. A plain word that names nothing in scope is itself (so `label: Open` stays "Open").
 */
export function bindValue(value: unknown, scope: Scope): unknown {
	if (typeof value !== "string") return value;
	if (value.includes("{{")) {
		const whole = /^\{\{([^}]+)\}\}$/.exec(value.trim());
		return whole ? run(whole[1]!.trim(), scope) : interpolate(value, scope);
	}
	if (value.startsWith("$")) return run(value, scope);
	return value;
}

/** A data prop (`rows`, `value`, `items`): an expression over the scope. */
export function bindData(src: string | undefined, scope: Scope): unknown {
	if (src === undefined) return undefined;
	if (src.includes("{{")) return bindValue(src, scope);
	return run(src, scope);
}

/** A text prop: `{{ }}` replaced, else as written. */
export const bindText = (src: unknown, scope: Scope): string => (typeof src === "string" ? interpolate(src, scope) : src === undefined || src === null ? "" : String(src));

/** An action's arguments with every bound value read from the scope, nested objects and lists included. */
export function bindArgs(args: Record<string, unknown> | undefined, scope: Scope): Record<string, unknown> {
	const walk = (value: unknown, depth: number): unknown => {
		if (depth > 8) return undefined;
		if (Array.isArray(value)) return value.map((v) => walk(v, depth + 1));
		if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, depth + 1)]));
		return bindValue(value, scope);
	};
	return (walk(args ?? {}, 0) as Record<string, unknown>) ?? {};
}

/**
 * What a form sends: the values of its fields, with the submit action's `with` bound on top (`$form` holds the
 * values there). A `with` that adds context, such as the project, must not drop what the person typed.
 */
export function formArgs(action: Pick<ViewAction, "with">, values: Record<string, unknown>, scope: Scope): Record<string, unknown> {
	return { ...values, ...bindArgs(action.with, { ...scope, $form: values }) };
}

/** Whether an action may run now: `needs: selection` waits for one, any other `needs` is an expression. */
export function actionReady(action: Pick<ViewAction, "needs">, scope: Scope): boolean {
	if (!action.needs) return true;
	if (action.needs === "selection") return Array.isArray(scope.$selection) && scope.$selection.length > 0;
	return Boolean(run(action.needs, scope));
}

/** `jira.move` → `{ action: "jira.move" }`: a row action written as a bare name. */
export const asAction = (action: string | ViewAction): ViewAction => (typeof action === "string" ? { action } : action);

/** The mod an action belongs to (`jira` of `jira.issue.create`), `core`, or the kind of a built-in verb (`open`, `agent`). */
export function actionOwner(action: string): { kind: "mod" | "open" | "agent"; owner: string; name: string } {
	if (action.startsWith("open:")) return { kind: "open", owner: "core", name: action.slice(5) };
	if (action.startsWith("agent:")) return { kind: "agent", owner: "core", name: action.slice(6) };
	const dot = action.indexOf(".");
	return { kind: "mod", owner: dot > 0 ? action.slice(0, dot) : "core", name: dot > 0 ? action.slice(dot + 1) : action };
}

/**
 * Yard's own actions that act on people's work (tasks and projects): a mod calls them only when it lists each one
 * under `needs`, which an admin allowed. The entity store's (`core.entity.*`) stay open to every view.
 */
export const GUARDED_CORE = ["core.task.", "core.project."] as const;
export const guardedCore = (action: string): boolean => GUARDED_CORE.some((prefix) => action.startsWith(prefix));

/** Whether a view of `mod` may call `action`: its own, a core one, or one it lists under `needs`. */
export function mayCall(mod: string, needs: readonly string[], action: string): boolean {
	const { kind, owner } = actionOwner(action);
	if (kind !== "mod") return true;
	if (guardedCore(action)) return needs.includes(action);
	return owner === mod || owner === "core" || needs.includes(action);
}

/** A chart's data from rows: one label per row from `x`, one series per `y`. */
export function chartData(rows: unknown[], x: string | undefined, y: string | string[] | undefined): { labels: string[]; series: { name: string; values: (number | null)[] }[] } {
	const ys = y === undefined ? [] : Array.isArray(y) ? y : [y];
	const labels = rows.map((row, i) => (x ? String(fieldOf(row, x) ?? "") : String(i + 1)));
	const series = ys.map((field) => ({
		name: field.split(".").at(-1)!,
		values: rows.map((row) => {
			const v = fieldOf(row, field);
			const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
			return Number.isFinite(n) ? n : null;
		}),
	}));
	return { labels, series };
}

/** The tone of a status word, when a view gives none. */
export function toneOf(state: unknown): "neutral" | "info" | "ok" | "warn" | "danger" {
	const s = String(state ?? "").toLowerCase();
	if (/^(done|ok|passing|healthy|merged|shipped|success|ready|closed)$/.test(s)) return "ok";
	if (/^(failed|failing|error|down|broken|danger|blocked)$/.test(s)) return "danger";
	if (/^(warn|warning|degraded|awaiting|needs|review|slow|pending)/.test(s)) return "warn";
	if (/^(doing|running|in.?progress|active|working|open)$/.test(s)) return "info";
	return "neutral";
}
