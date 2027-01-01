/**
 * The canvas data model. One collaborative document per canvas:
 *
 *   doc.getMap("blocks")           blockId → block (a plain JSON-able object)
 *   doc.getMap("edges")            edgeId → connector between two blocks
 *   doc.getMap("settings")         per-canvas settings (`layout`, a board's `docsVersion` and `filingRules`)
 *   doc.getXmlFragment("note:<id>")  rich text of note or spec block <id>
 *   doc.getMap("docs")             a board only: docId → `DocMeta`, the board's docs
 *   doc.getXmlFragment("page:<id>")  a board only: the page of doc <id> (text, and `cards`/`embed` nodes naming blocks by id)
 *   doc.getXmlFragment("spec")     a container's spec.md (container canvases only)
 *
 * On the runner each block is a hidden metadata file
 * (`.yard/canvas/<id>.json`), the connectors one file
 * (`.yard/canvas/edges.json`), the settings another
 * (`.yard/canvas/settings.json`) and each note a markdown file
 * (`canvas/<id>.md`), all under git. A board's docs are `docs/<id prefix>-<slug>.md` with their list in `.yard/docs.json`.
 *
 * A board keeps one document (its first tab's): the `blocks` map is the board's library, filed by kind and folder,
 * and the docs place blocks by id. Positions (`x`, `y`, `w`, `h`) only mean something on a project's canvas.
 */
import { z } from "zod";

export const BlockType = z.enum(["note", "image", "file", "link", "repo", "code", "context", "container", "chatlog", "setup", "mirror", "tree", "flow", "cron", "insight", "environment", "spec", "prototype", "stat", "report", "goal"]);
export type BlockType = z.infer<typeof BlockType>;

export const Highlight = z.object({
	id: z.string(),
	kind: z.enum(["dir", "file", "lines"]),
	path: z.string(),
	/** 1-based inclusive range for `lines`. */
	from: z.number().int().optional(),
	to: z.number().int().optional(),
	note: z.string().default(""),
});
export type Highlight = z.infer<typeof Highlight>;

/** Block ids become file names on the runner (`.yard/canvas/<id>.json`, `canvas/<id>.md`). */
export const BlockId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** A doc id: `doc_` and a short id. Doc ids become fragment names (`page:<id>`). */
export const DocId = z.string().regex(/^doc_[0-9a-z]{6,40}$/);

/**
 * A path inside a workspace or container directory, as stored on a block.
 * Blocks are written by browsers, so this is untrusted: relative, no `..`,
 * no hidden first segment games. The runner checks again when it uses one.
 */
export const BlockPath = z
	.string()
	.max(400)
	// Empty while an upload is still on its way: the block exists before its file does.
	.refine((p) => p === "" || (!p.startsWith("/") && !p.includes("\0") && !p.includes("\\") && p.split("/").every((part) => part !== "" && part !== "." && part !== "..")), "must be a relative path inside the workspace");

/** Where a note's markdown lives: a file directly in `canvas/`. */
export const NoteFile = z.string().regex(/^canvas\/[A-Za-z0-9][A-Za-z0-9._ -]{0,120}\.md$/);

/** A folder path of a board's Files tree: segments of letters, digits, spaces, dots, dashes and underscores, no `..`. */
const FOLDER_RE = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[A-Za-z0-9][A-Za-z0-9 ._-]{0,60}(?:\/[A-Za-z0-9][A-Za-z0-9 ._-]{0,60}){0,5}$/;
export const FolderPath = z.string().max(200).regex(FOLDER_RE);

const base = {
	id: BlockId,
	x: z.number(),
	y: z.number(),
	w: z.number(),
	/** Unset means "as tall as the content". */
	h: z.number().optional(),
	/** The group (a `context` block) this block was moved into; it is then shown inside that group, not on the canvas. Groups can sit in groups. */
	parent: BlockId.optional(),
	/** Display name of whoever created it. */
	by: z.string().optional(),
	/** User id of the person who created it; unset for blocks an agent made, and for blocks made before it was kept. */
	byId: z.string().max(64).optional().catch(undefined),
	createdAt: z.string().optional(),
	/** Container canvases: the workspace block this one was linked from. */
	origin: BlockId.optional(),
	/** Container canvases: changed here and not yet synced back to the workspace. */
	localEdit: z.boolean().optional(),
	/** Legacy: the canvas context pin, from before pins moved to the sidebar. Read by nothing; older documents still carry it. */
	pinned: z.boolean().optional(),
	/**
	 * Put away once the projects it was linked into were done: not drawn, not context, listed under "Archived" to
	 * restore. `project` is the title of the project it was done in, for that list.
	 */
	archived: z.object({ at: z.string(), by: z.string().optional(), project: z.string().max(200).optional() }).optional(),
	/** A board: the folder of the Files tree it is filed in (`Research/editors-compared`). */
	folder: z
		.string()
		.max(200)
		.refine((p) => FOLDER_RE.test(p), "not a folder")
		.optional()
		.catch(undefined),
	/** A board: `false` while the block is still in Uploads, not moved anywhere yet. Unset counts as filed. */
	filed: z.boolean().optional(),
	/** A board: where it came from, for the Uploads page's "Came from". */
	cameFrom: z
		.object({
			via: z.enum(["composer", "side", "paste", "agent", "upload", "canvas"]),
			docId: z.string().max(64).optional(),
			/** `canvas`: the canvas it was added on, which links it. */
			sheetId: z.string().max(64).optional(),
			chatId: z.string().max(64).optional(),
			mode: z.string().max(20).optional(),
		})
		.optional()
		.catch(undefined),
};

