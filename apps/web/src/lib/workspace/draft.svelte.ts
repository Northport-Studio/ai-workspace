/**
 * The draft: the workspace's one draft (`WorkDraft`) with its bar over whatever is being read. Dropped things collect
 * in it; Collect shows what they bring along, nested, each with why and a tick; Set up says the repositories, the crew's
 * rules, the directory and what it starts as; Start and Create empty end it. It creates the project at Start, and all
 * of it survives switching tabs and reloading.
 */
import { containerBranch, slugify, titleFromInstructions } from "@yard/shared";
import { contextEntityOf, type ContextEntity, type ContextExpandResult } from "@yard/shared/contract";
import { entityKey, entityOfFlat, type EntityRef } from "@yard/shared/entity";
import { refKey, type DraftChip, type DraftItemRow, type DraftLeftOutRow, type DraftRepoRow, type DraftStep, type WorkRef } from "@yard/shared/ui";
import { SvelteSet } from "svelte/reactivity";
import { untrack } from "svelte";
import { api, unwrap } from "#lib/api.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { CrewState, type CrewRule } from "#lib/crew/crew.svelte.ts";
import type { ContainerDto, CreateContainerInput } from "#lib/state/containers.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { draftRows, omittedKeys } from "./draft-tree.ts";
import { WorkDraft } from "./work-draft.svelte.ts";

export type DraftQuote = { id: string; label: string; text: string };
export type DraftStart = "direct" | "spec" | "goal" | "prototype";
type RuleChange = { agentIds?: string[]; mode?: CrewRule["mode"] };

interface SavedBar {
	step: "closed" | DraftStep;
	listOpen: boolean;
	title: string;
	unticked: string[];
	quotes: DraftQuote[];
	repoTicks: Record<string, boolean>;
	rules: Record<string, RuleChange>;
	files: { id: string; name: string; path: string }[];
}

export const entityOfRef = (ref: WorkRef): EntityRef | null => {
	const [id] = ref.id.split("#");
	return entityOfFlat(ref.kind === "prototype" ? { ...ref, kind: "block", blockType: "prototype", id: id! } : ref.kind === "block" ? { ...ref, id: id! } : ref);
};

export class DraftSystem extends WorkDraft {
	/** The bar: closed, or on one of its two steps. */
	step = $state<"closed" | DraftStep>("closed");
	/** Collect's list of what came along is open. */
	listOpen = $state(false);
	title = $state("");
	unticked = new SvelteSet<string>();
	quotes = $state.raw<DraftQuote[]>([]);
	/** The person's own ticks on repositories: a repository not here is ticked when the context names it. */
	repoTicks = $state<Record<string, boolean>>({});
	/** What the set-up changed of a rule, applied to the project when it is made. */
	ruleChanges = $state<Record<string, RuleChange>>({});
	openRule = $state<string | null>(null);

	plan = $state.raw<ContextExpandResult | null>(null);
	planLoading = $state(false);
	planError = $state<string | null>(null);

	readonly crew: CrewState;
	#stopBar: () => void;
	#planAsked = "";

	constructor(session: WorkspaceSession) {
		super(session);
		this.crew = new CrewState({ workspaceId: session.workspace!.id, toast: (text, tone) => session.toast(text, tone) });
		this.#restoreBar();
		this.#stopBar = $effect.root(() => {
			$effect(() => {
				const saved: SavedBar = { step: this.step, listOpen: this.listOpen, title: this.title, unticked: [...this.unticked], quotes: this.quotes, repoTicks: { ...this.repoTicks }, rules: { ...this.ruleChanges }, files: this.attachments.flatMap((file) => (file.path ? [{ id: file.id, name: file.name, path: file.path }] : [])) };
				untrack(() => this.#saveBar(saved));
			});
			// What is in it changed while the bar is open: what it brings is read again.
			$effect(() => {
				if (this.step === "closed") return;
				const asked = JSON.stringify(this.#entities);
				if (asked === this.#planAsked) return;
				const timer = setTimeout(() => untrack(() => void this.readPlan()), 150);
				return () => clearTimeout(timer);
			});
			$effect(() => {
				if (this.step === "setup" && !this.crew.loaded && !this.crew.error) untrack(() => void this.crew.load());
			});
		});
	}

	override dispose(): void {
		this.#stopBar();
		super.dispose();
	}

	get #barKey(): string {
		return `yard:draft:${this.session.user.id}:${this.session.workspace!.id}`;
	}

