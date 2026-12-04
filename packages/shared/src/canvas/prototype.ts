/**
 * Prototypes: the manifest an agent writes beside the pages it mocked (`prototypes/<slug>/prototype.json`), what the
 * block takes from it, the life of a comment (open, sent with a refine, used for a round) and the texts made from a
 * prototype (the request and the refine message to its agent, the start of a spec, a project's first instructions).
 * Pure, shared by the box tool, the runner, the API and the web app.
 */
import { z } from "zod";
import { BlockId, BlockPath, NO_CHANGES, PrototypeChanges, ROUND_COMMENTS, type CommentAttachment, type PrototypeComment, type PrototypeScreen } from "./model.ts";

/** The manifest's name inside a prototype's folder. */
export const PROTOTYPE_MANIFEST = "prototype.json";
/**
 * The largest manifest the runner takes, in UTF-8 bytes. The prototype block holds all of it (screens, earlier rounds,
 * change logs) in the canvas doc, so it must fit one sync update with room to spare: the API's websocket takes 16 MB
 * per message. 4 MB leaves room for a long-running prototype at the schema's caps.
 */
export const PROTOTYPE_MANIFEST_MAX_BYTES = 4 * 1024 * 1024;
/** Where prototypes live, in the workspace directory and in a project's. */
export const PROTOTYPES_DIR = "prototypes";

/** A prototype's folder, from the directory its canvas belongs to: `prototypes/<slug>`. */
export const PrototypeDir = z.string().regex(/^prototypes\/[a-z0-9][a-z0-9-]{0,62}$/, "a prototype's folder is prototypes/<slug> (lowercase letters, digits and dashes)");

/** A path inside the prototype's folder: `round-1/library.html`, `round-1/shots/library.png`. */
const Inside = BlockPath.refine((p) => p !== "", "a path is required").refine((p) => p.length <= 300, "too long");
const Picture = Inside.refine((p) => /\.(png|jpe?g|webp)$/i.test(p), "a picture is a .png, .jpg or .webp file");

export const ManifestScreen = z
	.object({
		/** Kept from round to round: comments follow a screen by it. */
		id: BlockId.refine((id) => id !== ROUND_COMMENTS, `${ROUND_COMMENTS} is kept for comments on the whole round`),
		name: z.string().trim().min(1).max(120),
		/** The static page. A capture of the page as it is today may have none. */
		page: Inside.refine((p) => /\.html?$/i.test(p), "a page is an .html file").optional(),
		image: Picture,
		/** The picture at phone size (390×844), when one was rendered. */
		phone: Picture.optional(),
		/** The capture of the page as it is today, not a mock. */
		capture: z.boolean().optional(),
	})
	.refine((screen) => screen.capture || !!screen.page, "a screen needs its page (only a capture may go without)");
export type ManifestScreen = z.infer<typeof ManifestScreen>;

export const ManifestRound = z.object({
	round: z.number().int().min(1).max(50),
	screens: z.array(ManifestScreen).min(1).max(60),
	/** What this round deliberately changed (with why) and what it deliberately left untouched. Optional: older manifests have none. */
	changes: PrototypeChanges.optional(),
});

/**
 * `prototype.json`. Paths are relative to the prototype's folder. The current round is the highest in `rounds`;
 * earlier ones stay listed so they can still be looked at.
 */
