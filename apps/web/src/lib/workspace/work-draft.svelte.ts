/**
 * Starting work: the one draft of a workspace, behind every work composer (the dock ⌘J opens, Home's, a canvas's
 * bar, a doc's and a prototype's page). Made once by the workspace layout, so what is written survives moving
 * around the workspace.
 *
 * - **What it starts** is its mode: Ask answers in a chat, Work makes a project (with `specFirst`, one that writes
 *   its spec before any code), Prototype makes a
 *   prototype, Investigate opens an investigation, and Refine makes an open prototype's next round.
 * - **What it reads** is the chips: docs, prototypes, projects, research, blocks, a canvas, a monitor, files and
 *   repositories, added with `+`, `@`, a drop or a page's "Add this doc". Nothing is added by itself: the person's
 *   sidebar pins are bookmarks, never context, and go only when added like anything else (`@` offers them first).
 *   A page's own "Start work" adds that page's item;
 *   the dock never offers the doc on screen. A canvas's bar also reads the canvas selection, as chips of its own.
 * - **Feedback** a draft was started from (the inbox's "Prototype", "Write spec" and "Start work") is a chip of its own: the project
 *   or prototype it makes is listed on those entries. Removing the chip unties them.
 * - **Where** a project, prototype or investigation goes is the workspace: nothing is picked. A prototype is never made
 *   on a canvas: on a doc it is made in the doc's library and placed in the doc, anywhere else on the Prototypes page.
 * - **The page on screen** (`place`) lends what only it can do: asking in the doc's chat column, making a prototype
 *   placed in the doc, refining its round. Without one, Ask goes to the workspace chat and a prototype is made on the
 *   Prototypes page.
 * - Offline, the draft is kept in this browser and sent when the connection is back.
 */
import { investigationHref } from "./investigations.ts";
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import { refKey, type ComposerChip, type ComposerPrefs, type ComposerRef, type ProjectBranchKind, type WorkMode, type WorkRef } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { recordFeedbackLinks } from "#lib/feedback/made.ts";
import { AgentChoiceState, workspaceAgent } from "#lib/chat/agent-choice.svelte.ts";
import { MachineChoice } from "./machine-choice.svelte.ts";
import type { AgentChoice } from "#lib/chat/chat.svelte.ts";
import { contextFields, sendContext, type SendContext } from "#lib/chat/send-context.ts";
import { appendDictated, Dictation } from "#lib/chat/dictation.svelte.ts";
import { ComposerAttachments, workspaceFileUrl, type ComposerFile } from "#lib/chat/composer-attachments.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { resourceMentions, type ResourceMention } from "#lib/chat/mentionables.ts";
import { ALL_BRANCH_KINDS, BranchChoices } from "#lib/container/branch-choice.svelte.ts";
import type { ContainerDto, CreateContainerInput } from "#lib/state/containers.svelte.ts";

import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { isRepoChip, projectRepos, readRefs } from "./request-repos.ts";

/** The most a request may hold, in characters (`CreateContainerBody.instructions`). Longer pasted text is attached as a file. */
export const WORK_TEXT_MAX = 20_000;

