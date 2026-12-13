/**
 * Whose room a chat is in. Every chat belongs to one place: a project, a doc, a prototype (or a stat),
 * an action or an investigation's tab. The chat panel draws the room as a band (its kind, its name, where it
 * is) and words its composer from it. One small function, so
 * the sidebar, the doc column and the pages with a chat of their own never disagree about which room is shown.
 */
import type { IconName } from "@yard/shared/ui";
import { plural } from "@yard/shared";

export type ChatRoomKind = "project" | "doc" | "prototype" | "canvas";

export interface ChatRoom {
	kind: ChatRoomKind;
	/** The tag's word: the kind's name, or "Stat" and "Investigation" for the rooms drawn with another kind's colours. */
	tag: string;
	/** The place's id: a container, a canvas sheet, a doc or a block. Null on a page with no chat of its own yet. */
	id: string | null;
	/** The place's name: "Fix invite emails", "Pricing notes", the workspace's name. */
	name: string;
	/** Where the place is, from the workspace down to it. */
	path: { label: string; href?: string }[];
	/** Said instead of a path. */
	subtitle?: string;
	/** What the chat reads, as the line under the composer says it: "Reads **this project**" and `after` (": 2 repositories."). */
	reads: { what: string; after: string };
	/** A page's room that says what it reads itself (the Studio): the account's defaults do not replace the line. */
	ownReads?: boolean;
	/** The words in the empty composer: "Message the Fix invite emails project…". */
	placeholder: string;
	/** Opened from a block's chat button: the band has a back arrow to the room it was opened from. */
	back: boolean;
	/** The agent's first line in an empty chat: who it is and what it can reach in this place. */
	intro: string;
}

/** A block's chat (an opened log), as the session holds it in `blockLog`. */
export interface ChatRoomLog {
	blockId: string;
	kind: string;
	title: string;
}

export interface ChatRoomInput {
	workspace: { name: string; org?: string | null };
	/** The open project (`chatScope`) and what it holds. */
	project?: { id: string; title: string; repos?: number; blocks?: number } | null;
	/** The doc a doc column is on. */
	doc?: { id: string; title: string; path?: string[] } | null;
	/** A block's or investigation's chat shown in place of the room (`blockLog`). */
	log?: ChatRoomLog | null;
	/** A page whose questions start projects of its own agent (Studio): how its room reads instead of "New project". */
	page?: ChatPageRoom | null;
}

/** How a page with no chat of its own names it (`ChatPin.room`): Studio's "Studio agent · works in studio/". */
export interface ChatPageRoom {
	tag: string;
	name: string;
	subtitle?: string;
	reads?: ChatRoom["reads"];
	/** The line in the empty chat: who answers and what asking does. */
	intro: string;
}

const tail = (name: string) => name.trim() || "Untitled";

/** The workspace chat's first line: who answers there and what it does with what is written. */
export const WORKSPACE_CHAT_INTRO = "The workspace agent. Just write: it answers, and makes tickets, projects, mods or research when the work needs one.";

