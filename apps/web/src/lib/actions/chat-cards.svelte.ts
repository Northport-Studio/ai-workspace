/**
 * What the chat's action cards show and do: the run of an action an agent called as a tool (read once, read again on
 * the workspace's `action.run` events), and a change an agent proposed to an action (Apply, with the refusal said on
 * the card). One per chat panel; `use()` keeps the action events coming while the panel is on screen.
 */
import { SvelteMap } from "svelte/reactivity";
import type { ActionRunDetail } from "@yard/shared/contract";
import type { ActionCallState } from "@yard/shared/ui";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { actionsOf } from "./store.svelte.ts";

/** "Done in 41 s · 12 files in"; the folder is the output paths' common folder. */
export function callState(run: ActionRunDetail | null | undefined): ActionCallState {
	if (!run) return { kind: "loading" };
	const passed = run.steps.filter((step) => step.status === "passed").length;
	switch (run.status) {
		case "queued":
			return { kind: "running", text: "queued" };
		case "running":
			return { kind: "running", text: run.stepIndex !== null ? `step ${run.stepIndex + 1} of ${run.stepCount}` : undefined };
		case "waiting":
			return {
				kind: "waiting",
				label: run.waitingFor === "approval" ? (run.canApprove ? "Waiting for your approval" : "Waiting for approval") : `Waiting for ${run.waitingLabel ?? "a person"}`,
				detail: passed ? `${passed === 1 ? "step 1" : `steps 1${passed > 2 ? `–${passed}` : " and 2"}`} passed` : undefined,
				canApprove: run.waitingFor === "approval" && run.canApprove,
			};
		case "succeeded": {
			const secs = run.startedAt && run.finishedAt ? Math.max(1, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000)) : null;
			const took = secs === null ? "Done" : secs < 120 ? `Done in ${secs} s` : `Done in ${Math.round(secs / 60)} min`;
			const files = run.outputs.length;
			return { kind: "done", text: files ? `${took} · ${files} ${files === 1 ? "file" : "files"} in` : took, folder: files ? commonFolder(run.outputs.map((o) => o.path)) : null };
		}
		case "failed":
			return { kind: "failed", error: run.error ?? "The run failed." };
		case "cancelled":
			return { kind: "failed", error: "The run was cancelled." };
	}
}

function commonFolder(paths: string[]): string {
	const parts = paths.map((p) => p.split("/").slice(0, -1));
	const first = parts[0] ?? [];
	let n = first.length;
	for (const other of parts) {
		let i = 0;
		while (i < n && other[i] === first[i]) i++;
		n = i;
	}
	return n ? `${first.slice(0, n).join("/")}/` : paths[0] ?? "";
}

const errorOf = (err: unknown): string => (err instanceof ApiRequestError || err instanceof Error ? err.message : "Something went wrong.");

export class ActionChatCards {
	/** Runs by id; undefined until read. */
	readonly runs = new SvelteMap<string, ActionRunDetail>();
	/** Versions applied from a card here, by version id: what the card says now ("v4 · applied"). */
	readonly applied = new SvelteMap<string, string>();
	/** Why the last Apply or Approve of a card failed, by version or run id. */
	readonly errors = new SvelteMap<string, string>();
	busy = $state<string | null>(null);

	#asked = new Set<string>();

	constructor(private readonly workspaceId: () => string) {}

	/** Keeps the runs live while the chat is shown; call the returned function when done. */
	use(): () => void {
		const store = actionsOf(this.workspaceId());
		const release = store.use();
		const off = store.onEvent((event) => {
			if (event.type === "action.changed") return;
			if (this.#asked.has(event.runId)) void this.#read(event.runId);
		});
		return () => {
			off();
			release();
		};
	}

	/** The card's state; the first ask reads the run. */
	stateOf(runId: string): ActionCallState {
		if (!this.#asked.has(runId)) {
			this.#asked.add(runId);
			queueMicrotask(() => void this.#read(runId));
		}
		return callState(this.runs.get(runId));
	}

	runNumber(runId: string): number | null {
		return this.runs.get(runId)?.number ?? null;
	}

	async #read(runId: string): Promise<void> {
		try {
			this.runs.set(runId, await unwrap(api.GET("/v1/action-runs/{id}", { params: { path: { id: runId } } })));
		} catch (err) {
			this.errors.set(runId, errorOf(err));
		}
	}

	async approve(runId: string): Promise<void> {
		this.busy = runId;
		this.errors.delete(runId);
		try {
			this.runs.set(runId, await unwrap(api.POST("/v1/action-runs/{id}/approve", { params: { path: { id: runId } } })));
		} catch (err) {
			this.errors.set(runId, errorOf(err));
		} finally {
			this.busy = null;
		}
	}

	async apply(versionId: string): Promise<void> {
		this.busy = versionId;
		this.errors.delete(versionId);
		try {
			const version = await unwrap(api.POST("/v1/action-versions/{id}/apply", { params: { path: { id: versionId } } }));
			this.applied.set(versionId, `${version.number ? `v${version.number}` : "Version"} · applied`);
		} catch (err) {
			this.errors.set(versionId, errorOf(err));
		} finally {
			this.busy = null;
		}
	}
}