export const PrototypeManifest = z
	.object({
		title: z.string().trim().min(1).max(200),
		rounds: z.array(ManifestRound).min(1).max(50),
		sources: z
			.object({
				/** Repository files the pages were rebuilt from, e.g. `repos/atlas/src/routes/assets/+page.svelte`. */
				files: z.array(z.string().trim().min(1).max(400)).max(60).default([]),
				/** Addresses that were captured. */
				urls: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
				/** Blocks it was made from. */
				blocks: z.array(BlockId).max(20).default([]),
			})
			.default({ files: [], urls: [], blocks: [] }),
	})
	.superRefine((manifest, ctx) => {
		const seen = new Set<number>();
		manifest.rounds.forEach((entry, i) => {
			if (seen.has(entry.round)) ctx.addIssue({ code: "custom", path: ["rounds", i, "round"], message: `round ${entry.round} is listed twice` });
			seen.add(entry.round);
			const ids = new Set<string>();
			const known = (id: string) => entry.screens.some((screen) => screen.id === id);
			entry.changes?.changed.forEach((change, k) => {
				change.screens?.forEach((id, m) => {
					if (!known(id)) ctx.addIssue({ code: "custom", path: ["rounds", i, "changes", "changed", k, "screens", m], message: `screen ${id} is not in round ${entry.round}` });
				});
				change.areas?.forEach((area, m) => {
					if (!known(area.screen)) ctx.addIssue({ code: "custom", path: ["rounds", i, "changes", "changed", k, "areas", m, "screen"], message: `screen ${area.screen} is not in round ${entry.round}` });
				});
			});
			entry.changes?.untouched.forEach((entryUntouched, k) => {
				entryUntouched.screens?.forEach((id, m) => {
					if (!known(id)) ctx.addIssue({ code: "custom", path: ["rounds", i, "changes", "untouched", k, "screens", m], message: `screen ${id} is not in round ${entry.round}` });
				});
			});
			entry.screens.forEach((screen, j) => {
				if (ids.has(screen.id)) ctx.addIssue({ code: "custom", path: ["rounds", i, "screens", j, "id"], message: `screen ${screen.id} is listed twice in round ${entry.round}` });
				ids.add(screen.id);
				for (const key of ["page", "image", "phone"] as const) {
					const path = screen[key];
					if (path && !path.startsWith(`round-${entry.round}/`)) ctx.addIssue({ code: "custom", path: ["rounds", i, "screens", j, key], message: `${path} is not in round-${entry.round}/` });
				}
			});
		});
	});
export type PrototypeManifest = z.infer<typeof PrototypeManifest>;

/** Reads a manifest's text. The error names the field that is wrong, for the agent that wrote it. */
export function parseManifest(text: string): { ok: true; manifest: PrototypeManifest } | { ok: false; error: string } {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return { ok: false, error: `${PROTOTYPE_MANIFEST} is not valid JSON` };
	}
	const parsed = PrototypeManifest.safeParse(data);
	if (parsed.success) return { ok: true, manifest: parsed.data };
	const issue = parsed.error.issues[0];
	return { ok: false, error: `${PROTOTYPE_MANIFEST}: ${issue?.path.length ? `${issue.path.join(".")}: ` : ""}${issue?.message ?? "not a manifest"}` };
}

/** What a prototype block holds of its manifest: paths from the canvas's directory, the current round and the earlier ones. */
export interface ManifestView {
	title: string;
	round: number;
	screens: PrototypeScreen[];
	/** The current round's change log. */
	changes: PrototypeChanges;
	rounds: { round: number; screens: PrototypeScreen[]; changes: PrototypeChanges }[];
	sources: string[];
	/** Every file the block will show: the pages and pictures of all rounds. */
	files: string[];
}

export function manifestView(manifest: PrototypeManifest, dir: string): ManifestView {
	const at = (path: string) => `${dir}/${path}`;
	const screen = (s: ManifestScreen): PrototypeScreen => ({ id: s.id, name: s.name, page: s.page ? at(s.page) : "", image: at(s.image), ...(s.phone ? { phone: at(s.phone) } : {}), ...(s.capture ? { capture: true } : {}) });
	const ordered = [...manifest.rounds].sort((a, b) => a.round - b.round).map((entry) => ({ round: entry.round, screens: entry.screens.map(screen), changes: entry.changes ?? NO_CHANGES }));
	const current = ordered.at(-1)!;
	const sources = [...manifest.sources.files, ...manifest.sources.urls, ...manifest.sources.blocks.map((id) => `block:${id}`)].slice(0, 100);
	return { title: manifest.title, round: current.round, screens: current.screens, changes: current.changes, rounds: ordered.slice(0, -1), sources, files: ordered.flatMap((entry) => entry.screens.flatMap((s) => [s.page, s.image, s.phone ?? ""])).filter(Boolean) };
}

/** A folder name for a new prototype: `Bulk select in the asset library` → `bulk-select-in-the-asset-library`. */
export function prototypeSlug(title: string): string {
	const slug = title
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40)
		.replace(/-+$/, "");
	return slug || "prototype";
}

/** The folder of one round: `prototypes/<slug>/round-2`. */
export const roundDir = (dir: string, round: number): string => `${dir}/round-${round}`;

