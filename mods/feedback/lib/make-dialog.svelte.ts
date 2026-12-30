/**
 * The Feedback page's Make dialog: "Prototype", "Write spec" and "New item" on an entry or on the selected entries
 * open the start box in a dialog over the inbox, on a draft of its own (the dock's draft is left as it is). What it
 * makes is said in a toast with a button to go there; the page itself never moves, so the next entry is one click away.
 *
 * With several entries it makes one thing from all of them (`one`, the text holds every entry) or one per entry
 * (`each`): then the text box holds only what is added to every entry's own request, and they are made one after
 * another with everything else the composer holds (the mode, Write spec, the model, the chips, the files).
 */
import { goto } from "$app/navigation";
import { feedbackHeadline, feedbackRequestsText } from "@yard/shared";
import type { WorkMode } from "@yard/shared/ui";
import type { ContainerDto } from "@yard/web/lib/state/containers.svelte.ts";
import type { WorkspaceSession } from "@yard/web/lib/state/workspace.svelte.ts";
import { makeLibraryPrototype } from "@yard/web/lib/library/make-prototype.svelte.ts";
import { sourcesOf } from "@yard/web/lib/code/sources.svelte.ts";
import { defaultRepoIds, needsRepoHint } from "./default-repos.ts";
import { WorkDraft, type WorkFeedback, type WorkSendItem } from "@yard/web/lib/workspace/work-draft.svelte.ts";
import type { FeedbackEntry } from "./inbox.svelte.ts";

/** What the composer's text holds: a project's instructions, or a prototype's request. Several entries are shortened evenly to fit. */
export const MAKE_MAX = { work: 20_000, prototype: 2000 } as const;
/** "One per entry" makes at most this many at a time. */
export const EACH_MAX = 20;

type RequestEntry = Parameters<typeof feedbackRequestsText>[0][number];

export type MakeSplit = "one" | "each";
const SPLIT_KEY = "yard:feedback-make-split";

function storedSplit(): MakeSplit {
	try {
		return localStorage.getItem(SPLIT_KEY) === "each" ? "each" : "one";
	} catch {
		return "one";
	}
}

function storeSplit(split: MakeSplit): void {
	try {
		localStorage.setItem(SPLIT_KEY, split);
	} catch {
		// Only the choice for next time is lost.
	}
}

export interface MakeDialogOptions {
	session: WorkspaceSession;
	entries: FeedbackEntry[];
	mode: "work" | "prototype";
	specFirst?: boolean;
	/** The site Yard's own feedback was sent from: its page is named after it. */
	host: string;
	/** The workspace's address: `/<org>/w/<workspace>`. */
	base: string;
	/** Something was made: the inbox reads its entries again. */
	onmade: () => void;
	/** Everything asked for was made: the dialog closes. */
	ondone: () => void;
}

export class FeedbackMakeDialog {
	/** The entries it makes from: after a partial failure, only those that could not be made. */
	entries = $state.raw<FeedbackEntry[]>([]);
	/** One thing from every entry, or one per entry. Only offered with several entries. */
	split = $state<MakeSplit>("one");
	/** While making several: how many are done of how many. */
	progress = $state<{ done: number; total: number } | null>(null);
	readonly draft: WorkDraft;

	/** The text of `one`, kept while `each` holds only what goes with every entry. */
	#together = "";
	/** Making several: each made thing is counted instead of said on its own. */
	#bulk: { projects: number; prototypes: number } | null = null;
	readonly #options: MakeDialogOptions;
	readonly #release: () => void;

