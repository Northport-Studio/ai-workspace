/**
 * What a chat turn is given, and how the agent is told: the things given on the sheet a message was sent from (the
 * selection, or everything there is), and the plan the resolver makes of them (`resolveContext`), told as a manifest
 * of files. Nothing is inlined: the agent reads the files.
 */
import { archivedIds, type Block, contextual, splitContextIds } from "@yard/shared/canvas";
import type { ChatContextRef, Preferences } from "@yard/shared/contract";
import { entityKey, kindOf, resolveContext, type ContextFile, type ContextItem, type ContextPlan, type EntityRef, type Given, type KindHost } from "@yard/shared/entity";
import type * as Y from "yjs";

/** A repository the context names that the task has no checkout of (a project made before every context repo was checked out). */
const MISSING = "not checked out in this task (it is not one of the repositories listed above): say so instead of waiting for it, and do not read ~/workspace/repos";

/**
 * What a mirror on the sheet stands for: its source block, read from the source's own sheet by the caller (and only
 * when the person asking may open that sheet; otherwise the mirror is not in the map and is left out).
 */
export interface ResolvedMirror {
	block: Block;
	/** A note's text, from the source document. */
	noteText: string | null;
	/** Where the source sheet's files are, from the workspace home: "" for the first sheet, `sheets/<id>/` otherwise. */
	prefix: string;
	/** The source sheet's name, said in the line. */
	sheet: string;
	/** A mirrored group's members (and theirs), from the source document. */
	members: { block: Block; noteText: string | null }[];
}

/** What a request with nothing selected reads: everything there is (`all`), or nothing but the message (and a project's spec). */
export type DefaultContext = "all" | "selected";

/**
 * What the sender's account says a request without a selection reads (`Preferences.context`), in a project or on a
 * workspace. Not set: everything linked in a project, and nothing in a workspace.
 */
export function defaultContext(prefs: Preferences["context"] | undefined, project: boolean): DefaultContext {
	if (project) return prefs?.project === "selected" ? "selected" : "all";
	return prefs?.workspace === "workspace" ? "all" : "selected";
}

/** A context block named with its tab (`BlockRef`). */
export interface TabBlock {
	sheetId: string | null;
	blockId: string;
}

/**
 * Splits the blocks picked for a request by the tab each is on: those of `sheetId` (the tab the request is made on)
 * join its own ids; the others are grouped per tab, to be read from that tab's own document.
 */
export function byTab(sheetId: string | null, own: readonly string[], blocks: readonly TabBlock[] = []): { own: string[]; others: { sheetId: string | null; blockIds: string[] }[] } {
	const mine = [...own];
	const others = new Map<string | null, string[]>();
	for (const ref of blocks) {
		const sheet = ref.sheetId ?? null;
		if (sheet === (sheetId ?? null)) mine.push(ref.blockId);
		else others.set(sheet, [...(others.get(sheet) ?? []), ref.blockId]);
	}
	return { own: [...new Set(mine)], others: [...others].map(([sheet, blockIds]) => ({ sheetId: sheet, blockIds: [...new Set(blockIds)] })) };
}

/**
 * The parts of a doc's Markdown under the given headings: each heading with what follows it, up to the next heading of
 * the same or a higher level. Headings are matched by their text, ignoring case and surrounding space; a part inside
 * another one asked for is given once. In document order; "" when no heading matches.
 */
export function docSections(markdown: string, headings: readonly string[]): string {
	const want = new Set(headings.map((h) => h.trim().toLowerCase()).filter(Boolean));
	if (!want.size) return "";
	const lines = markdown.split("\n");
	// Headings outside fenced code: their line and level.
	const marks: { line: number; level: number; text: string }[] = [];
	let fence: string | null = null;
	for (const [i, line] of lines.entries()) {
		const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
		if (open) {
			if (fence === null) fence = open[0]!;
			else if (open[0] === fence) fence = null;
			continue;
		}
		if (fence !== null) continue;
		const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
		if (heading) marks.push({ line: i, level: heading[1]!.length, text: heading[2]!.trim().toLowerCase() });
	}
	const taken = new Array<boolean>(lines.length).fill(false);
	for (const [k, mark] of marks.entries()) {
		if (!want.has(mark.text)) continue;
		const end = marks.slice(k + 1).find((m) => m.level <= mark.level)?.line ?? lines.length;
		for (let i = mark.line; i < end; i++) taken[i] = true;
	}
	const parts: string[] = [];
	let current: string[] = [];
	for (const [i, line] of lines.entries()) {
		if (taken[i]) current.push(line);
		else if (current.length) {
			parts.push(current.join("\n").trim());
			current = [];
		}
	}
	if (current.length) parts.push(current.join("\n").trim());
	return parts.filter(Boolean).join("\n\n");
}