// ── Comments ─────────────────────────────────────────────────────────────

/**
 * Where a comment is in its life. `open`: written, not sent to the agent yet. `sent`: "Refine" sent it, and the round
 * it asked for is being made. `used`: that round is in; the comment is history ("Used for round N").
 */
export type CommentState = "open" | "sent" | "used";

export const commentState = (comment: Pick<PrototypeComment, "usedInRound" | "sentForRound">): CommentState => (comment.usedInRound !== undefined ? "used" : comment.sentForRound !== undefined ? "sent" : "open");

/** The comments not yet used for a round (open, or sent and waiting for it): what a screen still shows as asked for. */
export const pendingComments = <C extends Pick<PrototypeComment, "usedInRound" | "sentForRound" | "screen">>(comments: readonly C[], screen?: string): C[] => comments.filter((c) => commentState(c) !== "used" && (screen === undefined || c.screen === screen));

/**
 * The comments the next "Refine" sends. While a round is being made (`working`) only the ones written since; else
 * also the ones sent to a round that never came (the agent stopped), so nothing stays stuck as sent.
 */
export const refinable = <C extends Pick<PrototypeComment, "usedInRound" | "sentForRound">>(comments: readonly C[], working = false): C[] => comments.filter((c) => (working ? commentState(c) === "open" : commentState(c) !== "used"));

/** The comments round `round` was made from. */
export const usedFor = <C extends Pick<PrototypeComment, "usedInRound" | "screen">>(comments: readonly C[], round: number, screen?: string): C[] => comments.filter((c) => c.usedInRound === round && (screen === undefined || c.screen === screen));

/** "Refine": every comment `refinable` right now is sent for the round after `round`. Returns the new list and what was sent. */
export function sendForRefine<C extends PrototypeComment>(comments: readonly C[], round: number, working = false): { comments: C[]; sent: C[] } {
	const send = new Set(refinable(comments, working).map((c) => c.id));
	const next = comments.map((c) => (send.has(c.id) ? { ...c, sentForRound: round + 1 } : c));
	return { comments: next, sent: next.filter((c) => send.has(c.id)) };
}

/**
 * A round is in. When it is a new one (higher than the block had), the comments that were sent for it (or for an
 * earlier round that never came) become its history; one written meanwhile has no `sentForRound` and stays open.
 */
export function roundArrived<C extends PrototypeComment>(comments: readonly C[], before: number, round: number): C[] {
	if (round <= before) return [...comments];
	return comments.map((c) => {
		if (c.usedInRound !== undefined || c.sentForRound === undefined || c.sentForRound > round) return c;
		const { sentForRound: _sent, ...rest } = c;
		return { ...rest, usedInRound: round } as C;
	});
}

/** The comments on the whole round rather than one screen. */
export const isRoundComment = (comment: Pick<PrototypeComment, "screen">): boolean => comment.screen === ROUND_COMMENTS;

/**
 * What a round did to a screen, against the round before: `new` when that round did not have it, `changed` when the
 * round's change log names it, `unchanged` otherwise. Round 1 has no round before: its screens are `changed` when the
 * log names them, else nothing is said. A capture is never any of these.
 */
export type ScreenChange = "changed" | "new" | "unchanged";
export function screenChange(input: { round: number; screens: readonly Pick<PrototypeScreen, "id" | "capture">[]; changes: PrototypeChanges; previous?: readonly Pick<PrototypeScreen, "id">[] | null }, screenId: string): ScreenChange | null {
	const screen = input.screens.find((s) => s.id === screenId);
	if (!screen || screen.capture) return null;
	const named = input.changes.changed.some((c) => c.screens?.includes(screenId) || c.areas?.some((a) => a.screen === screenId));
	if (!input.previous) return named ? "changed" : null;
	if (!input.previous.some((s) => s.id === screenId)) return "new";
	return named ? "changed" : "unchanged";
}

/** The start of the newest pending comment on a screen, for the gallery. */
export function newestComment<C extends Pick<PrototypeComment, "usedInRound" | "sentForRound" | "screen" | "at" | "text">>(comments: readonly C[], screen: string): C | null {
	return pendingComments(comments, screen).reduce<C | null>((newest, c) => (!newest || c.at >= newest.at ? c : newest), null);
}

// ── Selected screens as chat context ─────────────────────────────────────

