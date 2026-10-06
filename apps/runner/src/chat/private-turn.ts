/**
 * Agent turns of a private workspace (private content mode, docs/security.md → Private mode). The API sends
 * references (`agent.turn` with `private`, an empty prompt); this runner reads the message, the documents and the
 * conversation itself, builds the same prompt the API would (`@yard/shared/prompt`), keeps the reply, and streams it
 * to the workspace's browsers over their direct sessions. The API hears only how the turn is doing: queued, started,
 * usage, an error's kind, and at the end how many questions the agent asked.
 */
import { type ChatContextRef, ChatContextRef as ChatContextRefSchema } from "@yard/shared/contract";
import { parseDocId, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { prBody, prReport, TurnTranscript } from "@yard/shared/chat";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { AgentEvent } from "@yard/shared/contract";
import { assemblePrompt, mirrorDocs } from "@yard/shared/prompt";
import type { AgentTurnParams, DocRef, RootRef } from "@yard/shared/protocol";
import type * as Y from "yjs";
import { z } from "zod";
import { PRIVATE_COMMAND } from "../direct/policy.ts";
import type { DirectSessions } from "../direct/session.ts";
import type { DocStore } from "../doc/store.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";
import type { ChatContent, ChatStore } from "./store.ts";

/** Background processes as the API sees them: without their command lines. */
const hideCommand = <T extends { command: string }>(p: T): T => ({ ...p, command: PRIVATE_COMMAND });
/** What the API is told of an error the agent reported: its kind, not its words. */
const PRIVATE_ERROR = "The agent stopped with an error. What it said is kept on the runner.";

const ReadParams = z.object({ workspaceId: z.string(), chatId: z.string(), ids: z.array(z.string()).max(500).optional(), refs: z.array(z.string()).max(50).optional() });
/**
 * A project's pull requests, one per repository: the browser knows the project's name, link and branches (metadata);
 * this runner adds what the agent reported, the commits and the spec.
 */
const PrBodyParams = z.object({
	workspaceId: z.string(),
	container: z.string(),
	/** Where the pull request comes from; the API adds it when the browser leaves it out. */
	header: z.string().max(2_000).default(""),
	repos: z.array(z.object({ slug: z.string(), branch: z.string(), base: z.string(), stats: z.object({ commits: z.number(), additions: z.number(), deletions: z.number() }) })).max(50),
});
/** `chatId` null: a new project's request, before the project (and its chat) exists. */
const StashParams = z.object({ workspaceId: z.string(), chatId: z.string().nullable(), text: z.string().trim().min(1).max(20_000) });

interface Live {
	workspaceId: string;
	turnId: string;
	transcript: TurnTranscript;
}

export class PrivateChats {
	/** The turn running in each chat, for a browser that opens the chat while it runs. */
	private readonly live = new Map<string, Live>();

	constructor(
		readonly store: ChatStore,
		private readonly docs: DocStore,
		private readonly sessions: DirectSessions,
		/** Commit messages of a worktree in a range, newest first (`git.log`). */
		private readonly commits: (root: RootRef, range: string) => Promise<string[]>,
	) {
		sessions.method("chat.stash", "edit", (session, params) => {
			const p = StashParams.parse(params);
			return { ref: store.stash(p.workspaceId, { chatId: p.chatId, userId: session.person.id, text: p.text }) };
		});
		sessions.method("git.prBody", "edit", (_session, params) => this.prBodies(PrBodyParams.parse(params)));
		sessions.method("chat.read", "view", (_session, params) => {
			const p = ReadParams.parse(params);
			const all = store.read(p.workspaceId, p.chatId);
			const messages = p.ids ? p.ids.flatMap((id) => (all.has(id) ? [all.get(id)!] : [])) : [...all.values()];
			const live = this.live.get(p.chatId);
			return {
				messages,
				queue: p.refs ? store.queued(p.workspaceId, p.chatId, p.refs) : {},
				live: live && live.workspaceId === p.workspaceId ? { turnId: live.turnId, text: live.transcript.text, activity: live.transcript.activity, todos: live.transcript.todos } : null,
			};
		});
	}

	/** Each repository's pull request description, by slug (docs/security.md → Private mode). */
	async prBodies(p: z.infer<typeof PrBodyParams>): Promise<{ bodies: Record<string, string> }> {
		const plan = this.store.plan(p.workspaceId, p.container);
		const { doc } = await this.docs.open({ workspaceId: p.workspaceId, container: p.container });
		const spec = fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT));
		const bodies: Record<string, string> = {};
		for (const r of p.repos) {
			const commits = await this.commits({ workspaceId: p.workspaceId, scope: "worktree", container: p.container, repo: r.slug }, `${r.base}..HEAD`);
			bodies[r.slug] = prBody({ header: p.header, report: plan.report, branch: r.branch, base: r.base.replace(/^origin\//, ""), stats: r.stats, commits, spec, instructions: plan.instructions });
		}
		return { bodies };
	}

	private docRef(workspaceId: string, docId: string): DocRef {
		const ref = parseDocId(docId);
		if (!ref || ref.workspaceId !== workspaceId) throw new RpcError("invalid_params", "the turn names a document of another workspace");
		return { workspaceId, container: ref.container, sheet: ref.sheet };
	}

	/** Builds the turn's prompt from its references and keeps the person's message. */
	async prepare(p: AgentTurnParams): Promise<string> {
		const priv = p.private!;
		const { refs } = priv;
		const ws = p.workspaceId;
		const loaded = new Map<string, Y.Doc>();
		const main = await this.docs.open(this.docRef(ws, refs.docId));
		loaded.set(refs.docId, main.doc);
		for (const id of mirrorDocs(refs, main.doc)) {
			try {
				loaded.set(id, (await this.docs.open(this.docRef(ws, id))).doc);
			} catch (err) {
				log.warn("prompt_mirror_unreadable", { docId: id, error: String(err) });
			}
		}
		const message = priv.ref ? (this.store.resolve(ws, priv.chatId, priv.ref)?.text ?? "") : "";
		// A project's first request is its instructions, kept with the project (`.yard/plan.json`).
		let instructions = "";
		if (refs.container) {
			instructions = this.store.plan(ws, refs.container.slug).instructions;
			if (!instructions.trim() && message.trim() && p.mode !== "chat") {
				this.store.setPlan(ws, refs.container.slug, { instructions: message });
				instructions = message;
			}
		}
		const texts = new Map<string, Map<string, ChatContent>>();
		const textOf = (chatId: string, id: string) => {
			if (!texts.has(chatId)) texts.set(chatId, this.store.read(ws, chatId));
			return texts.get(chatId)!.get(id)?.text ?? "";
		};
		const history = priv.history.map((h) => ({ role: h.role, who: h.who, git: h.git, memory: h.memory, text: h.role === "system" ? (h.text ?? "") : textOf(h.chatId, h.id) }));
		const { prompt, context } = assemblePrompt(refs, { doc: (id) => loaded.get(id) ?? null, instructions, history, message });

		if (priv.userMessageId && message.trim()) {
			const record: ChatContent = { id: priv.userMessageId, role: "user", text: message, context: context.refs.map((r) => ChatContextRefSchema.parse(r) as ChatContextRef), attachments: refs.attachments, at: new Date().toISOString() };
			this.store.put(ws, priv.chatId, record);
			this.sessions.publish(ws, "chat.content", { chatId: priv.chatId, message: record });
			if (priv.ref) this.store.drop(ws, priv.ref);
		}
		return prompt;
	}

	/**
	 * Follows a turn's events: what is content is kept and streamed to browsers, the rest goes to the API (`send`).
	 * At the end the reply is written under `replyId` before the API hears the turn is done.
	 */
	follow(p: AgentTurnParams, send: (event: AgentEvent) => void): (event: AgentEvent) => void {
		const priv = p.private!;
		const ws = p.workspaceId;
		const transcript = new TurnTranscript({ chatId: priv.chatId, turnId: p.turnId });
		this.live.set(priv.chatId, { workspaceId: ws, turnId: p.turnId, transcript });
		let error: { message: string; auth: boolean } | null = null;
		const container = priv.refs.container?.slug ?? null;
		return (event) => {
			const deltas = transcript.apply(event);
			if (deltas) {
				for (const delta of deltas) this.sessions.publish(ws, "chat.delta", delta);
				if (event.type === "todos" && container) this.store.setPlan(ws, container, { plan: event.items });
				return;
			}
			switch (event.type) {
				case "queued":
				case "started":
					// The API publishes these to everyone (no content); the browsers here follow the reply over the session.
					return send(event);
				case "error":
					error = { message: event.message.slice(0, 600), auth: !!event.auth };
					return send({ ...event, message: PRIVATE_ERROR });
				case "done": {
					const reply = transcript.reply(!!event.cancelled);
					const failed = event.cancelled ? null : (error ?? (event.code !== 0 ? { message: event.code === 137 ? "The agent was stopped or killed (exit 137)." : `The agent exited with code ${event.code}.`, auth: false } : null));
					const record: ChatContent = { id: priv.replyId, role: "agent", text: reply.text, activity: reply.activity, questions: reply.questions, actions: reply.actions, error: failed, cancelled: !!event.cancelled, at: new Date().toISOString() };
					try {
						this.store.put(ws, priv.chatId, record);
						// What the agent reported when it finished implementing goes into the project's pull requests.
						if (p.mode === "implement" && container && !failed && !event.cancelled && !reply.questions.length && reply.text.trim()) this.store.setPlan(ws, container, { report: prReport(reply.text) });
						this.sessions.publish(ws, "chat.content", { chatId: priv.chatId, message: record });
					} catch (err) {
						log.error("chat_reply_unsaved", { chatId: priv.chatId, error: String(err) });
					}
					if (this.live.get(priv.chatId)?.turnId === p.turnId) this.live.delete(priv.chatId);
					return send({ ...event, ...(event.background ? { background: event.background.map(hideCommand) } : {}), summary: { questions: reply.questions.length, openTodos: transcript.todos.filter((t) => t.status !== "completed").length } });
				}
				// Background work and leftovers stopped: the API follows them, without their command lines.
				case "background":
					return send({ ...event, processes: event.processes.map(hideCommand) });
				case "cleanup":
					return send({ ...event, stopped: event.stopped.map(hideCommand) });
				default:
					return send(event);
			}
		};
	}
}
