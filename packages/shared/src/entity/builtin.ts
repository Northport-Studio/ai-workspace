/**
 * The kinds the app has today, registered through the same registry a new kind uses. The top-level kinds are the
 * things of a workspace (a doc, a prototype, a project, a repository, …); every block type of a canvas is a
 * sub-kind of `block` that says what it is called and overrides only the parts that differ from a plain block.
 */
import { blockTitle, type Block, type BlockType } from "../canvas/model.ts";
import { fileBecomes, linked, urlBecomes } from "./becomes.ts";
import { BLOCK_PARTS, metaFile, TOP_PARTS } from "./block-parts.ts";
import { registerEntityKind, type EntityKindDescriptor, type KindKey } from "./kinds.ts";
import type { EntityKind, EntityRef } from "./ref.ts";

const ALL_OBJECTS: readonly EntityKind[] = ["doc", "prototype", "project", "research", "canvas", "block", "file", "repo", "repo-branch", "repo-pr", "repo-issue", "repo-commit", "url", "message"];
const NOTHING: readonly EntityKind[] = [];
/** A canvas, and an investigation's sheet, open on the workspace's address: `?sheet=<id>`. */
const sheetHref = (ref: EntityRef): string => `?sheet=${encodeURIComponent(ref.id)}`;
/** Where the found things of the plan and the inbox open: their page, on them. */
const keyed = (page: string, param = "ref") => (ref: EntityRef): string => `/${page}?${param}=${encodeURIComponent(param === "ref" ? `${ref.kind}:${ref.id}` : ref.id)}`;

/** The top-level kinds. */
export const BUILTIN_ENTITY_KINDS: EntityKindDescriptor[] = [
	{ kind: "doc", inPlace: "doc", label: "Doc", icon: "file-text", accepts: ALL_OBJECTS, keptAs: ["live", "copy", "link"], href: (ref) => `/docs/${encodeURIComponent(ref.id)}`, becomes: linked },
	{ kind: "prototype", inPlace: "prototype", label: "Prototype", icon: "square-dashed", accepts: ["doc", "block", "file", "repo", "repo-branch", "repo-pr", "repo-issue", "url", "prototype"], keptAs: ["link", "copy"], becomes: linked },
	{
		kind: "project",
		inPlace: "project",
		label: "Project",
		icon: "folder",
		accepts: ["doc", "prototype", "canvas", "block", "file", "repo", "repo-branch", "repo-pr", "repo-issue", "repo-commit", "url", "message"],
		acceptsContext: true,
		expandable: true,
		href: (ref, at) => {
			const slug = at.projectSlug?.(ref.id);
			return slug ? `/c/${slug}` : "/projects";
		},
		becomes: linked,
	},
	{ kind: "research", inPlace: "sheet", label: "Investigation", icon: "search", accepts: ["doc", "prototype", "block", "file", "repo", "repo-branch", "repo-pr", "repo-issue", "url"], href: sheetHref, expandable: true, becomes: linked },
	{ kind: "canvas", inPlace: "sheet", label: "Sheet", icon: "layout-grid", accepts: ["doc", "prototype", "project", "block", "file", "repo", "repo-branch", "repo-pr", "repo-issue", "url"], href: sheetHref, expandable: true, becomes: linked },
	{
		kind: "block",
		label: "Block",
		icon: "square",
		accepts: NOTHING,
		keptAs: ["link", "copy"],
		title: (block) => blockTitle(block as Block),
		// A block is its metadata file, in the directory of the sheet it is on.
		files: (ref) => [metaFile(ref)],
		children: () => [],
		becomes: linked,
	},
	{ kind: "file", inPlace: "file", label: "File", icon: "file", accepts: NOTHING, mono: true, keptAs: ["live", "copy", "link", "commit"], href: keyed("everything", "path"), becomes: fileBecomes },
	// Some lines of a file, and a file someone uploaded, are files: they inherit everything they do not say.
	{ kind: "file-lines", parent: "file", label: "Lines", icon: "code" },
	{ kind: "upload", parent: "file", label: "Upload", icon: "upload", keptAs: ["copy", "link"] },
	{ kind: "repo", label: "Repository", icon: "book-marked", accepts: NOTHING, mono: true, expandable: true, keptAs: ["live", "commit", "link"], becomes: linked },
	{ kind: "repo-branch", label: "Branch", icon: "git-branch", accepts: NOTHING, mono: true, keptAs: ["live", "commit", "link"], becomes: linked },
	{ kind: "branch", parent: "repo-branch" },
	{ kind: "repo-pr", label: "Pull request", icon: "git-pull-request", accepts: NOTHING, becomes: linked },
	{ kind: "repo-issue", label: "Issue", icon: "circle-dot", accepts: NOTHING, becomes: linked },
	{ kind: "repo-commit", inPlace: "commit", label: "Commit", icon: "git-commit-horizontal", accepts: NOTHING, mono: true, keptAs: ["commit", "link"], becomes: linked },
	{ kind: "commit", parent: "repo-commit" },
	{ kind: "chat", label: "Chat", icon: "message-square", accepts: NOTHING, becomes: linked },
	// A message opens in its chat, not on its own; it has no file of its own, what it says is what is attached.
	{ kind: "message", label: "Message", icon: "message-circle", accepts: NOTHING, openable: false, keptAs: ["copy", "link"], files: () => [], becomes: linked },
	{ kind: "monitor", inPlace: "monitor", label: "Monitor", icon: "activity", accepts: NOTHING, href: (ref) => `/monitors/${ref.id.startsWith("flw_") ? "flows" : "cron"}/${encodeURIComponent(ref.id)}`, becomes: linked },
	{ kind: "stat", label: "Stat", icon: "table", accepts: NOTHING, becomes: linked },
	// An action of the workspace (a script or a workflow): dropped into a chat, that chat's agent may call it as a tool.
	{ kind: "action", label: "Action", icon: "zap", accepts: NOTHING, becomes: linked },
	{ kind: "goal", inPlace: "goal", label: "Goal", icon: "target", accepts: NOTHING, expandable: true, becomes: linked },
	{ kind: "url", label: "Link", icon: "link", accepts: NOTHING, becomes: urlBecomes },
	// The plan and messages: anything can be attached to a task or a cycle.
	{ kind: "task", label: "Task", icon: "circle-check", accepts: ALL_OBJECTS, href: keyed("plan"), becomes: linked },
	{ kind: "cycle", label: "Cycle", icon: "refresh-cw", accepts: ALL_OBJECTS, expandable: true, href: keyed("plan"), becomes: linked },
	// The calendar was removed: its entries stay in the database, and a mention of one in old text still reads, opening nothing.
	{ kind: "calendar-entry", label: "Calendar entry", icon: "clock", accepts: NOTHING, openable: false, becomes: linked },
	{ kind: "conversation", label: "Conversation", icon: "message-square", accepts: ALL_OBJECTS, href: keyed("inbox", "c"), becomes: linked },
	{ kind: "conversation-message", label: "Message", icon: "message-circle", accepts: NOTHING, keptAs: ["copy", "link"], href: keyed("inbox"), becomes: linked },
	{ kind: "person", label: "Person", icon: "user", accepts: NOTHING, becomes: linked },
	// An agent of the workspace's crew: free or busy now, as the crew lists it.
	{ kind: "agent", label: "Agent", icon: "users", accepts: NOTHING, openable: false, becomes: linked },
	{ kind: "date", label: "Date", icon: "clock", accepts: NOTHING, openable: false, becomes: linked },
	// An entry of the workspace's feedback inbox: dragged from its sidebar peek onto a ticket, it opens in the inbox.
	{ kind: "feedback", label: "Feedback", icon: "message-square-text", accepts: NOTHING, keptAs: ["link", "copy"], href: keyed("feedback", "entry"), becomes: linked },
];

