/**
 * A request as the request field holds it, on Home and on a board: the text, the blocks in its context (each with the
 * tab it is on), the files that go with it, what should come back and which agent does it. `submit()` goes straight
 * to the result, without a dialog: a working project, a spec to review, a prototype block, or an investigation's tab.
 */
import { goto } from "$app/navigation";
import { isContextual, type Block } from "@yard/shared/canvas";
import type { ComposerAttachment, PickerAgent, RequestBranchLine, RequestChip, RequestKind } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { BranchChoices } from "#lib/container/branch-choice.svelte.ts";
import { BLOCK_KIND } from "#lib/container/project-page.ts";
import { AgentAccountsState, pickerModels } from "#lib/state/agent-accounts.svelte.ts";
import type { ContainerDto, CreateContainerInput } from "#lib/state/containers.svelte.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { uploadFile } from "#lib/uploads.ts";
import { tabHref } from "./places.ts";
import { projectRepos } from "./request-repos.ts";

/** A block of some tab, as a request's context names it. */
export interface ContextRef {
	id: string;
	/** The tab it is on; null for the first tab. */
	sheetId: string | null;
	type: Block["type"];
	title: string;
	/** The repository a repo or code block stands for. */
	repoId?: string;
}

/** A block as a context entry, called what its tab calls it. */
export function contextRef(block: Block, sheetId: string | null, title: string): ContextRef {
	return { id: block.id, sheetId, type: block.type, title: title || "Untitled", ...(block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {}) };
}

export interface RequestHost {
	session: WorkspaceSession;
	/** The workspace's address. */
	base: () => string;
	/** The blocks selected on the board on screen; Home has none. */
	selection?: () => ContextRef[];
	/** Takes a block out of the board's selection (its chip was removed). */
	deselect?: (id: string) => void;
	/** The pinned blocks are chips of their own (Home). On a board they go along unseen, as they do with every chat. */
	showPinned: boolean;
}

/** Which agent and model a request runs with: the workspace's default until the person picks. */
export class AgentChoiceState {
	readonly accounts = new AgentAccountsState();
	choice = $state.raw<{ provider: string; model: string } | null>(null);
	effortChoice = $state<string | null>(null);
	anchor = $state<HTMLElement | null>(null);

	constructor(private readonly session: WorkspaceSession) {
		void this.accounts.load();
	}

