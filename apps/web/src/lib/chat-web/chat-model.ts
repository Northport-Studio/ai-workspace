/**
 * Chat web (plan W36, spec 2.9): what the page draws, worked out from the org's conversations and one conversation's
 * messages. Pure: the system (`chat.svelte.ts`) feeds it, the tests run it without a browser.
 */
import { AGENT_HANDLES, agentHandlesIn } from "@yard/shared";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";

/** A project as the sidebar colours its channels. */
export interface ChatProject {
	id: string;
	key: string | null;
	name: string;
	/** Pane's project hue 1..8. */
	hue: number | null;
}

/** An agent account the viewer may talk to ("Claude · Henrik's Max"). */
export interface ChatAgent {
	accountId: string;
	provider: string;
	label: string;
	/** The account's own name ("Henrik's Max"), for the model picker. */
	account?: string;
}

export type SectionId = "org" | "project" | "dm" | "agents";

/** One row of the sidebar. */
export interface ChatRow {
	/** The conversation it opens; null for an agent with no DM yet (opening makes one). */
	id: string | null;
	/** What it opens in the address: the conversation id, or `agent-<account>`. */
	key: string;
	label: string;
	kind: "channel" | "dm" | "agent" | "project";
	unread: number;
	muted: boolean;
	/** Project channels: the project's colour dot. */
	hue: number | null;
	/** Shared with a client ("with client" tag). */
	client: boolean;
	/** DMs: the other people, for avatars and presence dots. */
	people: { id: string; name: string }[];
	/** Agent DMs: the agent is working on it now. */
	working?: boolean;
}

/** One of my agent DMs (a workspace chat of mine, W37), as the sidebar lists it under Agents. */
export interface ChatAgentDm {
	id: string;
	title: string;
	working: boolean;
}

/** The address key of an agent DM: `/[org]/chat/agent/<chat>`. */
export const agentDmKey = (chatId: string): string => `agent/${chatId}`;

export interface ChatSection {
	id: SectionId;
	title: string;
	rows: ChatRow[];
}

const SECTION_TITLES: Record<SectionId, string> = { org: "Org channels", project: "Project channels", dm: "Direct messages", agents: "Agents" };

/** `project:<id>` links a channel to its project (the project channel, default D1). */
const projectLink = (c: ConversationDto & { linkedRefs?: string[] }): string | null => c.linkedRefs?.find((r) => r.startsWith("project:"))?.slice("project:".length) ?? null;

/** Is the conversation a project's channel (its project, or shared with the project or its client)? */
export function isProjectChannel(c: ConversationDto & { linkedRefs?: string[] }): boolean {
	return c.kind === "project" || c.visibility === "project" || c.visibility === "client_shared" || projectLink(c) !== null;
}

/** A DM that is me and agents only: the agent's DM, listed under Agents. */
export function isAgentDm(c: ConversationDto, me: string): boolean {
	return c.kind === "dm" && (c.agents?.length ?? 0) > 0 && c.members.every((m) => m.id === me);
}

/** The agent DM of one account, if the viewer has one. */
export function agentDmOf(conversations: readonly ConversationDto[], me: string, accountId: string): ConversationDto | null {
	return conversations.find((c) => isAgentDm(c, me) && c.agents?.some((a) => a.agentAccountId === accountId)) ?? null;
}

const byLabel = (a: ChatRow, b: ChatRow) => a.label.localeCompare(b.label);

/**
 * The sidebar's sections: org channels, project channels (by project colour, "with client" when shared with a client),
 * direct messages (newest first) and one row per agent account. `peopleOn` false (the messages mod is off): Agents only.
 */
