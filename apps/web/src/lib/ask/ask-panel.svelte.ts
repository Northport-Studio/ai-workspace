/**
 * Ask (plan F39, W39): the right panel's chat with the person's own agent, about what they are looking at. It is an
 * ordinary agent chat (`AgentDmSystem`, the same as Chat's Agents): the agent runs in the project's folder with its
 * tools, so it answers, or makes and changes things itself, and an item exists only when the work needs one. The first
 * question makes the chat; each project keeps its own (remembered on this browser), and "Open in Chat" shows the same
 * chat in Chat.
 *
 * "Looking at" are the chips of the page's object (`PanelState.object`) and of whatever the page registered with
 * `askContext`. They go under a question as references, and again only when they changed since the last question.
 */
import type { AgentDmDeps, AgentDmSystem } from "#lib/chat-web/agent-dm.svelte.ts";
import type { ChatProject } from "#lib/chat-web/chat-model.ts";

import { uploadFile } from "#lib/uploads.ts";
import { askContext, type AskChip, type AskContextRegistry } from "./ask-context.svelte.ts";

/** The page's object, as a question quotes it. */
export interface AskContext {
	ref?: string;
	title: string;
}

export interface AskDeps {
	org: () => { id: string; slug: string } | null;
	me: () => { id: string; name: string } | null;
	projects: () => ChatProject[];
	/** The project the page is in; null: all of them. */
	projectId: () => string | null;
	/** The page's object. */
	context: () => AskContext | null;
	/** The agent and account questions go to (the composers' shared pick); null until the accounts are known. */
	choice: NonNullable<AgentDmDeps["choice"]>;
	goto: (href: string) => void;
	notify: (text: string, tone?: "default" | "error") => void;
	storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
	/** What pages registered; tests pass their own. */
	registry?: AskContextRegistry;
	/** Makes the chat itself (`AgentDmSystem`). */
	chat: (deps: AgentDmDeps) => AgentDmSystem;
}

/** A message's text with its references (`[[item:ENG-1]](Fix login)`) as their labels. */
export const plainBody = (body: string): string => body.replace(/\[\[[^\]]*\]\]\(([^)]*)\)/g, "$1");

const clean = (s: string) => s.replace(/[[\]()]/g, "");

/** The line under a question that says what it is about: a reference to each chip. */
export const aboutLine = (chips: readonly AskChip[]): string => (chips.length ? `Looking at ${chips.map((c) => `[[${c.ref}]](${clean(c.label)})`).join(", ")}` : "");

/** The chip of the page's object (`item:ENG-12` shows its key). */
export function objectChip(context: AskContext | null): AskChip | null {
	if (!context?.ref) return null;
	const [kind, id] = context.ref.split(":");
	const keyed = kind === "item" && id && /^[A-Z][A-Z0-9]*-\d+$/.test(id);
	return { ref: context.ref, label: context.title, id: keyed ? id : undefined, icon: kind === "item" ? "circle-dot" : kind === "file" ? "file" : kind === "doc" ? "file-text" : undefined };
}

export class AskSession {
	readonly dm: AgentDmSystem;
	readonly registry: AskContextRegistry;
	readonly #deps: AskDeps;
	/** The storage key of the place whose chat is shown; null until Ask was first opened. */
	#shown: string | null = null;
	/** What the last question of the open chat was told it is about. */
	#told: { chat: string | null; line: string } = { chat: null, line: "" };

	constructor(deps: AskDeps) {
		this.#deps = deps;
		this.registry = deps.registry ?? askContext;
		this.dm = deps.chat({
			me: deps.me,
			projects: deps.projects,
			projectId: () => deps.projectId(),
			href: (id) => id,
			home: () => "",
			goto: (id) => void this.#go(id),
			notify: deps.notify,
			changed: () => this.#keep(),
			upload: (file, onProgress) => {
				const project = this.dm.projectId ?? deps.projectId() ?? deps.projects()[0]?.id;
				return project ? uploadFile(project, file, { purpose: "attachments", onProgress }) : Promise.reject(new Error("Make a project first: files go in one."));
			},
			storage: deps.storage,
			org: () => deps.org()?.id ?? null,
			slug: () => deps.org()?.slug ?? null,
			choice: deps.choice,
			about: () => this.#about(),
			onDemand: true,
		});
		this.dm.composer.setKey("ask");
	}

	/** Who answers. */
	get agent(): string {
		return this.#deps.choice(null)?.agent ?? "claude";
	}

	set draft(text: string) {
		this.dm.composer.value = text;
	}

	/** Shows the chat of the project in view: the one last open there, else none until the first question. */
	async show(): Promise<void> {
		const key = this.#key();
		if (!key || key === this.#shown) return;
		this.#shown = key;
		void this.dm.loadHistory();
		const id = this.#deps.storage?.getItem(key);
		if (!id) return this.dm.blank();
		await this.dm.open(id);
		// Closed or gone since: a new one starts with the next question.
		if (this.dm.chatId === id && this.dm.error) this.dm.blank();
	}

	/** "Looking at": the page's object first, then what the page registered (dropped ones too, shown struck). */
	chips(): (AskChip & { dropped: boolean })[] {
		const own = objectChip(this.#deps.context());
		return this.registry.chips(own ? [own] : []).map((c) => ({ ...c, dropped: this.registry.dropped(c.ref) }));
	}

	openInChat(): void {
		const org = this.#deps.org();
		if (org && this.dm.chatId) this.#deps.goto(`/${org.slug}/chat/agent/${this.dm.chatId}`);
	}

	#key(): string | null {
		const org = this.#deps.org();
		return org ? `yard.ask.${org.id}.${this.#deps.projectId() ?? "all"}` : null;
	}

	#about(): string {
		const line = aboutLine(this.chips().filter((c) => !c.dropped));
		const same = this.#told.chat === this.dm.chatId && this.#told.line === line;
		this.#told = { chat: this.dm.chatId, line };
		this.registry.reset();
		return same ? "" : line;
	}

	async #go(id: string): Promise<void> {
		if (id) await this.dm.open(id);
		else this.dm.blank();
		this.#keep();
	}

	/** The open chat is this place's from now on. */
	#keep(): void {
		const key = this.#shown ?? this.#key();
		if (key) {
			if (this.dm.chatId) this.#deps.storage?.setItem(key, this.dm.chatId);
			else this.#deps.storage?.removeItem(key);
		}
		void this.dm.loadHistory();
	}
}
