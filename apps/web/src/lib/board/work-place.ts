/**
 * A board's page as the work composer's place (`WorkPlace`): the doc on screen, offered with "Add this doc"; asking in
 * the doc's chat column; a prototype made on the board's canvas; Refine on a prototype's page; a project shown as a tab
 * of the chat column.
 */
import type { PrototypePrefs } from "@yard/shared/canvas";
import type { WorkRef } from "@yard/shared/ui";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { WorkPlace, WorkSend } from "#lib/workspace/work-draft.svelte.ts";
import { pageText, type BoardState } from "./board.svelte.ts";
import type { DocChatsState } from "./doc-chats.svelte.ts";
import { docRepoRefs, docRepos } from "./doc-repos.ts";

/** Refine on a prototype's page: the prototype, its chip and what sends the next round. */
export interface RefinePlace {
	blockId: () => string | null;
	chip: () => string | undefined;
	send: (overall: string, attachments: string[]) => Promise<boolean>;
}

/** Asks in the board's chat column: the chat shown when it is on the open doc, else a new one; with `fresh`, a chat with nothing in it yet. */
export async function askOnBoard(session: WorkspaceSession, board: BoardState, chats: DocChatsState, send: Pick<WorkSend, "text" | "blocks" | "docIds" | "canvasIds" | "attachments" | "excludedPins" | "choice" | "steer">, fresh = false): Promise<boolean> {
	const chatId = await chats.chatForAsk(fresh && !send.steer);
	if (!chatId) return false;
	const chat = session.chats.controller(chatId, null);
	const body = send.text || `Here ${send.attachments.length === 1 ? "is a file" : "are some files"}.`;
	chats.markStarting(chatId, true);
	const options = {
		...send.choice,
		contextBlockIds: send.blocks.map((block) => block.blockId),
		contextDocs: send.docIds.map((docId) => ({ docId, whole: true })),
		...(send.canvasIds?.length ? { contextCanvases: send.canvasIds.map((sheetId) => ({ sheetId })) } : {}),
		boardId: board.host.boardId(),
		...(board.docId ? { docId: board.docId } : {}),
		attachments: send.attachments,
		...(send.excludedPins?.length ? { excludedPins: send.excludedPins } : {}),
	};
	const ok = send.steer ? await chat.sendAndSteer(body, options) : await chat.send(body, options);
	if (!ok) {
		chats.markStarting(chatId, false);
		if (chat.problem) session.toast(chat.problem.message, "error");
	}
	return ok;
}

/** The repositories a doc starts work on: the ones it has on, each at the branch or pull request the doc names. */
function docWorkRepos(session: WorkspaceSession, board: BoardState, docId: string): WorkRef[] {
	const mounted = sourcesOf(session.workspace!.id).repos;
	const refs = docRepoRefs(board, docId);
	const on = docRepos(board, docId, mounted.map((entry) => ({ id: entry.repo.id, fullName: entry.repo.fullName }))).filter((repo) => repo.on);
	const plain = (repo: { repoId: string; name: string }): WorkRef => ({ kind: "repo", id: repo.repoId, repoId: repo.repoId, label: repo.name });
	const out: WorkRef[] = [];
	for (const repo of on) {
		const slug = mounted.find((entry) => entry.repo.id === repo.repoId)?.repo.slug;
		const named = refs.find((entry) => entry.slug === slug);
		// The doc names a branch or pull request of it: the chip is the repository at that ref.
		out.push(named ? { ...plain(repo), label: named.ref.type === "pr" ? `${repo.name}#${named.ref.number}` : `${repo.name}@${named.ref.name}`, ref: named.ref } : plain(repo));
	}
	// A repository the doc names only through a ref is also where the work starts.
	for (const named of refs) {
		const entry = mounted.find((m) => m.repo.slug === named.slug);
		if (!entry || out.some((ref) => ref.repoId === entry.repo.id)) continue;
		const name = entry.repo.fullName.split("/").pop() ?? entry.repo.fullName;
		out.push({ kind: "repo", id: entry.repo.id, repoId: entry.repo.id, label: named.ref.type === "pr" ? `${name}#${named.ref.number}` : `${name}@${named.ref.name}`, ref: named.ref });
	}
	return out;
}

