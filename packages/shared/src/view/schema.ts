/**
 * A view: a declarative tree a mod ships as YAML or JSON (`views/*.yaml`) and the renderer draws in a slot, with
 * the data it names (entity queries, the slot's own entity, the selection, the mod's KV cache, a read action).
 *
 * Elements may be written long (`{ type: table, rows: issues }`) or short (`- table: { rows: issues }`, `- text:
 * Hello`, `- row: [ … ]`). `normalizeView` turns both into the long form, checks every element and its props, and
 * says where a mistake is (`body.1.table.columns`).
 */
import { z } from "zod";

/** Where a view can be shown. */
export const VIEW_SLOTS = ["sidebar.section", "pane.tab", "project.tab", "project.overview.card", "home.card", "doc.block", "chat.card", "canvas.block", "entity.hover", "settings.section", "everything.view"] as const;
export type ViewSlot = (typeof VIEW_SLOTS)[number];

/** Every element, by group, as `/design-system` shows them. */
export const VIEW_ELEMENT_GROUPS = {
	layout: ["stack", "row", "grid", "card", "section", "tabs", "split", "divider", "spacer", "toolbar"],
	text: ["text", "markdown", "code", "kbd"],
	data: ["table", "list", "board", "keyvalue", "tree", "timeline"],
	charts: ["chart"],
	status: ["status", "badge", "progress", "meter", "avatar", "person", "date"],
	media: ["image", "file", "embed", "frame"],
	input: ["button", "menu", "form", "input", "textarea", "select", "toggle", "filter"],
	feedback: ["empty", "loading", "error"],
} as const;
export const VIEW_ELEMENTS = Object.values(VIEW_ELEMENT_GROUPS).flat() as string[];
export type ViewElement = (typeof VIEW_ELEMENT_GROUPS)[keyof typeof VIEW_ELEMENT_GROUPS][number];

/** Elements whose short form is a string: `- text: Hello`. */
const TEXT_SHORT: Record<string, string> = { text: "text", markdown: "text", code: "text", kbd: "text", badge: "text", empty: "text", error: "text", loading: "text", image: "src", frame: "src", embed: "ref", date: "value", status: "value", person: "value", avatar: "name" };

export const CHART_KINDS = ["line", "area", "bar", "stacked", "pie", "donut", "number", "sparkline", "heatmap", "funnel", "scatter", "table"] as const;
export type ChartKind = (typeof CHART_KINDS)[number];

export const TEXT_STYLES = ["display", "title", "heading", "body", "small", "mono", "muted"] as const;
export const TEXT_TONES = ["default", "muted", "info", "success", "warning", "danger", "accent"] as const;
/** Font families a view may ask for: the system face, the product face, mono, and a font the mod ships (`mod:<file>`). */
export const FONT_FAMILIES = ["system", "product", "mono", "serif"] as const;

/** What a button, a menu item or a row action calls, and with what. */
export const ViewAction = z.object({
	/** `<mod>.<action>`, `core.<action>`, `open:<expr>` (open an entity as a pane) or `agent:<name>` (ask an agent). */
	action: z.string().min(1).max(200),
	label: z.string().max(120).optional(),
	icon: z.string().max(60).optional(),
	/** Arguments; strings that start with `$` or are wrapped in `{{ }}` are bound from the view's scope. */
	with: z.record(z.string(), z.unknown()).optional(),
	/** Ask first. `true` uses the action's own words. Actions that write or spend always ask the first time. */
	confirm: z.union([z.boolean(), z.string().max(300)]).optional(),
	/** Disabled until there is a selection (or the expression is true). */
	needs: z.string().max(300).optional(),
	/** For `agent:` actions: what to ask. */
	prompt: z.string().max(4000).optional(),
});
export type ViewAction = z.infer<typeof ViewAction>;

