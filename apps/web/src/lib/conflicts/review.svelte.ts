/**
 * Reviewing one conflict. A text conflict is split into hunks against the
 * version both sides started from (`merge3`): what merged by itself is
 * shown as such, and each clash is settled on its own (keep the current
 * text, the incoming one, both, or written by hand). The result is built
 * from those choices, can be edited as a whole, and is what gets saved.
 * Pictures and other files are settled whole: one version, or both.
 */
import type { components } from "@yard/shared/client";
import { lineDiff, merge3, resolveHunks, type DiffLine, type HunkChoice, type MergeHunk } from "@yard/shared/merge";
import { api, unwrap } from "#lib/api.ts";
import { privateFilesOf } from "#lib/realtime/private-files.svelte.ts";
import { API_URL } from "#lib/env.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/state/nav.ts";

export type FileConflictDetail = components["schemas"]["FileConflictDetail"];
type Side = components["schemas"]["ConflictSide"];

/** A hunk as the review shows it. Conflicts carry their number and each side's lines against the base. */
export type ReviewHunk =
	| { kind: "same"; lines: string[] }
	| { kind: "merged"; side: "ours" | "theirs" | "both"; lines: string[]; base: string[] }
	| { kind: "conflict"; index: number; base: string[]; ours: string[]; theirs: string[]; oursDiff: DiffLine[]; theirsDiff: DiffLine[] };

export type Choice = HunkChoice | null;

/** How a side is named on screen: who made it, and which one it is. */
export function sideName(side: Side): string {
	return side.kind === "project" ? `Project "${side.name}"` : side.name;
}

/** Splits text into hunks for review: by `merge3` when the base is known, else the whole file is one clash. */
export function reviewHunks(base: string | null, ours: string, theirs: string): ReviewHunk[] {
	const hunks: MergeHunk[] = merge3(base ?? "", ours, theirs).hunks;
	let n = 0;
	return hunks.map((hunk) => (hunk.kind === "conflict" ? { ...hunk, index: n++, oursDiff: lineDiff(hunk.base, hunk.ours), theirsDiff: lineDiff(hunk.base, hunk.theirs) } : hunk));
}

export class ConflictReview {
	detail = $state.raw<FileConflictDetail | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	busy = $state(false);
	/** One per clash, in order; null until decided. */
	choices = $state.raw<Choice[]>([]);
	/** The clash whose text is being written by hand. */
	editing = $state<number | null>(null);
	/** The whole result is being edited; `wholeText` is what gets saved then. */
	editingWhole = $state(false);
	wholeText = $state("");
	/** The agent was asked for a merge; its proposal shows up when the conflict is read again. */
	asked = $state(false);
	#off: (() => void) | null = null;

	constructor(
		readonly workspaceId: string,
		readonly id: string,
		private readonly options: { onresolved?: (result: { keptAs: string | null }) => void } = {},
	) {}

	readonly hunks = $derived.by((): ReviewHunk[] => {
		const text = this.detail?.text;
		return text ? reviewHunks(text.base, text.ours, text.theirs) : [];
	});

	get conflictCount(): number {
		return this.hunks.filter((hunk) => hunk.kind === "conflict").length;
	}

	/** Every clash has a decision (or the whole result is being written by hand). */
	get decided(): boolean {
		return this.editingWhole || (this.choices.length === this.conflictCount && this.choices.every((choice) => choice !== null));
	}

	get decidedCount(): number {
		return this.choices.filter((choice) => choice !== null).length;
	}

	/** The file as the choices make it; undecided clashes keep the current text. */
	readonly result = $derived(this.editingWhole ? this.wholeText : resolveHunks(this.hunks, (i) => this.choices[i] ?? "ours"));

	fileUrl(side: "base" | "ours" | "theirs"): string {
		// A private workspace's versions come from its runner over the direct session.
		const files = privateFilesOf(this.workspaceId);
		if (files) return files.conflictUrl(this.id, side, this.detail?.path ?? "");
		return `${API_URL}/v1/workspaces/${this.workspaceId}/conflicts/${this.id}/file?side=${side}`;
	}

	async load(): Promise<void> {
		this.loading = true;
		try {
			const detail = await unwrap(api.GET("/v1/workspaces/{ws}/conflicts/{id}", { params: { path: { ws: this.workspaceId, id: this.id } } }));
			const first = this.detail === null;
			this.detail = detail;
			if (first) this.choices = Array.from({ length: this.conflictCount }, () => null);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	dispose(): void {
		this.#off?.();
		this.#off = null;
	}

	/** The agent's proposal becomes the result, to be read and edited before it is saved. */
	useProposal(): void {
		const proposal = this.detail?.proposal;
		if (proposal != null) this.editWhole(proposal);
	}

	choose(index: number, choice: Choice): void {
		const next = [...this.choices];
		next[index] = choice;
		this.choices = next;
		if (this.editing === index && (choice === null || typeof choice === "string")) this.editing = null;
	}

	/** One decision for every clash at once ("Keep current for all"). */
	chooseAll(choice: "ours" | "theirs" | "both"): void {
		this.choices = Array.from({ length: this.conflictCount }, () => choice);
		this.editing = null;
		this.editingWhole = false;
	}

	/** Starts writing one clash by hand, from what is chosen now (or both sides, current first). */
	edit(index: number): void {
		const hunk = this.hunks.find((h) => h.kind === "conflict" && h.index === index);
		if (!hunk || hunk.kind !== "conflict") return;
		const current = this.choices[index];
		const text = typeof current === "object" && current ? current.text : current === "theirs" ? hunk.theirs.join("") : current === "ours" ? hunk.ours.join("") : resolveHunks([hunk], () => "both");
		this.choose(index, { text });
		this.editing = index;
	}

	setText(index: number, text: string): void {
		this.choose(index, { text });
		this.editing = index;
	}

	/** Edits the whole result, starting from what the choices make now (or from the agent's proposal). */
	editWhole(start?: string): void {
		this.wholeText = start ?? this.result;
		this.editingWhole = true;
		this.editing = null;
	}

	stopEditingWhole(): void {
		this.editingWhole = false;
	}

	/** Saves the text result: the file gets it, the history records it. */
	async resolveText(): Promise<boolean> {
		if (!this.decided) return false;
		return this.#resolve({ content: this.result });
	}

	/** Keeps one version, or both under two names. */
	pick(pick: "ours" | "theirs" | "both"): Promise<boolean> {
		return this.#resolve({ pick });
	}

	async #resolve(body: { content: string } | { pick: "ours" | "theirs" | "both" }): Promise<boolean> {
		if (this.busy) return false;
		this.busy = true;
		this.error = null;
		try {
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/conflicts/{id}/resolve", { params: { path: { ws: this.workspaceId, id: this.id } }, body }));
			this.options.onresolved?.({ keptAs: result.keptAs });
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Asks the person's agent, in their workspace chat, to write a merged version for review. Resolves to the chat's id. */
	async askAgent(): Promise<string | null> {
		if (this.busy) return null;
		this.busy = true;
		this.error = null;
		try {
			const { chatId } = await unwrap(api.POST("/v1/workspaces/{ws}/conflicts/{id}/ask-agent", { params: { path: { ws: this.workspaceId, id: this.id } } }));
			this.asked = true;
			// The workspace agent's turn ends with `git.changed` for the workspace: by then its proposal is written.
			this.#off ??= hub.subscribe(`ws:${this.workspaceId}`, (event) => {
				if (event.name === "git.changed" && (event.payload as { container?: string | null }).container == null) void this.load();
			});
			return chatId;
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.busy = false;
		}
	}
}
