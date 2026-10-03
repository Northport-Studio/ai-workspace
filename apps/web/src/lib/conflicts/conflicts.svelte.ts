/**
 * The open conflicts of one workspace: files two writers changed in ways
 * that could not be merged. Loaded once and kept current from the
 * workspace channel (`conflict.opened` / `conflict.resolved`), so the Files
 * tree, the canvas and the footer can mark what waits for a decision.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

/** The generated schema allows null where another schema refers to it as nullable; a listed conflict is never null. */
export type FileConflict = NonNullable<components["schemas"]["FileConflict"]>;

/** `<project slug or "">:<path>`: one key for a file wherever it is. */
export const fileKey = (container: string | null | undefined, path: string) => `${container ?? ""}:${path}`;

export class ConflictsState {
	list = $state.raw<FileConflict[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	#off: (() => void) | null = null;

	constructor(readonly workspaceId: string) {}

	/** Starts following the workspace channel. Returns the teardown. */
	start(): () => void {
		this.#off ??= hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name === "conflict.opened") this.#put(event.payload as FileConflict);
			else if (event.name === "conflict.resolved") this.#drop((event.payload as FileConflict).id);
			// The runner came back: what it settled or kept while the API was away is in the list again.
			else if (event.name === "runner.status" && (event.payload as { online?: boolean }).online) void this.load();
		});
		void this.load();
		return () => this.dispose();
	}

	dispose(): void {
		this.#off?.();
		this.#off = null;
	}

	async load(): Promise<void> {
		try {
			const { conflicts } = await unwrap(api.GET("/v1/workspaces/{ws}/conflicts", { params: { path: { ws: this.workspaceId } } }));
			this.list = conflicts.filter((item): item is FileConflict => !!item);
			this.error = null;
		} catch (err) {
			this.error = (err as Error)?.message ?? "The conflicts could not be read.";
		} finally {
			this.loaded = true;
		}
	}

	#put(conflict: FileConflict): void {
		if (conflict.workspaceId !== this.workspaceId || conflict.status !== "open") return;
		this.list = [conflict, ...this.list.filter((item) => item.id !== conflict.id)];
	}

	#drop(id: string): void {
		if (this.list.some((item) => item.id === id)) this.list = this.list.filter((item) => item.id !== id);
	}

	/** Forgets one that was just settled here, before the event about it arrives. */
	settled(id: string): void {
		this.#drop(id);
	}

	get count(): number {
		return this.list.length;
	}

	byId(id: string): FileConflict | null {
		return this.list.find((item) => item.id === id) ?? null;
	}

	/** Open conflicts by file (`fileKey`), for marking rows in a file tree. */
	readonly byFile = $derived(new Map(this.list.map((item) => [fileKey(item.container, item.path), item])));

	/** Open conflicts by the canvas block that shows the file, for one canvas (`container` null: the workspace's). */
	blocksOf(container: string | null): ReadonlyMap<string, FileConflict> {
		return new Map(this.list.filter((item) => item.blockId && item.container === container).map((item) => [item.blockId!, item]));
	}
}