export const ViewQuery = z.object({
	kind: z.string().max(120).optional(),
	has: z.array(z.string().max(120)).max(20).optional(),
	/** `{ "Status.state": ["todo", "doing"] }`: a field equals one of these. */
	where: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number(), z.boolean()]))])).optional(),
	q: z.string().max(200).optional(),
	/** `-Due.on`: newest first by that field; without `-`, oldest first. */
	sort: z.string().max(120).optional(),
	limit: z.number().int().min(1).max(500).optional(),
});
export type ViewQuery = z.infer<typeof ViewQuery>;

export const ViewDataSource = z.union([
	z.object({ query: ViewQuery }),
	z.object({ entity: z.string().max(200) }),
	z.object({ kv: z.string().max(200), scope: z.enum(["member", "project", "org"]).default("member"), default: z.unknown().optional() }),
	z.object({ action: z.string().max(200), with: z.record(z.string(), z.unknown()).optional() }),
	z.object({ value: z.unknown() }),
]);
export type ViewDataSource = z.infer<typeof ViewDataSource>;

/** One element in long form. Props are element-specific and checked by `ELEMENT_PROPS`. */
export interface ViewNode {
	type: string;
	children?: ViewNode[];
	/** Shown only when this expression is true. */
	when?: string;
	[prop: string]: unknown;
}

const Column = z.object({ field: z.string().max(200), label: z.string().max(80).optional(), as: z.enum(["text", "status", "person", "date", "relative", "number", "money", "percent", "badge", "tags", "link", "bytes"]).optional(), link: z.enum(["entity", "href"]).optional(), width: z.string().max(20).optional(), align: z.enum(["start", "end", "center"]).optional() });

