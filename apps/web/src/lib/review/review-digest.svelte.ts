/**
 * The review digest of a project in review, as the page shows it: loaded from the API, polled while the runner
 * computes it, the reviewer's ticks kept with optimistic updates, and the ledger's filter. Ticks change only by the
 * user's own click or key: nothing here sets one by itself.
 */
import type { ReviewChange, ReviewGroup, ReviewState } from "@yard/shared/contract";
import { setupChecklist } from "@yard/shared/review";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { PlainDiff } from "./plain-diff.svelte.ts";

export type ReviewFilter = "all" | "readFirst" | "newCode" | "setup" | "tests" | "folded";

const POLL_MS = 2500;
/** The agent's explanations take a turn: asked for less often. */
const EXPLAIN_POLL_MS = 8000;

export const FILTER_GROUPS: Record<ReviewFilter, ReviewGroup[] | null> = {
	all: null,
	readFirst: ["readFirst", "moved", "sameEdit"],
	newCode: ["newCode"],
	setup: ["setup"],
	tests: ["tests"],
	folded: ["folded"],
};

export class ReviewDigestState {
	state = $state.raw<ReviewState | null>(null);
	error = $state<string | null>(null);
	loading = $state(false);
	filter = $state<ReviewFilter>("all");
	/** This user's ticks: change id → when. Updated before the API answers, put back if it fails. */
	reads = $state.raw<Record<string, string>>({});
	/** The plain diff of the digest's range, once something asked for it (`readPlain`). */
	plain = $state.raw<PlainDiff | null>(null);
	#plainKey = "";
	#timer: ReturnType<typeof setTimeout> | null = null;
	#seq = 0;

	constructor(
		readonly containerId: string,
		public repo: string | undefined = undefined,
	) {}

	get digest() {
		return this.state?.digest ?? null;
	}

	get pending(): boolean {
		return !this.state || (this.state.status === "pending" && !this.state.digest);
	}

	get changes(): ReviewChange[] {
		return this.digest?.changes ?? [];
	}

	get sentences(): Record<string, string> {
		return this.state?.explanations?.perChange ?? {};
	}

	inGroup(group: ReviewGroup): ReviewChange[] {
		return this.changes.filter((c) => c.group === group);
	}

	get filtered(): ReviewChange[] {
		const groups = FILTER_GROUPS[this.filter];
		return groups ? this.changes.filter((c) => groups.includes(c.group)) : this.changes;
	}

	count(filter: ReviewFilter): number {
		const groups = FILTER_GROUPS[filter];
		return groups ? this.changes.filter((c) => groups.includes(c.group)).length : this.changes.length;
	}

	/** Changes a reviewer ticks (folded ones carry a proof instead). */
	get tickable(): ReviewChange[] {
		return this.changes.filter((c) => c.group !== "folded");
	}

	get readCount(): number {
		return this.tickable.filter((c) => this.reads[c.id]).length;
	}

	async load(): Promise<void> {
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const state = await unwrap(api.GET("/v1/containers/{id}/review", { params: { path: { id: this.containerId }, query: this.repo ? { repo: this.repo } : {} } }));
			if (seq !== this.#seq) return;
			this.state = state;
			this.reads = state.reads;
			this.error = null;
			if (state.status === "pending") this.#poll();
			else if (state.explaining) this.#poll(EXPLAIN_POLL_MS);
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	#poll(ms = POLL_MS): void {
		this.#stopPoll();
		this.#timer = setTimeout(() => void this.load(), ms);
	}

	#stopPoll(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
	}

	async pick(repo: string): Promise<void> {
		this.repo = repo;
		this.state = null;
		await this.load();
	}

	/** Ticks or unticks a change for this user. */
	async setRead(id: string, read: boolean): Promise<void> {
		const change = this.changes.find((c) => c.id === id);
		if (!change || change.group === "folded") return;
		const before = this.reads;
		const next = { ...before };
		if (read) next[id] = new Date().toISOString();
		else delete next[id];
		this.reads = next;
		const params = { path: { id: this.containerId, changeId: id }, query: this.repo ? { repo: this.repo } : {} };
		try {
			if (read) await unwrap(api.PUT("/v1/containers/{id}/review/read/{changeId}", { params, body: { contentHash: change.contentHash } }));
			else await unwrap(api.DELETE("/v1/containers/{id}/review/read/{changeId}", { params }));
		} catch (err) {
			this.reads = before;
			this.error = errorText(err);
		}
	}

	/** Reads the plain diff of the digest's range in `repo`, once per range (the Plain diff tab). */
	readPlain(workspaceId: string, container: string, repo: string): void {
		const digest = this.digest;
		if (!digest) return;
		const key = `${workspaceId}/${container}/${repo}:${digest.baseSha}..${digest.headSha}`;
		if (this.plain && this.#plainKey === key) return;
		this.#plainKey = key;
		const next = new PlainDiff(workspaceId, container, repo, digest.baseSha, digest.headSha);
		this.plain = next;
		void next.load();
	}

	/** The Before you deploy items as Markdown, from the digest on screen. */
	checklist(title: string): string {
		return setupChecklist(this.digest?.setup ?? [], title);
	}

	dispose(): void {
		this.#seq++;
		this.#stopPoll();
	}
}
