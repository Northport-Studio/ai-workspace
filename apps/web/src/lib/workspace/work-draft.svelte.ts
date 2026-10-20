/**
 * Starting work: the one draft of a workspace, behind every work composer (the dock ⌘J opens, Home's, the board's
 * bar, a doc's and a prototype's page). Made once by the workspace layout, so what is written survives moving
 * around the workspace.
 *
 * - **What it starts** is its mode: Ask answers in a chat, Work makes a project (with `specFirst`, one that writes
 *   its spec before any code), Goal sets a goal (its agent interviews, designs and builds in stages), Prototype makes a
 *   prototype, Investigate opens an investigation, and Refine makes an open prototype's next round.
 * - **What it reads** is the chips: docs, prototypes, projects, research, blocks, the board, a monitor, files and
 *   repositories, added with `+`, `@`, a drop or a page's "Add this doc". Nothing is added by itself but the pinned
 *   blocks of the target board (chips, all in until unselected). A page's own "Start work" adds that page's item;
 *   the dock never offers the doc on screen. The board's bar also reads the canvas selection, as chips of its own.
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
import { pendingGoalPlacement } from "#lib/canvas/goal-placement.svelte.ts";
import { refOfPin } from "#lib/state/pins.ts";
import { refKey, type ComposerAttachment, type ComposerChip, type ComposerPrefs, type ComposerRef, type GoalAlwaysAskItem, type GoalAutonomyValue, type WorkMode, type WorkRef } from "@yard/shared/ui";
import { DEFAULT_ALWAYS_ASK } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { recordFeedbackLinks } from "#lib/feedback/made.ts";
import { AgentChoiceState, workspaceAgent } from "#lib/chat/agent-choice.svelte.ts";
import type { AgentChoice } from "#lib/chat/chat.svelte.ts";
import { appendDictated, Dictation } from "#lib/chat/dictation.svelte.ts";
import { captureScreen } from "#lib/chat/screen-capture.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { BranchChoices } from "#lib/container/branch-choice.svelte.ts";
import type { ContainerDto, CreateContainerInput } from "#lib/state/containers.svelte.ts";
import type { CreateGoalBody } from "#lib/state/goals.svelte.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { uploadFile } from "#lib/uploads.ts";
import { projectRepos } from "./request-repos.ts";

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

/** What the sent message carries besides its words. */
export interface WorkSend {
	text: string;
	/** Blocks, by tab. */
	blocks: { sheetId: string | null; blockId: string }[];
	/** Docs, whole. */
	docIds: string[];
	/** Canvases (sheets of kind `canvas`), whole. */
	canvasIds?: string[];
	/** Uploaded files, by workspace path. */
	attachments: string[];
	/** Pinned blocks the person unselected. */
	excludedPins?: string[];
	choice: AgentChoice;
	prefs: ComposerPrefs;
	/** Into the running turn of the chat it goes to. */
	steer?: boolean;
}

/**
 * The page on screen, as the draft needs it: a board's doc, its overview or a prototype's page. Each part is optional:
 * what a page leaves out is done the workspace's way.
 */
export interface WorkPlace {
	/** The board on screen: the default target. */
	boardId: string;
	/** The doc on screen: its own "Start work" adds it (`addDoc`). */
	doc?: { id: string; title: string; repos: () => WorkRef[] } | null;
	/** What a doc says, sent with a project's instructions (a project cannot open the board's doc). */
	docText?: (docId: string) => string;
	/** The canvas selection (the board's bar): chips that come and go with it. */
	selection?: () => WorkRef[];
	deselect?: (id: string) => void;
	/** `@` offers these besides the files: the board's docs and blocks. */
	mentions?: () => (ComposerRef & { ref: WorkRef })[];
	/** Ask in the page's chat column. */
	ask?: (send: WorkSend) => Promise<boolean>;
	/** Make the prototype on the page's canvas. */
	prototype?: (send: WorkSend) => Promise<boolean>;
	/** A prototype's page with a round open: Refine, and its chip ("Round 24 · 6 comments"). */
	refine?: { chip: () => string; send: (text: string, attachments: string[]) => Promise<boolean> } | null;
	/** A project was made from here: the page shows it (a tab of its chat column). */
	onproject?: (container: ContainerDto) => void;
}