const looseString = z.string().max(4000);
/** The props each element accepts, beyond `type`, `children` and `when`. Unknown props are refused. */
const ELEMENT_PROPS: Record<string, z.ZodObject> = {
	stack: z.object({ gap: z.enum(["none", "xs", "sm", "md", "lg"]).optional() }),
	row: z.object({ gap: z.enum(["none", "xs", "sm", "md", "lg"]).optional(), align: z.enum(["start", "center", "end", "between"]).optional(), wrap: z.boolean().optional() }),
	grid: z.object({ columns: z.number().int().min(1).max(6).optional(), min: z.string().max(20).optional(), gap: z.enum(["xs", "sm", "md", "lg"]).optional() }),
	card: z.object({ title: looseString.optional(), subtitle: looseString.optional(), href: looseString.optional() }),
	section: z.object({ title: looseString.optional(), collapsible: z.boolean().optional() }),
	tabs: z.object({ tabs: z.array(z.object({ label: z.string().max(80), body: z.array(z.unknown()) })).max(20) }),
	split: z.object({ ratio: z.string().max(20).optional() }),
	divider: z.object({}),
	spacer: z.object({ size: z.enum(["xs", "sm", "md", "lg", "xl"]).optional() }),
	toolbar: z.object({}),
	text: z.object({ text: looseString, style: z.enum(TEXT_STYLES).optional(), tone: z.enum(TEXT_TONES).optional(), weight: z.enum(["regular", "medium", "semibold", "bold"]).optional(), font: z.string().max(80).optional(), align: z.enum(["start", "center", "end"]).optional() }),
	markdown: z.object({ text: z.string().max(40_000) }),
	code: z.object({ text: z.string().max(40_000), language: z.string().max(40).optional() }),
	kbd: z.object({ text: z.string().max(40) }),
	table: z.object({ rows: looseString, columns: z.array(Column).min(1).max(20), select: z.enum(["none", "one", "multi"]).optional(), rowActions: z.array(z.union([z.string().max(200), ViewAction])).max(10).optional(), empty: looseString.optional(), sort: z.string().max(120).optional(), mobile: z.object({ as: z.enum(["cards", "table"]).optional(), fields: z.array(z.string().max(200)).max(8).optional() }).optional() }),
	list: z.object({ rows: looseString, title: z.string().max(200).optional(), subtitle: z.string().max(200).optional(), status: z.string().max(200).optional(), select: z.enum(["none", "one", "multi"]).optional(), empty: looseString.optional() }),
	board: z.object({ rows: looseString, by: z.string().max(200), columns: z.array(z.string().max(80)).max(12), title: z.string().max(200).optional() }),
	keyvalue: z.object({ items: z.array(z.object({ label: z.string().max(80), value: looseString, as: Column.shape.as })).max(40) }),
	tree: z.object({ rows: looseString, title: z.string().max(200), children: z.string().max(200).optional() }),
	timeline: z.object({ rows: looseString, at: z.string().max(200), title: z.string().max(200) }),
	chart: z.object({ chart: z.enum(CHART_KINDS), rows: looseString.optional(), x: z.string().max(200).optional(), y: z.union([z.string().max(200), z.array(z.string().max(200)).max(6)]).optional(), value: looseString.optional(), delta: looseString.optional(), title: looseString.optional(), format: z.string().max(40).optional(), height: z.number().int().min(40).max(600).optional(), snapshotAt: z.string().max(40).optional() }),
	status: z.object({ value: looseString, tone: looseString.optional(), label: looseString.optional() }),
	badge: z.object({ text: looseString }),
	progress: z.object({ value: looseString, max: looseString.optional(), label: looseString.optional() }),
	meter: z.object({ value: looseString, max: looseString.optional(), label: looseString.optional(), warn: z.number().optional(), danger: z.number().optional() }),
	avatar: z.object({ name: looseString, size: z.number().int().min(12).max(96).optional() }),
	person: z.object({ value: looseString }),
	date: z.object({ value: looseString, as: z.enum(["date", "datetime", "relative"]).optional() }),
	image: z.object({ src: looseString, alt: z.string().max(300).optional(), height: z.number().int().max(1200).optional() }),
	file: z.object({ ref: looseString, label: looseString.optional() }),
	embed: z.object({ ref: looseString }),
	frame: z.object({ src: looseString, height: z.number().int().min(40).max(2000).optional(), title: z.string().max(120).optional() }),
	button: ViewAction.extend({ label: looseString, variant: z.enum(["primary", "secondary", "ghost", "danger"]).optional() }),
	menu: z.object({ label: looseString, items: z.array(ViewAction).max(30) }),
	form: z.object({ submit: ViewAction, fields: z.array(z.object({ name: z.string().max(80), label: z.string().max(120), input: z.enum(["input", "textarea", "select", "multiselect", "toggle", "date", "secret", "number"]).default("input"), options: z.array(z.string().max(120)).max(100).optional(), required: z.boolean().optional(), placeholder: z.string().max(200).optional(), value: z.unknown().optional() })).max(40) }),
	input: z.object({ bind: z.string().max(200), label: looseString.optional(), placeholder: z.string().max(200).optional() }),
	textarea: z.object({ bind: z.string().max(200), label: looseString.optional() }),
	select: z.object({ bind: z.string().max(200), options: z.array(z.string().max(120)).max(100), label: looseString.optional() }),
	toggle: z.object({ bind: z.string().max(200), label: looseString }),
	filter: z.object({ bind: z.string().max(200), options: z.array(z.string().max(120)).max(30), label: looseString.optional() }),
	empty: z.object({ text: looseString, action: z.union([z.string().max(200), ViewAction]).optional() }),
	loading: z.object({ text: looseString.optional() }),
	error: z.object({ text: looseString }),
};

/** Elements that take `children` (from a list in the short form, or `children:`/`body:` in the long). */
const CONTAINERS = new Set(["stack", "row", "grid", "card", "section", "split", "toolbar"]);

export const View = z.object({
	id: z.string().max(80).optional(),
	title: z.string().max(120),
	slot: z.union([z.enum(VIEW_SLOTS), z.array(z.enum(VIEW_SLOTS)).min(1)]),
	/** Other mods' actions this view's buttons call. */
	needs: z.array(z.string().max(200)).max(50).optional(),
	data: z.record(z.string().regex(/^[a-zA-Z_][\w]*$/), ViewDataSource).optional(),
	body: z.array(z.unknown()).max(200),
});
export type ViewInput = z.input<typeof View>;

/** A checked view: the body in long form. */
export interface ViewDef {
	id?: string;
	title: string;
	slots: ViewSlot[];
	needs: string[];
	data: Record<string, ViewDataSource>;
	body: ViewNode[];
}