/**
 * The blocks of a document that are the context: the selection (or, `linked`, every top-level block), and what is
 * inside groups among them. An archived block, and what is inside an archived group, never is: not even when it is
 * selected.
 */
export function wantedIds(all: Block[], selected: string[], linked: boolean): Set<string> {
	const archived = archivedIds(all);
	const whole = selected.length === 0;
	const wanted = new Set(!whole ? selected : linked ? all.filter((b) => !b.parent).map((b) => b.id) : []);
	// A context brings the blocks inside it.
	for (const b of all) if (b.parent && wanted.has(b.parent)) wanted.add(b.id);
	for (const id of archived) wanted.delete(id);
	return wanted;
}

/** What the prompt says of the context: the chips of the message, the manifest's lines and the repositories it gives. */
export interface BuiltContext {
	refs: ChatContextRef[];
	/** The manifest: one `- …` line per thing, what it depends on indented under it, then what was left out. */
	lines: string[];
	/** Directory names under `repos/` of the repositories the context gives, once each. */
	repos: string[];
	/** The canvas has no blocks at all (not only none in this context). */
	empty: boolean;
}

export const EMPTY_CONTEXT: BuiltContext = { refs: [], lines: [], repos: [], empty: true };

/** The sheet's blocks as the things a request gives: what it wants (`wantedIds`) that is not already inside something it wants. */
export function givenOfSheet(all: Block[], sheetId: string | null, picked: string[], options: { everything: boolean }): Given[] {
	// Single screens of a prototype travel as `<block>#<screen>`: the block is given, narrowed to those screens.
	const { ids: selected, screens } = splitContextIds(picked);
	const wanted = wantedIds(all, selected, options.everything);
	const byId = new Map(all.map((b) => [b.id, b]));
	const given: Given[] = [];
	for (const id of wanted) {
		const block = byId.get(id);
		if (!block || (block.parent && wanted.has(block.parent))) continue;
		const ref: EntityRef = { kind: "block", id, blockType: block.type, scope: { sheetId }, ...(screens.get(id)?.size ? { parts: [...screens.get(id)!] } : {}) };
		given.push({ ref, ...(selected.includes(id) ? {} : { implicit: "default" as const }) });
	}
	return given;
}

export interface ManifestOptions {
	/** Where a repository is from the agent's working directory; null when it is not checked out there. */
	repoPath: (slug: string) => string | null;
	/** The sheet the message was sent from: a thing there is not said to be on a tab. */
	home: string | null;
	/** The names of the sheets things are on, to say where. */
	sheetName?: (sheetId: string | null) => string | undefined;
	/** The chips of the message: the things given by name. None when nothing was (everything there is, then, is the context). */
	chips?: ReadonlySet<string>;
	empty: boolean;
}

const REASON: Record<ContextPlan["leftOut"][number]["reason"], string> = { budget: "too much to give in one turn: read it yourself when you need it", depth: "too far from what was given", missing: "gone (deleted, or no longer reachable)", "no access": "on a tab the person who sent this may not open: say so if it matters, do not look for it" };

function fileText(file: ContextFile, repoPath: ManifestOptions["repoPath"]): string {
	if (file.root === "home") return file.path;
	const dir = file.repo ? repoPath(file.repo) : null;
	if (dir === null) return `${file.repo ?? "a repository"} — ${MISSING}`;
	const at = file.ref ? ` at ${file.ref}` : "";
	if (!file.path) return `${dir}/${at}`;
	const lines = file.lines ? ` lines ${file.lines.from}-${file.lines.to ?? file.lines.from}` : "";
	return `${dir}/${file.path}${at}${lines}`;
}

/** What a chip of the message calls a thing: a block by its type, a monitor by the kind of monitor it is. */
const chipType = (ref: EntityRef): string => ref.blockType ?? (ref.kind === "monitor" ? (ref.id.startsWith("flw_") ? "flow" : ref.id.startsWith("cmon_") ? "cron" : ref.id.startsWith("menv_") ? "environment" : "insight") : ref.kind);

const tagOf = (ref: EntityRef) => (ref.kind === "block" ? ` [block ${ref.id}]` : ref.kind === "doc" ? ` [doc ${ref.id}]` : "");

