import { untrack } from "svelte";
import * as Y from "yjs";
import { getBlock, readSettings, setExcludedPins, settingsMap, SPEC_FRAGMENT, updateBlock, type Block, type CanvasSnapshot } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { api, unwrap } from "#lib/api.ts";
import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

const NOTE_PREFIX = "note:";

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
	/** The pinned blocks this project leaves out of its context (`CanvasSettings.excludedPins`), as its document says now. */
	excludedPins = $state.raw<readonly string[]>([]);
	/** Bumped whenever spec.md changes, so `specMarkdown` is read again. */
	#specRevision = $state(0);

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
					untrack(() => this.#specRevision++);
				};
				count();
				fragment.observeDeep(count);
				return () => fragment.unobserveDeep(count);
			});
			// Which pinned blocks are left out is a setting of the document: everyone on the page sees a change at once.
			$effect(() => {
				const doc = this.canvas.doc;
				const map = settingsMap(doc);
				const read = () => {
					const next = readSettings(doc).excludedPins;
					if (JSON.stringify(untrack(() => this.excludedPins)) !== JSON.stringify(next)) this.excludedPins = next;
				};
				read();
				map.observe(read);
				return () => map.unobserve(read);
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

	/** spec.md as Markdown, as it is right now: for the page's summary of it. Empty until the document has been read. */
	get specMarkdown(): string {
		void this.#specRevision;
		const text = fragmentToMarkdown(this.canvas.doc.getXmlFragment(SPEC_FRAGMENT));
		// With the runner away the document is empty: the stored copy is what there is to read.
		return text.trim() ? text : (this.snapshot?.spec ?? "");
	}

	/** Leaves a pinned block out of the project's context, or takes it in again. False when the document cannot be changed from here. */
	setExcluded(blockId: string, excluded: boolean): boolean {
		if (this.canvas.readOnly || this.canvas.sync !== "synced") return false;
		const rest = this.excludedPins.filter((id) => id !== blockId);
		setExcludedPins(this.canvas.doc, excluded ? [...rest, blockId] : rest, "local");
		return true;
	}

	/** Cards changed only in this container. */
	get localEdits(): Block[] {
		return this.canvas.blocks.filter((block) => block.localEdit);
	}

	destroy(): void {
		this.#stop();
		this.canvas.destroy();
	}
}