type Attachment = ComposerAttachment & { path?: string };

interface Saved {
	text: string;
	mode: WorkMode;
	specFirst: boolean;
	refs: WorkRef[];
	feedback?: WorkFeedback | null;
	queued?: boolean;
}

/** The feedback entries a draft was started from: what it makes is listed on each. */
export interface WorkFeedback {
	ids: string[];
	/** The chip: the entry's headline, or "3 entries". */
	label: string;
}

export class WorkDraft {
	text = $state("");
	mode = $state<WorkMode>("work");
	/** Work mode: the project writes its spec before any code. */
	specFirst = $state(false);
	/** The context, in the order it was added. */
	refs = $state.raw<WorkRef[]>([]);
	attachments = $state.raw<Attachment[]>([]);
	/** The feedback entries it was started from; null when none. */
	feedback = $state.raw<WorkFeedback | null>(null);
	/** Counts the projects and prototypes listed on feedback entries from here, so an open inbox loads them again. */
	feedbackLinked = $state(0);
	/** Prototype mode's "Specify": open, and the preferences of this run. */
	specifyOpen = $state(false);
	prefs = $state<ComposerPrefs>({ also: [] });
	/** Goal mode: what its agent always asks about, also on autopilot. */
	alwaysAsk = $state.raw<GoalAlwaysAskItem[]>(DEFAULT_ALWAYS_ASK.map((item) => ({ ...item })));
	/** Goal mode: open decisions wait for the person (`ask`) or the agent decides them (`autopilot`). */
	autonomy = $state<GoalAutonomyValue>("ask");
	/** Goal mode's Specify: the board the goal and its goal.md are made on; null is `target`. */
	goalBoard = $state<string | null>(null);
	busy = $state(false);
	online = $state(typeof navigator === "undefined" ? true : navigator.onLine);
	/** Kept while offline: sent when the connection is back. */
	queued = $state(false);

	/** The page on screen, while it lends itself (`usePlace`). */
	place = $state.raw<WorkPlace | null>(null);
	/** The floating dock: open, minimised to its pill, or closed. */
	dock = $state<"closed" | "open" | "minimised">("closed");
	/** Pinned blocks the person unselected: not sent with this draft (`excludedPins`). */
	excludedPins = $state.raw<string[]>([]);
	/** Sidebar pins (their keys) taken out of this compose session. They stay pinned. */
	excludedSidebar = $state.raw<string[]>([]);
	/** Composers on the page itself (Home): ⌘J focuses the first instead of opening the dock. */
	inline = $state.raw<HTMLTextAreaElement[]>([]);
	/** The dock's text box, to focus it again. */
	field: HTMLTextAreaElement | null = null;
	/** "+" or "A board" in Attach: the context picker is open. */
	picking = $state(false);
	/** "A repository" in Attach: the menu of repositories hangs from this. */
	repoMenu = $state<HTMLElement | null>(null);

	readonly agent: AgentChoiceState;
	readonly dictation: Dictation;
	/** Where a new project starts in each repository it gets a worktree of. */
	readonly branchChoices: BranchChoices;
	#seq = 0;
	#stop: () => void;