/**
 * One sub-kind per block type (`container` is legacy and never drawn, so it is left to the plain `block`, which
 * the `contextual` rule refuses for it). Only what differs from a plain block is written here.
 */
export const BLOCK_KINDS: Record<Exclude<BlockType, "container">, Omit<EntityKindDescriptor, "kind" | "parent">> = {
	note: { label: "Note", icon: "sticky-note" },
	image: { label: "Image", icon: "image" },
	file: { label: "File", icon: "file" },
	link: { label: "Link", icon: "link" },
	repo: { label: "Repository", icon: "book-marked" },
	code: { label: "Code excerpt", icon: "code" },
	context: { label: "Group", icon: "sliders-horizontal" },
	tree: { label: "Tree", icon: "list" },
	flow: { label: "Flow", icon: "activity" },
	cron: { label: "Cron monitor", icon: "clock" },
	insight: { label: "Insight board", icon: "table" },
	environment: { label: "Environment", icon: "key" },
	spec: { label: "Spec", icon: "file-text" },
	prototype: { label: "Prototype", icon: "monitor" },
	stat: { label: "Stat", icon: "table" },
	report: { inPlace: "report", label: "Report", icon: "file-text" },
	goal: { label: "Goal", icon: "target" },
	// A chat log and a setup placeholder are the canvas's furniture: never context of their own.
	chatlog: { label: "Chat log", icon: "message-square", contextual: false },
	setup: { label: "Setup", icon: "square-dashed", contextual: false },
	// A mirror is context only through the block it shows (its source): never linked or copied itself.
	mirror: { label: "Mirror", icon: "square-dashed", proxy: true },
};

let registered = false;
/** Registers the built-in kinds once. Idempotent; a kind registered before keeps what it declared. */
export function registerBuiltinEntityKinds(): void {
	if (registered) return;
	registered = true;
	for (const descriptor of BUILTIN_ENTITY_KINDS) registerEntityKind({ ...TOP_PARTS[descriptor.kind as EntityKind], ...descriptor });
	for (const [type, parts] of Object.entries(BLOCK_KINDS)) registerEntityKind({ kind: `block:${type}` as KindKey, parent: "block", ...BLOCK_PARTS[type as BlockType], ...parts });
	// The legacy project frame resolves to itself so `contextual` can refuse it by kind.
	registerEntityKind({ kind: "block:container", parent: "block", label: "Project", icon: "folder", contextual: false });
}

registerBuiltinEntityKinds();