	#saveBar(saved: SavedBar): void {
		try {
			if (saved.step === "closed") localStorage.removeItem(this.#barKey);
			else localStorage.setItem(this.#barKey, JSON.stringify(saved));
		} catch {
			// Only where the bar was is lost.
		}
	}

	#restoreBar(): void {
		try {
			const raw = localStorage.getItem(this.#barKey);
			if (!raw) return;
			const saved = JSON.parse(raw) as Partial<SavedBar>;
			this.step = saved.step === "collect" || saved.step === "setup" ? saved.step : "closed";
			this.listOpen = !!saved.listOpen;
			this.title = typeof saved.title === "string" ? saved.title : "";
			for (const key of Array.isArray(saved.unticked) ? saved.unticked : []) this.unticked.add(key);
			this.quotes = Array.isArray(saved.quotes) ? saved.quotes : [];
			this.repoTicks = saved.repoTicks && typeof saved.repoTicks === "object" ? saved.repoTicks : {};
			this.ruleChanges = saved.rules && typeof saved.rules === "object" ? saved.rules : {};
			if (Array.isArray(saved.files)) this.attachments = saved.files.map((file) => ({ id: file.id, name: file.name, path: file.path }));
		} catch {
			// A broken draft is dropped.
		}
	}

	override get barOpen(): boolean {
		return this.step !== "closed";
	}

	/** What it is called: the name given, else the first thing in it. */
	get name(): string {
		return this.title.trim() || (this.text.trim() ? titleFromInstructions(this.text) : "") || this.context[0]?.label || "New project";
	}

	// ── Collecting ─────────────────────────────────────────────────────
	/** Something was dropped on it, or a menu added it: the bar comes up over the page, which stays. */
	collect(refs: WorkRef[], quotes: { label: string; text: string }[] = [], files: File[] = []): void {
		if (this.step === "closed") this.step = "collect";
		for (const ref of refs) {
			this.add(ref);
			const key = this.#keyOf(ref);
			if (key) this.unticked.delete(key);
		}
		if (quotes.length) this.quotes = [...this.quotes, ...quotes.map((quote, at) => ({ id: `q${Date.now().toString(36)}${at}`, label: quote.label, text: quote.text }))];
		if (files.length) this.attach(files);
	}

	/** Straight to Set up, from a page that starts a project with what it shows. */
	openSetup(): void {
		this.step = "setup";
		this.listOpen = false;
	}

	setStep(step: DraftStep): void {
		this.step = step;
		if (step === "setup") this.listOpen = false;
	}

	#keyOf(ref: WorkRef): string | null {
		const entity = entityOfRef(ref);
		return entity ? entityKey(entity) : null;
	}