const storage = {
	get(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	set(key: string, value: string | null): void {
		try {
			if (value === null) localStorage.removeItem(key);
			else localStorage.setItem(key, value);
		} catch {
			// Only the draft is lost.
		}
	},
};

/** What a prototype run makes, said under Specify ("Left as it is, it would make …"). */
export function prefsSummary(prefs: ComposerPrefs, from: string): string {
	const KIND: Record<string, string> = { web: "a web app", mobile: "a mobile app", tablet: "a tablet app", dashboard: "a dashboard", desktop: "a desktop app", landing: "a landing page", email: "an email", slides: "slides" };
	const LOOK: Record<string, string> = { wireframe: "as wireframes", product: "in the product's styles", polished: "polished" };
	const parts = [prefs.kind ? KIND[prefs.kind] : "whatever fits the request", prefs.look ? LOOK[prefs.look] : "in the product's styles", prefs.directions ? `${["one direction", "two directions", "three directions"][prefs.directions - 1]}` : "as many directions as it takes"];
	const also = prefs.also.length ? `, with ${prefs.also.map((a) => ({ empty: "empty states", errors: "errors", loading: "loading", dialogs: "dialogs" })[a] ?? a).join(", ")}` : "";
	return `Left as it is, it would make ${parts.join(", ")}${also}, from ${from}.`;
}

export interface WorkDraftOptions {
	/** Kept in the browser across reloads, as the workspace's one draft (the default). */
	persist?: boolean;
	/** What it can start; left out, every mode of the place. */
	modes?: WorkMode[];
}

/** What the sent message carries besides its words. */
export interface WorkSend {
	text: string;
	/** Everything the chips give, as the request sends it (`sendContext`). */
	given: SendContext;
	/** Blocks, by tab: what a prototype is made from. */
	blocks: { sheetId: string | null; blockId: string }[];
	/** Docs, whole. */
	docIds: string[];
	/** Uploaded files, by workspace path. */
	attachments: string[];
	choice: AgentChoice;
	prefs: ComposerPrefs;
	/** Into the running turn of the chat it goes to. */
	steer?: boolean;
}

/**
 * The page on screen, as the draft needs it: a doc, a canvas or a prototype's page. Each part is optional:
 * what a page leaves out is done the workspace's way.
 */
export interface WorkPlace {
	/** The document that keeps the docs on screen: null for the workspace's own (and on a canvas), else one kept apart. */
	homeId: string | null;
	/** The doc on screen: its own "Start work" adds it (`addDoc`). */
	doc?: { id: string; title: string; repos: () => WorkRef[] } | null;
	/** The canvas selection (the canvas's bar): chips that come and go with it. */
	selection?: () => WorkRef[];
	deselect?: (id: string) => void;
	/** `@` offers these besides the files: the docs and the library's blocks. */
	mentions?: () => (ComposerRef & { ref: WorkRef })[];
	/** Ask in the page's chat column. */
	ask?: (send: WorkSend) => Promise<boolean>;
	/** Make the prototype on the page's canvas, or (with `takesFeedback`) wherever the page makes it, from `order`. */
	prototype?: (send: WorkSend, order: PrototypeOrder) => Promise<boolean>;
	/**
	 * The page lists what it makes on the feedback entries itself (the Feedback page's Make dialog): a prototype from
	 * feedback goes to `prototype` instead of the Prototypes page.
	 */
	takesFeedback?: boolean;
	/** A prototype's page with a round open: Refine, and its chip ("Round 24 · 6 comments"). */
	refine?: { chip: () => string; send: (text: string, attachments: string[]) => Promise<boolean> } | null;
	/** A project was made from here: the page shows it (a tab of its chat column). */
	onproject?: (container: ContainerDto) => void;
}


interface Saved {
	text: string;
	mode: WorkMode;
	specFirst: boolean;
	refs: WorkRef[];
	feedback?: WorkFeedback | null;
	queued?: boolean;
}

/** A prototype as the workspace's prototype library makes it (`session.prototypeRequest`, `makeLibraryPrototype`). */
export interface PrototypeOrder {
	what: string;
	links: string[];
	prefs?: import("#lib/canvas/prototype-blocks.svelte.ts").PrototypeRun["prefs"];
	/** The feedback entries it was asked for from: each then lists it. */
	feedbackEntryIds?: string[];
}

/** One request of `sendEach`: its own words and the entries it is made from. */
export interface WorkSendItem {
	text: string;
	feedback: WorkFeedback | null;
}

/** The feedback entries a draft was started from: what it makes is listed on each. */
export interface WorkFeedback {
	ids: string[];
	/** The chip: the entry's headline, or "3 entries". */
	label: string;
}

/**
 * Where a draft was started from, when that must reach the project it makes: the agent's spec card (it says once the
 * project exists), a spec block (the project is made from it), a project's canvas (its own blocks are copied to the
 * workspace first). Set by `session.createSpec`, `writeSpec`, `projectFrom` and `proposeSpec`; cleared with the draft.
 */
export interface WorkOrigin {
	/** The chat message and index of the agent's spec action. */
	fromChat?: import("#lib/state/workspace.svelte.ts").SpecSource;
	/** "Write spec" / "Start work" on a spec block: the spec is that block. */
	specBlockId?: string;
	/** The tab the request's blocks are on (the spec block's), when it is not the first: the project is made from there. */
	sheetId?: string;
	/** The selection was on this project's canvas: these of its blocks are copied to the workspace canvas first. */
	syncFrom?: { id: string; title: string; blockIds: string[] };
	/** Blocks linked besides the chips: what was inside a group made on a project's canvas. */
	blockIds?: string[];
	/** The name of a project made with nothing written: the pull request's or branch's. */
	title?: string;
	/** "New project from this" on a pull request: that repository's worktree works on the pull request's own branch. */
	pull?: { repoId: string; number: number };
	/** "Start work" on a ticket (`yard.start` in a frame): the project made is that task's (`containerId`). */
	task?: string;
}

/** The project a draft started from a ticket made, or null when it was closed or replaced unsent. */
export type TaskStarted = { id: string; slug: string } | null;

export class WorkDraft {
	text = $state("");
	/** See `WorkOrigin`. */
	origin = $state.raw<WorkOrigin | null>(null);
	mode = $state<WorkMode>("work");
	/** Work mode: the project writes its spec before any code. */
	specFirst = $state(false);
	/** Work mode: work in the repository's own checkout instead of a worktree; null follows the workspace's setting. */
	direct = $state<boolean | null>(null);
	/** Whether this project works in the repository's own checkout: the pick on the draft, else the workspace's setting. */
	get directOn(): boolean {
		return this.direct ?? this.session.workspace?.checkoutMode === "direct";
	}
	/** The context, in the order it was added. */
	refs = $state.raw<WorkRef[]>([]);
	/** The files of the request (`ComposerAttachments`). */
	readonly files = new ComposerAttachments(
		() => this.session.workspace!.id,
		workspaceFileUrl((path) => this.session.fileUrl(path)),
	);
	get attachments(): ComposerFile[] {
		return this.files.items;
	}
	set attachments(items: ComposerFile[]) {
		this.files.items = items;
	}
	/** Who waits for the project of a draft started from a ticket (`startTask`). */
	#taskWaiter: ((made: TaskStarted) => void) | null = null;
	/** The feedback entries it was started from; null when none. */
	feedback = $state.raw<WorkFeedback | null>(null);
	/** Chips offered, not added: a ticket's likely repositories when it names none. One taken becomes a chip (`take`). */
	suggested = $state.raw<WorkRef[]>([]);
	/** Counts the projects and prototypes listed on feedback entries from here, so an open inbox loads them again. */
	feedbackLinked = $state(0);
	/** Prototype mode's "Specify": open, and the preferences of this run. */
	specifyOpen = $state(false);
	prefs = $state<ComposerPrefs>({ also: [] });

	busy = $state(false);
	online = $state(typeof navigator === "undefined" ? true : navigator.onLine);
	/** Kept while offline: sent when the connection is back. */
	queued = $state(false);

	/** The page on screen, while it lends itself (`usePlace`). */
	place = $state.raw<WorkPlace | null>(null);
	/** The floating dock: open, minimised to its pill, or closed. */
	dock = $state<"closed" | "open" | "minimised">("closed");

	/** Composers on the page itself (Home): ⌘J focuses the first instead of opening the dock. */
	inline = $state.raw<HTMLTextAreaElement[]>([]);
	/** The dock's text box, to focus it again. */
	field: HTMLTextAreaElement | null = null;
	/** "+" or "Blocks" in Attach: the context picker is open. */
	picking = $state(false);
	/** "A repository" in Attach: the menu of repositories hangs from this. */
	repoMenu = $state<HTMLElement | null>(null);

	readonly agent: AgentChoiceState;
	/** "Runs on": the machine a project made here runs its commands on. */
	readonly machine: MachineChoice;
	readonly dictation: Dictation;
	/** Where a new project starts in each repository it gets a worktree of. */
	readonly branchChoices: BranchChoices;
	#stop: () => void;

	readonly #options: WorkDraftOptions;

	/**
	 * The workspace's one draft by default, kept across reloads. With `persist: false` it is a draft of its own (the
	 * create dialog's), and `modes` limits what it can start.
	 */
	constructor(readonly session: WorkspaceSession, options: WorkDraftOptions = {}) {
		this.#options = options;
		const workspace = session.workspace!;
		this.agent = workspaceAgent(session);
		void this.agent.load();
		this.machine = new MachineChoice(() => session.workspace?.id);
		this.dictation = new Dictation(() => session.workspace?.orgId ?? null);
		// Ask and Investigate only read: the choice is which branch.
		this.branchChoices = new BranchChoices(() => workspace.id, (repoId) => this.branchKinds(repoId), () => this.#reads);
		if (options.persist !== false) this.#restore();
		this.#stop = $effect.root(() => {
			$effect(() => {
				if (this.#options.persist === false) return;
				const saved: Saved = { text: this.text, mode: this.mode === "refine" ? "work" : this.mode, specFirst: this.specFirst, refs: this.refs, feedback: this.feedback, queued: this.queued };
				untrack(() => storage.set(this.#key, saved.text.trim() || saved.refs.length || saved.feedback ? JSON.stringify(saved) : null));
			});
			// Refine is only there while a prototype's round is.
			$effect(() => {
				if (this.mode === "refine" && !this.place?.refine) untrack(() => (this.mode = "work"));
			});
			$effect(() => {
				const on = () => {
					this.online = true;
					if (this.queued) void this.send();
				};
				const off = () => (this.online = false);
				window.addEventListener("online", on);
				window.addEventListener("offline", off);
				return () => {
					window.removeEventListener("online", on);
					window.removeEventListener("offline", off);
				};
			});
		});
	}

	dispose(): void {
		this.#stop();
		this.dictation.stop();
	}

	get #key(): string {
		return `yard:work:${this.session.user.id}:${this.session.workspace!.id}`;
	}

	#restore(): void {
		const raw = storage.get(this.#key);
		if (!raw) return;
		try {
			const saved = JSON.parse(raw) as Saved;
			this.text = saved.text ?? "";
			this.mode = saved.mode ?? "work";
			this.specFirst = !!saved.specFirst;
			this.refs = Array.isArray(saved.refs) ? saved.refs : [];
			this.feedback = saved.feedback && Array.isArray(saved.feedback.ids) && saved.feedback.ids.length ? saved.feedback : null;
			this.queued = !!saved.queued;
		} catch {
			// A broken draft is dropped.
		}
	}

	// ── The page and the dock ────────────────────────────────────────────

	/** A page lends itself while it is on screen; the returned function takes it back. */
	usePlace(place: WorkPlace): () => void {
		this.place = place;
		if (place.refine && !this.text.trim()) this.mode = "refine";
		return () => {
			if (this.place === place) this.place = null;
		};
	}

	/** A composer on the page itself (Home): ⌘J goes to it. */
	useInline(field: HTMLTextAreaElement): () => void {
		// Called from an effect: reading the list there too would make the effect depend on what it writes.
		untrack(() => (this.inline = [...this.inline, field]));
		return () => untrack(() => (this.inline = this.inline.filter((other) => other !== field)));
	}

	/**
	 * ⌘J, "Start work" and a row's "Start work": the dock opens (or comes back, or takes the focus) with `refs` added.
	 * With a composer on the page itself, that one takes the focus instead.
	 */
	open(refs: WorkRef[] = []): void {
		for (const ref of refs) this.add(ref);
		const inline = this.inline[0];
		if (inline) {
			requestAnimationFrame(() => inline.focus());
			return;
		}
		this.dock = "open";
		requestAnimationFrame(() => this.field?.focus());
	}

	/**
	 * "Write spec" (the palette, `/spec` in a chat, a row of the guide) and "Start work" on feedback: the composer opens
	 * in a mode, with what to start from. Feedback replaces the draft's words, which were about something else.
	 */
	start(opts: { mode: WorkMode; specFirst?: boolean; text?: string; refs?: WorkRef[]; feedback?: WorkFeedback }): void {
		this.mode = opts.mode;
		if (opts.specFirst !== undefined) this.specFirst = opts.specFirst;
		this.direct = null;
		if (opts.text) this.text = opts.text;
		if (opts.feedback) this.feedback = opts.feedback;
		this.open(opts.refs);
	}

	/**
	 * "Start work" on a ticket: the composer opens on the ticket's words and context, and the project it makes is the
	 * task's. Answers that project, or null once the draft is closed, discarded or started again for something else.
	 */
	startTask(task: string | null, opts: { text: string; refs: WorkRef[]; suggested?: WorkRef[]; specFirst?: boolean; agent?: { provider: string; model: string | null } | null; runnerId?: string | null }): Promise<TaskStarted> {
		this.#taskDone(null);
		this.reset();
		this.origin = task ? { task } : null;
		this.suggested = opts.suggested ?? [];
		if (opts.agent && this.agent.agents.some((agent) => agent.id === opts.agent!.provider)) this.agent.select(opts.agent.provider, opts.agent.model ?? "");
		// The ticket's "Runs on"; unset, the workspace's machine.
		this.machine.pick(opts.runnerId ?? null);
		const made = new Promise<TaskStarted>((resolve) => (this.#taskWaiter = resolve));
		this.start({ mode: "work", specFirst: opts.specFirst, text: opts.text, refs: opts.refs });
		return made;
	}

	#taskDone(made: TaskStarted): void {
		const waiter = this.#taskWaiter;
		this.#taskWaiter = null;
		waiter?.(made);
	}

	minimise(): void {
		if (this.dock === "open") this.dock = "minimised";
	}

	close(): void {
		this.dock = "closed";
		this.#taskDone(null);
	}

	/** The dock or a composer on the page is there to take what is added ("Add to the open composer"). */
	get showing(): boolean {
		return this.dock === "open" || this.inline.length > 0;
	}

	// ── What it reads ────────────────────────────────────────────────────

	has(ref: Pick<WorkRef, "kind" | "id" | "ref">): boolean {
		return this.refs.some((other) => refKey(other) === refKey(ref));
	}

	add(ref: WorkRef): void {
		if (!this.has(ref)) this.refs = [...this.refs, ref];
		this.#preselect(ref);
	}

	/**
	 * The context box: what was dropped on it, added from anywhere ("Add to context"). Refs become chips, words are quoted
	 * into the text, files from the computer are attached. Says so unless `quiet`.
	 */
	gather(refs: readonly WorkRef[], quotes: readonly { label: string; text: string }[] = [], files: readonly File[] = [], quiet = false): void {
		for (const ref of refs) this.add(ref);
		const said = quotes.map((quote) => quote.text.trim()).filter(Boolean);
		if (said.length) this.text = [this.text.trim(), ...said.map((text) => text.split("\n").map((line) => `> ${line}`).join("\n"))].filter(Boolean).join("\n\n");
		if (files.length) this.attach([...files]);
		const count = refs.length + said.length + files.length;
		if (!quiet && count) this.session.toast(count === 1 ? "Added to your context" : `${count} added to your context`);
	}


	/** A branch or pull request that arrives as a chip is where the project starts: "existing branch", set to it. */
	#preselect(ref: WorkRef): void {
		const repoId = ref.repoId ?? (ref.kind === "repo" ? ref.id : undefined);
		const at = ref.kind === "repo" ? ref.ref : undefined;
		if (!repoId || !at || at.type === "commit") return;
		if (at.type === "branch" || !/^\d+$/.test(at.name)) {
			this.branchChoices.set(repoId, { kind: "existing", branch: at.name });
			return;
		}
		// A pull request named by its number: its branch is read from the repository's open pull requests.
		this.branchChoices.set(repoId, { kind: "existing", branch: "" });
		void this.branchChoices.load(repoId).then(() => {
			const pull = this.branchChoices.list(repoId).pulls.find((entry) => entry.number === (at.number ?? Number(at.name)));
			if (pull) this.branchChoices.set(repoId, { kind: "existing", branch: pull.branch });
		});
	}

	/** "Add this doc": the doc, and the repositories it has selected as repository chips. */
	addDoc(): void {
		const doc = this.place?.doc;
		if (!doc) return;
		this.add({ kind: "doc", id: doc.id, label: doc.title || "Untitled" });
		for (const repo of doc.repos()) this.add(repo);
	}

	/**
	 * The canvas selection, as refs that are not chips already. Only the page's own bar (a composer on the page) reads
	 * it: the dock opened from the nav or ⌘J attaches nothing the page has.
	 */
	get #selected(): WorkRef[] {
		if (this.inline.length === 0) return [];
		const keys = new Set(this.refs.map(refKey));
		return (this.place?.selection?.() ?? []).filter((ref) => !keys.has(refKey(ref)));
	}

	/** Every ref the message reads: what the person added and the canvas selection. Sidebar pins are never in it. */
	get context(): WorkRef[] {
		return [...this.refs, ...this.#selected];
	}

	remove(key: string): void {
		if (key === FEEDBACK_CHIP) {
			this.feedback = null;
			return;
		}

		const selected = this.#selected.find((ref) => refKey(ref) === key);
		if (selected) return this.place?.deselect?.(selected.id);
		this.refs = this.refs.filter((ref) => refKey(ref) !== key);
	}

	/** What the context picker answered for blocks: the block chips anew. */
	setBlocks(blocks: WorkRef[]): void {
		this.refs = [...this.refs.filter((ref) => ref.kind !== "block"), ...blocks];
	}

	/** What the context selector answered: every chip of the context, as it was chosen. */
	setRefs(refs: WorkRef[]): void {
		this.refs = [...refs];
	}


	/** Work makes a project: a repository chip carries its branch. */
	get #makesProject(): boolean {
		return this.mode === "work";
	}

	/** Ask and Investigate only read the repositories: a repository chip carries the branch it reads. */
	get #reads(): boolean {
		return this.mode === "ask" || this.mode === "investigate";
	}

	/** A mounted repository that is there to check out (not one whose clone failed). */
	#mountedRepo(repoId: string | undefined) {
		if (!repoId) return null;
		const mounted = sourcesOf(this.session.workspace!.id).repos.find((entry) => entry.repo.id === repoId);
		return mounted && mounted.status !== "error" ? mounted : null;
	}

	/** A mounted repository a project would get a worktree of (not one marked read-only). */
	#worktreeRepo(repoId: string | undefined) {
		const mounted = this.#mountedRepo(repoId);
		return mounted && !mounted.readOnly ? mounted : null;
	}

	/**
	 * The branch kinds the mode offers for a repository: Work all four (a repository the workspace marks read-only only
	 * `readonly`), Ask and Investigate the branch to read, and
	 * Prototype and Refine none.
	 */
	branchKinds(repoId?: string): ProjectBranchKind[] {
		const readOnly = !!repoId && !!this.#mountedRepo(repoId)?.readOnly;
		if (this.#reads) return ["readonly"];
		if (this.mode === "work") return readOnly ? ["readonly"] : ALL_BRANCH_KINDS;

		return [];
	}

	/** The branch or pull request a chip of the repository came in at (dropped from a branch row, named by a doc). */
	#refOf(repoId: string): WorkRef["ref"] {
		return this.context.find((ref) => ref.kind === "repo" && (ref.repoId ?? ref.id) === repoId && ref.ref)?.ref;
	}

	branchLabel(repoId: string): string {
		const choice = this.branchChoices.of(repoId);
		const main = this.#mountedRepo(repoId)?.branch ?? "main";
		if (choice.kind === "readonly") {
			// Reading: the branch itself. A chip that came in at a ref reads it until another branch is picked.
			const came = this.#refOf(repoId);
			if (this.#reads) return choice.branch || (came ? (came.type === "pr" ? `PR #${came.number ?? came.name}` : came.name) : main);
			return choice.branch && choice.branch !== main ? `read-only at ${choice.branch}` : "read-only";
		}
		if (choice.kind === "new") return `new from ${main}`;
		if (choice.kind === "from") return choice.branch ? `new from ${choice.branch}` : "pick a branch";
		return choice.branch || "pick a branch";
	}

	/** The branch a read-only checkout of the repository reads: the one picked, else the one its chip came in at; none for the workspace's. */
	#readBranch(repoId: string): string | undefined {
		const choice = this.branchChoices.of(repoId);
		if (choice.kind !== "readonly") return undefined;
		if (choice.branch) return choice.branch;
		const came = this.#refOf(repoId);
		return came?.type === "branch" ? came.name : came?.type === "pr" ? came.name : undefined;
	}

	/**
	 * The context as Ask and Investigate send it: a repository read at a branch picked on its chip is that repository at
	 * that branch (`repo.ref`); one picked back to the workspace's branch is the repository as it is.
	 */
	#readContext(context: WorkRef[]): WorkRef[] {
		if (!this.#reads) return context;
		const picked = (repoId: string) => {
			const choice = this.branchChoices.of(repoId);
			return choice.kind === "readonly" ? choice.branch : "";
		};
		return readRefs(context, picked, (repoId) => this.#mountedRepo(repoId)?.branch);
	}

	get chips(): ComposerChip[] {
		const open = this.branchChoices.open?.repoId;
		const reads = this.#reads;
		const chipOf = (ref: WorkRef): ComposerChip => {
			// A repository (or something in one) keeps its branch picker wherever it came from: `@`, a drop or the picker.
			// Reading, only a repository's own chip has it: the branch is what is read of the whole repository.
			const repoId = ref.repoId ?? (ref.kind === "repo" ? ref.id : undefined);
			const picks = !!repoId && (!reads || isRepoChip(ref)) && this.branchKinds(repoId).length > 0 && !!this.#mountedRepo(repoId);
			const branch = picks ? { branch: { label: this.branchLabel(repoId!), open: open === repoId, reading: reads } } : {};
			return { id: refKey(ref), label: ref.label || "Untitled", icon: REF_ICON[ref.kind], kind: ref.kind === "repo" ? "repo" : undefined, ...branch };
		};
		const feedback: ComposerChip[] = this.feedback ? [{ id: FEEDBACK_CHIP, label: this.feedback.label, kind: "Feedback", icon: "message-square-text" }] : [];
		return [...feedback, ...this.context.map(chipOf)];
	}

	showBranch(key: string, anchor: HTMLElement): void {
		const ref = this.context.find((other) => refKey(other) === key);
		const repoId = ref?.repoId ?? (ref?.kind === "repo" ? ref.id : undefined);
		if (!repoId) return;
		// A chip that came in at a branch reads it: the picker opens on it.
		const came = this.#refOf(repoId);
		const choice = this.branchChoices.of(repoId);
		if (this.#reads && choice.kind === "readonly" && !choice.branch && came && came.type !== "commit") this.branchChoices.set(repoId, { kind: "readonly", branch: came.name });
		this.branchChoices.show(repoId, anchor);
	}

	/** The repositories in the context whose existing branch is still to be picked. */
	get missingBranch(): string[] {
		if (!this.#makesProject) return [];
		const unfinished = new Set(this.branchChoices.unfinished);
		return this.contextRepoIds.filter((id) => unfinished.has(id)).map((id) => this.#mountedRepo(id)?.repo.fullName ?? id);
	}

	get contextRepoIds(): string[] {
		return [...new Set(this.context.flatMap((ref) => ((ref.kind === "repo" || ref.kind === "block") && (ref.repoId ?? (ref.kind === "repo" ? ref.id : undefined))) || []))];
	}

	/** The repositories the context names, each in the mode the workspace has it in. */
	get contextRepos(): { repoId: string; mode: "worktree" | "readonly" }[] {
		const mounted = sourcesOf(this.session.workspace!.id).repos;
		return this.contextRepoIds.map((repoId) => ({ repoId, mode: mounted.find((entry) => entry.repo.id === repoId)?.readOnly ? "readonly" : "worktree" }));
	}

	// ── @ and Attach ─────────────────────────────────────────────────────

	/** `@` offers the person's sidebar pins, then the page's docs and blocks, then everything under Resources (Recent first), then the files. */
	get mentions(): ResourceMention[] {
		const resources = this.session.resources?.();
		// Pins are bookmarks, not context: `@` lists them first so adding one on purpose is quick.
		const pinned = this.session.pins.live.map((ref): ResourceMention => ({ id: refKey(ref), label: ref.label || "Untitled", group: "Pinned", icon: REF_ICON[ref.kind], ref }));
		// Without a sidebar (a page in a pane), the repositories at least.
		const repos = resources ? [] : sourcesOf(this.session.workspace!.id).repos.map((mounted): ResourceMention => ({ id: `repo:${mounted.repo.id}`, label: mounted.repo.fullName, group: "Repos", icon: "book-marked", ref: { kind: "repo", id: mounted.repo.id, repoId: mounted.repo.id, label: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName } }));
		return resourceMentions(resources, { first: [...pinned, ...(this.place?.mentions?.() ?? []), ...repos] });
	}

	mention(id: string): void {
		const found = this.mentions.find((item) => item.id === id);
		if (found) this.add(found.ref);
	}

	/** An `@file`: it goes with the message, as an attachment. */
	mentionFile(path: string): void {
		this.files.mention(path);
	}

	attach(files: File[]): void {
		this.files.attach(files);
	}

	retryAttachment(id: string): void {
		this.files.retry(id);
	}

	removeAttachment(id: string): void {
		this.files.remove(id);
	}

	async screenshot(): Promise<void> {
		if (!(await this.files.screenshot())) this.session.toast("No screenshot: the screen was not shared.", "error");
	}

	dictate(): void {
		this.dictation.toggle((phrase) => (this.text = appendDictated(this.text, phrase)));
	}

	// ── Where it goes ────────────────────────────────────────────────────

	/**
	 * The document a request from here starts from (its blocks): the one on screen while the draft lends a
	 * page (a canvas, or a document of docs kept apart), else the workspace's own (null).
	 */
	get #sheetId(): string | null {
		return this.place ? this.session.sheetId : null;
	}

	get modes(): WorkMode[] {
		// Ask is gone from the menu: a question is written in the workspace chat (or a doc's chat column). The canvas's
		// "Ask the agent" still sends as `ask`, which goes there.
		const all: WorkMode[] = this.#options.modes ?? (this.place?.refine ? ["work", "prototype", "investigate", "refine"] : ["work", "prototype", "investigate"]);
		// Prototype is the Prototypes mod's: with it off here, the menu and `/prototype` leave it out.
		return this.session.featuresOff?.().has("prototypes") ? all.filter((mode) => mode !== "prototype") : all;
	}

	get placeholder(): string {
		switch (this.mode) {
			case "ask":
				return "Ask about what you added, or anything in the workspace";
			case "prototype":
				return "What should the prototype show?";

			case "investigate":
				return "What should be found out?";
			case "refine":
				return "An overall comment for the next round (optional)";
			default:
				return "What do you want to work on?";
		}
	}

	get specifySummary(): string {
		const context = this.context;
		return prefsSummary(this.prefs, context.length ? context.map((ref) => ref.label).slice(0, 3).join(", ") : "your message");
	}

	// ── Sending ──────────────────────────────────────────────────────────

	/** Why nothing can be started right now; null when it can. */
	get blocked(): string | null {
		const session = this.session;
		if (session.workspace?.role === "viewer") return "Viewers cannot start work.";
		if (!session.runnerOnline) return "The computer is offline, so nothing can be started right now.";
		if (this.missingBranch.length) return `Pick the branch for ${this.missingBranch.join(", ")}, or go back to a new branch.`;
		return null;
	}

	get #uploading(): boolean {
		return this.files.uploading;
	}

	/** Making it with nothing said is what is asked (Create empty). */
	protected empty = false;

	/** The repositories it starts in: those the context names. */
	protected get repoList(): { repoId: string; mode: "worktree" | "readonly" }[] {
		return this.contextRepos;
	}

	/** Start and stay here: the project starts as Start makes it, and the page on screen stays (a toast opens it). */
	protected stay = false;

	async startHere(): Promise<boolean> {
		this.mode = "work";
		this.stay = true;
		try {
			return await this.send();
		} finally {
			this.stay = false;
		}
	}

	/** Create empty, and Start later: the project and its worktrees, and no agent turn until the first message. */
	async createEmpty(): Promise<boolean> {
		this.mode = "work";
		this.empty = true;
		try {
			return await this.send();
		} finally {
			this.empty = false;
		}
	}

	get canSend(): boolean {
		if (this.busy || this.#uploading || this.blocked) return false;
		if (this.empty) return true;
		const files = this.attachments.some((item) => !!item.path);
		// A spec block is the request itself: nothing more needs writing.
		return !!this.text.trim() || files || (this.mode === "work" && !!this.origin?.specBlockId) || this.mode === "refine" || (this.mode === "ask" && this.context.length > 0);
	}

	/** What was typed. The mode stays what it is: what is written never picks it. */
	type(value: string): void {
		this.text = value;
	}

	/** A mode picked by hand. */
	choose(mode: WorkMode): void {
		this.mode = mode;
	}

	reset(): void {
		this.text = "";
		this.origin = null;
		this.refs = [];
		this.suggested = [];
		this.feedback = null;
		this.files.clear();
		this.specifyOpen = false;
		this.prefs = { also: [] };

		this.queued = false;

		this.branchChoices.reset();
	}

	/** A suggested chip, added. */
	take(key: string): void {
		const ref = this.suggested.find((one) => refKey(one) === key);
		if (!ref) return;
		this.suggested = this.suggested.filter((one) => one !== ref);
		this.add(ref);
	}

	/** `/discard`. */
	discard(): void {
		this.reset();
		this.#taskDone(null);
	}

	get #message(): WorkSend {
		const context = this.context;
		return {
			text: this.text.trim(),
			given: sendContext(this.#readContext(context), this.attachments.flatMap((item) => item.path ?? [])),
			blocks: context.filter((ref) => ref.kind === "block" || ref.kind === "prototype").map((ref) => ({ sheetId: ref.sheetId ?? null, blockId: ref.id })),
			docIds: context.filter((ref) => ref.kind === "doc").map((ref) => ref.id),
			attachments: this.attachments.flatMap((item) => item.path ?? []),
			choice: this.agent.choice,
			prefs: this.prefs,
		};
	}

	/** Sends in the mode picked, and goes to what it made. Offline, the draft is kept and sent once the connection is back. */
	async send(): Promise<boolean> {
		if (!this.canSend && !this.queued) return false;
		if (!this.online) {
			this.queued = true;
			this.session.toast("Offline: kept as a draft, sent when you're back.");
			return false;
		}
		this.busy = true;
		try {
			const sent = await this.#route(this.#message);
			if (sent) {
				this.reset();
				if (this.dock === "open") this.dock = "closed";
			}
			return sent;
		} catch (err) {
			this.session.toast(errorText(err), "error");
			return false;
		} finally {
			this.busy = false;
		}
	}

	/**
	 * One project or prototype per item, one after another, each with the item's words and entries and everything else
	 * the draft holds (the mode, Write spec, the model, the chips, the files). Only Work and Prototype. Answers the items
	 * that could not be made; the draft is reset once all were.
	 */
	async sendEach(items: WorkSendItem[], progress?: (done: number) => void): Promise<{ failed: WorkSendItem[]; error: string | null }> {
		if (this.busy || this.#uploading || this.blocked || (this.mode !== "work" && this.mode !== "prototype")) return { failed: items, error: this.blocked };
		this.busy = true;
		const base = this.#message;
		const failed: WorkSendItem[] = [];
		let error: string | null = null;
		try {
			for (const [index, item] of items.entries()) {
				progress?.(index);
				try {
					if (!(await this.#route({ ...base, text: item.text.trim() }, item.feedback))) failed.push(item);
				} catch (err) {
					error ??= errorText(err);
					failed.push(item);
				}
			}
			progress?.(items.length);
			if (failed.length === 0) this.reset();
			return { failed, error };
		} finally {
			this.busy = false;
		}
	}

	/** A prototype's request as the library takes it: the words with what the chips name, its blocks and Specify. */
	prototypeOrder(message: WorkSend, feedback: WorkFeedback | null = this.feedback): PrototypeOrder {
		const prefs = message.prefs;
		return {
			what: this.#withNames(message.text),
			links: message.blocks.map((block) => block.blockId),
			prefs: { ...(prefs.kind ? { kind: prefs.kind } : {}), ...(prefs.directions ? { directions: prefs.directions } : {}), ...(prefs.look ? { look: prefs.look } : {}), ...(prefs.also.length ? { also: prefs.also } : {}) } as never,
			...(feedback ? { feedbackEntryIds: feedback.ids } : {}),
		};
	}

	async #route(message: WorkSend, feedback: WorkFeedback | null = this.feedback): Promise<boolean> {
		const place = this.place;
		switch (this.mode) {
			case "ask":
				if (place?.ask) return place.ask(message);
				// A question with no place of its own goes to a new workspace chat, which opens.
				return this.#workspaceChat(message);
			case "work":
				return this.#project(message, feedback);

			case "prototype":
				if (message.text.length < 3) {
					this.session.toast("Say what the prototype should show.");
					return false;
				}
				// A prototype is made in the prototype library, never on a canvas: a doc's page makes it in its own library
				// and places it in the doc; anywhere else the Prototypes page makes it and lists it (from feedback, it lists
				// it on the entries too).
				// A page that lists what it makes on the entries itself (the Feedback page's dialog) makes it there.
				if (place?.prototype && (!feedback || place.takesFeedback)) return place.prototype(message, this.prototypeOrder(message, feedback));
				this.session.prototypeRequest = this.prototypeOrder(message, feedback);
				await goto(`${this.#base}/prototypes`);
				return true;
			case "investigate":
				return this.#investigate(message);
			case "refine":
				return place?.refine ? place.refine.send(message.text, message.attachments) : false;
		}
	}

	get #base(): string {
		return `/${this.session.orgSlug}/w/${this.session.slug}`;
	}

	/** What the chips name that a request cannot carry as ids (projects, research, monitors, a canvas), said in its words. */
	#withNames(text: string): string {
		const named = this.context.filter((ref) => ["project", "research", "canvas", "monitor", "chat"].includes(ref.kind));
		return named.length ? `${text}\n\nContext: ${named.map((ref) => `${ref.kind} "${ref.label}"`).join(", ")}` : text;
	}

	async #workspaceChat(message: WorkSend): Promise<boolean> {
		if (!message.text && !this.context.length) return false;
		const text = this.#withNames(message.text || "Look at what I added.").slice(0, WORK_TEXT_MAX);
		const id = await this.session.askInWorkspaceChat(text, { context: contextFields(message.given), attachments: message.attachments, choice: message.choice });
		// The workspace agent chat is an agent DM of Chat (W37), at its new address.
		if (id) await goto(`/${this.session.orgSlug}/chat/agent/${encodeURIComponent(id)}`);
		return !!id;
	}

	async #project(message: WorkSend, feedback: WorkFeedback | null = this.feedback): Promise<boolean> {
		if (!message.text && !this.context.length && !this.empty) return false;
		const session = this.session;
		// Everything in the context is linked to the project. The page on screen only gives the document whose selected
		// blocks come along, and the doc on screen is kept as its source when it is a chip.
		const sheetId = this.#sheetId;
		const sourceDoc = this.place?.doc ? this.context.find((ref) => ref.kind === "doc" && ref.id === this.place!.doc!.id) : undefined;
		const linkedItems = this.context.flatMap((ref): NonNullable<CreateContainerInput["linkedItems"]> => {
			const kind = ref.kind === "file" ? "file" : ref.kind === "doc" || ref.kind === "prototype" || ref.kind === "project" || ref.kind === "research" ? ref.kind : null;
			if (!kind) return [];
			return [{ kind, id: kind === "file" ? (ref.path ?? ref.id) : ref.id, label: ref.label.slice(0, 200) }];
		});
		const body: CreateContainerInput = {
			// From a spec block, nothing written: the spec is the request.
			instructions: this.#withNames(message.text || (this.empty || this.origin?.specBlockId ? "" : "Work from the context.")).slice(0, WORK_TEXT_MAX),
			// Docs, blocks of any tab and files are given as themselves: the project gets their files and what they depend on.
			...contextFields(message.given),
			start: !this.empty,
			flow: this.specFirst ? "spec" : "direct",
			...(this.mode === "ask" ? {} : { checkoutMode: this.directOn ? ("direct" as const) : ("worktree" as const) }),
			blockIds: [],
			...(sheetId ? { sheetId } : {}),
			...(sourceDoc ? { docId: sourceDoc.id } : {}),
			...(linkedItems.length ? { linkedItems } : {}),
			// Ask only reads: each repository is a read-only checkout, at the branch picked on its chip.
			repos: projectRepos(this.repoList, (repoId) => (this.mode === "ask" ? { mode: "readonly" as const, ...(this.#readBranch(repoId) ? { branch: this.#readBranch(repoId) } : {}) } : this.branchChoices.body(repoId))),
			attachments: message.attachments,
			...(this.agent.body as Pick<CreateContainerInput, "provider" | "model" | "effort">),
			...this.machine.body,
		};
		const origin = this.origin;
		if (origin) {
			// Blocks made on another project's canvas are copied to the workspace canvas first, under the same ids.
			if (origin.syncFrom?.blockIds.length && !(await session.containerState!.syncBack(origin.syncFrom.id, origin.syncFrom.blockIds)))
				throw new Error(`The blocks made in "${origin.syncFrom.title}" could not be copied to the workspace canvas. ${session.containerState!.error ?? ""}`.trim());
			if (origin.blockIds?.length) body.blockIds = [...new Set([...body.blockIds, ...origin.blockIds])];
			if (origin.specBlockId) body.specBlockId = origin.specBlockId;
			if (origin.sheetId && !body.sheetId) body.sheetId = origin.sheetId;
			if (origin.fromChat) body.fromChat = origin.fromChat;
			if (origin.title && !message.text && this.empty) body.title = origin.title;
			// A pull request's repository works on its own branch, which the API finds from the number.
			const pull = origin.pull;
			if (pull) body.repos = [...(body.repos ?? []).filter((repo) => repo.repoId !== pull.repoId), { repoId: pull.repoId, mode: "worktree", pull: pull.number }];
		}
		const container = await session.containerState!.create(body);
		if (!container) throw new Error(session.containerState!.error ?? "The project could not be created.");
		this.origin = null;
		// Proposed on a chat's spec card: that card (and only that one) says it was created.
		if (origin?.fromChat) session.specCreated(origin.fromChat, container);
		// Awaited, so a page that reloads its entries once this resolves (the Feedback dialog) lists the project.
		if (feedback) await this.#linkFeedback(feedback.ids, container.id);
		// Started on a ticket: the project is the task's, and the ticket hears which one it is.
		if (origin?.task) {
			const linked = await api.PATCH("/v1/tasks/{id}", { params: { path: { id: origin.task } }, body: { containerId: container.id } }).catch(() => null);
			if (!linked || linked.error) session.toast("The project was made, but the ticket could not be linked to it.", "error");
		}
		// A frame that started it (`yard.start`) hears which project it made.
		this.#taskDone({ id: container.id, slug: container.slug });
		if (this.place?.onproject) this.place.onproject(container);
		else if (this.stay) {
			session.toast(`Project "${container.title}" started.`, "default", { label: "Open project", run: () => session.openContainer(container.id, container.slug) });
		} else if (feedback && container.flow === "direct" && session.view === "feedback") {
			// "Start work" from the inbox: it stays open, to go on with the next entry; the entry lists the project.
			const next = container.unstarted ? "its agent starts with your first message or spec.md edit" : "its agent starts working once it is set up";
			session.toast(`Project "${container.title}" made: ${next}.`, "default", { label: "Open project", run: () => session.openContainer(container.id, container.slug) });
		} else {
			session.openTabs?.made(`project:${container.slug}`);
			session.openContainer(container.id, container.slug);
		}
		return true;
	}

	async #linkFeedback(ids: string[], containerId: string): Promise<void> {
		if (await recordFeedbackLinks(ids, { kind: "project", id: containerId })) this.feedbackLinked++;
		else this.session.toast(`The project was made, but the feedback ${ids.length > 1 ? "entries" : "entry"} could not be told about it.`, "error");
	}

	async #investigate(message: WorkSend): Promise<boolean> {
		if (!message.text) return false;
		const session = this.session;
		const made = await unwrap(
			api.POST("/v1/workspaces/{ws}/investigations", {
				params: { path: { ws: session.workspace!.id } },
				body: { question: this.#withNames(message.text), ...contextFields(message.given), repos: this.repoList.map((repo) => ({ repoId: repo.repoId, mode: "readonly" as const })), attachments: message.attachments, ...(this.agent.body as object) },
			}),
		);
		await session.sheets?.load();
		// Its doc opens (one answered on a tab, by an older API, opens the tab).
		await goto(investigationHref(this.#base, { sheetId: made.sheetId, docId: made.docId ?? null }, session.sheets));
		return true;
	}
}

const FEEDBACK_CHIP = "feedback";


const REF_ICON: Record<WorkRef["kind"], ComposerChip["icon"]> = {
	action: "zap",
	conversation: "chat",
	goal: "target",
	doc: "file-text",
	prototype: "grid",
	project: "layers",
	research: "search",
	entity: "puzzle",
	canvas: "grid",
	block: "note",
	monitor: "activity",
	file: "paperclip",
	repo: "branch",
	chat: "chat",
};
