/**
 * The Details inspector of a prototype's page (round-3 `files-open`): the bundle's files (Inside, Size, Edited, from
 * `GET /v1/objects/{id}/tree`) and the machines that hold it (Copies, from `GET /v1/projects/{p}/files/copies`). The
 * page makes one and loads it with the opened bundle; `PrototypeDetails` only shows it.
 */
import type { FileCopy } from "@yard/shared/contract";
import type { RawTreeEntry } from "#lib/objects/raw.svelte.ts";
import { bundleSize, type BundleSize } from "./proto-details.ts";

export interface ProtoDetailsIO {
	tree(objectId: string): Promise<{ files: RawTreeEntry[] }>;
	copies(project: string, path: string): Promise<{ copies: FileCopy[] }>;
}

export class ProtoDetails {
	size = $state.raw<BundleSize | null>(null);
	copies = $state.raw<FileCopy[] | null>(null);
	readonly #io: ProtoDetailsIO;
	#key = "";

	constructor(io: ProtoDetailsIO) {
		this.#io = io;
	}

	/** Reads both for the bundle; a second call for the same one does nothing. Either failing leaves its part out. */
	async load(project: string | null, objectId: string | null, path: string | null): Promise<void> {
		const key = `${project}|${objectId}|${path}`;
		if (key === this.#key) return;
		this.#key = key;
		this.size = null;
		this.copies = null;
		if (!project || !objectId || !path) return;
		const tree = this.#io
			.tree(objectId)
			.then((r) => {
				if (this.#key === key) this.size = bundleSize(r.files);
			})
			.catch(() => {});
		const copies = this.#io
			.copies(project, path)
			.then((r) => {
				if (this.#key === key) this.copies = r.copies;
			})
			.catch(() => {
				if (this.#key === key) this.copies = [];
			});
		await Promise.all([tree, copies]);
	}
}