/**
 * The plan as the agent is told it: every thing with its files, what it depends on indented under it (with what pulled
 * it in), and at the end what could not be given and why. The chips are the things given.
 */
export function manifestOf(plan: ContextPlan, options: ManifestOptions): BuiltContext {
	const children = new Map<string, ContextItem[]>();
	const roots: ContextItem[] = [];
	for (const item of plan.items) {
		if (!item.via) roots.push(item);
		else children.set(entityKey(item.via), [...(children.get(entityKey(item.via)) ?? []), item]);
	}
	const lines: string[] = [];
	const told = new Set<string>();
	const tell = (item: ContextItem, depth: number) => {
		const key = entityKey(item.ref);
		if (told.has(key)) return;
		told.add(key);
		// A mirror is what it shows: the source is told in its place; one that shows nothing is not told.
		if (kindOf(item.ref)?.proxy) {
			for (const child of children.get(key) ?? []) tell({ ...child, ...(item.via ? { via: item.via } : { via: undefined }) }, depth);
			return;
		}
		const files = item.files.map((f) => fileText(f, options.repoPath));
		const sheetId = item.ref.scope?.sheetId;
		const where = sheetId !== undefined && sheetId !== options.home ? ` (on the tab “${options.sheetName?.(sheetId) ?? sheetId ?? "Canvas"}”)` : "";
		const body = [files.join(", "), item.about].filter(Boolean).join("; ");
		lines.push(`${"  ".repeat(depth)}- ${item.kind.toUpperCase()} “${item.title}”${tagOf(item.ref)}${body ? ` — ${body}` : ""}${where}`);
		for (const child of children.get(key) ?? []) tell(child, depth + 1);
	};
	for (const root of roots) tell(root, 0);
	for (const { ref, reason } of plan.leftOut) lines.push(`- not given: ${ref.label ?? ref.id}${tagOf(ref)} — ${REASON[reason]}`);
	const refs: ChatContextRef[] = roots.filter((item) => options.chips?.has(entityKey(item.ref))).map((item) => ({ id: item.ref.id, type: chipType(item.ref), title: item.title, ...(item.ref.scope?.sheetId !== undefined && item.ref.scope.sheetId !== options.home ? { sheetId: item.ref.scope.sheetId } : {}) }));
	const repos = [...new Set(plan.files.flatMap((f) => (f.root === "repo" && f.repo ? [f.repo] : [])))];
	return { refs, lines, repos, empty: options.empty };
}

/** Whether a sheet has nothing that could be context at all (a request there is told the canvas is empty). */
export const emptySheet = (all: Block[]): boolean => !all.some(contextual);

/** What a turn is given, as the engine reads it from the message and the places around it. */
export interface TurnGiven {
	/** The sheet the message was sent from (null: the workspace's own document, or a project's), and its blocks. */
	home: { sheetId: string | null; blocks: Block[] };
	/** Blocks picked there; empty: nothing, or everything there is (`everything`). */
	picked: string[];
	everything: boolean;
	/** Everything else the message gives (`entitiesOfBody`), after the sheet's own. */
	extra?: readonly (EntityRef | Given)[];
}

/**
 * A turn's context: the things it is given (the sheet's own, then the rest), resolved into the plan of files and told
 * as a manifest. `sheet` names the sheets things are on.
 */
export async function turnContext(host: KindHost & { sheet(id: string | null): Promise<{ name: string } | null> }, given: TurnGiven, repoPath: ManifestOptions["repoPath"]): Promise<{ plan: ContextPlan; context: BuiltContext }> {
	const asks: Given[] = givenOfSheet(given.home.blocks, given.home.sheetId, given.picked, { everything: given.everything });
	for (const extra of given.extra ?? []) asks.push("ref" in extra ? extra : { ref: extra });
	// A message that names something gets chips for it; one that names nothing, none.
	const named = asks.some((a) => !a.via && !a.implicit);
	const chips = new Set(named ? asks.filter((a) => !a.via && !a.implicit).map((a) => entityKey(a.ref)) : []);
	const plan = await resolveContext(asks, host);
	const names = new Map<string | null, string>();
	for (const sheetId of new Set(plan.items.flatMap((i) => (i.ref.scope?.sheetId !== undefined ? [i.ref.scope.sheetId] : [])))) names.set(sheetId, (await host.sheet(sheetId))?.name ?? "");
	const context = manifestOf(plan, { repoPath, home: given.home.sheetId, sheetName: (id) => names.get(id), chips, empty: emptySheet(given.home.blocks) });
	return { plan, context };
}