/** The room the chat panel shows, from what the session knows. */
export function roomOf(input: ChatRoomInput): ChatRoom {
	const ws = input.workspace.name;
	const log = input.log;
	if (log) {
		const name = tail(log.title);

		if (log.kind === "chat") return { kind: "canvas", tag: "Workspace chat", id: log.blockId, name, path: [{ label: ws }, { label: "Chat" }, { label: name }], reads: { what: "the workspace", after: ": its docs, tickets, projects and mods, and what you add." }, placeholder: "Write anything. Plan work, ask a question, add tickets…", back: false, intro: WORKSPACE_CHAT_INTRO };
		if (log.kind === "action") return { kind: "canvas", tag: "Action", id: log.blockId, name, path: [{ label: ws }, { label: "Actions" }, { label: name }], reads: { what: "this action", after: ": its files in actions/, its runs and the toolbox." }, placeholder: "Ask the agent to change this action…", back: false, intro: "This action's agent. It changes the action's files, tries them, and posts the change for you to apply. Nothing changes until you apply it." };
		if (log.kind === "investigation") return { kind: "canvas", tag: "Research project", id: log.blockId, name, path: [{ label: ws }, { label: "Projects" }, { label: name }], reads: { what: "this project", after: ": the repositories it reads, and what you select." }, placeholder: "Ask a follow-up…", back: false, intro: "This project's agent. It reads the repositories, changes no code and posts what it finds to this tab. Ask a follow-up here." };
		const stat = log.kind === "stat";
		const where = stat ? "Insights" : "Canvas";
		return {
			kind: stat ? "canvas" : "prototype",
			tag: stat ? "Stat" : "Prototype",
			id: log.blockId,
			name,
			path: [{ label: ws }, { label: where }, { label: name }],
			reads: { what: stat ? "this stat" : "this prototype", after: ". Not the canvas around it." },
			placeholder: `Message the ${name} ${stat ? "stat" : "prototype"}…`,
			back: true,
			intro: `The agent of "${name}". It works on this block only. What it does shows here.`,
		};
	}
	if (input.project) {
		const name = tail(input.project.title);
		const held = [input.project.repos ? plural(input.project.repos, "repository", "repositories") : "", input.project.blocks ? plural(input.project.blocks, "block", "blocks") : ""].filter(Boolean).join(", ");
		return { kind: "project", tag: "Project", id: input.project.id, name, path: [{ label: ws }, { label: "Projects" }, { label: name }], reads: { what: "this project", after: held ? `: ${held}.` : "." }, placeholder: `Message the ${name} project…`, back: false, intro: `Project agent for "${name}". I work only inside this project's worktrees.` };
	}
	if (input.doc) {
		const name = tail(input.doc.title);
		return { kind: "doc", tag: "Doc", id: input.doc.id, name, path: [{ label: ws }, ...(input.doc.path ?? ["Docs"]).map((label) => ({ label })), { label: name }], reads: { what: "this doc", after: "." }, placeholder: `Message the ${name} doc…`, back: false, intro: `Doc agent for "${name}". I read and edit this doc, and what you attach to the message.` };
	}
	// A page with no chat of its own (Insights): what is asked becomes a project.
	const page = input.page;
	if (page) return { kind: "project", tag: page.tag, id: null, name: page.name, path: [], ...(page.subtitle ? { subtitle: page.subtitle } : {}), ...(page.reads ? { reads: page.reads, ownReads: true } : { reads: { what: "what you add", after: ". Your question starts a project." } }), placeholder: "Ask, and it starts a project…", back: false, intro: page.intro };
	return { kind: "project", tag: "New project", id: null, name: ws, path: [], reads: { what: "what you add", after: ". Your question starts a project." }, placeholder: "Ask, and it starts a project…", back: false, intro: "" };
}

/** The section a ref is found under elsewhere in the workspace: the chip's "from Docs". */
export function sectionOf(kind: string): string {
	switch (kind) {
		case "doc":
			return "Docs";
		case "prototype":
			return "Prototypes";
		case "project":
		case "container":
			return "Projects";
		case "canvas":
			return "Canvases";
		case "goal":
			return "Goals";
		case "repo":
		case "repository":
			return "Repositories";
		case "monitor":
			return "Monitors";
		default:
			return "Canvas";
	}
}

/** Whether a ref belongs to the room: a block of its canvas, a block or repository linked into its project, the doc itself. */
export function inRoom(room: Pick<ChatRoom, "kind" | "id">, ref: { kind: string; id: string; sheetId?: string | null; repoId?: string }, has: { blocks?: ReadonlySet<string>; repos?: ReadonlySet<string> } = {}): boolean {
	switch (room.kind) {
		case "project":
			if (ref.kind === "repo") return !!has.repos?.has(ref.repoId ?? ref.id);
			return ref.kind === "project" ? ref.id === room.id : !!has.blocks?.has(ref.id);
		case "canvas":
			return ref.kind === "canvas" ? ref.id === room.id : (ref.kind === "block" || ref.kind === "prototype") && (ref.sheetId ?? null) === room.id;
		case "doc":
			return ref.kind === "doc" && ref.id === room.id;
		default:
			return ref.id === room.id;
	}
}

/** The icon of a chip for something dropped on the composer, by its kind. */
export const DROPPED_ICONS: Record<string, IconName> = { doc: "file-text", canvas: "board", project: "layers", goal: "target", repo: "repo", chat: "chat", research: "search", file: "file", action: "zap" };