	get #workspace() {
		return this.session.workspace!;
	}
	get connected() {
		return this.accounts.catalog.filter((agent) => this.accounts.activeFor(agent.provider, this.#workspace.id));
	}
	get provider(): string | null {
		const ws = this.#workspace;
		return this.choice?.provider ?? (ws.defaultAgent && this.connected.some((agent) => agent.provider === ws.defaultAgent) ? ws.defaultAgent : (this.connected[0]?.provider ?? null));
	}
	get current() {
		return this.accounts.catalog.find((agent) => agent.provider === this.provider) ?? null;
	}
	get model(): string {
		const ws = this.#workspace;
		return (this.choice?.model ?? (this.provider === ws.defaultAgent ? ws.defaultModel : null)) || (this.current?.defaultModel ?? "");
	}
	get effort(): string {
		const ws = this.#workspace;
		return this.effortChoice ?? (this.provider === ws.defaultAgent ? (ws.defaultEffort ?? "") : "");
	}
	get agents(): PickerAgent[] {
		return this.accounts.catalog
			.filter((agent) => agent.provider !== "fake" || this.accounts.activeFor(agent.provider, this.#workspace.id))
			.map((agent) => ({ id: agent.provider, label: agent.name, connected: !!this.accounts.activeFor(agent.provider, this.#workspace.id), models: pickerModels(agent) }));
	}
	get label(): string {
		if (!this.accounts.loaded) return "Agent…";
		const current = this.current;
		if (!current) return "No agent connected";
		return [current.name, current.models.find((m) => m.id === this.model && m.id)?.name, current.efforts.includes(this.effort) ? this.effort : ""].filter(Boolean).join(", ");
	}
	/** What a request body carries: only what was picked here, else the workspace's defaults apply. */
	get body(): { provider?: string; model?: string; effort?: string } {
		return (this.choice || this.effortChoice) && this.provider ? { provider: this.provider, model: this.model || undefined, effort: this.effort || undefined } : {};
	}
}

type Attachment = ComposerAttachment & { path?: string };

export class RequestDraft {
	text = $state("");
	kind = $state<RequestKind>("work");
	/** Blocks added with "Edit context", beside the selection and the pins. */
	added = $state.raw<ContextRef[]>([]);
	/** Pinned blocks the person took out of this request. */
	excludedPins = $state.raw<ReadonlySet<string>>(new Set());
	attachments = $state.raw<Attachment[]>([]);
	busy = $state(false);
	error = $state<string | null>(null);
	readonly agent: AgentChoiceState;
	/** Where a new project starts in each repository it gets a worktree of: a new branch (the default) or an existing one. */
	readonly branchChoices: BranchChoices;
	#seq = 0;

	constructor(private readonly host: RequestHost) {
		this.agent = new AgentChoiceState(host.session);
		this.branchChoices = new BranchChoices(() => host.session.workspace!.id);
	}

	/** Work now and Write a spec make a project, which gets worktrees: only then is there a branch to choose. */
	get #makesProject(): boolean {
		return this.kind === "work" || this.kind === "spec";
	}

	/** A mounted repository a project would get a worktree of (not one marked read-only); null otherwise. */
	#worktreeRepo(repoId: string | undefined) {
		if (!repoId) return null;
		const mounted = sourcesOf(this.#session.workspace!.id).repos.find((entry) => entry.repo.id === repoId);
		return mounted && !mounted.readOnly ? mounted : null;
	}

	/** What a repository chip says of where the project starts: `new from main`, or the existing branch. */
	branchLabel(repoId: string): string {
		const choice = this.branchChoices.of(repoId);
		if (choice.kind === "new") return `new from ${this.#worktreeRepo(repoId)?.branch ?? "main"}`;
		return choice.branch || "pick a branch";
	}

	/** The repository chips that carry a branch: repo blocks of a worktree repository, while the kind makes a project. */
	get #branchChips(): { id: string; repoId: string; name: string; branch: string; into: string }[] {
		if (!this.#makesProject) return [];
		return this.chips.flatMap((chip) => {
			const ref = this.context.find((entry) => entry.id === chip.id);
			const mounted = ref?.type === "repo" ? this.#worktreeRepo(ref.repoId) : null;
			return mounted ? [{ id: chip.id, repoId: mounted.repo.id, name: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName, branch: mounted.branch, into: mounted.repo.defaultBranch }] : [];
		});
	}

	/** The repositories in the context whose existing branch is still to be picked, by name. */
	get missingBranch(): string[] {
		const unfinished = new Set(this.branchChoices.unfinished);
		return this.#branchChips.filter((chip) => unfinished.has(chip.repoId)).map((chip) => chip.name);
	}

	/** What the line under the bar says of the first repository's branches: where the project starts and where its pull request goes. */
	get branchLine(): RequestBranchLine | null {
		const first = this.#branchChips[0];
		if (!first) return null;
		const choice = this.branchChoices.of(first.repoId);
		const missing = this.missingBranch[0] ?? null;
		return choice.kind === "existing" && choice.branch ? { kind: "existing", branch: choice.branch, into: first.into, missing } : { kind: "new", branch: first.branch, into: first.into, missing };
	}

	/** A repository chip's branch button: the popover choosing where the project starts, hanging from it. */
	showBranch(chipId: string, anchor: HTMLElement): void {
		const chip = this.#branchChips.find((entry) => entry.id === chipId);
		if (chip) this.branchChoices.show(chip.repoId, anchor);
	}

	get #session(): WorkspaceSession {
		return this.host.session;
	}

	/** The pinned blocks of the open board, as context entries: a new project reads no other board's. */
	get pins(): ContextRef[] {
		const session = this.#session;
		// The board the project is made from: the open tab's on the canvas, else the first (as `submit` sends it).
		return session.pinnedIndex.entriesOn(session.sheets?.boardOf(session.view === "canvas" ? session.sheetId : null)?.id).map((entry) => contextRef(entry.block, entry.sheet.id, entry.title));
	}

	/** Everything in the context that was put there by hand: the selection, then what "Edit context" added. Pinned ones are not repeated. */
	get picked(): ContextRef[] {
		const seen = new Set<string>();
		const out: ContextRef[] = [];
		for (const ref of [...(this.host.selection?.() ?? []), ...this.added]) {
			if (seen.has(ref.id)) continue;
			seen.add(ref.id);
			out.push(ref);
		}
		return out;
	}

	/** The pins that go with the request. */
	get activePins(): ContextRef[] {
		return this.pins.filter((pin) => !this.excludedPins.has(pin.id));
	}

	get chips(): RequestChip[] {
		const pinIds = new Set(this.pins.map((pin) => pin.id));
		const open = this.branchChoices.open?.repoId;
		const branch = (ref: ContextRef) => (this.#makesProject && ref.type === "repo" && this.#worktreeRepo(ref.repoId) ? { branch: { label: this.branchLabel(ref.repoId!), open: open === ref.repoId } } : {});
		const chip = (ref: ContextRef, pinned: boolean): RequestChip => ({ id: ref.id, kind: BLOCK_KIND[ref.type] ?? "Block", title: ref.title, pinned, ...branch(ref) });
		const picked = this.picked.filter((ref) => !pinIds.has(ref.id) || !this.host.showPinned).map((ref) => chip(ref, pinIds.has(ref.id)));
		return this.host.showPinned ? [...this.activePins.map((pin) => chip(pin, true)), ...picked] : picked;
	}

	/** Said after the chips: on Home that they are the pins; on a board how many pins go along. */
	get chipsNote(): string | undefined {
		const pins = this.activePins.length;
		if (this.host.showPinned) return pins > 0 && this.picked.every((ref) => this.pins.some((pin) => pin.id === ref.id)) ? "Your pinned blocks" : pins === 0 && this.picked.length === 0 ? "Nothing pinned yet. Pick blocks with Edit context." : undefined;
		return pins > 0 ? `and ${pins} pinned` : undefined;
	}

	/** Every block of the context with its tab: what the picker starts from. */
	get context(): ContextRef[] {
		const seen = new Set<string>();
		return [...this.activePins, ...this.picked].filter((ref) => !seen.has(ref.id) && !!seen.add(ref.id));
	}

	remove(id: string): void {
		if (this.added.some((ref) => ref.id === id)) this.added = this.added.filter((ref) => ref.id !== id);
		if (this.host.selection?.().some((ref) => ref.id === id)) this.host.deselect?.(id);
		if (this.pins.some((pin) => pin.id === id)) this.excludedPins = new Set([...this.excludedPins, id]);
	}

	/** What the picker answered: the whole context anew. Pins left out of it are excluded; the selection stays the board's. */
	setContext(refs: ContextRef[]): void {
		const chosen = new Set(refs.map((ref) => ref.id));
		this.excludedPins = new Set(this.pins.filter((pin) => !chosen.has(pin.id)).map((pin) => pin.id));
		const pinIds = new Set(this.pins.map((pin) => pin.id));
		const selected = this.host.selection?.() ?? [];
		for (const ref of selected) if (!chosen.has(ref.id)) this.host.deselect?.(ref.id);
		const selectedIds = new Set(selected.map((ref) => ref.id));
		this.added = refs.filter((ref) => !pinIds.has(ref.id) && !selectedIds.has(ref.id));
	}

	attach(files: File[]): void {
		const workspaceId = this.#session.workspace!.id;
		for (const file of files) {
			const id = `r${++this.#seq}`;
			this.attachments = [...this.attachments, { id, name: file.name || "file", progress: 0 }];
			const set = (patch: Partial<Attachment>) => (this.attachments = this.attachments.map((item) => (item.id === id ? { ...item, ...patch } : item)));
			// Stored with the workspace's attachments, never as a block: the file belongs to this request only.
			uploadFile(workspaceId, file, { purpose: "attachments", onProgress: (progress) => set({ progress }) }).then(
				(result) => set({ path: result.path, progress: undefined }),
				(err) => {
					this.attachments = this.attachments.filter((item) => item.id !== id);
					this.#session.toast(`${file.name || "The file"} could not be attached. ${(err as Error)?.message ?? ""}`.trim(), "error");
				},
			);
		}
	}

	removeAttachment(id: string): void {
		this.attachments = this.attachments.filter((item) => item.id !== id);
	}

	/** Why nothing can be sent right now; null when it can. */
	get blocked(): string | null {
		const session = this.#session;
		if (session.workspace?.role === "viewer") return "Viewers cannot start work.";
		if (!session.runnerOnline) return "The runner is offline, so nothing can be started right now.";
		return null;
	}

	reset(): void {
		this.text = "";
		this.added = [];
		this.excludedPins = new Set();
		this.attachments = [];
		this.error = null;
		this.branchChoices.reset();
	}

	/** The repositories the context names, each in the mode the workspace has it in (read-only, or a worktree); the API adds the pinned ones itself. */
	get #repos(): { repoId: string; mode: "worktree" | "readonly" }[] {
		const mounted = sourcesOf(this.#session.workspace!.id).repos;
		const ids = new Set(this.context.flatMap((ref) => ref.repoId ?? []));
		return [...ids].map((repoId) => ({ repoId, mode: mounted.find((entry) => entry.repo.id === repoId)?.readOnly ? "readonly" : "worktree" }));
	}

	/** The repositories of a new project: each worktree with where it starts (`base`) or the existing branch it works on (`branch`). */
	get projectRepos(): { repoId: string; mode: "worktree" | "readonly"; base?: string; branch?: string }[] {
		return projectRepos(this.#repos, (repoId) => this.branchChoices.body(repoId));
	}

	/** Sends the request and goes to what it made. Answers whether it was sent. */
	async submit(): Promise<boolean> {
		const session = this.#session;
		const text = this.text.trim();
		if ((!text && this.kind !== "chat") || this.busy || this.blocked) return false;
		if (this.#makesProject && this.missingBranch.length) return false;
		if (this.kind === "chat") {
			// The board chat, with the picked blocks as its context: the text goes as a message, or the composer takes the focus.
			const refs = this.picked;
			const attachments = this.attachments.flatMap((item) => (item.path ? [{ name: item.name, path: item.path }] : []));
			this.reset();
			return session.askInChat(refs, text, attachments);
		}
		this.busy = true;
		this.error = null;
		try {
			const base = this.host.base();
			const blocks = this.picked.map((ref) => ({ sheetId: ref.sheetId, blockId: ref.id }));
			const excludedPins = [...this.excludedPins];
			const attachments = this.attachments.flatMap((item) => item.path ?? []);
			if (this.kind === "work" || this.kind === "spec") {
				const body: CreateContainerInput = { instructions: text, start: true, flow: this.kind === "work" ? "direct" : "spec", blockIds: [], ...(session.view === "canvas" && session.sheetId ? { sheetId: session.sheetId } : {}), blocks, excludedPins, repos: this.projectRepos, attachments, ...(this.agent.body as Pick<CreateContainerInput, "provider" | "model" | "effort">) };
				const container: ContainerDto | null = await session.containerState!.create(body);
				if (!container) throw new Error(session.containerState!.error ?? "The project could not be created.");
				this.reset();
				session.openContainer(container.id, container.slug);
				return true;
			}
			if (this.kind === "investigate") {
				const boardId = session.view === "canvas" ? session.sheets?.boardOf(session.sheetId)?.id : undefined;
				const made = await unwrap(api.POST("/v1/workspaces/{ws}/investigations", { params: { path: { ws: session.workspace!.id } }, body: { question: text, blocks, excludedPins, repos: this.#repos.map((repo) => ({ repoId: repo.repoId, mode: "readonly" as const })), attachments, ...(boardId ? { boardId } : {}), ...(this.agent.body as object) } }));
				this.reset();
				await session.sheets?.load();
				await goto(tabHref(base, made.sheetId));
				return true;
			}
			// A prototype is a block: on the open tab, or from Home on the first tab of the first board.
			const links = this.picked.map((ref) => ref.id);
			const onBoard = session.view === "canvas";
			session.prototypeRequest = { what: text, links };
			this.reset();
			if (!onBoard) await goto(tabHref(base, session.sheets?.tabsOf(session.sheets.firstBoard?.id ?? "")[0]?.id ?? null));
			return true;
		} catch (err) {
			this.error = errorText(err);
			session.toast(this.error, "error");
			return false;
		} finally {
			this.busy = false;
		}
	}
}

/** The selected blocks of the board on screen as context entries. */
export function selectionRefs(session: WorkspaceSession): ContextRef[] {
	return session.selection.filter(isContextual).map((block) => contextRef(block, session.sheetId, session.titleOf(block)));
}
