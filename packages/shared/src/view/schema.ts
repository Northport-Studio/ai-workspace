/**
 * A view: a declarative tree a mod ships as YAML or JSON (`views/*.yaml`) and the renderer draws in a slot, with
 * the data it names (entity queries, the slot's own entity, the selection, the mod's KV cache, a read action).
 *
 * Elements may be written long (`{ type: table, rows: issues }`) or short (`- table: { rows: issues }`, `- text:
 * Hello`, `- row: [ … ]`). `normalizeView` turns both into the long form, checks every element and its props, and
 * says where a mistake is (`body.1.table.columns`).
 */
import { z } from "zod";
import { CanvasShape } from "./canvas.ts";
import { checkSvg, SvgError } from "./svg.ts";

/**
 * Where a view can be shown. The shell's own slots (F47): `rail.app` (an app on the rail), `statusbar.item`,
 * `topbar.action`, `panel.tab` (a tab of the right panel) and `files.view` (a view in Files). An item's slots are
 * `item.tab` (a tab of the item page, under More) and `item.overview.card`. `research.example` is a viewer for a
 * research example (the stage of the example viewer), for the kinds and file extensions its view's `for` lists.
 * The older names stay accepted (`SLOT_ALIASES`) and mean the same slot.
 *
 * A phone has no `nav.phone` slot: a mod's app reaches the phone's More sheet by its `mod.json` nav entry saying
 * `phone: true`, not by a view (plan O34).
 */
export const VIEW_SLOTS = ["sidebar.section", "rail.app", "panel.tab", "statusbar.item", "topbar.action", "files.view", "item.tab", "item.overview.card", "home.card", "doc.block", "chat.card", "canvas.block", "entity.hover", "settings.section", "nav.hover", "research.example", "pane.tab", "everything.view", "project.tab", "project.overview.card"] as const;
export type ViewSlot = (typeof VIEW_SLOTS)[number];

/** Old slot name → the name it has now. A view that still says the old one is shown in the new slot. */
export const SLOT_ALIASES = { "pane.tab": "panel.tab", "everything.view": "files.view", "project.tab": "item.tab", "project.overview.card": "item.overview.card" } as const satisfies Partial<Record<ViewSlot, ViewSlot>>;
export type DeprecatedSlot = keyof typeof SLOT_ALIASES;

/** The slot a name means now (`pane.tab` → `panel.tab`, `project.tab` → `item.tab`). */
export function resolveSlot(slot: ViewSlot): ViewSlot {
	return (SLOT_ALIASES as Partial<Record<ViewSlot, ViewSlot>>)[slot] ?? slot;
}

/** Whether a view that lists `slots` fits `slot`, either name of a renamed slot counting as the same. */
export function fitsSlot(slots: readonly ViewSlot[], slot: ViewSlot): boolean {
	const want = resolveSlot(slot);
	return slots.some((s) => resolveSlot(s) === want);
}

/** The old names among `slots`, for a deprecation note. */
export function deprecatedSlots(slots: readonly ViewSlot[]): DeprecatedSlot[] {
	return slots.filter((s): s is DeprecatedSlot => s in SLOT_ALIASES);
}

/** Every element, by group, as `/design-system` shows them. */
export const VIEW_ELEMENT_GROUPS = {
	layout: ["stack", "row", "grid", "card", "section", "tabs", "split", "divider", "spacer", "toolbar"],
	text: ["text", "markdown", "code", "kbd"],
	data: ["table", "list", "board", "keyvalue", "tree", "timeline"],
	charts: ["chart", "stat"],
	status: ["status", "badge", "progress", "meter", "avatar", "person", "date"],
	media: ["image", "file", "embed", "frame", "svg", "canvas"],
	input: ["button", "menu", "form", "input", "textarea", "select", "toggle", "filter"],
	feedback: ["empty", "loading", "error"],
	reuse: ["component", "module"],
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

/** A `module` element's `src`: one of Yard's own modules, by name. */
export const MODULE_PREFIX = "yard:";
export const MODULE_SRC = /^yard:[a-z][a-z0-9-]*$/;

/** The modules a view draws (`yard:<name>`), depth first. */
export function moduleRefs(nodes: readonly ViewNode[]): string[] {
	const found: string[] = [];
	const walk = (list: readonly ViewNode[]) => {
		for (const node of list) {
			if (node.type === "module" && typeof node.src === "string" && !found.includes(node.src)) found.push(node.src);
			if (node.children) walk(node.children);
			if (node.type === "tabs") for (const tab of node.tabs as { body: ViewNode[] }[]) walk(tab.body);
		}
	};
	walk(nodes);
	return found;
}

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
	/** The named grid area this element fills, inside a `grid` with `areas`. */
	area?: string;
	[prop: string]: unknown;
}

const Column = z.object({ field: z.string().max(200), label: z.string().max(80).optional(), as: z.enum(["text", "status", "person", "date", "relative", "number", "money", "percent", "badge", "tags", "link", "bytes"]).optional(), link: z.enum(["entity", "href"]).optional(), width: z.string().max(20).optional(), align: z.enum(["start", "end", "center"]).optional(), labels: z.record(z.string().max(120), z.string().max(80)).optional() });