	constructor(options: MakeDialogOptions) {
		this.#options = options;
		this.entries = options.entries;
		const draft = (this.draft = new WorkDraft(options.session, { persist: false, modes: ["work", "prototype"] }));
		draft.mode = options.mode;
		draft.specFirst = !!options.specFirst;
		draft.feedback = this.#feedbackOf(options.entries);
		draft.text = this.#textOf(options.entries);
		this.#release = draft.usePlace({
			homeId: null,
			takesFeedback: true,
			onproject: (container) => this.#projectMade(container),
			prototype: async (_send, order) => {
				const made = await makeLibraryPrototype(options.session, order);
				if (!made) return false;
				if (this.#bulk) this.#bulk.prototypes++;
				else options.session.toast(`Prototype "${made.title}" made`, "default", { label: "Open prototype", run: () => void goto(`${options.base}/prototypes/${made.id}`) });
				return true;
			},
		});
		if (options.entries.length > 1 && options.entries.length <= EACH_MAX && storedSplit() === "each") this.choose("each");
		if (options.mode === "work") void this.#attachDefaultRepos();
	}

	#disposed = false;

	/**
	 * The repositories the project likely needs, as chips the person can remove (`defaultRepoIds`): the agent should not
	 * have to check one out before it can start. Waits for the workspace's repositories once; a chip the person already
	 * added or removed in the meantime is left as it is.
	 */
	async #attachDefaultRepos(): Promise<void> {
		const workspaceId = this.#options.session.workspace?.id;
		if (!workspaceId) return;
		const sources = sourcesOf(workspaceId);
		const before = this.draft.refs;
		if (!sources.loaded) await sources.load();
		if (this.#disposed || this.draft.refs !== before) return;
		const projects = this.#options.session.containerState;
		const projectRepos = (id: string) => (projects?.byId(id) ?? projects?.closed.find((project) => project.id === id) ?? sources.containers.find((project) => project.id === id))?.repos.filter((repo) => !repo.worktreeRemoved).map((repo) => repo.repoId) ?? null;
		const ids = defaultRepoIds(this.entries, sources.repos, projectRepos).filter((id) => !this.draft.contextRepoIds.includes(id));
		const refs = ids.flatMap((id) => {
			const mounted = sources.repos.find((entry) => entry.repo.id === id);
			return mounted ? [{ kind: "repo" as const, id, repoId: id, label: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName }] : [];
		});
		if (refs.length > 0) this.draft.setRefs([...this.draft.refs, ...refs]);
	}

	/** A project would start with no repository while the workspace has several: the dialog says so above Send. */
	get repoHint(): boolean {
		const workspaceId = this.#options.session.workspace?.id;
		if (this.draft.mode !== "work" || !workspaceId) return false;
		const sources = sourcesOf(workspaceId);
		return sources.loaded && needsRepoHint(this.draft.contextRepoIds, sources.repos);
	}

	dispose(): void {
		this.#disposed = true;
		this.#release();
		this.draft.dispose();
	}

	get several(): boolean {
		return this.entries.length > 1;
	}

	/** "One per entry" is offered up to `EACH_MAX` entries. */
	get eachAllowed(): boolean {
		return this.entries.length <= EACH_MAX;
	}

	get busy(): boolean {
		return this.draft.busy;
	}

	/** What it makes, as the dialog's title says it: it follows the composer's mode and Write spec switch. */
	get title(): string {
		if (this.draft.mode === "prototype") return "Prototype";
		return this.draft.specFirst ? "Write spec" : "New item";
	}

	/** "Export over 10 MB", or "3 entries". */
	get label(): string {
		return this.entries.length === 1 ? feedbackHeadline(this.entries[0]!) : `${this.entries.length} entries`;
	}

	/** One thing, or "Prototype" / "project" said for several. */
	get #noun(): string {
		return this.draft.mode === "prototype" ? "prototype" : "item";
	}

	get splitItems(): { value: MakeSplit; label: string }[] {
		return [
			{ value: "one", label: this.draft.mode === "prototype" ? "One prototype" : "One item" },
			{ value: "each", label: "One per entry" },
		];
	}

	/** Under the toggle: what the choice makes. */
	get splitNote(): string {
		if (!this.eachAllowed) return `One per entry makes up to ${EACH_MAX} at a time.`;
		if (this.split === "one") return `One ${this.#noun} from all ${this.entries.length} entries, with their requests together.`;
		return `Each of the ${this.entries.length} entries becomes its own ${this.#noun}, with its own request.`;
	}

	get placeholder(): string | undefined {
		return this.split === "each" ? "Each entry goes with its own request. Add anything for all of them (optional)" : undefined;
	}

	/** The send button while making several: "Making 2 of 5…". */
	get startLabel(): string | undefined {
		const progress = this.progress;
		return progress ? `Making ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : undefined;
	}

	choose(split: MakeSplit): void {
		if (split === this.split || (split === "each" && (!this.several || !this.eachAllowed))) return;
		const draft = this.draft;
		if (split === "each") {
			this.#together = draft.text;
			draft.text = "";
		} else {
			draft.text = this.#together || this.#textOf(this.entries);
		}
		this.split = split;
		storeSplit(split);
	}

	/** The composer's send: the draft's own for one thing, one request per entry for `each`. */
	async send(): Promise<void> {
		if (this.busy) return;
		if (this.split === "each" && this.several) return this.#sendEach();
		if (await this.draft.send()) this.#finish();
	}

	async #sendEach(): Promise<void> {
		const { session } = this.#options;
		const draft = this.draft;
		const mode = draft.mode === "prototype" ? "prototype" : "work";
		const extra = draft.text.trim();
		// The Feedback chip removed: what is made is not tied to the entries.
		const tied = draft.feedback !== null;
		const entries = this.entries;
		const items: (WorkSendItem & { entry: FeedbackEntry })[] = entries.map((entry) => ({
			entry,
			text: [this.#textOf([entry], mode), extra].filter(Boolean).join("\n\n"),
			feedback: tied ? this.#feedbackOf([entry]) : null,
		}));
		const noun = this.#noun;
		this.#bulk = { projects: 0, prototypes: 0 };
		this.progress = { done: 0, total: items.length };
		let result: Awaited<ReturnType<WorkDraft["sendEach"]>>;
		try {
			result = await draft.sendEach(items, (done) => (this.progress = { done, total: items.length }));
		} finally {
			this.#bulk = null;
			this.progress = null;
		}
		const made = items.length - result.failed.length;
		if (result.failed.length === 0) {
			const plural = `${made} ${noun}${made === 1 ? "" : "s"} made`;
			// An item's old list (`/projects`) redirects to Items once the new shell is on (W26).
			session.toast(plural, "default", { label: noun === "prototype" ? "Open prototypes" : "Open items", run: () => void goto(`${this.#options.base}/${noun === "prototype" ? "prototypes" : "projects"}`) });
			this.#finish();
			return;
		}
		if (made > 0) this.#options.onmade();
		// The dialog stays with the entries that could not be made, to try them again.
		const failed = new Set(result.failed.map((item) => (item as (typeof items)[number]).entry.id));
		this.entries = entries.filter((entry) => failed.has(entry.id));
		draft.feedback = tied ? this.#feedbackOf(this.entries) : null;
		this.#together = this.#textOf(this.entries);
		if (this.entries.length < 2) this.choose("one");
		session.toast(`${made} of ${items.length} ${noun}s made; ${result.failed.length} failed${result.error ? `: ${result.error}` : "."}`, "error");
	}

	#finish(): void {
		this.#options.onmade();
		this.#options.ondone();
	}

	#projectMade(container: ContainerDto): void {
		const { session } = this.#options;
		if (this.#bulk) {
			this.#bulk.projects++;
			return;
		}
		const next = container.flow === "spec" ? "its agent drafts spec.md, then waits for you" : container.unstarted ? "its agent starts with your first message or spec.md edit" : "its agent starts working once it is set up";
		// The container is written to its item (DM12) and started: "New item" is an item with Start work (W24).
		session.toast(`Item "${container.title}" made: ${next}.`, "default", { label: "Open item", run: () => session.openContainer(container.id, container.slug) });
	}

	#feedbackOf(entries: FeedbackEntry[]): WorkFeedback {
		return { ids: entries.map((entry) => entry.id), label: entries.length === 1 ? feedbackHeadline(entries[0]!) : `${entries.length} entries` };
	}

	/** The request: Yard's own feedback names its page by path, so this site's domain goes in front. */
	#textOf(entries: FeedbackEntry[], mode: WorkMode = this.draft.mode): string {
		const requests = entries.map((entry): RequestEntry => ({ ...entry, host: entry.source === "yard" ? this.#options.host : null }));
		return feedbackRequestsText(requests, MAKE_MAX[mode === "prototype" ? "prototype" : "work"]);
	}
}