/** A screen of a prototype as a context id: `<block id>#<screen id>`. A block id never holds a `#`. */
export const screenContextId = (blockId: string, screenId: string): string => `${blockId}#${screenId}`;

/**
 * The context ids of a chat message, with the screens picked apart: the plain block ids (a prototype whose screens
 * were picked is among them once), and per prototype the screens that were picked (absent: the whole prototype).
 */
export function splitContextIds(ids: readonly string[]): { ids: string[]; screens: Map<string, Set<string>> } {
	const plain: string[] = [];
	const screens = new Map<string, Set<string>>();
	const whole = new Set<string>();
	for (const id of ids) {
		const at = id.indexOf("#");
		const block = at < 0 ? id : id.slice(0, at);
		if (at < 0) whole.add(block);
		else if (id.length > at + 1) screens.set(block, (screens.get(block) ?? new Set()).add(id.slice(at + 1)));
		if (!plain.includes(block)) plain.push(block);
	}
	// Picked as a whole and by screen: the whole prototype.
	for (const id of whole) screens.delete(id);
	return { ids: plain, screens };
}

// ── Texts ────────────────────────────────────────────────────────────────

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const oneLine = (text: string): string => text.trim().replace(/\s*\n\s*/g, " ");

/** What the composer's prototype mode chose for a run: what kind of thing, how many directions, how finished, and which extra states. */
export interface PrototypePrefs {
	kind?: "web" | "mobile" | "tablet" | "dashboard" | "desktop" | "landing" | "email" | "slides";
	directions?: 1 | 2 | 3;
	look?: "wireframe" | "product" | "polished";
	also?: readonly ("empty" | "errors" | "loading" | "dialogs")[];
}

const PREF_KIND: Record<NonNullable<PrototypePrefs["kind"]>, string> = { web: "Web app", mobile: "Mobile app", tablet: "Tablet app", dashboard: "Dashboard", desktop: "Desktop app", landing: "Landing page", email: "Email", slides: "Slides" };
const PREF_DIRECTIONS = ["one", "two", "three"] as const;
const PREF_LOOK: Record<NonNullable<PrototypePrefs["look"]>, string> = { wireframe: "wireframe", product: "product styles", polished: "polished" };
const PREF_ALSO: Record<NonNullable<PrototypePrefs["also"]>[number], string> = { empty: "empty states", errors: "errors", loading: "loading states", dialogs: "dialogs" };

/**
 * The line a prototype run's preferences add to its message ("For this run: Kind: Web app. Directions: two. …"), or ""
 * when nothing was chosen. Shared by `prototypeRequestMessage` and the API, which adds it to a chat message sent with them.
 */
export function prototypePrefsText(prefs: PrototypePrefs | null | undefined): string {
	if (!prefs) return "";
	const lines: string[] = [];
	if (prefs.kind) lines.push(`Kind: ${PREF_KIND[prefs.kind]}.`);
	if (prefs.directions) lines.push(`Directions: ${PREF_DIRECTIONS[prefs.directions - 1]}.`);
	if (prefs.look) lines.push(`Look: ${PREF_LOOK[prefs.look]}.`);
	const also = [...new Set(prefs.also ?? [])].map((a) => PREF_ALSO[a]).filter(Boolean);
	if (also.length) lines.push(`Also show: ${also.join(", ")}.`);
	return lines.length ? `For this run: ${lines.join(" ")}` : "";
}

/** The line a prototype request carries when it has nothing to go on: the agent asks first instead of building. */
export const PROTOTYPE_NO_CONTEXT = "No context was given: no linked blocks, no page to start from and no attachments.";

/**
 * What a new prototype's agent is asked, as the first message of the block's chat. `prefs`: the composer's choices for
 * this run. `attachments`: how many files go with the message. A request with no blocks, no page and no attachments
 * says so, and the agent asks what it needs before the first round.
 */