export const NoteBlock = z.object({
	...base,
	type: z.literal("note"),
	/** Cached first line, for chips and tiles. */
	title: z.string().default(""),
	/** Markdown file holding the text. Defaults to `canvas/<id>.md`; set when the file was created by an agent under another name. */
	// Anything that is not a plain `canvas/<name>.md` is dropped, which puts the note back at its default file.
	file: NoteFile.optional().catch(undefined),
});
/** `false`: the block shows only the file's name, path, size and type, not its contents. */
const preview = z.boolean().optional().catch(undefined);
export const ImageBlock = z.object({ ...base, type: z.literal("image"), title: z.string(), /** Path under the workspace home, e.g. `uploads/sketch.png`. */ file: BlockPath, uploading: z.boolean().optional(), preview });
export const FileBlock = z.object({ ...base, type: z.literal("file"), title: z.string(), file: BlockPath, size: z.number().optional(), mime: z.string().optional(), uploading: z.boolean().optional(), preview });
export const LinkBlock = z.object({
	...base,
	type: z.literal("link"),
	title: z.string(),
	url: z.string(),
	/** What the page says about itself, fetched once inside the workspace's box (`POST …/link-preview`). */
	description: z.string().max(400).optional(),
	/** Preview image: an absolute http(s) URL on the page's own site. */
	image: z.string().max(2000).regex(/^https?:\/\//).optional().catch(undefined),
	site: z.string().max(80).optional(),
	/**
	 * How the block shows its page: as a card (the default) or as the page itself, live in a frame ("Show page").
	 * Either way the address is what the block stands for in a chat or a spec.
	 */
	view: z.enum(["card", "web"]).optional().catch(undefined),
	/**
	 * Whether the page lets other sites show it in a frame, as its headers said when the preview was read
	 * (`X-Frame-Options`, `Content-Security-Policy: frame-ancestors`). False: the page view shows a notice instead.
	 * Unset: not known yet.
	 */
	frameable: z.boolean().optional().catch(undefined),
});
export const RepoBlock = z.object({
	...base,
	type: z.literal("repo"),
	/** `owner/name`. */
	title: z.string(),
	repoId: z.string(),
	/** Directory name under `~/repos`. */
	slug: z.string(),
	branch: z.string().default("main"),
	highlights: z.array(Highlight).default([]),
});
/**
 * A read-only excerpt of a repository file, connected to its repo block. A project's canvas has no repo blocks: there
 * `repoBlockId` is "" and `repo` names the repository's directory instead (`<project>/<repo>`, or `repos/<repo>` when
 * the block is shown on the workspace canvas).
 */
export const CodeBlock = z.object({
	...base,
	type: z.literal("code"),
	repoBlockId: z.string(),
	repoId: z.string(),
	repo: z
		.string()
		.regex(/^[a-z0-9][a-z0-9._-]{0,63}$/)
		.refine((r) => !r.includes(".."), "not a repository")
		.optional()
		.catch(undefined),
	path: BlockPath,
	from: z.number().int().optional(),
	to: z.number().int().optional(),
	/**
	 * A file with a rendered view (Markdown, JSON) shows that first; "raw" is its text instead. Stored on the block:
	 * everyone sees the same.
	 */
	view: z.enum(["preview", "raw"]).optional().catch(undefined),
});
/** A group, as the product calls it. The type keeps its first name. */
export const ContextBlock = z.object({ ...base, type: z.literal("context"), title: z.string(), /** Old documents: the workspace a group was once copied from. Nothing reads it; a group is only a grouping of blocks. */ source: z.string().optional() });
/**
 * Old documents only: a project used to have a frame on the workspace canvas. Nothing makes one any more and no
 * canvas draws one (the API removes it the next time it touches the project); the type stays so such a document
 * still parses. What a project links is `Container.links` on the API.
 */
export const ContainerBlock = z.object({
	...base,
	type: z.literal("container"),
	title: z.string(),
	containerId: z.string(),
	slug: z.string(),
	/** Ids of workspace blocks linked into the container. */
	links: z.array(z.string()).default([]),
});
export const ChatLogBlock = z.object({ ...base, type: z.literal("chatlog"), containerId: z.string(), title: z.string() });
/**
 * A project's report (`.yard/report.md`), shown large: put beside the project on the board it came from and on the
 * project's own canvas when its first report arrives. It holds only the project: the report is read from the API, so
 * a later report shows in the same block.
 */
export const ReportBlock = z.object({ ...base, type: z.literal("report"), containerId: z.string(), slug: z.string(), title: z.string() });
/**
 * A placeholder that asks which repository to add; replaced by the repo block once chosen. Old documents may hold
 * one of kind `context` (it used to offer groups of other workspaces): that one is read as an empty group, see `upgradeBlock`.
 */
export const SetupBlock = z.object({ ...base, type: z.literal("setup"), kind: z.enum(["repo", "context"]) });

/** A sheet id: `sht_` and the 26 characters of `newId`. Sheet ids become directory names on the runner (`~/sheets/<id>/`). */
export const SheetId = z.string().regex(/^sht_[0-9a-z]{26}$/);

/**
 * A block of another sheet, shown on this one ("Show on sheet…"). It has its own place and size here; what it shows
 * always comes from `source`, the block on the sheet it belongs to. Editing a mirrored note edits the source; deleting
 * the mirror only takes it off this sheet. `hidden`: turned off on this sheet (drawn faded only while "Show hidden" is on).
 */
export const MirrorBlock = z.object({
	...base,
	type: z.literal("mirror"),
	source: z.object({
		/** The source block's document: `ws:<workspaceId>` or `sheet:<workspaceId>:<sheetId>`, always of the same workspace. */
		doc: z.string().max(120),
		block: BlockId,
	}),
	hidden: z.boolean().optional(),
});

/** The colours a tree's top-level branches take, in turn (the person colours of the design system). */
export const TREE_COLORS = ["blue", "orange", "green", "pink", "yellow", "teal"] as const;
export type TreeColor = (typeof TREE_COLORS)[number];

/** What a node of a tree opens: a block of this canvas, a file of the directory, or a sheet of the workspace. */
export const TreeLink = z.union([z.object({ block: BlockId }), z.object({ sheet: SheetId }), z.object({ path: BlockPath.refine((p) => p !== "", "a path is required") })]);
export type TreeLink = z.infer<typeof TreeLink>;

/** Nodes of a tree block, at any depth. Written by browsers and agents: bounded in size and depth by `TreeBlock`. */
export const TreeNode = z.object({
	id: BlockId,
	title: z.string().max(300),
	/** Overrides the colour its top-level branch has by its place. */
	color: z.enum(TREE_COLORS).optional().catch(undefined),
	/** Its children are folded away. */
	collapsed: z.boolean().optional(),
	link: TreeLink.optional().catch(undefined),
	get children() {
		return z.array(TreeNode).max(200).default([]);
	},
});
export type TreeNode = z.infer<typeof TreeNode>;

/**
 * A hierarchy drawn as a collapsible outline: a plan, a breakdown, a map of a codebase. Made by people or by an
 * agent (`yard-canvas tree <outline.md>`, which keeps `source` so running it again updates the same block).
 */
export const TreeBlock = z.object({
	...base,
	type: z.literal("tree"),
	title: z.string().max(200).default(""),
	nodes: z.array(TreeNode).max(200).default([]),
	/** The outline or JSON file it was made from. */
	source: BlockPath.optional().catch(undefined),
});

/**
 * The id of one of the workspace's monitors, as a block stores it: `flw_…` (a flow), `cmon_…` (a cron monitor),
 * `ibrd_…` (an insight board) or `menv_…` (an environment). Written by browsers and agents: only the shape is checked
 * here; a block whose monitor is gone (or never was) shows as missing.
 */
const monitorRef = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[0-9a-z]{6,40}$`));
/** What the block was last known to be called, for chips, tiles and the agent's context; the monitor's own name wins where it is known. */
const monitorTitle = z.string().max(200).default("").catch("");

/** A flow of the workspace's monitors (a multi-step HTTP check): its steps as a pipeline, the last run and Run. What it shows comes from the API. */
export const FlowMonitorBlock = z.object({ ...base, type: z.literal("flow"), monitorId: monitorRef("flw"), title: monitorTitle });
/** A cron monitor: its status, last ping and recent executions. */
export const CronMonitorBlock = z.object({ ...base, type: z.literal("cron"), monitorId: monitorRef("cmon"), title: monitorTitle });
/** An insight board: its first card. `monitorId` is the board's id. */
export const InsightMonitorBlock = z.object({ ...base, type: z.literal("insight"), monitorId: monitorRef("ibrd"), title: monitorTitle });
/** An environment of the monitors: its variables, edited in place. A connector from it to a flow block sets that flow's environment. */
export const EnvironmentBlock = z.object({ ...base, type: z.literal("environment"), environmentId: monitorRef("menv"), title: monitorTitle });

/** The block kinds that stand for a monitor of the workspace. */
export const MONITOR_BLOCK_TYPES = ["flow", "cron", "insight", "environment"] as const;
export type MonitorBlockType = (typeof MONITOR_BLOCK_TYPES)[number];
export const isMonitorBlock = (block: { type: string }): block is BlockOf<MonitorBlockType> => (MONITOR_BLOCK_TYPES as readonly string[]).includes(block.type);
/** The id a monitor block points at. */
export const monitorIdOf = (block: BlockOf<MonitorBlockType>): string => (block.type === "environment" ? block.environmentId : block.monitorId);
/** Which kind of block an id makes (by its prefix), or null for anything else. */
export function monitorBlockTypeOf(id: string): MonitorBlockType | null {
	const prefix = id.split("_")[0];
	return prefix === "flw" ? "flow" : prefix === "cmon" ? "cron" : prefix === "ibrd" ? "insight" : prefix === "menv" ? "environment" : null;
}

/**
 * A spec on a board: a document (headings, images, checklists) kept as a Markdown file like a note's
 * (`canvas/<id>.md`, fragment `note:<id>`). The blocks it is about are connectors that start at it. Once a project
 * was made from it ("Write spec"), `containerId` and `slug` name that project: the spec then lives in the project
 * and the block mirrors it.
 */
export const SpecBlock = z.object({
	...base,
	type: z.literal("spec"),
	title: z.string().max(200).default(""),
	file: NoteFile.optional().catch(undefined),
	containerId: z.string().max(64).optional().catch(undefined),
	/** The project's slug, for its address. */
	slug: z.string().max(80).optional().catch(undefined),
});

/** One screen of a prototype round: a static page and the picture of it. */
export const PrototypeScreen = z.object({
	id: BlockId,
	name: z.string().max(120),
	/** The page, e.g. `prototypes/bulk-select/round-2/library.html`. */
	page: BlockPath,
	/** Its picture, e.g. `prototypes/bulk-select/round-2/shots/library.png`. */
	image: BlockPath,
	/** A picture at phone size, when one was rendered. */
	phone: BlockPath.optional().catch(undefined),
	/** The capture of the page as it is today, not a mock. */
	capture: z.boolean().optional(),
	/** `false`: "Not kept": left out of the next round, a doc's embed and a spec. Unset counts as kept. */
	kept: z.boolean().optional(),
});
export type PrototypeScreen = z.infer<typeof PrototypeScreen>;

/** A region of one screen's picture a change is about, 0–1 across and down from its top left corner. */
export const ChangeArea = z.object({ screen: BlockId, x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0).max(1), h: z.number().min(0).max(1) });
export type ChangeArea = z.infer<typeof ChangeArea>;

/**
 * A round's change log: what was deliberately changed and why, and what was deliberately left untouched (drawn
 * simplified or left out of the mock-up only as a shortcut). Anything outside it stays as it is in the app.
 */
export const PrototypeChanges = z.object({
	changed: z
		.array(
			z.object({
				what: z.string().trim().min(1).max(400),
				why: z.string().trim().min(1).max(600),
				screens: z.array(BlockId).max(60).optional(),
				/** Where on a screen's picture the change is (0–1 across and down): the dashed outlines of the comparison. */
				areas: z.array(ChangeArea).max(30).optional().catch(undefined),
			}),
		)
		.max(60)
		.default([]),
	untouched: z.array(z.object({ what: z.string().trim().min(1).max(400), note: z.string().trim().max(400).optional(), /** The screens that draw it simpler, when it is not all of them. */ screens: z.array(BlockId).max(60).optional().catch(undefined) })).max(60).default([]),
});
export type PrototypeChanges = z.infer<typeof PrototypeChanges>;
export const NO_CHANGES: PrototypeChanges = { changed: [], untouched: [] };

/**
 * Something attached to a prototype's comment: a workspace file (uploaded with it, or picked from Files), a doc, or a
 * block of a document (`sheetId`: the document it is on, null the workspace's own). The agent reads it with the comment.
 */
export const CommentAttachment = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("file"), path: BlockPath.refine((p) => p !== ""), name: z.string().max(200).default("") }),
	z.object({ kind: z.literal("doc"), id: DocId, name: z.string().max(200).default("") }),
	z.object({ kind: z.literal("block"), id: BlockId, sheetId: SheetId.nullable().default(null), blockType: z.string().max(40).optional().catch(undefined), name: z.string().max(200).default("") }),
]);
export type CommentAttachment = z.infer<typeof CommentAttachment>;
export const MAX_COMMENT_ATTACHMENTS = 10;

/** The most a comment on a prototype may hold, in characters. A composer attaches longer pasted text as a file. */
export const PROTOTYPE_COMMENT_MAX = 4000;

/** The `screen` of a comment on the whole round rather than one screen. No manifest may give a screen this id. */
export const ROUND_COMMENTS = "_round";

/** A comment on one screen, or on the whole round (`ROUND_COMMENTS`). Open until a round was made from it (`usedInRound`), history after that. */
export const PrototypeComment = z.object({
	id: BlockId,
	/** The screen's id; screens keep their ids from round to round. `ROUND_COMMENTS`: the whole round. */
	screen: BlockId,
	text: z.string().max(PROTOTYPE_COMMENT_MAX),
	author: z.string().max(120).default(""),
	authorId: z.string().max(64).optional().catch(undefined),
	at: z.string(),
	/** The round this comment was sent to make. Unset while it is open. */
	usedInRound: z.number().int().min(2).optional().catch(undefined),
	/** Set by "Refine": the round being made will use it. Cleared (with `usedInRound` set) when that round is in. */
	sentForRound: z.number().int().min(2).optional().catch(undefined),
	/** A pin on the screen's picture, 0–1 across and down. Unset: a comment on the whole screen. */
	x: z.number().min(0).max(1).optional().catch(undefined),
	y: z.number().min(0).max(1).optional().catch(undefined),
	/** A dragged area: `x`, `y` is its corner and these its size, 0–1 of the picture. Unset: a pin, or no place at all. */
	w: z.number().min(0).max(1).optional().catch(undefined),
	h: z.number().min(0).max(1).optional().catch(undefined),
	/** The words of the screen it is about, as they were selected. */
	quote: z.string().max(1000).optional().catch(undefined),
	/** A reply to another comment of the same screen (the agent's answer, or a person's). */
	replyTo: BlockId.optional().catch(undefined),
	/** Written by the agent, not a person. */
	agent: z.boolean().optional(),
	/** Files, docs and blocks attached to it. An attachment that does not parse drops the list, not the comment. */
	attachments: z.array(CommentAttachment).max(MAX_COMMENT_ATTACHMENTS).optional().catch(undefined),
});
export type PrototypeComment = z.infer<typeof PrototypeComment>;

/**
 * A prototype: a gallery of screens the workspace agent mocked, kept as files under `dir`
 * (`prototypes/<slug>/round-<n>/…`, with `prototype.json` as its manifest). `rounds` holds every round's screens so
 * earlier ones can be looked at; `round` is the current one. Before the first round is in, `screens` is empty and
 * `request` says what was asked for.
 */
export const PrototypeBlock = z.object({
	...base,
	type: z.literal("prototype"),
	title: z.string().max(200).default(""),
	/** `prototypes/<slug>`; empty until the agent has made the folder. */
	dir: BlockPath.default(""),
	round: z.number().int().min(0).default(0),
	screens: z.array(PrototypeScreen).max(60).default([]),
	/** Earlier rounds, by number, each with the screens it had. */
	rounds: z.array(z.object({ round: z.number().int().min(1), screens: z.array(PrototypeScreen).max(60), changes: PrototypeChanges.default({ changed: [], untouched: [] }) })).max(50).default([]),
	/** The change log of the current round. */
	changes: PrototypeChanges.default({ changed: [], untouched: [] }),
	comments: z.array(PrototypeComment).max(500).default([]),
	/** What was asked for, and the page it starts from (an address or a path in a repository). */
	request: z.object({ what: z.string().max(2000), from: z.string().max(500).optional(), /** Every screen is also rendered at phone size. */ phone: z.boolean().optional() }).optional().catch(undefined),
	/** Repository files, addresses and blocks the pages were made from (the manifest's `sources`). */
	sources: z.array(z.string().max(500)).max(100).default([]),
});

/** A screen counts as kept unless it was marked "Not kept". */
export const isKept = (screen: { kept?: boolean }): boolean => screen.kept !== false;

/** The screens a prototype shows where it is placed (a doc, a spec): the kept ones, without the capture of the page today. */
export const shownScreens = <S extends { kept?: boolean; capture?: boolean }>(block: { screens: readonly S[] }): S[] => block.screens.filter((screen) => isKept(screen) && !screen.capture);

/** A prototype in a few words: "round 2 · 3 screens", or "being made" before its first round. */
export function prototypeFacts(block: { round: number; screens: readonly { kept?: boolean; capture?: boolean }[] }): string {
	const count = shownScreens(block).length;
	return [block.round ? `round ${block.round}` : "being made", `${count} screen${count === 1 ? "" : "s"}`].join(" · ");
}

/** How a stat is drawn. */
export const StatViz = z.enum(["stat", "line", "bar", "table"]);
export type StatViz = z.infer<typeof StatViz>;

/**
 * A stat: one question to a database, shown as a number, a graph or a table. `cardId` is the insight card that
 * holds the query and its last result (`icrd_…`), unset until the agent has written one; `question` and `sourceId`
 * are what was asked meanwhile. `viz` forces how it is drawn; unset lets the result decide.
 */
export const StatBlock = z.object({
	...base,
	type: z.literal("stat"),
	title: monitorTitle,
	cardId: monitorRef("icrd").optional().catch(undefined),
	sourceId: monitorRef("isrc").optional().catch(undefined),
	question: z.string().max(2000).default(""),
	viz: StatViz.optional().catch(undefined),
});

/** A goal id, as a block stores it: `gol_` and a `newId`. Written by browsers and agents: only the shape is checked; a block whose goal is gone shows as gone. */
export const GoalId = z.string().regex(/^gol_[0-9a-z]{6,40}$/);

/**
 * A goal of the workspace: its status, criteria, stage strip and the question it waits on, with Pause/Resume, Preview
 * and "Open the goal". It holds only the goal's id (and its last known title); what it shows is read from the API.
 */
export const GoalBlock = z.object({ ...base, type: z.literal("goal"), goalId: GoalId, title: monitorTitle });

export const Block = z.discriminatedUnion("type", [NoteBlock, ImageBlock, FileBlock, LinkBlock, RepoBlock, CodeBlock, ContextBlock, ContainerBlock, ChatLogBlock, SetupBlock, MirrorBlock, TreeBlock, FlowMonitorBlock, CronMonitorBlock, InsightMonitorBlock, EnvironmentBlock, SpecBlock, PrototypeBlock, StatBlock, ReportBlock, GoalBlock]);
export type Block = z.infer<typeof Block>;
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;

/** Default width per block type, from the design. */
export const DEFAULT_WIDTH: Record<BlockType, number> = {
	note: 280,
	image: 230,
	file: 240,
	link: 240,
	repo: 360,
	code: 290,
	context: 300,
	container: 440,
	chatlog: 300,
	setup: 300,
	mirror: 280,
	tree: 360,
	flow: 460,
	cron: 300,
	insight: 300,
	environment: 330,
	spec: 340,
	prototype: 520,
	stat: 300,
	report: 560,
	goal: 400,
};
export const DEFAULT_HEIGHT: Partial<Record<BlockType, number>> = { context: 220, container: 270, report: 560 };
/**
 * The height a new block is given, for kinds that otherwise size themselves: a repository starts with room for its
 * projects and the top of its files. Unlike `DEFAULT_HEIGHT`, a block stored without a height keeps sizing itself.
 */
export const NEW_HEIGHT: Partial<Record<BlockType, number>> = { repo: 320 };

/**
 * The most a block that sizes itself to its content takes on the canvas, for the kinds whose content has no end of
 * its own (a pasted note, a file an agent wrote): past it the block is cut and offers the rest. A block that was
 * given a height (resized, or "Show all") is not held to it.
 */
export const MAX_AUTO_HEIGHT = 360;
export const AUTO_HEIGHT_CAPPED: ReadonlySet<BlockType> = new Set<BlockType>(["note", "file", "code", "chatlog", "tree"]);

/** A link block showing its page: the size it opens at, and the height it is held at when none was set. */
export const WEB_VIEW_SIZE = { w: 420, h: 300 };
/** A link block showing its page ("Show page") rather than its card. */
export const isWebView = (block: Block): block is BlockOf<"link"> => block.type === "link" && block.view === "web";

/** Smallest size a block can be resized to: its label row and a line or two of content stay readable. */
export const MIN_SIZE: Record<BlockType, { w: number; h: number }> = {
	note: { w: 180, h: 80 },
	image: { w: 120, h: 90 },
	file: { w: 180, h: 80 },
	link: { w: 180, h: 80 },
	repo: { w: 220, h: 132 },
	code: { w: 220, h: 110 },
	context: { w: 200, h: 130 },
	container: { w: 280, h: 160 },
	chatlog: { w: 220, h: 96 },
	setup: { w: 260, h: 160 },
	mirror: { w: 120, h: 80 },
	tree: { w: 200, h: 100 },
	flow: { w: 300, h: 140 },
	cron: { w: 220, h: 110 },
	insight: { w: 220, h: 110 },
	environment: { w: 240, h: 110 },
	spec: { w: 240, h: 140 },
	prototype: { w: 320, h: 200 },
	stat: { w: 200, h: 110 },
	report: { w: 320, h: 200 },
	goal: { w: 300, h: 160 },
};

/**
 * A connector between two blocks, drawn as a line from one to the other with an optional label. Stored by people
 * ("Connect") and agents (`yard-canvas connect`); unlike the derived repo → excerpt line, it stays until removed or
 * until either block is deleted.
 */
export const Edge = z.object({
	id: BlockId,
	from: BlockId,
	to: BlockId,
	label: z.string().trim().max(80).optional().catch(undefined),
	by: z.string().max(80).optional(),
	/** User id of the person who drew it; unset for agents. */
	byId: z.string().max(64).optional().catch(undefined),
	createdAt: z.string().optional(),
});
/**
 * A connector that starts at a spec or a prototype says "this is about that": drawn thinner, without a label. So
 * does one from a monitor block (flow, cron monitor, environment) to the repository it was written from, when the
 * caller also passes `to`. (An environment → flow connector is not thin: it sets the flow's environment.)
 */
export const isThinEdge = (from: { type: string } | undefined, to?: { type: string }): boolean =>
	from?.type === "spec" || from?.type === "prototype" || ((from?.type === "flow" || from?.type === "cron" || from?.type === "environment") && to?.type === "repo");
export type Edge = z.infer<typeof Edge>;

/**
 * How new blocks are placed on a canvas, and what "Organize" lays out: `free` puts each in the nearest free place,
 * `grid` in rows, `column` one under the other, `radial` in rings around the middle, `tree` as a hierarchy from its
 * groups or connectors. A canvas setting, so people and the runner place blocks the same way.
 */
export const CanvasLayout = z.enum(["free", "grid", "column", "radial", "tree"]);
export type CanvasLayout = z.infer<typeof CanvasLayout>;
export const CanvasSettings = z.object({
	layout: CanvasLayout.default("free").catch("free"),
	/** A board: 1 once its tabs were migrated into docs (`migrate-docs.ts` on the runner). */
	docsVersion: z.number().int().optional().catch(undefined),
	/**
	 * A board whose docs were moved back out of their own documents (`docs-to-ydoc.ts` rollback): opening a doc does
	 * not move them again on its own; only the next move does (and clears this).
	 */
	docsRolledBack: z.boolean().optional().catch(undefined),
	/** A board: how the agent files what it makes, as Markdown. Unset: `DEFAULT_FILING_RULES`. */
	filingRules: z.string().max(4000).optional().catch(undefined),
});
export type CanvasSettings = z.infer<typeof CanvasSettings>;

/** The rules a board's agent files by until someone edits them. */
export const DEFAULT_FILING_RULES = [
	"- Research: one folder per topic under `Research/`, the write-up named after it.",
	"- Pictures for a write-up go in its folder, under `screenshots/`.",
	"- Lowercase names with dashes, nothing loose at the top.",
	"- A topic that exists gets a new version, not a second folder.",
].join("\n");

/** A box no smaller than the block type allows. */
export function clampSize(type: BlockType, w: number, h: number): { w: number; h: number } {
	const min = MIN_SIZE[type];
	return { w: Math.max(min.w, w), h: Math.max(min.h, h) };
}

/** Frames are drawn beneath ordinary blocks. */
export const zIndexOf = (type: BlockType): number => (type === "container" || type === "context" ? 1 : 3);

export const noteFragmentName = (blockId: string) => `note:${blockId}`;
/** The blocks whose text is a Markdown file in `canvas/` with a `note:<id>` fragment: notes and specs. */
export const hasNoteText = (block: { type: string }): block is BlockOf<"note" | "spec"> => block.type === "note" || block.type === "spec";
export const noteFilePath = (block: { id: string; file?: string }) => block.file ?? `canvas/${block.id}.md`;


/**
 * A doc of a board: a page that grows downwards, kept in the board's document as `docs` (this) and the fragment
 * `page:<id>` (its body). `naming` is "untitled" until someone names it or suggestions arrive ("suggested"), and
 * `autoNameAt` is when the first suggestion is applied if nobody picks one.
 */
export const DocMeta = z.object({
	id: DocId,
	title: z.string().max(200).default(""),
	naming: z.enum(["named", "suggested", "untitled"]).default("named"),
	suggestions: z.array(z.string().max(80)).max(3).optional().catch(undefined),
	autoNameAt: z.string().optional().catch(undefined),
	by: z.string().max(120).optional(),
	byId: z.string().max(64).optional().catch(undefined),
	createdAt: z.string().optional(),
	/** Order in the side nav, smallest first. */
	position: z.number().default(0),
	/** The tab it was migrated from, so an old `?sheet=` link still opens it. */
	sheet: z.string().max(40).optional().catch(undefined),
	/** Put away: kept with its page, left out of the lists of docs; it still opens by its link. */
	archived: z.boolean().optional().catch(undefined),
	/** Where an archived doc went: made again as `id` in project `projectId` (research moved to the org). */
	movedTo: z.object({ id: DocId, projectId: z.string().min(1).max(64) }).optional().catch(undefined),
	/** How agents' edits to it land: `ask` waits for Accept, `direct` applies those asked for at once. Unset: as the workspace says. */
	agentEdits: z.enum(["ask", "direct"]).optional().catch(undefined),
	/** The record it belongs to (`task:<id>`, a ticket's description): edited there, never listed with the docs. */
	owner: z.string().max(80).optional().catch(undefined),
});
export type DocMeta = z.infer<typeof DocMeta>;
export const pageFragmentName = (docId: string) => `page:${docId}`;

/** What the runner writes for read-only viewing when it is offline. */
export interface CanvasSnapshot {
	version: 1;
	docId: string;
	updatedAt: string;
	blocks: Block[];
	/** Note markdown by block id. */
	notes: Record<string, string>;
	spec: string | null;
}
export const SPEC_FRAGMENT = "spec";

/**
 * Collaborative document ids, also the realtime channel suffix: `ws:<workspaceId>` (the workspace canvas, its first
 * sheet), `sheet:<workspaceId>:<sheetId>` (another sheet of it) or `ctr:<workspaceId>:<slug>` (a project's canvas).
 */
export const docIds = {
	workspace: (workspaceId: string) => `ws:${workspaceId}`,
	container: (workspaceId: string, slug: string) => `ctr:${workspaceId}:${slug}`,
	/** A sheet of the workspace canvas. The first sheet (null) is the workspace canvas itself. */
	sheet: (workspaceId: string, sheetId: string | null) => (sheetId ? `sheet:${workspaceId}:${sheetId}` : `ws:${workspaceId}`),
};

export interface ParsedDocId {
	workspaceId: string;
	container: string | null;
	/** A sheet other than the first; null for the workspace canvas and for projects. */
	sheet: string | null;
}

export function parseDocId(docId: string): ParsedDocId | null {
	const parts = docId.split(":");
	if (parts[0] === "ws" && parts.length === 2 && parts[1]) return { workspaceId: parts[1], container: null, sheet: null };
	if (parts[0] === "ctr" && parts.length === 3 && parts[1] && parts[2]) return { workspaceId: parts[1], container: parts[2], sheet: null };
	if (parts[0] === "sheet" && parts.length === 3 && parts[1] && SheetId.safeParse(parts[2]).success) return { workspaceId: parts[1], container: null, sheet: parts[2]! };
	return null;
}

/** What a block is called in chips, tiles and lists. */
export function blockTitle(block: Block): string {
	switch (block.type) {
		case "note":
			return block.title || "Note";
		case "code":
			return block.path.split("/").pop() ?? block.path;
		case "setup":
			return block.kind === "repo" ? "Add a repository" : "Group";
		case "chatlog":
			return `Chat log · ${block.title}`;
		case "report":
			return `Report · ${block.title}`;
		case "mirror":
			return "Shown from another sheet";
		case "tree":
			return block.title || block.nodes[0]?.title || "Tree";
		case "flow":
			return block.title || "Flow";
		case "cron":
			return block.title || "Cron monitor";
		case "insight":
			return block.title || "Insight";
		case "environment":
			return block.title || "Environment";
		case "spec":
			return block.title || "Spec";
		case "prototype":
			return block.title || block.request?.what.split("\n")[0]?.slice(0, 80) || "Prototype";
		case "stat":
			return block.title || block.question || "Stat";
		case "goal":
			return block.title || "Goal";
		default:
			return block.title;
	}
}

/** Every node of a tree, depth first, with how deep it is (0 for a top-level branch). */
export function treeNodes(nodes: readonly TreeNode[], depth = 0): { node: TreeNode; depth: number }[] {
	return nodes.flatMap((node) => [{ node, depth }, ...treeNodes(node.children, depth + 1)]);
}

/** How many nodes a tree has, all the way down. */
export const treeSize = (nodes: readonly TreeNode[]): number => treeNodes(nodes).length;

/**
 * A block as it is understood today. A group placeholder from an older document (a `setup` block of kind
 * `context`, which offered the groups of other workspaces) is an empty group: same id, same place. The document
 * itself changes the next time the block is written (moved, renamed, filled).
 */
export function upgradeBlock(block: Block): Block {
	if (block.type !== "setup" || block.kind !== "context") return block;
	const { type: _type, kind: _kind, w: _w, h: _h, ...rest } = block;
	return { ...rest, type: "context", title: "Group", w: DEFAULT_WIDTH.context, h: DEFAULT_HEIGHT.context };
}

/** Drawn on a canvas. A project's frame from an older document is not: projects are listed in the sidebar. */
export const isOnCanvas = (block: Block): boolean => block.type !== "container";


/** The archived blocks and every block inside an archived group (and its groups): none of them is drawn or context, whatever else they say. */
export function archivedIds(blocks: readonly Block[]): Set<string> {
	const out = new Set(blocks.filter((block) => block.archived).map((block) => block.id));
	if (out.size === 0) return out;
	const parentOf = new Map(blocks.flatMap((block) => (block.parent ? [[block.id, block.parent] as const] : [])));
	for (const block of blocks) {
		const seen = new Set<string>();
		for (let up = block.parent; up && !seen.has(up); up = parentOf.get(up)) {
			seen.add(up);
			if (out.has(up)) {
				out.add(block.id);
				break;
			}
		}
	}
	return out;
}
