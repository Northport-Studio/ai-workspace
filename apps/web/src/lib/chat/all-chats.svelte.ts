/**
 * All chats: every room of the workspace and what each is doing, grouped by the place it belongs to (the workspace,
 * projects, docs, prototypes, canvases, goals). A chat only reads its place, plus what is attached to it, so the list
 * says whose each one is. Read once when the page opens: the workspace's chats (`GET /v1/workspaces/{ws}/chats`, the
 * docs' among them), the blocks' (`/block-chats`) and each canvas's (`?canvas=`); projects and goals come from the
 * session, which keeps them live.
 */
import type { ChatPlaceKind, StatusTone } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { ChatSummaryDto } from "#lib/chat/chat.svelte.ts";
import type { BlockChatState } from "#lib/canvas/block-chats.svelte.ts";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import { goalStatus } from "#lib/state/goals.svelte.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { goalHref, prototypeHref } from "#lib/workspace/nav-items.svelte.ts";
import { tabHref } from "#lib/workspace/places.ts";
import { relativeTime } from "#lib/workspace/time.ts";

export interface ChatRoomRow {
	id: string;
	title: string;
	/** Whose it is, or what it is about. */
	detail: string;
	/** Where it opens; a workspace chat opens in the chat panel instead (`chatId`). */
	href?: string;
	chatId?: string;
	/** What its agent is doing, when it does something: "working", "needs you". */
	status?: { label: string; tone: StatusTone };
	when?: string;
}

export interface ChatRoomGroup {
	kind: ChatPlaceKind;
	label: string;
	rows: ChatRoomRow[];
}

const GOAL_TONE = { warning: "warn", info: "info", neutral: "neutral", success: "ok", danger: "danger" } as const;

/** A chat's status as the list says it; none when it rests. */
export function statusOf(status: ChatSummaryDto["status"] | undefined, working = false): ChatRoomRow["status"] {
	if (working || status === "running" || status === "background") return { label: "working", tone: "info" };
	if (status === "awaiting_input") return { label: "needs you", tone: "warn" };
	if (status === "error") return { label: "stopped", tone: "danger" };
	if (status === "terminal") return { label: "in a terminal", tone: "neutral" };
	return undefined;
}

export class AllChats {
	workspace = $state.raw<ChatSummaryDto[]>([]);
	blocks = $state.raw<BlockChatState[]>([]);
	/** By canvas id. */
	canvases = $state.raw<Record<string, ChatSummaryDto[]>>({});
	loaded = $state(false);
	error = $state<string | null>(null);

	constructor(private readonly session: WorkspaceSession) {}

	async load(): Promise<void> {
		const ws = this.session.workspace?.id;
		if (!ws) return;
		try {
			const [own, blocks] = await Promise.all([unwrap(api.GET("/v1/workspaces/{ws}/chats", { params: { path: { ws } } })), unwrap(api.GET("/v1/workspaces/{ws}/block-chats", { params: { path: { ws }, query: {} } }))]);
			this.workspace = own.chats;
			this.blocks = blocks.chats;
			const canvases = (this.session.sheets?.canvases ?? []).flatMap((sheet) => (sheet.id ? [sheet.id] : []));
			const lists = await Promise.all(canvases.map((id) => unwrap(api.GET("/v1/workspaces/{ws}/chats", { params: { path: { ws }, query: { canvas: id } } })).then((r) => [id, r.chats] as const, () => [id, [] as ChatSummaryDto[]] as const)));
			this.canvases = Object.fromEntries(lists);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** The groups, in the order the sidebar has the places; a group with no chats is left out (the workspace's always shows). */
	groups(base: string, now = Date.now()): ChatRoomGroup[] {
		const session = this.session;
		const when = (at: string) => relativeTime(at, now);
		const who = (chat: ChatSummaryDto) => (chat.owner?.id === session.user.id ? "You" : (chat.owner?.name ?? "Someone"));
		const docTitle = (id: string | null) => session.sheets?.library.docs.find((doc) => doc.id === id)?.title || "Untitled";
		const prototypeIds = new Set((session.sheets?.library.prototypes ?? []).map((row) => row.id));
		const canvasName = (id: string | null) => (id ? (session.sheets?.byId(id)?.name ?? "Canvas") : "Main");

		const workspace: ChatRoomRow[] = [];
		const docs: ChatRoomRow[] = [];
		for (const chat of this.workspace) {
			if (chat.blockId || chat.scope === "investigation") continue;
			const row = { id: chat.id, title: chat.title ?? "New chat", status: statusOf(chat.status), when: when(chat.lastActivityAt) };
			if (chat.docId) docs.push({ ...row, title: `${docTitle(chat.docId)} · ${chat.title ?? "New chat"}`, detail: `${who(chat)} · ${chat.messages} messages`, href: libraryHref(base, chat.sheetId, { doc: chat.docId }) });
			else workspace.push({ ...row, detail: `${who(chat)} · ${chat.messages} messages`, chatId: chat.id });
		}

		const prototypes: ChatRoomRow[] = [];
		const canvases: ChatRoomRow[] = [];
		for (const block of this.blocks) {
			const row = { id: block.chatId, title: block.title ?? "Block", detail: block.caption ?? (block.questions.length ? `${block.questions.length} questions wait for you` : `On ${canvasName(block.sheetId)}`), status: statusOf(block.status, block.working) };
			if (prototypeIds.has(block.blockId)) prototypes.push({ ...row, href: prototypeHref(base, block.sheetId, block.blockId) });
			else canvases.push({ ...row, href: tabHref(base, block.sheetId) });
		}
		for (const [id, chats] of Object.entries(this.canvases)) {
			for (const chat of chats) canvases.push({ id: chat.id, title: `${canvasName(id)} · ${chat.title ?? "New chat"}`, detail: `${who(chat)} · ${chat.messages} messages`, href: tabHref(base, id), status: statusOf(chat.status), when: when(chat.lastActivityAt) });
		}

		const projects: ChatRoomRow[] = session.containers.map((container) => ({
			id: container.id,
			title: container.title || container.slug,
			detail: container.agentState === "running" ? "The agent is at work" : container.agentState === "awaiting_input" ? "The agent waits for an answer" : `Project · ${container.status}`,
			href: session.containerHref(container.slug),
			status: container.agentState === "running" ? { label: "working", tone: "info" } : container.agentState === "awaiting_input" ? { label: "needs you", tone: "warn" } : undefined,
		}));

		const goals: ChatRoomRow[] = (session.goals?.items ?? []).map((goal) => {
			const status = goalStatus(goal);
			return { id: goal.id, title: goal.title, detail: status.label, href: goalHref(base, goal.id), status: status.tone === "info" || status.tone === "warning" || status.tone === "danger" ? { label: status.label.toLowerCase(), tone: GOAL_TONE[status.tone] } : undefined };
		});

		const all: ChatRoomGroup[] = [
			{ kind: "workspace", label: session.workspace?.name ?? "Workspace", rows: workspace },
			{ kind: "project", label: "Projects", rows: projects },
			{ kind: "doc", label: "Docs", rows: docs },
			{ kind: "prototype", label: "Prototypes", rows: prototypes },
			{ kind: "canvas", label: "Canvases", rows: canvases },
			{ kind: "goal", label: "Goals", rows: goals },
		];
		return all.filter((group) => group.kind === "workspace" || group.rows.length > 0);
	}
}