	get #entities(): ContextEntity[] {
		return this.context.flatMap((ref) => {
			const entity = entityOfRef(ref);
			return entity ? [contextEntityOf(entity)] : [];
		}).slice(0, 100);
	}

	/** What the things in the draft bring along. */
	async readPlan(): Promise<void> {
		const entities = this.#entities;
		this.#planAsked = JSON.stringify(entities);
		this.planError = null;
		if (!entities.length) {
			this.plan = null;
			return;
		}
		this.planLoading = true;
		const asked = this.#planAsked;
		try {
			const plan = await unwrap(api.POST("/v1/workspaces/{ws}/context/expand", { params: { path: { ws: this.session.workspace!.id } }, body: { entities } }));
			if (asked === this.#planAsked) this.plan = plan;
		} catch (err) {
			if (asked === this.#planAsked) this.planError = errorText(err);
		} finally {
			if (asked === this.#planAsked) this.planLoading = false;
		}
	}

	/** The things it holds as they were dropped, for as long as the plan has not read them. */
	get #pending(): DraftItemRow[] {
		const known = new Set(this.plan?.items.map((item) => item.key));
		const gone = new Set(this.plan?.leftOut.map((left) => left.key));
		return this.context.flatMap((ref) => {
			const entity = entityOfRef(ref);
			if (!entity) return [];
			const key = entityKey(entity);
			return known.has(key) || gone.has(key) ? [] : [{ key, ref: entity, label: ref.label || "Untitled", why: "You dropped this", depth: 0, ticked: !this.unticked.has(key) }];
		});
	}

	get rows(): DraftItemRow[] {
		const planned = this.plan ? draftRows(this.plan, this.unticked) : [];
		return [
			...this.#pending,
			...planned,
			...this.attachments.map((file): DraftItemRow => ({ key: `upload:${file.id}`, ref: { kind: "upload", id: file.path ?? file.id, label: file.name }, label: file.name, why: file.error ? file.error : "You dropped this", depth: 0, ticked: !this.unticked.has(`upload:${file.id}`) })),
			...this.quotes.map((quote): DraftItemRow => ({ key: `quote:${quote.id}`, ref: { kind: "message", id: quote.id, label: quote.label }, label: quote.label, why: "You dropped this", depth: 0, ticked: !this.unticked.has(`quote:${quote.id}`) })),
		];
	}

	get leftOut(): DraftLeftOutRow[] {
		return (this.plan?.leftOut ?? []).map((left) => ({ key: left.key, label: left.ref.label || left.ref.id, why: left.why }));
	}

	/** How many things go with it. */
	get attachedCount(): number {
		return this.rows.filter((row) => row.ticked && !row.disabled).length;
	}

	tick(key: string, on: boolean): void {
		if (on) this.unticked.delete(key);
		else this.unticked.add(key);
	}

	/** The bar's chips: what was dropped, in the order it was. */
	get barChips(): DraftChip[] {
		const refs = this.context.flatMap((ref): DraftChip[] => {
			const entity = entityOfRef(ref);
			return entity ? [{ key: refKey(ref), ref: entity, label: ref.label || "Untitled" }] : [];
		});
		const files = this.attachments.map((file): DraftChip => ({ key: `upload:${file.id}`, ref: { kind: "upload", id: file.path ?? file.id, label: file.name }, label: file.name }));
		const quotes = this.quotes.map((quote): DraftChip => ({ key: `quote:${quote.id}`, ref: { kind: "message", id: quote.id, label: quote.label }, label: quote.label }));
		return [...refs, ...files, ...quotes];
	}

	removeChip(key: string): void {
		if (key.startsWith("upload:")) return this.removeAttachment(key.slice("upload:".length));
		if (key.startsWith("quote:")) {
			this.quotes = this.quotes.filter((quote) => quote.id !== key.slice("quote:".length));
			return;
		}
		this.remove(key);
	}

	// ── Set up ─────────────────────────────────────────────────────────
	get repoRows(): DraftRepoRow[] {
		const named = new Set(this.contextRepoIds);
		return sourcesOf(this.session.workspace!.id).repos.filter((mounted) => mounted.status !== "error").map((mounted) => {
			const ticked = this.repoTicks[mounted.repo.id] ?? named.has(mounted.repo.id);
			const choice = this.branchChoices.of(mounted.repo.id);
			const from = mounted.branch ?? mounted.repo.defaultBranch;
			// A repository the workspace marks read-only is only ever read: its choice is the branch it reads.
			const detail =
				choice.kind === "readonly" ? (choice.branch && choice.branch !== from ? `Read-only at ${choice.branch}` : "Read-only") : choice.kind === "existing" ? (choice.branch ? `On ${choice.branch}` : "Pick a branch") : `Worktree from ${choice.kind === "from" ? choice.branch : from}`;
			return { id: mounted.repo.id, name: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName, detail, ticked, readOnly: mounted.readOnly };
		});
	}

	tickRepo(id: string, on: boolean): void {
		this.repoTicks[id] = on;
		if (!on) this.branchChoices.open = null;
	}

	protected override get declinedRepos(): string[] {
		return this.barOpen ? Object.keys(this.repoTicks).filter((id) => this.repoTicks[id] === false) : [];
	}

	/** What the set-up says wins; a repository nobody said anything about follows the context. */
	protected override get repoList(): { repoId: string; mode: "worktree" | "readonly" }[] {
		if (!this.barOpen) return this.contextRepos;
		const named = new Set(this.contextRepoIds);
		return sourcesOf(this.session.workspace!.id).repos.filter((mounted) => mounted.status !== "error" && (this.repoTicks[mounted.repo.id] ?? named.has(mounted.repo.id))).map((mounted) => ({ repoId: mounted.repo.id, mode: mounted.readOnly ? ("readonly" as const) : ("worktree" as const) }));
	}

	/** The project's directory and its branch, as it will be called (the API settles a clash with a number). */
	get slug(): string {
		return slugify(this.name) || "project";
	}

	get branchName(): string {
		return containerBranch(this.slug);
	}

	get startAs(): DraftStart {
		if (this.mode === "goal") return "goal";
		if (this.mode === "prototype") return "prototype";
		return this.specFirst ? "spec" : "direct";
	}

	set startAs(value: DraftStart) {
		this.mode = value === "goal" ? "goal" : value === "prototype" ? "prototype" : "work";
		this.specFirst = value === "spec";
	}

	/** A rule as this draft has it: the workspace's, with what the set-up changed. */
	ruleOf(rule: CrewRule): CrewRule {
		return { ...rule, ...this.ruleChanges[rule.id] };
	}

	changeRule(id: string, change: RuleChange): void {
		this.ruleChanges[id] = { ...this.ruleChanges[id], ...change };
	}

	resetRule(id: string): void {
		delete this.ruleChanges[id];
	}

	protected override projectFields(): Partial<CreateContainerInput> {
		const omit = this.barOpen ? omittedKeys(this.rows).filter((key) => !key.startsWith("upload:") && !key.startsWith("quote:")) : [];
		const title = this.title.trim() || (!this.text.trim() ? this.context[0]?.label : "") || (this.empty && !this.text.trim() ? "New project" : "");
		return { ...(omit.length ? { omitContext: omit } : {}), ...(title ? { title: title.slice(0, 80) } : {}) };
	}

	protected override async projectMade(container: ContainerDto): Promise<void> {
		const changes = Object.entries(this.ruleChanges);
		const failed = (await Promise.all(changes.map(([rule, body]) => unwrap(api.PUT("/v1/containers/{id}/crew/{rule}", { params: { path: { id: container.id, rule } }, body })).then(() => false, () => true)))).filter(Boolean).length;
		if (failed) this.session.toast(`The project was made, but ${failed === 1 ? "a rule change" : `${failed} rule changes`} did not apply. Change it on its Crew tab.`, "error");
	}

	// ── Ending it ──────────────────────────────────────────────────────
	/** Start: what was unticked stays out, and what was quoted goes into the words. */
	override async send(): Promise<boolean> {
		if (!this.barOpen) return super.send();
		const before = { text: this.text, attachments: this.attachments, refs: this.refs };
		const quotes = this.quotes.filter((quote) => !this.unticked.has(`quote:${quote.id}`));
		if (quotes.length) this.text = [this.text.trim(), ...quotes.map((quote) => quote.text)].filter(Boolean).join("\n\n");
		this.attachments = this.attachments.filter((file) => !this.unticked.has(`upload:${file.id}`));
		const sent = await super.send();
		if (!sent) {
			this.text = before.text;
			this.attachments = before.attachments;
		}
		return sent;
	}

	/** Create empty: the project and its worktrees, and no agent turn until the first message. */
	async createEmpty(): Promise<boolean> {
		this.mode = "work";
		this.empty = true;
		try {
			return await this.send();
		} finally {
			this.empty = false;
		}
	}

	override reset(): void {
		super.reset();
		this.step = "closed";
		this.listOpen = false;
		this.title = "";
		this.unticked.clear();
		this.quotes = [];
		this.repoTicks = {};
		this.ruleChanges = {};
		this.openRule = null;
		this.plan = null;
		this.planError = null;
		this.#planAsked = "";
		this.mode = "work";
		this.specFirst = false;
	}

	/** The bar's ×: it goes, and can be put back once. */
	discardBar(): void {
		const was = { text: this.text, refs: this.refs, title: this.title, quotes: this.quotes, attachments: this.attachments, step: this.step };
		this.reset();
		this.session.toast("Draft discarded", "default", {
			label: "Undo",
			run: () => {
				this.text = was.text;
				this.refs = was.refs;
				this.title = was.title;
				this.quotes = was.quotes;
				this.attachments = was.attachments;
				this.step = was.step;
			},
		});
	}
}