export function chatSections(input: { conversations: readonly ConversationDto[]; projects: readonly ChatProject[]; agents: readonly ChatAgent[]; me: string; peopleOn: boolean; agentDms?: readonly ChatAgentDm[] }): ChatSection[] {
	const { conversations, projects, agents, me, peopleOn, agentDms = [] } = input;
	const hueOf = (id: string | null) => projects.find((p) => p.id === id)?.hue ?? null;
	const org: ChatRow[] = [];
	const project: ChatRow[] = [];
	const dm: ChatRow[] = [];
	for (const c of conversations) {
		if (c.kind === "item" || c.kind === "inbox") continue;
		const base = { id: c.id, key: c.id, unread: c.muted ? 0 : c.unread, muted: c.muted, client: c.visibility === "client_shared" };
		if (c.kind === "dm") {
			if (isAgentDm(c, me)) continue;
			dm.push({ ...base, label: c.name, kind: "dm", hue: null, people: c.members.filter((m) => m.id !== me).map((m) => ({ id: m.id, name: m.name })) });
		} else if (isProjectChannel(c)) {
			project.push({ ...base, label: c.name, kind: c.kind === "project" ? "project" : "channel", hue: hueOf(projectLink(c) ?? c.workspaceId), people: [] });
		} else {
			org.push({ ...base, label: c.name, kind: "channel", hue: null, people: [] });
		}
	}
	const agentRows: ChatRow[] = agents.map((a) => {
		const conv = agentDmOf(conversations, me, a.accountId);
		return { id: conv?.id ?? null, key: conv?.id ?? `agent-${a.accountId}`, label: a.label, kind: "agent", unread: conv && !conv.muted ? conv.unread : 0, muted: conv?.muted ?? false, hue: null, client: false, people: [] };
	});
	// My agent DMs (the workspace chats of before), newest first, under the agents.
	for (const d of agentDms) agentRows.push({ id: null, key: agentDmKey(d.id), label: d.title, kind: "agent", unread: 0, muted: false, hue: null, client: false, people: [], working: d.working });
	const sections: ChatSection[] = peopleOn
		? [
				{ id: "org", title: SECTION_TITLES.org, rows: org.sort(byLabel) },
				{ id: "project", title: SECTION_TITLES.project, rows: project.sort(byLabel) },
				{ id: "dm", title: SECTION_TITLES.dm, rows: dm },
				{ id: "agents", title: SECTION_TITLES.agents, rows: agentRows },
			]
		: [{ id: "agents", title: SECTION_TITLES.agents, rows: agentRows }];
	return sections;
}

/** The rows in the order the sidebar shows them (⌥↑/⌥↓ walk these). */
export const flatRows = (sections: readonly ChatSection[]): ChatRow[] => sections.flatMap((s) => s.rows);

/** The row ⌥↑ (-1) or ⌥↓ (+1) moves to from `current`; wraps; the first row when nothing is open. */
export function stepRow(rows: readonly ChatRow[], current: string | null, by: 1 | -1, unreadOnly = false): ChatRow | null {
	const list = unreadOnly ? rows.filter((r) => r.unread > 0 || r.key === current) : rows;
	if (!list.length) return null;
	const at = list.findIndex((r) => r.key === current);
	if (at < 0) return by > 0 ? list[0]! : list[list.length - 1]!;
	const next = list[(at + by + list.length) % list.length]!;
	return next.key === current ? null : next;
}

/** "# shed" for a channel, a DM's people by name. */
export function headTitle(c: Pick<ConversationDto, "kind" | "name">): string {
	return c.kind === "channel" || c.kind === "project" ? `# ${c.name}` : c.name;
}

/** The composer's placeholder: "Message #shed", "Message Hannah Lee". */
export function composerPlaceholder(c: Pick<ConversationDto, "kind" | "name">, thread = false): string {
	if (thread) return "Reply in thread";
	return c.kind === "channel" || c.kind === "project" ? `Message #${c.name}` : `Message ${c.name}`;
}

/**
 * The composer's hint when the text `@`s an agent (round-3 chat): in a channel the agent gets it as a task, in a
 * thread or a DM as a question; the files go with it. Null when no agent is named.
 */
export function agentHint(c: Pick<ConversationDto, "kind">, text: string, files: number, thread = false): string | null {
	const provider = agentHandlesIn(text)[0];
	if (!provider) return null;
	const handle = AGENT_HANDLES.find((a) => a.provider === provider)?.handle ?? provider;
	const what = c.kind === "channel" && !thread ? "a task" : "a question";
	const withFiles = files === 0 ? "" : files === 1 ? ", with the file" : files === 2 ? ", with both files" : `, with ${files} files`;
	return `@${handle} gets this as ${what}${withFiles}`;
}

/** ↑ in an empty composer edits my last message (a keydown seen before the composer's own). */
export function editLastKey(event: Pick<KeyboardEvent, "key" | "altKey" | "shiftKey" | "preventDefault">, value: string, edit: (() => void) | undefined): void {
	if (event.key !== "ArrowUp" || value || event.altKey || event.shiftKey || !edit) return;
	event.preventDefault();
	edit();
}

// --- the stream -----------------------------------------------------------------------------------------------

export type StreamLine = { kind: "day"; key: string; label: string } | { kind: "message"; key: string; message: ConversationMessageDto; cont: boolean };

/** Messages by the same sender within this many minutes read as one group (later lines hide the avatar). */
export const GROUP_MINUTES = 5;

