/**
 * Start work from the canvas: "Create spec →" / "Work →" on a selection, "Write spec" / "Start work" on a spec block,
 * and "New project from this" on a repository's branch or pull request. Work starts from an item now, so each opens
 * one dialog with the shared composer, filled with the words and the blocks (and the repository, at its branch or
 * pull request) as link chips, and Plan first on for the spec flow, off for direct. Sending makes the item in the
 * project (the first line its title), gives it the repositories, starts it (`POST /v1/items/{id}/start`) and puts
 * the rest of the words and the chips in its conversation, as Plan it in the Items list does. The API is injected.
 */
import type { ItemSummary, WorkResult } from "@yard/shared/contract";
import type { ObjectType } from "@yard/shared/ui";
import { ComposerState, type ComposerDeps } from "#lib/composer/composer.svelte.ts";
import type { ComposerMessage } from "#lib/composer/types.ts";
import { planItText } from "#lib/items/item-work.svelte.ts";
import { StartWorkState, type StartWorkDeps } from "#lib/patterns/start-work.svelte.ts";

/** A chip of the request: a block (`block:<id>`), a repository (`repo:<id>`, at a branch or pull request), an item… */
export interface StartLink {
	type: ObjectType | "link";
	ref: string;
	title: string;
	href?: string | null;
}

/** What a canvas action asks to start. */
export interface StartWorkRequest {
	/** The words: the first line becomes the item's title. */
	text?: string;
	links?: StartLink[];
	/** The repositories the item's box works in. */
	repoIds?: string[];
	/** Plan first (the spec flow); off: the agent works at once (direct). */
	planFirst: boolean;
	/** Only make the item (with its repositories): no agent starts ("Only create the branch"). */
	idle?: boolean;
	/** The dialog's title. */
	heading?: string;
	/**
	 * Make item from something (a branch, a pull request, a chat message): the item links to it (`started_from`) and
	 * the words under the title become its description, not a message in its conversation. The one create path.
	 */
	from?: ItemFrom;
}

/** What an item is made from: its entity key, and what to call it on the Linked panel. */
export interface ItemFrom {
	key: string;
	title?: string;
}

/** What the dialog asks the API to make (`ItemCreate`). */
export interface ItemCreateBody {
	title: string;
	body?: string;
	from?: ItemFrom;
}

export interface StartWorkDialogDeps {
	create(project: string, body: ItemCreateBody): Promise<ItemSummary>;
	/** Gives the item the repositories its box works in. */
	repos(itemId: string, repoIds: string[]): Promise<unknown>;
	/** Writes the brief into the item's conversation: its box's once the start made one, else the item's own. */
	brief(itemId: string, containerId: string | null, message: ComposerMessage): Promise<unknown>;
	/** The agent accounts and the start route (`httpStartWork`). */
	start: StartWorkDeps;
	composer?: ComposerDeps;
	toast?(text: string, tone?: "default" | "error", action?: { label: string; run: () => void }): void;
	/** Opens the item that was made. */
	open?(item: ItemSummary): void;
}

const NO_TITLE = "Say what the work is: the first line becomes the item's title.";

export class StartWorkDialog {
	open = $state(false);
	heading = $state("Start work");
	idle = $state(false);
	repoIds = $state.raw<string[]>([]);
	/** What the item is made from (Make item); null for new work. */
	from = $state.raw<ItemFrom | null>(null);
	/** The last item made here, and how its start went (none when it was only made). */
	last = $state.raw<{ item: ItemSummary; result: WorkResult | null } | null>(null);
	readonly composer: ComposerState;
	/** The agent and Plan first. */
	readonly start: StartWorkState;

	constructor(
		private readonly deps: StartWorkDialogDeps,
		private readonly project: () => string | null,
	) {
		this.composer = new ComposerState(deps.composer ?? {});
		this.start = new StartWorkState(deps.start);
	}

	get planFirst(): boolean {
		return this.start.planFirst;
	}

	setPlanFirst(on: boolean): void {
		this.start.planFirst = on;
	}

	get busy(): boolean {
		return this.composer.sending || this.start.starting;
	}

	get error(): string | null {
		return this.composer.error;
	}

	/** Opens the dialog on this request, replacing whatever was written before. */
	compose(request: StartWorkRequest): void {
		this.composer.clear();
		this.composer.error = null;
		this.composer.value = request.text ?? "";
		for (const link of request.links ?? []) this.composer.link({ type: link.type, ref: link.ref, title: link.title, href: link.href ?? null } as Parameters<ComposerState["link"]>[0]);
		this.repoIds = [...new Set(request.repoIds ?? [])];
		this.idle = !!request.idle;
		this.from = request.from ?? null;
		this.start.planFirst = request.planFirst;
		this.heading = request.heading ?? (request.idle ? "New item" : "Start work");
		this.open = true;
		if (!this.start.choices.length && !this.start.loading) void this.start.load();
	}

	close(): void {
		this.open = false;
		this.composer.clear();
		this.composer.error = null;
	}

	/** Sends: the item is made and started. False when it was not (the error shows in the dialog). */
	async send(): Promise<boolean> {
		const sent = await this.composer.submit((msg) => this.#make(msg));
		if (sent) this.open = false;
		return sent;
	}

	async #make(msg: ComposerMessage): Promise<void> {
		const project = this.project();
		if (!project) throw new Error("The project is not open yet.");
		const { title, brief } = planItText(msg.text);
		if (!title) throw new Error(NO_TITLE);
		const from = this.from;
		// The words are its description: what the agent is given when it starts. Made from something, it links there.
		const item = await this.deps.create(project, { title, ...(brief ? { body: brief } : {}), ...(from ? { from } : {}) });
		if (this.repoIds.length) await this.deps.repos(item.id, this.repoIds);
		const rest = { ...msg, text: from ? "" : brief };
		const briefed = !!(rest.text || msg.files.length || msg.links.length);
		const open = this.deps.open ? { label: "Open", run: () => this.deps.open!(item) } : undefined;
		if (this.idle) {
			if (briefed) await this.deps.brief(item.id, null, rest);
			this.last = { item, result: null };
			this.deps.toast?.(`${item.key} is made`, "default", open);
			return;
		}
		const result = await this.start.start(item.id);
		if (!result) throw new Error(`${item.key} was made, but its work could not start: ${this.start.error ?? "unknown error"}`);
		if (briefed) await this.deps.brief(item.id, result.containerId, rest);
		this.last = { item, result };
		const said = result.outcome === "queued" ? `${item.key} is queued` : result.outcome === "planning" ? `The agent is planning ${item.key}` : `Started work on ${item.key}`;
		this.deps.toast?.(said, "default", open);
	}
}