export class ViewError extends Error {
	constructor(
		readonly path: string,
		message: string,
	) {
		super(`${path}: ${message}`);
	}
}

const MAX_NODES = 2000;
const MAX_DEPTH = 24;

function normalizeNode(raw: unknown, path: string, budget: { nodes: number }, depth: number): ViewNode {
	if (++budget.nodes > MAX_NODES) throw new ViewError(path, `more than ${MAX_NODES} elements`);
	if (depth > MAX_DEPTH) throw new ViewError(path, `nested deeper than ${MAX_DEPTH}`);
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ViewError(path, "an element is an object");
	let type: string;
	let props: Record<string, unknown>;
	if (typeof (raw as { type?: unknown }).type === "string") {
		({ type, ...props } = raw as { type: string });
	} else {
		const keys = Object.keys(raw).filter((k) => k !== "when");
		if (keys.length !== 1) throw new ViewError(path, `expected one element name, got ${keys.join(", ") || "none"}`);
		type = keys[0]!;
		const value = (raw as Record<string, unknown>)[type];
		const when = (raw as { when?: unknown }).when;
		if (Array.isArray(value)) props = { children: value };
		else if (typeof value === "string" || typeof value === "number") props = { [TEXT_SHORT[type] ?? "text"]: String(value) };
		else if (value === null || value === undefined) props = {};
		else if (typeof value === "object") props = { ...(value as Record<string, unknown>) };
		else throw new ViewError(`${path}.${type}`, "props are an object, a list or a string");
		if (when !== undefined) props.when = when;
	}
	const at = `${path}.${type}`;
	const schema = ELEMENT_PROPS[type];
	if (!schema) throw new ViewError(path, `no element "${type}"`);
	const { children, body, when, ...rest } = props as { children?: unknown; body?: unknown; when?: unknown };
	if (when !== undefined && typeof when !== "string") throw new ViewError(at, "`when` is an expression");
	const parsed = schema.strict().safeParse(rest);
	if (!parsed.success) {
		const issue = parsed.error.issues[0]!;
		throw new ViewError([at, ...issue.path.map(String)].join("."), issue.message);
	}
	const node: ViewNode = { type, ...(parsed.data as Record<string, unknown>) };
	if (when) node.when = when as string;
	const kids = children ?? body;
	if (kids !== undefined) {
		if (!CONTAINERS.has(type)) throw new ViewError(at, `${type} holds no elements`);
		if (!Array.isArray(kids)) throw new ViewError(at, "children are a list");
		node.children = kids.map((kid, i) => normalizeNode(kid, `${at}.${i}`, budget, depth + 1));
	}
	if (type === "tabs") node.tabs = (node.tabs as { label: string; body: unknown[] }[]).map((tab, t) => ({ label: tab.label, body: tab.body.map((kid, i) => normalizeNode(kid, `${at}.tabs.${t}.${i}`, budget, depth + 1)) }));
	return node;
}

/** Checks a view and returns it in long form; throws `ViewError` naming where it is wrong. */
export function normalizeView(input: unknown): ViewDef {
	const parsed = View.safeParse(input);
	if (!parsed.success) {
		const issue = parsed.error.issues[0]!;
		throw new ViewError(issue.path.map(String).join(".") || "view", issue.message);
	}
	const budget = { nodes: 0 };
	const view = parsed.data;
	return {
		id: view.id,
		title: view.title,
		slots: Array.isArray(view.slot) ? view.slot : [view.slot],
		needs: view.needs ?? [],
		data: view.data ?? {},
		body: view.body.map((node, i) => normalizeNode(node, `body.${i}`, budget, 0)),
	};
}

/** Like `normalizeView`, without the throw. */
export function checkView(input: unknown): { ok: true; view: ViewDef } | { ok: false; path: string; message: string } {
	try {
		return { ok: true, view: normalizeView(input) };
	} catch (err) {
		if (err instanceof ViewError) return { ok: false, path: err.path, message: err.message };
		throw err;
	}
}