export function prototypeRequestMessage(input: { what: string; from?: string; phone?: boolean; blocks?: readonly string[]; attachments?: number }, prefs?: PrototypePrefs | null): string {
	const lines = [`Make a prototype: ${input.what.trim()}`];
	if (input.from?.trim()) lines.push("", `Start from this page: ${input.from.trim()}`);
	if (input.blocks?.length) lines.push("", `It is made from ${count(input.blocks.length, "block", "blocks")} on the board, listed as context: ${input.blocks.map((title) => `“${title}”`).join(", ")}.`);
	if (!input.from?.trim() && !input.blocks?.length && !input.attachments) lines.push("", PROTOTYPE_NO_CONTEXT);
	if (input.phone) lines.push("", "Also render every screen at phone size (390x844).");
	const chosen = prototypePrefsText(prefs);
	if (chosen) lines.push("", chosen);
	return lines.join("\n");
}

interface TextScreen {
	id: string;
	name: string;
	page: string;
	image: string;
}
interface TextComment {
	screen: string;
	text: string;
	author?: string;
	attachments?: readonly CommentAttachment[];
}

/** Comments grouped by the screens they are on, in the gallery's order; a comment on a screen that is gone comes last. */
function byScreen<S extends TextScreen, C extends TextComment>(screens: readonly S[], comments: readonly C[]): { screen: S | null; comments: C[] }[] {
	const out: { screen: S | null; comments: C[] }[] = screens.map((screen) => ({ screen, comments: comments.filter((c) => c.screen === screen.id) })).filter((entry) => entry.comments.length > 0);
	const known = new Set(screens.map((s) => s.id));
	const lost = comments.filter((c) => !known.has(c.screen) && !isRoundComment(c));
	if (lost.length) out.push({ screen: null, comments: lost });
	return out;
}

const said = (comment: TextComment): string => `${oneLine(comment.text)}${comment.author ? ` (${comment.author})` : ""}${attachedTo(comment)}`;

/** What is attached to a comment, for the agent: ` — attached: file uploads/a.png, doc “Launch” (doc_…)`. Empty without. */
function attachedTo(comment: TextComment): string {
	const list = comment.attachments ?? [];
	return list.length ? ` — attached: ${list.map(attachmentText).join(", ")}` : "";
}

function attachmentText(a: CommentAttachment): string {
	if (a.kind === "file") return `file ${a.path}`;
	const name = a.name ? `“${oneLine(a.name)}” ` : "";
	if (a.kind === "doc") return `doc ${name}(${a.id})`;
	const on = a.sheetId ? ` on ${a.sheetId}` : "";
	return `block ${name}(${a.id}${on})`;
}

interface RefineComment extends TextComment {
	id?: string;
	/** A reply to another comment of the same screen: listed under it. */
	replyTo?: string;
	/** A pin on the screen's picture, 0–1 across and down. */
	x?: number;
	y?: number;
	/** A dragged area: `x`, `y` is its corner and these its size. */
	w?: number;
	h?: number;
	/** The words of the screen it is about. */
	quote?: string;
	agent?: boolean;
}

const pct = (n: number): number => Math.round(n * 100);
function pinAt(comment: RefineComment): string {
	const place = comment.x === undefined || comment.y === undefined ? "" : comment.w && comment.h ? ` [area from ${pct(comment.x)}% across, ${pct(comment.y)}% down, ${pct(comment.w)}% wide, ${pct(comment.h)}% tall]` : ` [pin at ${pct(comment.x)}% across, ${pct(comment.y)}% down]`;
	return `${place}${comment.quote ? ` [about the words “${comment.quote.replace(/\s+/g, " ").trim()}”]` : ""}`;
}

/** What people wrote for a refine, as lines: the overall comment, the comments on the whole round, then those per screen. */
function refineCommentLines(comments: readonly RefineComment[], kept: readonly TextScreen[], overall: string): string[] {
	const lines: string[] = [];
	if (overall) lines.push("Overall comment:", ...overall.split("\n").map((line) => `> ${line}`), "");
	const whole = comments.filter((c) => isRoundComment(c) && !c.replyTo);
	if (whole.length) lines.push("On the whole round (every screen they concern, not one in particular):", ...whole.map((c) => `- ${said(c)}`), "");
	// Replies go under what they answer; one whose comment is not in this message stands on its own.
	const ids = new Set(comments.flatMap((c) => (c.id ? [c.id] : [])));
	const tops = comments.filter((c) => !c.replyTo || !ids.has(c.replyTo));
	for (const { screen, comments: list } of byScreen(kept, tops)) {
		lines.push(screen ? `Screen “${screen.name}” (id ${screen.id}${screen.page ? `, page ${screen.page}` : ""}):` : "On a screen that is no longer in this round:");
		for (const comment of list) {
			lines.push(`- ${said(comment)}${pinAt(comment)}`);
			for (const reply of comments.filter((c) => c.replyTo && c.replyTo === comment.id)) lines.push(`  - ${reply.agent ? "Agent's reply" : "Reply"}: ${said(reply)}`);
		}
		lines.push("");
	}
	return lines;
}