const looseString = z.string().max(4000);
/** The props each element accepts, beyond `type`, `children` and `when`. Unknown props are refused. */
const ELEMENT_PROPS: Record<string, z.ZodObject> = {
	stack: z.object({ gap: z.enum(["none", "xs", "sm", "md", "lg"]).optional() }),
	row: z.object({ gap: z.enum(["none", "xs", "sm", "md", "lg"]).optional(), align: z.enum(["start", "center", "end", "between"]).optional(), wrap: z.boolean().optional() }),
	grid: z.object({
		columns: z.number().int().min(1).max(6).optional(),
		min: z.string().max(20).optional(),
		gap: z.enum(["xs", "sm", "md", "lg"]).optional(),
		/** Named areas, one string per row (`["head head", "chart side"]`); children say which with `area`. One column on a phone. */
		areas: z.array(z.string().regex(/^[a-z][\w-]*( +([a-z][\w-]*|\.))*$|^\.( +([a-z][\w-]*|\.))*$/, "areas are names (or .) separated by spaces")).min(1).max(12).optional(),
	}),
	card: z.object({ title: looseString.optional(), subtitle: looseString.optional(), href: looseString.optional(), tone: z.enum(["default", "subtle", "accent", "info", "success", "warning", "danger"]).optional() }),
	section: z.object({ title: looseString.optional(), subtitle: looseString.optional(), collapsible: z.boolean().optional(), collapsed: z.boolean().optional() }),
	tabs: z.object({ tabs: z.array(z.object({ label: z.string().max(80), body: z.array(z.unknown()) })).max(20) }),
	/** Two (or more) side by side; `ratio: "1:2"` sizes them. Stacked on a phone. */
	split: z.object({ ratio: z.string().regex(/^\d{1,2}(:\d{1,2}){1,3}$/, 'ratio is like "1:2"').optional() }),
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
	/**
	 * A sandboxed page: the mod's file (`src`: an `.html` page with its own scripts and styles, or a `.js` script) or
	 * HTML written in the view (`html`), sent `data` by message. `fill` makes it take the whole height of where it is
	 * drawn (a page), instead of following its content.
	 */
	frame: z.object({ src: looseString.optional(), html: z.string().max(200_000).optional(), data: looseString.optional(), height: z.number().int().min(40).max(2000).optional(), fill: z.boolean().optional(), title: z.string().max(120).optional() }),
	/** One number that matters, with its label, change and a trend line. */
	stat: z.object({ value: looseString, label: looseString, delta: looseString.optional(), format: z.enum(["number", "percent", "money", "bytes", "text"]).optional(), trend: looseString.optional(), trendField: z.string().max(200).optional(), good: z.enum(["up", "down"]).optional(), caption: looseString.optional(), href: looseString.optional() }),
	/** A drawing in SVG markup, checked and bound to data (`{{ }}`, `data-each`). */
	svg: z.object({ markup: z.string().max(100_000), title: z.string().max(120).optional(), width: z.number().int().min(1).max(4000).optional(), height: z.number().int().min(1).max(4000).optional() }),
	/** A drawing declared as shapes read from data, drawn on a canvas. */
	canvas: z.object({ width: z.number().int().min(1).max(4000).default(300), height: z.number().int().min(1).max(4000).default(150), title: z.string().max(120).optional(), background: z.enum(["none", "surface", "subtle", "bg"]).optional(), shapes: z.array(CanvasShape).min(1).max(200) }),
	/** A named component (`name` from this mod, `mod/name` from another), with its params. */
	component: z.object({ name: z.string().regex(/^([a-z][a-z0-9-]*\/)?[a-zA-Z][\w-]*$/, "a component is name or mod/name"), with: z.record(z.string().regex(/^[a-zA-Z_]\w*$/), z.unknown()).optional() }),
	/**
	 * Yard's own code by name (`yard:plan`, `MODULE_PREFIX`): a page of Yard's, loaded only when it is drawn and given
	 * the view's mod (its key–value cache, its actions). It is how a By Yard mod's page is its view rather than a page
	 * Yard draws on its own. A mod's own code never runs in Yard's document: it runs in a `frame`.
	 */
	module: z.object({ src: z.string().regex(MODULE_SRC, "a module is yard:<name>; a mod's own code runs in a frame"), with: z.record(z.string().regex(/^[a-zA-Z_]\w*$/), z.unknown()).optional() }),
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
	/**
	 * What a viewer draws (the `research.example` slot): example kinds (`pointcloud`) and file extensions (`.las`).
	 * The example viewer picks the view for an example whose kind, or entry file, it lists.
	 */
	for: z.array(z.string().trim().min(1).max(40).regex(/^(\*?\.[\w-]+|[a-z][\w-]*)$/, "a kind (`pointcloud`) or an extension (`.las`)")).max(40).optional(),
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
	/** What it draws, in the `research.example` slot (kinds and `.ext`s); empty or left out elsewhere. */
	for?: string[];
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
		const keys = Object.keys(raw).filter((k) => k !== "when" && k !== "area");
		if (keys.length !== 1) throw new ViewError(path, `expected one element name, got ${keys.join(", ") || "none"}`);
		type = keys[0]!;
		const value = (raw as Record<string, unknown>)[type];
		const { when, area } = raw as { when?: unknown; area?: unknown };
		if (Array.isArray(value)) props = { children: value };
		else if (typeof value === "string" || typeof value === "number") props = { [TEXT_SHORT[type] ?? "text"]: String(value) };
		else if (value === null || value === undefined) props = {};
		else if (typeof value === "object") props = { ...(value as Record<string, unknown>) };
		else throw new ViewError(`${path}.${type}`, "props are an object, a list or a string");
		if (when !== undefined) props.when = when;
		if (area !== undefined) props.area = area;
	}
	const at = `${path}.${type}`;
	const schema = ELEMENT_PROPS[type];
	if (!schema) throw new ViewError(path, `no element "${type}"`);
	const { children, body, when, area, ...rest } = props as { children?: unknown; body?: unknown; when?: unknown; area?: unknown };
	if (when !== undefined && typeof when !== "string") throw new ViewError(at, "`when` is an expression");
	if (area !== undefined && (typeof area !== "string" || !/^[a-z][\w-]*$/.test(area))) throw new ViewError(`${at}.area`, "an area is a name from the grid's areas");
	const parsed = schema.strict().safeParse(rest);
	if (!parsed.success) {
		const issue = parsed.error.issues[0]!;
		throw new ViewError([at, ...issue.path.map(String)].join("."), issue.message);
	}
	const node: ViewNode = { type, ...(parsed.data as Record<string, unknown>) };
	if (when) node.when = when as string;
	if (area) node.area = area as string;
	if (type === "frame" && !node.src === !node.html) throw new ViewError(at, "a frame has either src (the mod's script) or html");
	if (type === "svg") {
		try {
			checkSvg(node.markup as string);
		} catch (err) {
			if (err instanceof SvgError) throw new ViewError(`${at}.markup`, err.message);
			throw err;
		}
	}
	if (type === "grid" && node.areas) {
		const rows = (node.areas as string[]).map((row) => row.trim().split(/\s+/));
		if (rows.some((row) => row.length !== rows[0]!.length)) throw new ViewError(`${at}.areas`, "every row names the same number of columns");
	}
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
		for: view.for ?? [],
		data: view.data ?? {},
		body: view.body.map((node, i) => normalizeNode(node, `body.${i}`, budget, 0)),
	};
}