export function boardPlace(session: WorkspaceSession, board: BoardState, chats: DocChatsState, refine: RefinePlace | null): WorkPlace {
	const boardId = () => board.host.boardId();
	return {
		get boardId() {
			return boardId();
		},
		get doc() {
			// A prototype's page shows no doc.
			if (refine) return null;
			const meta = board.current;
			return meta ? { id: meta.id, title: meta.title || "Untitled", repos: () => docWorkRepos(session, board, meta.id) } : null;
		},
		// What is ticked on the board goes along, as chips that come and go with the ticks. A doc ticked by sections goes whole.
		selection: () => {
			const picked = board.picked;
			const docIds = [...new Set([...picked.docs, ...picked.sections.keys()])];
			return [
				...docIds.flatMap((id): WorkRef[] => {
					const meta = board.docs.find((doc) => doc.id === id);
					return meta ? [{ kind: "doc", id, label: meta.title || "Untitled", boardId: boardId() }] : [];
				}),
				...[...picked.blocks].flatMap((id): WorkRef[] => {
					const block = board.canvas.byId.get(id);
					return block ? [{ kind: block.type === "prototype" ? "prototype" : "block", id, label: board.titleOf(block), boardId: boardId(), sheetId: session.sheetId, blockType: block.type, ...(block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {}) }] : [];
				}),
			];
		},
		deselect: (id) => {
			if (board.picked.docs.has(id)) board.picked.toggleDoc(id, false);
			for (const heading of board.picked.sections.get(id) ?? []) board.picked.toggleSection(id, heading, false);
			if (board.picked.blocks.has(id)) board.picked.toggleBlock(id, false);
		},
		docText: (docId) => pageText(board.canvas.doc, docId, 12_000),
		mentions: () => [
			...board.active.map((meta) => ({ id: `doc:${meta.id}`, label: meta.title || "Untitled", group: "Docs", ref: { kind: "doc" as const, id: meta.id, label: meta.title || "Untitled", boardId: boardId() } })),
			...board.groups.flatMap((group) =>
				group.blocks.map((block) => ({
					id: `block:${block.id}`,
					label: board.titleOf(block),
					group: group.label,
					ref: { kind: block.type === "prototype" ? ("prototype" as const) : ("block" as const), id: block.id, label: board.titleOf(block), boardId: boardId(), sheetId: session.sheetId, blockType: block.type, ...(block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {}) },
				})),
			),
		],
		// Ask in the work composer starts a conversation of its own, not a turn of the chat on screen.
		ask: (send) => askOnBoard(session, board, chats, send, true),
		prototype: async (send) => {
			const prefs: PrototypePrefs = {
				...(send.prefs.kind ? { kind: send.prefs.kind as PrototypePrefs["kind"] } : {}),
				...(send.prefs.directions ? { directions: send.prefs.directions as 1 | 2 | 3 } : {}),
				...(send.prefs.look ? { look: send.prefs.look as PrototypePrefs["look"] } : {}),
				...(send.prefs.also.length ? { also: send.prefs.also as NonNullable<PrototypePrefs["also"]> } : {}),
			};
			const made = await board.canvas.prototypes.request(
				send.text,
				send.blocks.map((block) => block.blockId),
				{
					prefs,
					choice: send.choice,
					contextDocs: send.docIds.map((docId) => ({ docId, whole: true })),
					attachments: send.attachments,
					...(send.excludedPins?.length ? { excludedPins: send.excludedPins } : {}),
					boardId: boardId(),
					...(board.docId ? { docId: board.docId } : {}),
					onchat: (chatId, blockId) => chats.show({ kind: "block", id: blockId, chatId }),
				},
			);
			if (!made) return false;
			chats.show({ kind: "block", id: made.id, chatId: null });
			return true;
		},
		get refine() {
			return refine?.blockId() ? { chip: () => refine.chip() ?? "This round", send: refine.send } : null;
		},
		onproject: (container) => chats.show({ kind: "project", id: container.id }),
	};
}