/** The comments of a refine as a file of their own, for when they do not fit its message (`commentsFile`). */
export function prototypeRefineComments(input: { title: string; round: number; screens: readonly (TextScreen & { kept?: boolean })[]; comments: readonly RefineComment[]; overall?: string }): string {
	const dropped = new Set(input.screens.filter((screen) => screen.kept === false).map((screen) => screen.id));
	const kept = input.screens.filter((screen) => screen.kept !== false);
	const lines = refineCommentLines(input.comments.filter((c) => !dropped.has(c.screen)), kept, input.overall?.trim() ?? "");
	return [`Comments on round ${input.round} of the prototype “${input.title}”, for round ${input.round + 1}.`, "", ...lines].join("\n").trimEnd() + "\n";
}

/** The longest text a chat message takes (`SendChatBody.text`). */
export const PROTOTYPE_MESSAGE_MAX = 20_000;

/**
 * "Refine": the one message that asks for the next round, every sent comment under the screen and page it is about
 * (a reply under what it answers, a pin with where it is on the picture), the overall comment and the sketches
 * attached to it. Screens marked not kept are left out of the round, and the message says so. On a large prototype
 * the change log and the lists of screens give way to the manifest and to ids, to stay within `PROTOTYPE_MESSAGE_MAX`;
 * when the comments alone are too long, the caller writes them to a file and names it (`commentsFile`).
 */
export function prototypeRefineMessage(input: {
	title: string;
	dir: string;
	round: number;
	screens: readonly (TextScreen & { kept?: boolean })[];
	comments: readonly RefineComment[];
	/** The composer's text in Refine mode: about the whole prototype, not one screen. */
	overall?: string;
	/** Sketches or files attached to it (workspace paths). */
	attachments?: readonly string[];
	/** The change log of round `round`, to extend in the next one. */
	changes?: PrototypeChanges;
	/** Where `prototypeRefineComments` was written, when the comments do not fit the message: it names the file instead. */
	commentsFile?: string;
}): string {
	const next = input.round + 1;
	const kept = input.screens.filter((screen) => screen.kept !== false);
	const dropped = input.screens.filter((screen) => screen.kept === false);
	const droppedIds = new Set(dropped.map((screen) => screen.id));
	const comments = input.comments.filter((c) => !droppedIds.has(c.screen));
	const overall = input.overall?.trim() ?? "";
	const attachments = input.attachments ?? [];
	const from = [comments.length || !overall ? count(comments.length, "comment", "comments") : "", overall ? "an overall comment" : ""].filter(Boolean).join(" and ");
	const lines = [`Refine the prototype “${input.title}”: make round ${next} in ${roundDir(input.dir, next)}/ from ${from} on round ${input.round}.`, ""];
	if (input.commentsFile) lines.push(`The comments are too many for this message, so they are in ${input.commentsFile}: read all of that file before you start.`, "");
	else lines.push(...refineCommentLines(comments, kept, overall));
	if (attachments.length) lines.push(`Attached ${attachments.length === 1 ? "sketch" : "sketches"}, to look at before you start: ${attachments.join(", ")}.`, "");
	const whole = comments.filter((c) => isRoundComment(c) && !c.replyTo);
	const untouched = kept.filter((screen) => !comments.some((c) => c.screen === screen.id));
	const message = (shorter: { log: boolean; lists: boolean }): string => {
		const out = [...lines];
		const copied = shorter.lists ? `the ${count(untouched.length, "screen", "screens")} of this round without a comment and not listed as left out below` : untouched.map((screen) => screen.name).join(", ");
		if (untouched.length) out.push(`Without a comment, to copy unchanged: ${copied}. ${SHARED_CHANGE_RULE}${whole.length ? " The comments on the whole round count for these screens too." : ""}`);
		if (dropped.length) out.push(`Not kept, so left out of round ${next} (do not copy, rework or render ${dropped.length === 1 ? "it" : "them"}): ${dropped.map((screen) => (shorter.lists ? screen.id : screen.name)).join(", ")}.`);
		const logged = !!input.changes && input.changes.changed.length + input.changes.untouched.length > 0;
		if (shorter.log && logged) out.push("", `Change log of this round: too long for this message, so read round ${input.round}'s \`changes\` in ${input.dir}/prototype.json before you start.`, CHANGE_LOG_RULE);
		else out.push("", ...changeLogLines(input.changes, input.screens));
		out.push(`Start round ${next}'s \`changes\` from this log: keep every \`untouched\` entry and the \`changed\` entries of screens you copy, and add what these comments change (with why).`);
		return out.join("\n").trimEnd();
	};
	// The log and the screen lists grow with the prototype and are on disk anyway; what people wrote is always sent whole.
	const steps = [{ log: false, lists: false }, { log: true, lists: false }, { log: true, lists: true }];
	let text = "";
	for (const step of steps) {
		text = message(step);
		if (text.length <= PROTOTYPE_MESSAGE_MAX) break;
	}
	return text;
}