/**
 * A component: a view fragment with params that a mod names in `mod.json` (`ui: { statRow: "ui/stat-row.json" }`)
 * and uses with `component: { name: statRow, with: { … } }`. Other mods use it as `<mod>/statRow`. Inside it, the
 * params are its whole scope: it reads nothing else, keeps nothing, and draws the same for the same params.
 */
export const ComponentFile = z.object({
	title: z.string().max(120).optional(),
	description: z.string().max(600).optional(),
	params: z.record(z.string().regex(/^[a-zA-Z_]\w*$/), z.object({ default: z.unknown().optional(), required: z.boolean().optional(), description: z.string().max(300).optional() })).optional(),
	body: z.array(z.unknown()).min(1).max(100),
});

export interface ComponentDef {
	title?: string;
	description?: string;
	params: Record<string, { default?: unknown; required?: boolean; description?: string }>;
	body: ViewNode[];
}

/** Checks a component file and returns its body in long form; throws `ViewError`. */
export function normalizeComponent(input: unknown): ComponentDef {
	const parsed = ComponentFile.safeParse(input);
	if (!parsed.success) {
		const issue = parsed.error.issues[0]!;
		throw new ViewError(issue.path.map(String).join(".") || "component", issue.message);
	}
	const budget = { nodes: 0 };
	const { title, description, params, body } = parsed.data;
	return { title, description, params: params ?? {}, body: body.map((node, i) => normalizeNode(node, `body.${i}`, budget, 0)) };
}

/** The scope a component draws with: its params' defaults, then what the caller passed (already bound). */
export function componentScope(def: ComponentDef, given: Record<string, unknown>): { scope: Record<string, unknown>; missing: string[] } {
	const scope: Record<string, unknown> = {};
	const missing: string[] = [];
	for (const [name, param] of Object.entries(def.params)) {
		const value = given[name] ?? param.default;
		if (value === undefined && param.required) missing.push(name);
		scope[name] = value;
	}
	return { scope, missing };
}

/** Every component name a tree uses, as written (`name` or `mod/name`). */
export function componentRefs(nodes: ViewNode[]): string[] {
	const found = new Set<string>();
	const walk = (list: ViewNode[]) => {
		for (const node of list) {
			if (node.type === "component") found.add(node.name as string);
			if (node.children) walk(node.children);
			if (node.type === "tabs") for (const tab of node.tabs as { body: ViewNode[] }[]) walk(tab.body);
		}
	};
	walk(nodes);
	return [...found];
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