const dayKey = (iso: string) => {
	const d = new Date(iso);
	return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/** A day divider's words: "Today", "Yesterday", else "Mon 28 Dec" (with the year when it is not this one). */
export function dayLabel(iso: string, now: Date = new Date()): string {
	const d = new Date(iso);
	const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
	const days = Math.round((start(now) - start(d)) / 86_400_000);
	if (days === 0) return "Today";
	if (days === 1) return "Yesterday";
	const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
	if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
	return d.toLocaleDateString("en-GB", opts).replace(",", "");
}

/** "11:20". */
export const clock = (iso: string): string => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The stream: a divider at each new day, and each message marked `cont` when it carries on its sender's group. */
export function streamLines(messages: readonly ConversationMessageDto[], now: Date = new Date()): StreamLine[] {
	const out: StreamLine[] = [];
	let prev: ConversationMessageDto | null = null;
	for (const m of messages) {
		const day = dayKey(m.createdAt);
		const newDay = !prev || dayKey(prev.createdAt) !== day;
		if (newDay) out.push({ kind: "day", key: `day-${day}`, label: dayLabel(m.createdAt, now) });
		const cont = !newDay && !!prev && prev.author.id === m.author.id && prev.byAgent === m.byAgent && !prev.deletedAt && (new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime()) / 60_000 < GROUP_MINUTES;
		out.push({ kind: "message", key: m.id, message: m, cont });
		prev = m;
	}
	return out;
}

/** "4 replies", "1 reply". */
export const repliesLabel = (n: number): string => `${n} ${n === 1 ? "reply" : "replies"}`;

/** The pinned messages of what is loaded, newest pin first. */
export const pinnedOf = (messages: readonly ConversationMessageDto[]): ConversationMessageDto[] => messages.filter((m) => m.pinnedAt && !m.deletedAt).sort((a, b) => b.pinnedAt!.localeCompare(a.pinnedAt!));

/**
 * The channel's pins: every one the API listed (`/pins`, the whole conversation) with what is loaded on top, since a
 * loaded message is the newer copy (pinned or unpinned live). Newest pin first.
 */
export function mergePins(listed: readonly ConversationMessageDto[], loaded: readonly ConversationMessageDto[]): ConversationMessageDto[] {
	const byId = new Map(listed.map((m) => [m.id, m]));
	for (const m of loaded) if (m.pinnedAt || byId.has(m.id)) byId.set(m.id, m);
	return pinnedOf([...byId.values()]);
}

/** A search hit's text around the first match of `q`, at most `room` characters: "…the release date is Friday". */
export function searchSnippet(body: string, q: string, room = 90): string {
	const text = body.replace(/\s+/g, " ").trim();
	if (text.length <= room) return text;
	const at = text.toLowerCase().indexOf(q.trim().toLowerCase());
	const start = at < 0 ? 0 : Math.max(0, Math.min(at - Math.floor(room / 3), text.length - room));
	return `${start > 0 ? "…" : ""}${text.slice(start, start + room).trim()}${start + room < text.length ? "…" : ""}`;
}

/** Where a message of the channel is shown: in the main line, or only in its thread. */
export const messagePlace = (m: Pick<ConversationMessageDto, "threadRootId" | "alsoInChannel">): { thread: string | null } => ({ thread: m.threadRootId && !m.alsoInChannel ? m.threadRootId : null });

/** A channel's linked objects (`kind:id`), the project link last. */
export function linkedRefs(c: ConversationDto & { linkedRefs?: string[] }): { ref: string; type: string; id: string }[] {
	return (c.linkedRefs ?? []).map((ref) => ({ ref, type: ref.slice(0, ref.indexOf(":")), id: ref.slice(ref.indexOf(":") + 1) }));
}

/** The project a conversation is in: the project it links, else its own for a project channel. Null for a DM or an org channel. */
export function conversationProject(c: ConversationDto & { linkedRefs?: string[] }): string | null {
	return linkedRefs(c).find((r) => r.type === "project")?.id ?? (c.kind === "project" || c.visibility === "project" || c.visibility === "client_shared" ? c.workspaceId : null);
}

/** The thread roots of loaded pages, newest reply activity first (the Threads list). */
export function threadRoots(pages: readonly { conversation: ConversationDto; messages: readonly ConversationMessageDto[] }[], me: string): { conversation: ConversationDto; message: ConversationMessageDto }[] {
	return pages
		.flatMap(({ conversation, messages }) => messages.filter((m) => !m.threadRootId && m.replies > 0 && !m.deletedAt && (m.author.id === me || conversation.members.some((p) => p.id === me))).map((message) => ({ conversation, message })))
		.sort((a, b) => b.message.createdAt.localeCompare(a.message.createdAt));
}

/** The person's own presence status, as the sidebar's footer sets it. */
export type ChatStatus = "active" | "focusing" | "away" | null;
export const STATUS_LABEL: Record<Exclude<ChatStatus, null>, string> = { active: "Active", focusing: "Focusing", away: "Away" };