/** A comment on one screen about what other screens show too (the brand name, the navigation, a shared header) changes them as well. */
export const SHARED_CHANGE_RULE = "Except: when a comment changes something these screens show too (the brand name, the navigation, a shared header or component, a term used across pages), make the same change on them, render them again and add them to that change's `screens` in the log, so every screen stays accurate.";

/** The rule every implementer is told, with or without a log. */
export const CHANGE_LOG_RULE = "Anything not in the change log must stay as it is in the app; pages drawn simplified or without a feature in the prototype do not mean the feature is removed.";
export const NO_LOG_RULE = "This prototype has no change log. The real app is the reference for everything the screens do not clearly change: anything not in the change log must stay as it is in the app, and pages drawn simplified or without a feature in the prototype do not mean the feature is removed.";

/** The change log as text lines (a heading, the entries, and the rule). Without entries, the no-log rule alone. */
export function changeLogLines(changes: PrototypeChanges | undefined, screens: readonly { id: string; name: string }[] = []): string[] {
	if (!changes || (!changes.changed.length && !changes.untouched.length)) return [NO_LOG_RULE];
	const name = (id: string) => screens.find((s) => s.id === id)?.name ?? id;
	const lines = ["Change log of this round:"];
	if (changes.changed.length) {
		lines.push("Deliberately changed:");
		for (const c of changes.changed) lines.push(`- ${oneLine(c.what)} — why: ${oneLine(c.why)}${c.screens?.length ? ` (screens: ${c.screens.map(name).join(", ")})` : ""}`);
	}
	if (changes.untouched.length) {
		lines.push("Deliberately left untouched (redrawn simplified or left out of the mock-up only as a shortcut; keep as in the app):");
		for (const u of changes.untouched) lines.push(`- ${oneLine(u.what)}${u.note ? ` — ${oneLine(u.note)}` : ""}`);
	}
	lines.push(CHANGE_LOG_RULE);
	return lines;
}

/**
 * What a project made from a prototype is told with its first instructions: where the pages are in its directory, and
 * the open comments per screen as changes still to make. Empty when the prototype has no round yet.
 */
export function prototypeBrief(input: { title: string; dir: string; round: number; screens: readonly TextScreen[]; comments: readonly TextComment[]; changes?: PrototypeChanges }): string {
	if (!input.dir || input.round < 1) return "";
	const lines = [`The prototype “${input.title || "Untitled prototype"}” (round ${input.round}) is in this project's directory at ${roundDir(input.dir, input.round)}/: static pages built with the product's own styles, with their pictures in shots/. Build what they show.`];
	const groups = byScreen(input.screens, input.comments);
	const whole = input.comments.filter(isRoundComment);
	if (groups.length || whole.length) {
		lines.push("", "Changes still to make, from the open comments on its screens:");
		for (const comment of whole) lines.push(`- The whole round: ${said(comment)}`);
		for (const { screen, comments } of groups) for (const comment of comments) lines.push(`- ${screen ? `${screen.name}${screen.page ? ` (${screen.page})` : ""}` : "A removed screen"}: ${said(comment)}`);
	}
	lines.push("", ...changeLogLines(input.changes, input.screens));
	return lines.join("\n");
}