	constructor(readonly session: WorkspaceSession) {
		const workspace = session.workspace!;
		this.agent = workspaceAgent(session);
		void this.agent.load();
		this.dictation = new Dictation(() => session.workspace?.orgId ?? null);
		this.branchChoices = new BranchChoices(() => workspace.id);
		this.#restore();
		this.#stop = $effect.root(() => {
			$effect(() => {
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
		if (opts.text) this.text = opts.text;
		if (opts.feedback) this.feedback = opts.feedback;
		this.open(opts.refs);
	}

	minimise(): void {
		if (this.dock === "open") this.dock = "minimised";
	}

	close(): void {
		this.dock = "closed";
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

	/** A pinned branch or pull request is where its repository starts, until the person picks another. Run from an effect. */
	seedPinnedBranches(): void {
		for (const ref of this.sidebarPins) {
			const repoId = ref.repoId ?? (ref.kind === "repo" ? ref.id : undefined);
			if (repoId && ref.ref && !(repoId in this.branchChoices.choices)) this.#preselect(ref);
		}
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
		this.add({ kind: "doc", id: doc.id, label: doc.title || "Untitled", boardId: this.place!.boardId });
		for (const repo of doc.repos()) this.add(repo);
	}

	/** The pinned blocks of the target board that are still selected: chips of their own, all in unless unselected. */
	get pins(): { id: string; label: string }[] {
		const out = new Set(this.excludedPins);
		return this.session.pinnedIndex.entriesOn(this.target ?? undefined).filter(({ block }) => !out.has(block.id)).map(({ block, title }) => ({ id: block.id, label: title }));
	}

	/**
	 * The canvas selection, as refs that are not chips already. Only the board's own bar (a composer on the page) reads
	 * it: the dock opened from the nav or ⌘J attaches nothing the page has.
	 */
	get #selected(): WorkRef[] {
		if (this.inline.length === 0) return [];
		const keys = new Set(this.refs.map(refKey));
		return (this.place?.selection?.() ?? []).filter((ref) => !keys.has(refKey(ref)));
	}

	/** The sidebar's pinned items of this workspace that are not out of this compose session and not a chip already. */
	get sidebarPins(): WorkRef[] {
		const out = new Set(this.excludedSidebar);
		const have = new Set([...this.refs.map(refKey), ...this.pins.map((pin) => `block:${pin.id}`)]);
		return this.session.pins.list.map(refOfPin).filter((ref) => !out.has(refKey(ref)) && !have.has(refKey(ref)));
	}

	/** Every ref the message reads. */
	get context(): WorkRef[] {
		return [...this.refs, ...this.#selected, ...this.sidebarPins];
	}

	remove(key: string): void {
		if (key === FEEDBACK_CHIP) {
			this.feedback = null;
			return;
		}
		if (key.startsWith(PIN_PREFIX)) {
			this.excludedPins = [...new Set([...this.excludedPins, key.slice(PIN_PREFIX.length)])];
			return;
		}
		if (this.sidebarPins.some((ref) => refKey(ref) === key)) {
			this.excludedSidebar = [...new Set([...this.excludedSidebar, key])];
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

	/** What the context picker answered for canvases: the canvas chips anew. */
	setCanvases(canvases: WorkRef[]): void {
		this.refs = [...this.refs.filter((ref) => ref.kind !== "canvas"), ...canvases];
	}

	/** Work makes a project and Goal builds in its repositories: a repository chip carries its branch. */
	get #makesProject(): boolean {
		return this.mode === "work" || this.mode === "goal";
	}

	/** A mounted repository a project would get a worktree of (not one marked read-only). */
	#worktreeRepo(repoId: string | undefined) {
		if (!repoId) return null;
		const mounted = sourcesOf(this.session.workspace!.id).repos.find((entry) => entry.repo.id === repoId);
		return mounted && !mounted.readOnly ? mounted : null;
	}

	branchLabel(repoId: string): string {
		const choice = this.branchChoices.of(repoId);
		if (choice.kind === "new") return `new from ${this.#worktreeRepo(repoId)?.branch ?? "main"}`;
		return choice.branch || "pick a branch";
	}

	get chips(): ComposerChip[] {
		const open = this.branchChoices.open?.repoId;
		const chipOf = (ref: WorkRef): ComposerChip => {
			// A repository (or something in one) keeps its branch picker wherever it came from: a pin, a drop or the picker.
			const repoId = ref.repoId ?? (ref.kind === "repo" ? ref.id : undefined);
			const branch = this.#makesProject && repoId && this.#worktreeRepo(repoId) ? { branch: { label: this.branchLabel(repoId), open: open === repoId } } : {};
			return { id: refKey(ref), label: ref.label || "Untitled", icon: REF_ICON[ref.kind], kind: ref.kind === "repo" ? "repo" : undefined, ...branch };
		};
		const sidebar = new Set(this.sidebarPins.map(refKey));
		const members: ComposerChip[] = [...this.pins.map((pin): ComposerChip => ({ id: `${PIN_PREFIX}${pin.id}`, label: pin.label || "Untitled", icon: "note" })), ...this.sidebarPins.map(chipOf)];
		const group: ComposerChip[] = members.length ? [{ id: "pinned", label: `${members.length} Pinned`, icon: "pin", group: members }] : [];
		const feedback: ComposerChip[] = this.feedback ? [{ id: FEEDBACK_CHIP, label: this.feedback.label, kind: "Feedback", icon: "feedback" }] : [];
		return [...group, ...feedback, ...this.context.filter((ref) => !sidebar.has(refKey(ref))).map(chipOf)];
	}

	showBranch(key: string, anchor: HTMLElement): void {
		const ref = this.context.find((other) => refKey(other) === key);
		const repoId = ref?.repoId ?? (ref?.kind === "repo" ? ref.id : undefined);
		if (repoId) this.branchChoices.show(repoId, anchor);
	}

	/** The repositories in the context whose existing branch is still to be picked. */
	get missingBranch(): string[] {
		if (!this.#makesProject) return [];
		const unfinished = new Set(this.branchChoices.unfinished);
		return this.#repoIds.filter((id) => unfinished.has(id)).map((id) => this.#worktreeRepo(id)?.repo.fullName ?? id);
	}

	get #repoIds(): string[] {
		return [...new Set(this.context.flatMap((ref) => ((ref.kind === "repo" || ref.kind === "block") && (ref.repoId ?? (ref.kind === "repo" ? ref.id : undefined))) || []))];
	}

	/** The repositories the context names, each in the mode the workspace has it in. */
	get #repos(): { repoId: string; mode: "worktree" | "readonly" }[] {
		const mounted = sourcesOf(this.session.workspace!.id).repos;
		return this.#repoIds.map((repoId) => ({ repoId, mode: mounted.find((entry) => entry.repo.id === repoId)?.readOnly ? "readonly" : "worktree" }));
	}

	// ── @ and Attach ─────────────────────────────────────────────────────

	/** `@` offers the page's docs and blocks, then the repositories, then the files. */
	get mentions(): (ComposerRef & { ref: WorkRef })[] {
		const repos = sourcesOf(this.session.workspace!.id).repos.map((mounted) => ({ id: `repo:${mounted.repo.id}`, label: mounted.repo.fullName, group: "Repository", ref: { kind: "repo" as const, id: mounted.repo.id, repoId: mounted.repo.id, label: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName } }));
		return [...(this.place?.mentions?.() ?? []), ...repos];
	}

	mention(id: string): void {
		const found = this.mentions.find((item) => item.id === id);
		if (found) this.add(found.ref);
	}

	/** An `@file`: it goes with the message, as an attachment. */
	mentionFile(path: string): void {
		if (this.attachments.some((item) => item.path === path)) return;
		this.attachments = [...this.attachments, { id: `m${++this.#seq}`, name: path.split("/").pop() || path, path }];
	}

	attach(files: File[]): void {
		const workspaceId = this.session.workspace!.id;
		for (const file of files) {
			const id = `a${++this.#seq}`;
			this.attachments = [...this.attachments, { id, name: file.name || "file", progress: 0 }];
			const set = (patch: Partial<Attachment>) => (this.attachments = this.attachments.map((item) => (item.id === id ? { ...item, ...patch } : item)));
			uploadFile(workspaceId, file, { purpose: "attachments", onProgress: (progress) => set({ progress }) }).then(
				(result) => set({ path: result.path, progress: undefined }),
				(err) => set({ error: `Upload stopped${(err as Error)?.message ? `: ${(err as Error).message}` : ""}`, progress: undefined }),
			);
		}
	}

	removeAttachment(id: string): void {
		this.attachments = this.attachments.filter((item) => item.id !== id);
	}

	async screenshot(): Promise<void> {
		const shot = await captureScreen().catch(() => null);
		if (shot) this.attach([shot]);
		else this.session.toast("No screenshot: the screen was not shared.", "error");
	}

	dictate(): void {
		this.dictation.toggle((phrase) => (this.text = appendDictated(this.text, phrase)));
	}

	// ── Where it goes ────────────────────────────────────────────────────

	/**
	 * Where what is made is kept: the workspace. There is no board to pick; inside, a doc's own store (when one is on
	 * screen and may be edited) else the workspace's first one.
	 */
	get target(): string | null {
		const editable = (this.session.sheets?.boards ?? []).filter((board) => board.role !== "viewer");
		const wanted = this.place?.boardId ?? this.session.sheets?.boardOf(this.session.sheetId)?.id ?? null;
		return editable.find((board) => board.id === wanted)?.id ?? editable[0]?.id ?? null;
	}

	get modes(): WorkMode[] {
		return this.place?.refine ? ["ask", "work", "goal", "prototype", "investigate", "refine"] : ["ask", "work", "goal", "prototype", "investigate"];
	}

	/** Goal mode's Specify: the boards the goal can be made on, and the one picked. */
	get goalBoards(): { value: string | null; options: { id: string; label: string }[] } {
		const options = (this.session.sheets?.boards ?? []).filter((board) => board.role !== "viewer").map((board) => ({ id: board.id, label: `Made on ${board.name}` }));
		const value = options.find((option) => option.id === this.goalBoard)?.id ?? this.target;
		return { value, options };
	}

	get placeholder(): string {
		switch (this.mode) {
			case "ask":
				return "Ask about what you added, or anything in the workspace";
			case "prototype":
				return "What should the prototype show?";
			case "goal":
				return "Describe what you want to build, like “Build my own Discord for my gaming group”";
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
		if (!session.runnerOnline) return "The runner is offline, so nothing can be started right now.";
		if (this.missingBranch.length) return `Pick the branch for ${this.missingBranch.join(", ")}, or go back to a new branch.`;
		return null;
	}

	get #uploading(): boolean {
		return this.attachments.some((item) => !item.path && !item.error);
	}

	get canSend(): boolean {
		if (this.busy || this.#uploading || this.blocked) return false;
		const files = this.attachments.some((item) => !!item.path);
		return !!this.text.trim() || files || this.mode === "refine" || (this.mode === "ask" && this.context.length > 0);
	}

	reset(): void {
		this.text = "";
		this.refs = [];
		this.feedback = null;
		this.attachments = [];
		this.specifyOpen = false;
		this.prefs = { also: [] };
		this.alwaysAsk = DEFAULT_ALWAYS_ASK.map((item) => ({ ...item }));
		this.autonomy = "ask";
		this.queued = false;
		this.excludedPins = [];
		this.excludedSidebar = [];
		this.branchChoices.reset();
	}

	/** `/discard`. */
	discard(): void {
		this.reset();
	}

	get #message(): WorkSend {
		const context = this.context;
		return {
			text: this.text.trim(),
			blocks: context.filter((ref) => ref.kind === "block" || ref.kind === "prototype").map((ref) => ({ sheetId: ref.sheetId ?? null, blockId: ref.id })),
			docIds: context.filter((ref) => ref.kind === "doc").map((ref) => ref.id),
			canvasIds: context.filter((ref) => ref.kind === "canvas").map((ref) => ref.id),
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

	async #route(message: WorkSend): Promise<boolean> {
		const place = this.place;
		switch (this.mode) {
			case "ask":
				if (place?.ask) return place.ask(message);
				return this.session.askInChat(
					message.blocks.map((block) => ({ id: block.blockId, sheetId: block.sheetId, title: this.context.find((ref) => ref.id === block.blockId)?.label ?? "Untitled" })),
					this.#withNames(message.text),
					this.attachments.flatMap((item) => (item.path ? [{ name: item.name, path: item.path }] : [])),
				);
			case "work":
				return this.#project(message);
			case "goal":
				return this.#goal(message);
			case "prototype":
				if (message.text.length < 3) {
					this.session.toast("Say what the prototype should show.");
					return false;
				}
				// A prototype is made in the prototype library, never on a canvas: a doc's page makes it in its own library
				// and places it in the doc; anywhere else the Prototypes page makes it and lists it (from feedback, it lists
				// it on the entries too).
				if (place?.prototype && place.boardId === this.target && !this.feedback) return place.prototype(message);
				this.session.prototypeRequest = { what: this.#withNames(message.text), links: message.blocks.map((block) => block.blockId), ...(this.feedback ? { feedbackEntryIds: this.feedback.ids } : {}) };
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

	/** What the chips name that a request cannot carry as ids (projects, research, monitors, a board), said in its words. */
	#withNames(text: string): string {
		const named = this.context.filter((ref) => ["project", "research", "canvas", "monitor", "board", "chat"].includes(ref.kind));
		return named.length ? `${text}\n\nContext: ${named.map((ref) => `${ref.kind} "${ref.label}"`).join(", ")}` : text;
	}

	async #project(message: WorkSend): Promise<boolean> {
		if (!message.text && !this.context.length) return false;
		const session = this.session;
		const docs = message.docIds
			.map((docId) => {
				const ref = this.context.find((other) => other.kind === "doc" && other.id === docId);
				const body = this.place?.docText?.(docId) ?? "";
				return body ? `## From the doc "${ref?.label || "Untitled"}"\n\n${body}` : "";
			})
			.filter(Boolean);
		// A project is not made on a board: everything in the context is linked to it. The board on screen only gives
		// the tab whose pins and selected blocks come along, and the doc it keeps as its source when that is a chip of it.
		const boardId = this.place?.boardId ?? null;
		const sheetId = boardId ? (session.sheets?.tabsOf(boardId)[0]?.id ?? null) : null;
		const sourceDoc = sheetId ? this.context.find((ref) => ref.kind === "doc" && (ref.boardId ?? boardId) === boardId) : undefined;
		const linkedItems = this.context.flatMap((ref): NonNullable<CreateContainerInput["linkedItems"]> => {
			const kind = ref.kind === "file" ? "file" : ref.kind === "doc" || ref.kind === "prototype" || ref.kind === "project" || ref.kind === "research" ? ref.kind : null;
			if (!kind) return [];
			return [{ kind, id: kind === "file" ? (ref.path ?? ref.id) : ref.id, label: ref.label.slice(0, 200), ...(ref.boardId ? { boardId: ref.boardId } : {}) }];
		});
		const body: CreateContainerInput = {
			instructions: [this.#withNames(message.text || "Work from the context."), ...docs].join("\n\n").slice(0, 60_000),
			start: true,
			flow: this.specFirst ? "spec" : "direct",
			blockIds: [],
			...(sheetId ? { sheetId } : {}),
			...(sourceDoc ? { docId: sourceDoc.id } : {}),
			...(linkedItems.length ? { linkedItems } : {}),
			blocks: message.blocks,
			excludedPins: this.excludedPins,
			repos: projectRepos(this.#repos, (repoId) => this.branchChoices.body(repoId)),
			attachments: message.attachments,
			...(this.agent.body as Pick<CreateContainerInput, "provider" | "model" | "effort">),
		};
		const container = await session.containerState!.create(body);
		if (!container) throw new Error(session.containerState!.error ?? "The project could not be created.");
		const feedback = this.feedback;
		if (feedback) void this.#linkFeedback(feedback.ids, container.id);
		if (this.place?.onproject) this.place.onproject(container);
		else if (feedback && container.flow === "direct" && session.view === "feedback") {
			// "Start work" from the inbox: it stays open, to go on with the next entry; the entry lists the project.
			const next = container.unstarted ? "its agent starts with your first message or spec.md edit" : "its agent starts working once it is set up";
			session.toast(`Project "${container.title}" made: ${next}.`, "default", { label: "Open project", run: () => session.openContainer(container.id, container.slug) });
		} else session.openContainer(container.id, container.slug);
		return true;
	}

	async #linkFeedback(ids: string[], containerId: string): Promise<void> {
		if (await recordFeedbackLinks(ids, { kind: "project", id: containerId })) this.feedbackLinked++;
		else this.session.toast(`The project was made, but the feedback ${ids.length > 1 ? "entries" : "entry"} could not be told about it.`, "error");
	}

	/** Sets the goal: its words, the context as a chat message takes it, the repositories at their branch, then its page. */
	async #goal(message: WorkSend): Promise<boolean> {
		if (!message.text) {
			this.session.toast("Say what the goal is.");
			return false;
		}
		const session = this.session;
		const repos = this.#repos
			.filter((repo) => repo.mode === "worktree")
			.map((repo) => {
				const choice = this.branchChoices.body(repo.repoId);
				const branch = choice.branch ?? choice.base;
				return { repoId: repo.repoId, ...(branch ? { branch } : {}) };
			});
		const boardId = this.goalBoards.value;
		const body: CreateGoalBody = {
			statement: this.#withNames(message.text).slice(0, 20_000),
			autonomy: this.autonomy,
			alwaysAsk: this.alwaysAsk,
			...(repos.length ? { repos } : {}),
			...(boardId ? { boardId } : {}),
			// Set from a canvas's Add menu: its block goes on that canvas, not the board's.
			...(pendingGoalPlacement.request ? { placeBlock: false } : {}),
			...(message.blocks.length ? { blocks: message.blocks } : {}),
			...(message.docIds.length ? { contextDocs: message.docIds.map((docId) => ({ docId, whole: true })) } : {}),
			...(message.canvasIds?.length ? { contextCanvases: message.canvasIds.map((sheetId) => ({ sheetId })) } : {}),
			...(message.attachments.length ? { attachments: message.attachments } : {}),
			...(this.excludedPins.length ? { excludedPins: this.excludedPins } : {}),
			...(this.agent.body as Pick<CreateGoalBody, "provider" | "model" | "effort">),
		};
		const goals = session.goals;
		if (!goals) throw new Error("Goals are not loaded yet.");
		const goal = await goals.create(body);
		// Set from a canvas's Add menu: the goal gets its block there.
		await pendingGoalPlacement.placed(goal.id, goal.title).catch(() => null);
		await goto(`${this.#base}/g/${goal.id}`);
		return true;
	}

	async #investigate(message: WorkSend): Promise<boolean> {
		if (!message.text) return false;
		const session = this.session;
		const made = await unwrap(
			api.POST("/v1/workspaces/{ws}/investigations", {
				params: { path: { ws: session.workspace!.id } },
				body: { question: this.#withNames(message.text), blocks: message.blocks, excludedPins: this.excludedPins, repos: this.#repos.map((repo) => ({ repoId: repo.repoId, mode: "readonly" as const })), attachments: message.attachments, ...(this.target ? { boardId: this.target } : {}), ...(this.agent.body as object) },
			}),
		);
		await session.sheets?.load();
		// Its doc opens (one answered on a tab, by an older API, opens the tab).
		await goto(investigationHref(this.#base, { sheetId: made.sheetId, boardId: made.boardId, docId: made.docId ?? null }, session.sheets));
		return true;
	}
}

const PIN_PREFIX = "pin:";
const FEEDBACK_CHIP = "feedback";

const REF_ICON: Record<WorkRef["kind"], ComposerChip["icon"]> = {
	doc: "file-text",
	prototype: "grid",
	project: "layers",
	research: "search",
	canvas: "grid",
	block: "note",
	board: "board",
	monitor: "activity",
	file: "paperclip",
	repo: "branch",
	chat: "chat",
};
