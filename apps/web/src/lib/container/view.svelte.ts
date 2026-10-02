import { untrack } from "svelte";
import * as Y from "yjs";
import { getBlock, SPEC_FRAGMENT, updateBlock, type Block, type CanvasSnapshot } from "@horus/shared/canvas";
import { applyMarkdownToFragment } from "@horus/shared/doc";
import { api, unwrap } from "#lib/api.ts";
import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

const WIDTH_KEY = "horus:spec-pane-width";
export const SPEC_MIN = 280;
export const SPEC_MAX = 900;
const SPEC_DEFAULT = 460;
const NOTE_PREFIX = "note:";

function storedWidth(): number {
	try {
		const value = Number(localStorage.getItem(WIDTH_KEY));
		return value >= SPEC_MIN && value <= SPEC_MAX ? value : SPEC_DEFAULT;
	} catch {
		return SPEC_DEFAULT;
	}
}

/**
 * One open container: its canvas document (which also holds spec.md), the
 * copy shown while the runner is offline, and which of its cards were edited
 * here. Created by the container page; call `destroy()` when it goes away.
 */
export class ContainerView {
	readonly canvas: CanvasState;
	/** The last synced copy of the container's canvas, while the runner is offline. */
	snapshot = $state.raw<CanvasSnapshot | null>(null);
	/** Ticked and total task items in spec.md as it is right now, or null until the document has been read. */
	criteria = $state.raw<{ done: number; total: number } | null>(null);
	/** Width of the spec pane in px; the same in every container on this browser. */
	specWidth = $state(storedWidth());

	#snapshotLoaded = false;
	readonly #stop: () => void;

	constructor(
		readonly session: WorkspaceSession,
		readonly slug: string,
	) {
		this.canvas = new CanvasState(session.containerHost(slug, () => this.snapshot));
		this.#stop = $effect.root(() => {
			// The runner went away: show what storage has. It came back: the live document takes over.
			$effect(() => {
				const offline = session.workspace?.status === "ready" && !session.runnerOnline;
				untrack(() => {
					if (offline) void this.#loadSnapshot();
					else {
						this.snapshot = null;
						this.#snapshotLoaded = false;
					}
				});
			});
			// spec.md is a live document: its to-dos are counted here as they are ticked, not when the server next looks.
			$effect(() => {
				const fragment = this.canvas.doc.getXmlFragment(SPEC_FRAGMENT);
				const count = () => {
					let done = 0;
					let total = 0;
					const walk = (node: Y.XmlFragment | Y.XmlElement) => {
						for (const child of node.toArray()) {
							if (!(child instanceof Y.XmlElement)) continue;
							if (child.nodeName === "taskItem") {
								total++;
								const checked = child.getAttribute("checked") as unknown;
								if (checked === true || checked === "true") done++;
							}
							walk(child);
						}
					};
					walk(fragment);
					const before = untrack(() => this.criteria);
					if (!before || before.done !== done || before.total !== total) this.criteria = { done, total };
				};
				count();
				fragment.observeDeep(count);
				return () => fragment.unobserveDeep(count);
			});
			// A note linked from the workspace that is typed in here differs from its original until it is synced back.
			$effect(() => {
				const doc = this.canvas.doc;
				const mark = (transaction: Y.Transaction) => {
					if (!transaction.local || untrack(() => this.canvas.readOnly)) return;
					const edited: string[] = [];
					for (const type of transaction.changedParentTypes.keys()) {
						if (type._item !== null) continue;
						for (const [name, root] of doc.share) {
							if (root === type && name.startsWith(NOTE_PREFIX)) edited.push(name.slice(NOTE_PREFIX.length));
						}
					}
					if (edited.length === 0) return;
					// After this transaction has finished, the blocks it touched are flagged in one of their own.
					queueMicrotask(() => {
						for (const id of edited) {
							const block = getBlock(doc, id);
							if (block?.origin && !block.localEdit) updateBlock(doc, id, { localEdit: true }, "local-edit");
						}
					});
				};
				doc.on("afterTransaction", mark);
				return () => doc.off("afterTransaction", mark);
			});
		});
	}

	async #loadSnapshot(): Promise<void> {
		if (this.#snapshotLoaded) return;
		this.#snapshotLoaded = true;
		try {
			const link = await unwrap(api.GET("/v1/workspaces/{ws}/snapshot", { params: { path: { ws: this.session.workspace!.id }, query: { container: this.slug } } }));
			if (!link.url) return;
			const response = await fetch(link.url);
			if (response.ok && this.#snapshotLoaded) this.snapshot = (await response.json()) as CanvasSnapshot;
		} catch {
			// No copy in storage: the canvas says it is unavailable.
		}
	}

	/** spec.md as collaborative text. With an offline copy it is a local, read-only rendering of the stored markdown. */
	get specFragment(): Y.XmlFragment {
		const doc = this.canvas.doc;
		const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
		const stored = this.snapshot?.spec;
		if (stored && fragment.length === 0) applyMarkdownToFragment(fragment, stored, "snapshot");
		return fragment;
	}

	/** Cards changed only in this container. */
	get localEdits(): Block[] {
		return this.canvas.blocks.filter((block) => block.localEdit);
	}

	setSpecWidth(width: number): void {
		this.specWidth = Math.min(SPEC_MAX, Math.max(SPEC_MIN, Math.round(width)));
		try {
			localStorage.setItem(WIDTH_KEY, String(this.specWidth));
		} catch {
			// Not remembered, then.
		}
	}

	destroy(): void {
		this.#stop();
		this.canvas.destroy();
	}
}
