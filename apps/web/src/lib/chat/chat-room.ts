/**
 * Whose room a chat is in. Every chat belongs to one place: the workspace, a project, a doc, a prototype (or a stat),
 * a canvas, a goal or an investigation's tab. The chat panel draws the room as a band (its kind, its name, where it
 * is), offers "Workspace | this place" while a place is open, and words its composer from it. One small function, so
 * the sidebar, the doc column and the pages with a chat of their own never disagree about which room is shown.
 */
import type { IconName } from "@yard/shared/ui";
import { chatPlaceLabel, type ChatPlaceInput } from "#lib/workspace/chat-place.ts";

export type ChatRoomKind = "workspace" | "project" | "doc" | "prototype" | "canvas" | "goal";

export interface ChatRoom {
	kind: ChatRoomKind;
	/** The tag's word: the kind's name, or "Stat" and "Investigation" for the rooms drawn with another kind's colours. */
	tag: string;
	/** The place's id: a container, a canvas sheet, a doc, a block or a goal. Null for the workspace. */
	id: string | null;
	/** The place's name: "Fix invite emails", "Pricing notes", the workspace's name. */
	name: string;
	/** Where the place is, from the workspace down to it; empty for the workspace, whose band says whose chat it is. */
	path: { label: string; href?: string }[];
	/** Under the band of the workspace's room: whose chat it is. */
	subtitle?: string;
	/** What the chat reads, as the line under the composer says it: "Reads **this project**" and `after` (": 2 repositories."). */
	reads: { what: string; after: string };
	/** The place's side of the room switch: "This project", "Dev canvas". Null where there is no switch. */
	switchLabel: string | null;
	/** The words in the empty composer: "Message the Fix invite emails project…". */
	placeholder: string;
	/** Opened from a block's chat button: the band has a back arrow to the room it was opened from. */
	back: boolean;
	/** The agent's first line in an empty chat: who it is and what it can reach in this place. */
	intro: string;
}

/** Which side of the room switch is shown: the workspace's chats, or the open place's. */
export type ChatSide = "workspace" | "place";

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
	/** The open canvas (`chatCanvasId`) with its name. */
	canvas?: { id: string; name: string } | null;
	/** The doc a doc column is on. */
	doc?: { id: string; title: string; path?: string[] } | null;
	/** A block's, goal's or investigation's chat shown in place of the room (`blockLog`). */
	log?: ChatRoomLog | null;
	/** The side of the switch chosen for the open place. */
	side?: ChatSide;
	/** The words of the workspace room's "reads" line, as the account's defaults say them. */
	place?: Omit<ChatPlaceInput, "project">;
}

const tail = (name: string) => name.trim() || "Untitled";
const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** The workspace's own room. */
function workspaceRoom(input: ChatRoomInput, switchLabel: string | null): ChatRoom {
	const label = input.place ? chatPlaceLabel({ ...input.place, project: false }) : "the whole workspace";
	return {
		kind: "workspace",
		tag: "Workspace",
		id: null,
		name: input.workspace.name,
		path: [],
		subtitle: input.workspace.org ? `The workspace's own chat · everyone in ${input.workspace.org}` : "The workspace's own chat",
		reads: label === "the whole workspace" ? { what: "the whole workspace", after: ". Not a project's or a block's chat." } : { what: label, after: "." },
		switchLabel,
		placeholder: "Message the workspace…",
		back: false,
		intro: "Workspace agent. I can edit workspace files, arrange the canvas, or research the repos. Each project has its own agent and chat.",
	};
}

/** The room the chat panel shows, from what the session knows. */
export function roomOf(input: ChatRoomInput): ChatRoom {
	const ws = input.workspace.name;
	const log = input.log;
	if (log) {
		const name = tail(log.title);
		if (log.kind === "goal") return { kind: "goal", tag: "Goal", id: log.blockId, name, path: [{ label: ws }, { label: "Goals" }, { label: name }], reads: { what: "this goal", after: ": its decisions, goal.md and its stages." }, switchLabel: null, placeholder: `Message the ${name} goal…`, back: false, intro: "This goal's agent. It asks one question at a time, writes every answer into goal.md and follows the stages. What you write here changes the plan." };
		if (log.kind === "investigation") return { kind: "canvas", tag: "Investigation", id: log.blockId, name, path: [{ label: ws }, { label: "Investigations" }, { label: name }], reads: { what: "this investigation", after: ": the repositories it reads, and what you select." }, switchLabel: null, placeholder: "Ask a follow-up…", back: false, intro: "This investigation's agent. It reads the repositories, changes no code and posts what it finds to this tab. Ask a follow-up here." };
		const stat = log.kind === "stat";
		const where = input.canvas ? input.canvas.name : stat ? "Insights" : "Canvas";
		return {
			kind: stat ? "canvas" : "prototype",
			tag: stat ? "Stat" : "Prototype",
			id: log.blockId,
			name,
			path: [{ label: ws }, { label: where }, { label: name }],
			reads: { what: stat ? "this stat" : "this prototype", after: ". Not the canvas around it." },
			switchLabel: null,
			placeholder: `Message the ${name} ${stat ? "stat" : "prototype"}…`,
			back: true,
			intro: `The agent of "${name}". It works on this block only. What it does shows here.`,
		};
	}
	const side = input.side ?? "place";
	if (input.project) {
		const name = tail(input.project.title);
		if (side === "workspace") return workspaceRoom(input, "This project");
		const held = [input.project.repos ? count(input.project.repos, "repository", "repositories") : "", input.project.blocks ? count(input.project.blocks, "block", "blocks") : ""].filter(Boolean).join(", ");
		return { kind: "project", tag: "Project", id: input.project.id, name, path: [{ label: ws }, { label: "Work" }, { label: name }], reads: { what: "this project", after: held ? `: ${held}.` : "." }, switchLabel: "This project", placeholder: `Message the ${name} project…`, back: false, intro: `Project agent for "${name}". I work only inside this project's worktrees.` };
	}
	if (input.doc) {
		const name = tail(input.doc.title);
		if (side === "workspace") return workspaceRoom(input, "This doc");
		return { kind: "doc", tag: "Doc", id: input.doc.id, name, path: [{ label: ws }, ...(input.doc.path ?? ["Docs"]).map((label) => ({ label })), { label: name }], reads: { what: "this doc", after: "." }, switchLabel: "This doc", placeholder: `Message the ${name} doc…`, back: false, intro: `Doc agent for "${name}". I read and edit this doc, and what you attach to the message.` };
	}
	if (input.canvas) {
		const name = tail(input.canvas.name);
		const label = /\bcanvas$/i.test(name) ? name : `${name} canvas`;
		if (side === "workspace") return workspaceRoom(input, label);
		return { kind: "canvas", tag: "Canvas", id: input.canvas.id, name, path: [{ label: ws }, { label: "Canvases" }, { label: name }], reads: { what: "this canvas", after: " and its blocks." }, switchLabel: label, placeholder: `Message the ${label}…`, back: false, intro: `Canvas agent for "${name}". I read and arrange this canvas's blocks. Each project and block has its own agent and chat.` };
	}
	return workspaceRoom(input, null);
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
		case "workspace":
			return true;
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
export const DROPPED_ICONS: Record<string, IconName> = { doc: "file-text", canvas: "board", project: "layers", goal: "target", repo: "repo", chat: "chat", research: "search", file: "file" };
